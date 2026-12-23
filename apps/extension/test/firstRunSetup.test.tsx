/**
 * A first-run setup that loses its password before its wallet is saved (PR
 * #275): the page's real store, router, screens, port channel, wallet proxy
 * and reconnection check, wired as the UI entry wires them, with the
 * background stood in for at the port. The background's own side is covered by
 * "unfinished onboarding ownership" in the wallet-background tests.
 */
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Main from '@/ui/pages/MainRoute';
import {
  createReconnectReconcile,
  forgetShownWalletId,
  getShownWalletId,
  installPageWalletResetHandler,
  pageShowsWalletContent,
  reopenOutOfDatePage
} from '@/ui/utils/walletReset';
import {
  createPortMessageChannel,
  createWalletProxy,
  setupEventBusListeners,
  watchPortReconnects
} from '@/ui/web/ui-messaging';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BUS_METHODS, ErrorCodes, MESSAGE_TYPE } from '@qbit/wallet-shared';
import { AccountUpdater, createAppStore, WalletProvider } from '@qbit/wallet-state';
import { ChainType } from '@qbit/wallet-types';

// See lockAfterFirstWallet.test.tsx: the page's store and hooks come from the
// package's build.
vi.mock('@qbit/wallet-state', () => import('../../../packages/wallet-state/lib/index.mjs'));
vi.mock('@/ui/pages/Main/WalletTabScreen', () => ({ default: () => <span data-testid="home-screen" /> }));
vi.mock('@/background/webapi/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/background/webapi/browser')>()),
  browserRuntimeConnect: () => background.connect()
}));
vi.hoisted(() => {
  const extensionApi = (): unknown =>
    new Proxy(() => undefined, {
      get: (_target, key) => (key === 'then' ? undefined : extensionApi()),
      apply: () => undefined
    });
  (globalThis as { chrome?: unknown }).chrome = extensionApi();
});

const PASSWORD = 'Test-password42';
const WALLET_ID = 'wallet-1';
const words = (first: string) => `${first} ${'abandon '.repeat(22)}art`;
const PHRASES = [words('first'), words('second')];

type Listener<T> = (value: T) => void;
interface Port {
  id: number;
  open: boolean;
  onMessage: { addListener(listener: Listener<unknown>): void };
  onDisconnect: { addListener(listener: Listener<void>): void };
  postMessage(message: unknown): void;
  disconnect(): void;
  receive(type: string, data: unknown): void;
  /** The page closed, or reloads. */
  close(): void;
  /** The connection drops while the page stays open. */
  drop(): void;
}

