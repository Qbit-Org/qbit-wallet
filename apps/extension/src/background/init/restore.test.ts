import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProxyStorageAdapter } from '@qbit/wallet-storage';
import { ChainType } from '@qbit/wallet-types';

type ServiceConfig = { storage: ProxyStorageAdapter };

// chrome.storage.local as 1.0.6 leaves it for an onboarded wallet.
const STORE_1_0_6 = {
  i18nextLng: 'fr',
  keyringState: { booted: 'encrypted-boot-marker', vault: 'encrypted-vault', boostValue: 0 },
  preference: {
    currentKeyringIndex: 0,
    chainType: ChainType.QBIT_MAINNET,
    locale: 'fr',
    autoLockTimeId: 5,
    themeMode: 'dark'
  },
  biometricUnlock: null,
  openapi: null,
  permission: { dumpCache: [['https://dapp.example', { origin: 'https://dapp.example', isConnected: true }]] },
  contactBook: { contacts: { qb1contact: { name: 'Alice', address: 'qb1contact' } } },
  notifications: { notifications: [] }
};

const browserStorage = vi.hoisted(() => ({
  disk: {} as Record<string, unknown>,
  get: vi.fn(),
  set: vi.fn()
}));

vi.mock('../webapi/browser', () => ({
  browserStorageLocalGet: browserStorage.get,
  browserStorageLocalSet: browserStorage.set
}));

const background = vi.hoisted(() => {
  // Each service reads what it keeps through the storage adapter it is given,
  // the way the real one does at init.
  const reads =
    (key: string) =>
    async ({ storage }: ServiceConfig) => {
      await storage.get(key);
    };
  return {
    bgEventBus: {},
    biometricUnlockService: { init: vi.fn(reads('biometricUnlock')) },
    contactBookService: { init: vi.fn(reads('contactBook')) },
    keyringService: { init: vi.fn(reads('keyringState')) },
    permissionService: { init: vi.fn(reads('permission')) },
    phishingDetectService: { init: vi.fn() },
    preferenceService: {
      // createPersistentProxy writes its template only for a key that is absent.
      init: vi.fn(async ({ storage }: ServiceConfig) => {
        await storage.createPersistentProxy('preference', { chainType: 'QBIT_MAINNET', locale: 'en' });
      }),
      getChainType: vi.fn(),
      setChainType: vi.fn()
    },
    qbitSendGuardService: { init: vi.fn() },
    qbitSendPlanStore: { init: vi.fn(reads('qbitSendPlans')) },
    walletController: {
      finishPendingWalletReset: vi.fn(),
      initRegtestAccess: vi.fn(),
      prepareStartupChainType: vi.fn(),
      restoreQbitSendPlanRemovals: vi.fn(),
      restoreQbitSendPlans: vi.fn(),
      setBackgroundInited: vi.fn(),
      setBackgroundStartupFailed: vi.fn(),
      startLatestVersionChecks: vi.fn(),
      startQbitSendPlanEngine: vi.fn()
    }
  };
});

vi.mock('@qbit/wallet-background', () => background);
vi.mock('@qbit-oss/pqc', () => ({ init: vi.fn() }));
vi.mock('@qbit-oss/pqc/wasm/pqc.mjs', () => ({ default: vi.fn() }));
vi.mock('@qbit/phishing-detect', () => ({ ExtensionAdapter: class {} }));
vi.mock('../regtest/regtestAccessAdapter', () => ({
  createLockedRegtestAccessAdapter: vi.fn(() => 'locked regtest adapter'),
  createRegtestAccessAdapter: vi.fn(() => 'regtest adapter')
}));
vi.mock('../utils/encryptor', () => ({ encryptor: {} }));

// A fresh module graph is what a restarted service worker gets.
const startWorker = async () => {
  vi.resetModules();
  const restore = await import('./restore');
  await restore.restoreAppState();
  return restore;
};

// What Chrome reports when another process holds the storage database's lock.
const unreadable = () =>
  new Error('IO error: .../Local Extension Settings/LOCK: File currently in use. (ChromeMethodBFE: 15::LockFile::2)');

