import { EventEmitter } from 'events';
import logger from 'loglevel';

// Static (not dynamic) imports: the MV3 service worker cannot load webpack
// async chunks (the JSONP loader references `document`), so these must be
// inlined into background.js rather than split into a lazily-fetched chunk.
import { init as initPqcClient } from '@qbit-oss/pqc';
import createPqcModule from '@qbit-oss/pqc/wasm/pqc.mjs';

// init/restore.ts
import { i18nService } from '@/shared/utils/i18n';
import { ExtensionAdapter } from '@qbit/phishing-detect';
import {
  bgEventBus,
  biometricUnlockService,
  contactBookService,
  keyringService,
  permissionService,
  phishingDetectService,
  preferenceService,
  qbitSendGuardService,
  qbitSendPlanStore,
  walletController
} from '@qbit/wallet-background';
import { bgI18n, normalizeChainType, t } from '@qbit/wallet-shared';
import { BaseProxyStorageAdapter } from '@qbit/wallet-storage';
import { ChainType } from '@qbit/wallet-types';

import { createLockedRegtestAccessAdapter, createRegtestAccessAdapter } from '../regtest/regtestAccessAdapter';
import { encryptor } from '../utils/encryptor';
import storage from '../utils/storage';

export const AppInitEvent = new EventEmitter();

class ExtensionStorageAdapter extends BaseProxyStorageAdapter {
  // The errors of reads that failed while start-up ran, kept only so start-up
  // can say why it stopped. Every caller still gets the error storage raised.
  private startupReadErrors: Set<unknown> | undefined = new Set();

  constructor(private storage) {
    super();
  }

  async get(key: string): Promise<any> {
    try {
      return await this.storage.get(key);
    } catch (error) {
      this.startupReadErrors?.add(error);
      throw error;
    }
  }

  /**
   * Whether `error` is, or has among its causes, a read that failed during
   * start-up. Services may wrap the read error (wallet-storage's loadStored
   * does), so the causes count too.
   */
  isStartupReadError(error: unknown): boolean {
    const seen = new Set<unknown>();
    for (
      let current = error;
      current !== null && current !== undefined && !seen.has(current);
      current = (current as { cause?: unknown }).cause
    ) {
      if (this.startupReadErrors?.has(current)) return true;
      seen.add(current);
    }
    return false;
  }

  /** Start-up is over: reads that fail from now on are not recorded. */
  endStartup(): void {
    this.startupReadErrors = undefined;
  }

  async set(key: string, value: any): Promise<void> {
    await this.storage.set(key, value);
  }
}

let appStateRestored = false;

/** Start-up stopped, for the reason the wallet's pages show. */
export class AppStateRestoreError extends Error {
  constructor(readonly reason: 'stored-settings-unreadable' | 'unknown') {
    super(`Background start-up failed: ${reason}`);
    this.name = 'AppStateRestoreError';
  }
}

// The worker's one start-up, shared by every caller that needs the restored
// state. Start-up runs once per worker start, so its outcome stands until the
// worker restarts.
let settleAppState: (failure?: AppStateRestoreError) => void = () => undefined;
const appStateReady = new Promise<void>((resolve, reject) => {
  settleAppState = (failure) => (failure ? reject(failure) : resolve());
});
// Nobody may be waiting when start-up fails; the pages report it anyway.
appStateReady.catch(() => undefined);

async function initPqcRuntime() {
  await initPqcClient({
    createModule: createPqcModule,
    locateFile: (wasmPath: string) => {
      const localPath = `wasm/${wasmPath}`;
      if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        return chrome.runtime.getURL(localPath);
      }
      return localPath;
    }
  });
}