// The background's side of the port, with the rules of an unfinished setup:
// its password belongs to the port that chose it, and goes with that port. It
// has an id as soon as the password is set, which the page then sends with its
// calls, and which is refused once the password is gone.
function createBackground() {
  const ports: Port[] = [];
  const state = {
    vault: false,
    owner: undefined as Port | undefined,
    password: false,
    // Set while a dropped port's discard waits: other ports are refused.
    discarding: false,
    starting: false,
    phrases: 0
  };
  // Requests the test answers itself, by method.
  const held = new Map<string, Array<() => void>>();
  const outOfDate = () => Object.assign(new Error('out of date'), { code: ErrorCodes.WALLET_PAGE_OUT_OF_DATE });
  const ownedBy = (port: Port) => {
    if (!state.vault && state.owner && state.owner !== port) throw outOfDate();
    if (!state.password) throw new Error('you need to unlock wallet first');
  };
  const booted = () => state.vault || state.owner !== undefined;
  const UNJUDGED = ['isBooted', 'getWalletId', 'getOnboardingState'];
  const broadcast = (method: string) => {
    for (const port of ports.filter(({ open }) => open)) {
      port.receive(MESSAGE_TYPE.REQUEST, {
        ident: 9_000,
        data: { type: MESSAGE_TYPE.BG_BROADCAST, method, params: {} }
      });
    }
  };
  let saving: Promise<void> | undefined;
  const methods: Record<string, (port: Port) => unknown> = {
    hasVault: () => state.vault,
    isBooted: booted,
    isUnlocked: () => state.password,
    getWalletId: () => (booted() ? WALLET_ID : null),
    getCurrentAccount: () => null,
    getAccounts: () => [],
    getKeyrings: () => [],
    getCurrentKeyring: () => null,
    getBiometricUnlockStatus: () => ({ enrolled: false }),
    getChainType: () => ChainType.QBIT_MAINNET,
    getLocale: () => 'en',
    getSkippedVersion: () => '',
    getAutoLockTimeId: () => 3,
    getDeveloperMode: () => false,
    getWalletConfig: () => ({}),
    setLastActiveTime: () => undefined,
    boot: (port) => {
      Object.assign(state, { owner: port, password: true, discarding: false });
      broadcast(BUS_METHODS.UNLOCKED);
    },
    generatePreMnemonic: (port) => {
      ownedBy(port);
      return PHRASES[state.phrases++];
    },
    createTmpKeyringWithMnemonics: (port) => {
      ownedBy(port);
      return { accounts: [{ address: 'qb1ztest' }] };
    },
    createKeyringWithMnemonics: (port) => {
      ownedBy(port);
      state.vault = true;
    },
    lockWallet: () => {
      state.password = false;
      broadcast(BUS_METHODS.LOCKED);
    },
    getOnboardingState: async (port) => {
      if (state.starting) throw new Error('not started');
      await saving;
      if (state.vault) return 'saved';
      return state.owner === port && state.password ? 'active' : 'gone';
    }
  };
  const calls: string[] = [];
  const answer = async (port: Port, message: any) => {
    if (message._type_ !== `QBIT_WALLET_${MESSAGE_TYPE.REQUEST}`) return;
    const { ident, data } = message.data;
    calls.push(data.method);
    let reply: { res?: unknown; err?: unknown };
    try {
      if ('walletId' in data && (!booted() || data.walletId !== WALLET_ID)) {
        // Judged as the background judges it: its reads of what is set up never send the id.
        expect(UNJUDGED).not.toContain(data.method);
        throw outOfDate();
      }
      const method = methods[data.method];
      // Any other call stays unanswered, as on a slow background.
      if (!method) return;
      const waiting = held.get(data.method);
      const run = waiting ? new Promise<void>((resolve) => waiting.push(resolve)) : undefined;
      if (run && data.method === 'createKeyringWithMnemonics') saving = run.then(() => void method(port));
      await (saving ?? run);
      reply = { res: run && saving ? undefined : await method(port) };
    } catch (error) {
      const { message: text, code } = error as { message: string; code?: number };
      reply = { err: { message: text, code } };
    }
    if (port.open) port.receive(MESSAGE_TYPE.RESPONSE, { ident, ...reply });
  };
  return {
    state,
    calls,
    hold: (method: string) => void held.set(method, []),
    release: (method: string) => {
      const waiting = held.get(method) ?? [];
      held.delete(method);
      waiting.forEach((run) => run());
    },
    connect(): Port {
      const messages: Array<Listener<unknown>> = [];
      const disconnects: Array<Listener<void>> = [];
      const port: Port = {
        id: ports.length,
        open: true,
        onMessage: { addListener: (listener) => void messages.push(listener) },
        onDisconnect: { addListener: (listener) => void disconnects.push(listener) },
        postMessage: (message) => void answer(port, JSON.parse(JSON.stringify(message))),
        disconnect: () => undefined,
        receive: (type, data) => messages.forEach((listener) => listener({ _type_: `QBIT_WALLET_${type}`, data })),
        close: () => {
          port.open = false;
          if (state.owner === port && !state.vault && !state.discarding && !saving) {
            Object.assign(state, { owner: undefined, password: false });
          }
        },
        drop: () => {
          port.close();
          disconnects.forEach((listener) => listener());
        }
      };
      ports.push(port);
      return port;
    },
    port: () => ports[ports.length - 1]
  };
}

let background: ReturnType<typeof createBackground>;
const reload = vi.fn();
const reloadOnBoot = vi.fn();
const reloadInPlace = vi.fn();
let close: () => void;
let actEnvironment: boolean | undefined;