describe('restoreAppState', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ json: async () => ({}) }))
    );
    browserStorage.disk = structuredClone(STORE_1_0_6);
    browserStorage.get.mockImplementation(async () => structuredClone(browserStorage.disk));
    browserStorage.set.mockImplementation(async (items: Record<string, unknown>) => {
      Object.assign(browserStorage.disk, structuredClone(items));
    });
    background.walletController.prepareStartupChainType.mockResolvedValue(ChainType.QBIT_MAINNET);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports that the stored settings could not be read, and writes nothing, when the storage read fails', async () => {
    browserStorage.get.mockRejectedValue(unreadable());

    const { isAppStateRestored } = await startWorker();

    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('stored-settings-unreadable');
    expect(background.walletController.setBackgroundInited).not.toHaveBeenCalled();
    expect(isAppStateRestored()).toBe(false);
    expect(background.keyringService.init).not.toHaveBeenCalled();
    expect(browserStorage.set).not.toHaveBeenCalled();
    expect(browserStorage.disk).toEqual(STORE_1_0_6);
  });

  it('starts normally from the same 1.0.6 store after a restart once it can be read, with no write in between', async () => {
    browserStorage.get.mockRejectedValue(unreadable());
    await startWorker();
    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('stored-settings-unreadable');
    expect(browserStorage.set).not.toHaveBeenCalled();

    // Retry restarts the worker; the store is readable again and unchanged.
    browserStorage.get.mockImplementation(async () => structuredClone(browserStorage.disk));
    const { isAppStateRestored } = await startWorker();

    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledTimes(1);
    expect(isAppStateRestored()).toBe(true);
    expect(background.contactBookService.init).toHaveBeenCalledTimes(1);
    // A normal start writes nothing.
    expect(browserStorage.set).not.toHaveBeenCalled();
    expect(browserStorage.disk).toEqual(STORE_1_0_6);
  });

  it('reports the unreadable store when a service wraps the read error in its own', async () => {
    // Make preference the first reader: it reads through createPersistentProxy,
    // which retries and then rejects with its own error.
    vi.doMock('@/shared/utils/i18n', () => ({ i18nService: { init: vi.fn(), translate: vi.fn() } }));
    background.keyringService.init.mockResolvedValueOnce(undefined);
    browserStorage.get.mockRejectedValue(unreadable());

    try {
      await startWorker();
    } finally {
      vi.doUnmock('@/shared/utils/i18n');
    }

    expect(browserStorage.get.mock.calls.length).toBeGreaterThan(1);
    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('stored-settings-unreadable');
    expect(background.walletController.setBackgroundInited).not.toHaveBeenCalled();
    expect(browserStorage.set).not.toHaveBeenCalled();
  });

  it.each([
    ['finished', () => undefined],
    [
      'failed',
      () => background.contactBookService.init.mockRejectedValueOnce(new Error('contact book store is malformed'))
    ]
  ])('leaves a read that fails once start-up has %s with its own error', async (_outcome, arrange) => {
    arrange();
    await startWorker();

    // The vault, permissions and contacts are read again later, through
    // the adapter start-up handed to the services.
    const [[{ storage: adapter }]] = background.keyringService.init.mock.calls;
    const { default: storage } = await import('../utils/storage');
    const laterError = new Error('IO error: database is closed');
    vi.spyOn(storage, 'get').mockRejectedValueOnce(laterError);

    await expect(adapter.get('keyringState')).rejects.toBe(laterError);
  });

  it('reports another failure as failed, not as still starting, without blaming the stored settings', async () => {
    background.contactBookService.init.mockRejectedValueOnce(new Error('contact book store is malformed'));

    const { isAppStateRestored } = await startWorker();

    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('unknown');
    expect(background.walletController.setBackgroundInited).not.toHaveBeenCalled();
    expect(isAppStateRestored()).toBe(false);
    expect(background.phishingDetectService.init).not.toHaveBeenCalled();
  });

  it('starts the rest of the background, phishing protection included, when the permission service fails to start', async () => {
    background.permissionService.init.mockRejectedValueOnce(new Error('permission store is malformed'));

    const { isAppStateRestored } = await startWorker();

    expect(background.contactBookService.init).toHaveBeenCalledTimes(1);
    expect(background.phishingDetectService.init).toHaveBeenCalledTimes(1);
    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    expect(background.walletController.setBackgroundStartupFailed).not.toHaveBeenCalled();
    expect(isAppStateRestored()).toBe(true);
  });

  it('still stops start-up as unreadable when only the permission service cannot read the stored settings', async () => {
    vi.resetModules();
    const { default: storage } = await import('../utils/storage');
    const readStore = storage.get;
    vi.spyOn(storage, 'get').mockImplementation(async (key?: string) => {
      if (key === 'permission') throw unreadable();
      return readStore(key);
    });
    const { restoreAppState, isAppStateRestored } = await import('./restore');

    await restoreAppState();

    expect(background.permissionService.init).toHaveBeenCalledTimes(1);
    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('stored-settings-unreadable');
    expect(background.walletController.setBackgroundInited).not.toHaveBeenCalled();
    expect(isAppStateRestored()).toBe(false);
    expect(browserStorage.set).not.toHaveBeenCalled();
  });

  it('moves a persisted regtest selection to mainnet, and still starts, when the regtest check fails', async () => {
    background.walletController.prepareStartupChainType.mockRejectedValueOnce(new Error('regtest service unreachable'));
    background.preferenceService.getChainType.mockReturnValueOnce(ChainType.QBIT_REGTEST);

    const { isAppStateRestored } = await startWorker();

    expect(background.walletController.initRegtestAccess.mock.calls).toEqual([[{ adapter: 'regtest adapter' }]]);
    expect(background.preferenceService.setChainType).toHaveBeenCalledExactlyOnceWith(ChainType.QBIT_MAINNET);
    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    expect(isAppStateRestored()).toBe(true);
    expect(browserStorage.set).not.toHaveBeenCalled();
  });

  it.each([ChainType.QBIT_MAINNET, ChainType.QBIT_TESTNET4])(
    'leaves a persisted %s selection as it was when the regtest check fails',
    async (chainType) => {
      background.walletController.prepareStartupChainType.mockRejectedValueOnce(new Error('regtest service unreachable'));
      background.preferenceService.getChainType.mockReturnValueOnce(chainType);

      await startWorker();

      expect(background.preferenceService.setChainType).not.toHaveBeenCalled();
      expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    }
  );

  it('locks regtest access and moves a persisted regtest selection to mainnet when the check cannot be set up', async () => {
    background.walletController.initRegtestAccess.mockImplementationOnce(() => {
      throw new Error('permissions API unavailable');
    });
    background.preferenceService.getChainType.mockReturnValueOnce(ChainType.QBIT_REGTEST);

    await startWorker();

    // Without an adapter the capability has nothing to check, so a locked one
    // replaces it rather than leaving regtest open for the session.
    expect(background.walletController.initRegtestAccess.mock.calls).toEqual([
      [{ adapter: 'regtest adapter' }],
      [{ adapter: 'locked regtest adapter' }]
    ]);
    expect(background.walletController.prepareStartupChainType).not.toHaveBeenCalled();
    expect(background.preferenceService.setChainType).toHaveBeenCalledExactlyOnceWith(ChainType.QBIT_MAINNET);
    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
  });

  it('finishes a pending wallet reset once every service it clears has started, before the background is ready', async () => {
    const { isAppStateRestored } = await startWorker();

    const finish = background.walletController.finishPendingWalletReset;
    expect(finish).toHaveBeenCalledOnce();
    const [finishedAt = 0] = finish.mock.invocationCallOrder;
    for (const init of [
      background.keyringService.init,
      background.preferenceService.init,
      background.biometricUnlockService.init,
      background.qbitSendGuardService.init,
      background.walletController.initRegtestAccess,
      background.permissionService.init,
      background.contactBookService.init,
      background.phishingDetectService.init
    ]) {
      expect(init.mock.invocationCallOrder[0]).toBeLessThan(finishedAt);
    }
    expect(background.walletController.setBackgroundInited.mock.invocationCallOrder[0]).toBeGreaterThan(finishedAt);
    expect(isAppStateRestored()).toBe(true);
  });

  it('starts the rest of the background when the pending wallet reset still cannot be finished', async () => {
    background.walletController.finishPendingWalletReset.mockRejectedValueOnce(
      Object.assign(new Error('wallet_reset_incomplete'), { code: -19 })
    );

    const { isAppStateRestored } = await startWorker();

    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    expect(background.walletController.setBackgroundStartupFailed).not.toHaveBeenCalled();
    expect(isAppStateRestored()).toBe(true);
  });

  it('holds a caller that asks during start-up until the background is restored', async () => {
    let releaseKeyring!: () => void;
    background.keyringService.init.mockImplementationOnce(
      () => new Promise<void>((resolve) => (releaseKeyring = resolve))
    );
    vi.resetModules();
    const restore = await import('./restore');
    const ready = vi.fn();
    void restore.whenAppStateRestored().then(ready);

    const starting = restore.restoreAppState();
    await vi.waitFor(() => expect(releaseKeyring).toBeTypeOf('function'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ready).not.toHaveBeenCalled();

    releaseKeyring();
    await starting;

    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    expect(background.walletController.setBackgroundInited).toHaveBeenCalledWith(true);
    // A caller that asks later gets the same answer at once.
    await expect(restore.whenAppStateRestored()).resolves.toBeUndefined();
  });

  it.each([
    [
      'the stored settings cannot be read',
      () => browserStorage.get.mockRejectedValue(unreadable()),
      'stored-settings-unreadable'
    ],
    [
      'a service fails to start',
      () => background.contactBookService.init.mockRejectedValueOnce(new Error('contact book store is malformed')),
      'unknown'
    ]
  ])('rejects every caller, before and after, with the reason when %s', async (_label, arrange, reason) => {
    arrange();
    vi.resetModules();
    const restore = await import('./restore');
    const asked = restore.whenAppStateRestored();

    await restore.restoreAppState();

    await expect(asked).rejects.toBeInstanceOf(restore.AppStateRestoreError);
    await expect(asked).rejects.toMatchObject({ reason });
    await expect(restore.whenAppStateRestored()).rejects.toMatchObject({ reason });
    expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith(reason);
  });

  describe('latest-version check', () => {
    const order = (mock: { mock: { invocationCallOrder: number[] } }) => mock.mock.invocationCallOrder[0] ?? -1;

    it('starts last, once start-up is over, reading the installed version from the manifest', async () => {
      vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '1.0.14' }) } });
      const { isAppStateRestored } = await startWorker();

      expect(isAppStateRestored()).toBe(true);
      const start = background.walletController.startLatestVersionChecks;
      expect(start).toHaveBeenCalledOnce();
      expect(order(background.walletController.setBackgroundInited)).toBeLessThan(order(start));
      expect(order(background.walletController.startQbitSendPlanEngine)).toBeLessThan(order(start));
      const [[{ installedVersion }]] = start.mock.calls as unknown as [[{ installedVersion: () => string }]];
      expect(installedVersion()).toBe('1.0.14');
      expect(browserStorage.set).not.toHaveBeenCalled();
    });

    it('leaves the background started when the check cannot start', async () => {
      background.walletController.startLatestVersionChecks.mockImplementationOnce(() => {
        throw new Error('no timers');
      });
      const { isAppStateRestored, whenAppStateRestored } = await startWorker();

      expect(isAppStateRestored()).toBe(true);
      await expect(whenAppStateRestored()).resolves.toBeUndefined();
      expect(background.walletController.setBackgroundStartupFailed).not.toHaveBeenCalled();
    });

    it('is not started when start-up stops', async () => {
      browserStorage.get.mockRejectedValue(unreadable());
      await startWorker();

      expect(background.walletController.startLatestVersionChecks).not.toHaveBeenCalled();
    });
  });

  describe('send plans', () => {
    const order = (mock: { mock: { invocationCallOrder: number[] } }) => mock.mock.invocationCallOrder[0] ?? -1;

    it('holds the stored plans again right after the send guard starts, and advances them once start-up is over', async () => {
      const { isAppStateRestored } = await startWorker();

      expect(isAppStateRestored()).toBe(true);
      const [[{ storage: adapter }]] = background.keyringService.init.mock.calls;
      expect(background.qbitSendPlanStore.init).toHaveBeenCalledExactlyOnceWith({ storage: adapter });
      // The holds are restored before any service a send could come through
      // starts, and the plans advance only once the background is ready.
      expect(order(background.qbitSendGuardService.init)).toBeLessThan(order(background.qbitSendPlanStore.init));
      expect(order(background.qbitSendPlanStore.init)).toBeLessThan(
        order(background.walletController.restoreQbitSendPlans)
      );
      expect(order(background.walletController.restoreQbitSendPlans)).toBeLessThan(
        order(background.permissionService.init)
      );
      expect(order(background.walletController.setBackgroundInited)).toBeLessThan(
        order(background.walletController.startQbitSendPlanEngine)
      );
      expect(browserStorage.set).not.toHaveBeenCalled();
    });

    it('hands the plans the wallet removal records once the preferences have loaded, before their holds and before they advance', async () => {
      await startWorker();

      // The accounts the records name are held back before a plan can advance.
      expect(order(background.preferenceService.init)).toBeLessThan(
        order(background.walletController.restoreQbitSendPlanRemovals)
      );
      expect(order(background.walletController.restoreQbitSendPlanRemovals)).toBeLessThan(
        order(background.walletController.restoreQbitSendPlans)
      );
      expect(order(background.walletController.restoreQbitSendPlans)).toBeLessThan(
        order(background.walletController.startQbitSendPlanEngine)
      );
    });

    it('stops start-up as unreadable when the stored plans cannot be read, holding and advancing nothing', async () => {
      vi.resetModules();
      const { default: storage } = await import('../utils/storage');
      const readStore = storage.get;
      vi.spyOn(storage, 'get').mockImplementation(async (key?: string) => {
        if (key === 'qbitSendPlans') throw unreadable();
        return readStore(key);
      });
      const { restoreAppState, isAppStateRestored } = await import('./restore');

      await restoreAppState();

      expect(background.qbitSendPlanStore.init).toHaveBeenCalledTimes(1);
      expect(background.walletController.restoreQbitSendPlans).not.toHaveBeenCalled();
      expect(background.walletController.startQbitSendPlanEngine).not.toHaveBeenCalled();
      expect(background.walletController.setBackgroundStartupFailed).toHaveBeenCalledWith('stored-settings-unreadable');
      expect(isAppStateRestored()).toBe(false);
      expect(browserStorage.set).not.toHaveBeenCalled();
    });

    it('starts normally from a readable store holding plans this version cannot read, which show as unreadable', async () => {
      browserStorage.disk = {
        ...structuredClone(STORE_1_0_6),
        qbitSendPlans: { version: 2, plans: [{ id: 'a1'.repeat(16) }] }
      };

      const { isAppStateRestored } = await startWorker();

      expect(isAppStateRestored()).toBe(true);
      expect(background.walletController.restoreQbitSendPlans).toHaveBeenCalledTimes(1);
      expect(background.walletController.startQbitSendPlanEngine).toHaveBeenCalledTimes(1);
      expect(browserStorage.set).not.toHaveBeenCalled();
    });

    it('stays started when the plans fail to start advancing', async () => {
      background.walletController.startQbitSendPlanEngine.mockImplementationOnce(() => {
        throw new Error('engine failed');
      });

      const { isAppStateRestored } = await startWorker();

      expect(isAppStateRestored()).toBe(true);
      expect(background.walletController.setBackgroundStartupFailed).not.toHaveBeenCalled();
    });
  });
});