export async function restoreAppState() {
  const proxyStorage = new ExtensionStorageAdapter(storage);
  // Each service starts under its own handler, which names it in the log. A
  // required service that fails stops start-up. An optional one is logged and
  // the rest of the background starts without it, unless it could not read the
  // stored settings: that still stops start-up, so the pages can say why.
  const startService = async (name: string, init: () => unknown, { required = true } = {}) => {
    try {
      await init();
    } catch (err) {
      if (required || proxyStorage.isStartupReadError(err)) {
        logger.error(`[Background] ${name} failed to start`, err);
        throw err;
      }
      logger.error(`[Background] ${name} failed to start; starting the rest without it`, err);
    }
  };

  try {
    await startService('i18n', () => i18nService.init({ storage: proxyStorage }));
    bgI18n.t = i18nService.translate.bind(i18nService);
    bgI18n.changeLanguage = async (locale: string) => {
      await i18nService.changeLanguage(locale);
    };

    // PQC init must never gate the whole wallet: if it fails, degrade to
    // "Qbit P2MR features unavailable" rather than bricking every account.
    try {
      await initPqcRuntime();
    } catch (pqcInitError) {
      logger.error('[qbit] PQC runtime init failed; P2MR features disabled', pqcInitError);
    }

    await startService('keyring', () =>
      keyringService.init({
        storage: proxyStorage,
        logger: logger,
        encryptor: encryptor,
        t: t,
        eventBus: bgEventBus
      })
    );

    await startService('preference', () =>
      preferenceService.init({
        storage: proxyStorage,
        logger: logger,
        t: t,
        eventBus: bgEventBus as any
      })
    );

    await startService('biometric unlock', () =>
      biometricUnlockService.init({
        storage: proxyStorage,
        logger: logger
      })
    );

    await startService('send guard', () => qbitSendGuardService.init());

    // The open send plans, and what each holds, before anything can spend:
    // the guard holds a plan's outputs again from its stored record. A read
    // that fails stops start-up, as for every service; a document holding
    // plans this version cannot read does not, and those plans show as
    // unreadable to their accounts. The records of wallet removals, kept
    // with the preferences, go first: the accounts they name are held back
    // before any plan can advance.
    await startService('send plans', async () => {
      await qbitSendPlanStore.init({ storage: proxyStorage });
      walletController.restoreQbitSendPlanRemovals();
      await walletController.restoreQbitSendPlans();
    });

    // Local regtest is gated by a background capability (optional loopback
    // host permission + acknowledgement + verified service). Resolve it before
    // the wallet uses the chain: a persisted regtest selection that no longer
    // passes falls back to mainnet here, fail-closed.
    let regtestGateWired = false;
    try {
      walletController.initRegtestAccess({ adapter: createRegtestAccessAdapter() });
      regtestGateWired = true;
      await walletController.prepareStartupChainType();
    } catch (regtestGateError) {
      logger.error('[Background] Regtest capability check failed at startup', {
        name: (regtestGateError as { name?: unknown })?.name
      });
      if (!regtestGateWired) {
        // Wiring the gate is what installs the capability's adapter, and
        // without one assertAvailable() has nothing to check and lets regtest
        // through for the rest of the session. Install a permanently locked
        // adapter so the failure closes the gate instead of opening it.
        walletController.initRegtestAccess({ adapter: createLockedRegtestAccessAdapter() });
      }
      // Fail closed for regtest only. A failure in the gate itself says
      // nothing about a persisted public network, so testnet/mainnet
      // selections are left exactly as the user left them.
      const persisted = normalizeChainType(preferenceService.getChainType());
      if (persisted === ChainType.QBIT_REGTEST) {
        preferenceService.setChainType(ChainType.QBIT_MAINNET);
      }
    }

    // Without it no website has a grant, and a change to one is refused, until
    // the permissions load again. That fails closed, so the rest of the
    // background still starts.
    await startService(
      'permission',
      () =>
        permissionService.init({
          storage: proxyStorage,
          logger: logger,
          autoSync: true
        }),
      { required: false }
    );

    await startService('contact book', () =>
      contactBookService.init({
        storage: proxyStorage,
        logger: logger
      })
    );

    const adapter = new ExtensionAdapter();
    await startService('phishing detection', () =>
      phishingDetectService.init({
        adapter,
        logger: logger,
        t: t
      })
    );
    // Initialize phishing service early to ensure protection is active

    // A reset that erased the wallets but not all of the rest of the wallet
    // data is finished here, with every service it clears started. If it still
    // cannot be, the rest of the background starts anyway: the reset stays
    // pending, and creating a wallet finishes it first or is refused.
    try {
      await walletController.finishPendingWalletReset();
    } catch (resetError) {
      logger.error('[Background] The pending wallet reset could not be finished', resetError);
    }

    appStateRestored = true;

    walletController.setBackgroundInited(true);
    settleAppState();

    // Plans advance once start-up is over: from here, a timer, every unlock
    // and every wallet page that reads a plan carry them on.
    try {
      walletController.startQbitSendPlanEngine();
    } catch (engineError) {
      logger.error('[Background] send plans failed to start advancing', engineError);
    }

    // The daily check for a newer release starts last, after start-up is
    // over: its first request goes a short while later, and nothing waits
    // for it or depends on it.
    try {
      walletController.startLatestVersionChecks({
        installedVersion: () => globalThis.chrome.runtime.getManifest().version
      });
    } catch (versionCheckError) {
      logger.warn('[Background] the latest-version check did not start', {
        name: (versionCheckError as { name?: unknown })?.name
      });
    }
  } catch (err) {
    console.error('[Background] Initialization failed', err);
    const reason = proxyStorage.isStartupReadError(err) ? 'stored-settings-unreadable' : 'unknown';
    // In memory only: reporting the failure writes nothing to storage.
    walletController.setBackgroundStartupFailed(reason);
    settleAppState(new AppStateRestoreError(reason));
  } finally {
    proxyStorage.endStartup();
  }
}

export function isAppStateRestored(): boolean {
  return appStateRestored;
}

/**
 * Resolves once start-up has restored the background, and rejects with an
 * AppStateRestoreError once it has stopped instead, at once if it already
 * has. Every caller gets the same promise.
 */
export function whenAppStateRestored(): Promise<void> {
  return appStateReady;
}