// The page opens at the route in the address bar, as it does when it reloads.
function openPage() {
  forgetShownWalletId();
  const store = createAppStore();
  const uninstall = installPageWalletResetHandler(store, { reload, reloadOnBoot, reloadInPlace });
  const channel = createPortMessageChannel();
  const showsWalletContent = () => pageShowsWalletContent(store.getState());
  const wallet = createWalletProxy(channel, {
    walletId: getShownWalletId,
    onOutOfDate: reopenOutOfDatePage,
    showsWalletContent
  });
  setupEventBusListeners(channel);
  watchPortReconnects(
    channel,
    createReconnectReconcile({
      holdsWallet: () => store.getState().global.isBooted,
      shownWalletId: getShownWalletId,
      showsWalletContent,
      wallet: { isBooted: () => wallet.isBooted(), getWalletId: () => wallet.getWalletId() },
      waitForStartup: async () => true
    })
  );
  render(
    <Provider store={store}>
      <WalletProvider wallet={wallet as never}>
        <AccountUpdater />
        <Main />
      </WalletProvider>
    </Provider>
  );
  close = () => {
    cleanup();
    uninstall();
    channel.removeAllListeners();
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // As in lockAfterFirstWallet.test.tsx: the answers land when they land.
  actEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  background = createBackground();
  window.history.replaceState(null, '', '/index.html#/welcome');
  openPage();
});

afterEach(() => {
  close();
  forgetShownWalletId();
  vi.useRealTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = actEnvironment;
});

async function choosePassword() {
  fireEvent.change(await screen.findByTestId('create-password-input'), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByTestId('create-password-continue-button'));
  fireEvent.change(await screen.findByTestId('create-password-confirm-input'), { target: { value: PASSWORD } });
  fireEvent.click(screen.getByTestId('create-password-continue-button'));
}

async function beginSetup(button = 'create-new-wallet-button') {
  fireEvent.click(await screen.findByTestId(button));
  await choosePassword();
}

// The page reopened at the password, saying why, with nothing of the phrase left.
async function toldToStartOver() {
  await waitFor(() => expect(reloadInPlace).toHaveBeenCalledTimes(1));
  close();
  background.port().close();
  openPage();
  const notice = await screen.findByTestId('setup-interrupted');
  expect(window.location.hash).toBe('#/account/create-password');
  expect(screen.getByTestId('create-password-input')).toBeTruthy();
  expect(screen.queryByTestId('mnemonic-phrase')).toBeNull();
  expect(reload).not.toHaveBeenCalled();
  expect(reloadOnBoot).not.toHaveBeenCalled();
  return notice.textContent;
}

async function shownPhrase(first: string) {
  await waitFor(() => expect(screen.getByTestId('mnemonic-word-0').textContent).toBe(first));
  // The page holds the id of its setup by now.
  await waitFor(() => expect(getShownWalletId()).toBe(WALLET_ID));
}

// The connection drops once the page's own reads have been answered.
async function dropConnection() {
  await act(() => vi.advanceTimersByTimeAsync(50));
  background.port().drop();
}

async function goToLastStep() {
  fireEvent.click(await screen.findByTestId('mnemonic-saved-checkbox-input'));
  fireEvent.click(screen.getByTestId('mnemonic-continue-button'));
  const phrase = PHRASES[background.state.phrases - 1].split(' ');
  for (const input of await screen.findAllByTestId(/^mnemonic-confirm-word-\d+$/)) {
    const index = Number(/\d+$/.exec(input.dataset.testid ?? '')?.[0]);
    fireEvent.change(input, { target: { value: phrase[index] } });
  }
  fireEvent.click(screen.getByTestId('mnemonic-confirm-continue-button'));
  return screen.findByTestId('address-type-continue-button');
}

describe('a first-run setup whose connection drops while its page stays open', () => {
  it('goes back to the password within the keepalive interval, says why, and can be started over', async () => {
    await beginSetup();
    await shownPhrase('first');

    await dropConnection();
    // Nobody touches the page: its own keepalive finds the connection gone.
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(await toldToStartOver()).toBe('setup_interruptedsetup_interrupted_phrase');
    await choosePassword();
    await shownPhrase('second');
    expect(screen.queryByTestId('setup-interrupted')).toBeNull();
  });

  it('does not leave a blank phrase when the drop loses the phrase being made', async () => {
    background.hold('generatePreMnemonic');
    await beginSetup();
    await waitFor(() => expect(background.calls).toContain('generatePreMnemonic'));

    await dropConnection();

    await toldToStartOver();
  });

  it('says so too when its next request comes before the dropped setup is discarded, and is refused', async () => {
    await beginSetup();
    await shownPhrase('first');
    const save = await goToLastStep();

    background.state.discarding = true;
    await dropConnection();
    fireEvent.click(save);

    await toldToStartOver();
    expect(background.calls).not.toContain('createKeyringWithMnemonics');
  });

  it('adds no wallet to the vault another page saved since', async () => {
    await beginSetup();
    await shownPhrase('first');
    const save = await goToLastStep();

    await dropConnection();
    Object.assign(background.state, { vault: true, password: true });
    fireEvent.click(save);

    await waitFor(() => expect(reloadOnBoot).toHaveBeenCalledTimes(1));
    expect(background.calls).not.toContain('createKeyringWithMnemonics');
  });

  it('opens the wallet, and does not say it was lost, when the drop hid that it was saved', async () => {
    background.hold('createKeyringWithMnemonics');
    await beginSetup();
    await shownPhrase('first');
    fireEvent.click(await goToLastStep());
    await waitFor(() => expect(background.calls).toContain('createKeyringWithMnemonics'));

    await dropConnection();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.queryByTestId('setup-interrupted')).toBeNull();
    background.release('createKeyringWithMnemonics');

    await waitFor(() => expect(reloadOnBoot).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('setup-interrupted')).toBeNull();
  });

  it('asks again while a background that started again cannot answer yet', async () => {
    await beginSetup();
    await shownPhrase('first');
    background.state.starting = true;
    await dropConnection();
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(screen.getByTestId('mnemonic-word-0').textContent).toBe('first');

    background.state.starting = false;
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await toldToStartOver();
  });

  it('returns to the form instead of waiting for ever when the background cannot say what became of it', async () => {
    await beginSetup('import-wallet-button');
    fireEvent.paste(await screen.findByTestId('mnemonic-import-word-0'), {
      clipboardData: { getData: () => PHRASES[0].replace('first', 'abandon') }
    });
    fireEvent.click(screen.getByTestId('mnemonic-import-continue-button'));
    const restore = await screen.findByTestId('address-type-continue-button');
    await act(() => vi.advanceTimersByTimeAsync(250));

    background.state.starting = true;
    fireEvent.click(restore);
    await screen.findByTestId('restore-scanning');
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    await screen.findByTestId('address-type-continue-button');
    expect(background.calls).not.toContain('restoreQbitKeyringWithFloors');
    // The setup is still watched: a later answer takes the page back.
    Object.assign(background.state, { starting: false, password: false });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    await toldToStartOver();
  });

  it('saves no wallet for a setup the user left while it was still being checked', async () => {
    await beginSetup();
    await shownPhrase('first');
    const save = await goToLastStep();
    background.state.starting = true;
    fireEvent.click(save);
    await act(async () => {
      window.location.hash = '#/welcome';
    });
    await screen.findByTestId('welcome-title');
    background.state.starting = false;
    await act(() => vi.advanceTimersByTimeAsync(3_000));

    expect(background.calls).not.toContain('createKeyringWithMnemonics');
    expect(window.location.hash).toBe('#/welcome');
  });

  it('says so when the setup page is opened again without its setup, as after a reload', async () => {
    await screen.findByTestId('welcome-title');
    await act(async () => {
      // As react-router keeps a route's state in the history entry, which outlives a reload.
      window.history.pushState(
        { usr: { isImport: false, fromUnlock: true }, key: 'reloaded', idx: 1 },
        '',
        '#/account/create-hd-wallet'
      );
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });

    await toldToStartOver();
  });

  it('says nothing of a phrase to a user who was restoring one', async () => {
    await beginSetup('import-wallet-button');
    await screen.findByTestId('mnemonic-import-word-0');

    await dropConnection();
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(await toldToStartOver()).toBe('setup_interrupted');
  });
});

describe('a first-run setup that takes more than ten minutes', () => {
  it('goes back to the password at the lock that ends them, says why, and can be started over', async () => {
    await beginSetup();
    await shownPhrase('first');

    await act(() => vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 5_000));
    expect(screen.getByTestId('mnemonic-word-0').textContent).toBe('first');
    expect(background.calls).not.toContain('lockWallet');
    await act(() => vi.advanceTimersByTimeAsync(5_000));

    expect(background.calls).toContain('lockWallet');
    await toldToStartOver();
    await choosePassword();
    await shownPhrase('second');
  });
});
