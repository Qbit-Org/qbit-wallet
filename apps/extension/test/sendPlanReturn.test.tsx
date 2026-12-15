/**
 * After an unlock, the page shows the open send plan again (#188): it steps
 * back to the plan's screen, or to the "Transaction Sent" screen of its
 * payment, that a lock interrupted, and an unlock that goes Home opens the
 * account's open plan over that Home. The page's real store, router
 * (MainRoute's HashRouter and routes), Layout, unlock screen, start screen,
 * "Transaction Sent" screen and send form, with the background behind the
 * wallet controller and the heavier screens (Home, the plan's own screen,
 * Receive, the approval screen) stood in for.
 */
import { type ReactNode, useEffect, useLayoutEffect } from 'react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Layout } from '@/ui/components/Layout';
import Main from '@/ui/pages/MainRoute';
import {
  forgetInterruptedSendForm,
  getInterruptedSendForm,
  getInterruptedSendPlanScreen
} from '@/ui/utils/sendFormReturn';
import { dropSendPlanOpening, SEND_PLAN_OPEN_READ_MS } from '@/ui/utils/sendPlanReturn';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BUS_METHODS, KeyringType, type QbitSendPlanView } from '@qbit/wallet-shared';
import {
  AccountUpdater,
  createAppStore,
  uiEventBus,
  useIsUnlocked,
  useNavigation,
  useResetFeeRateBar,
  useResetUiTxCreateScreen,
  WalletProvider
} from '@qbit/wallet-state';
import { AddressType, ChainType } from '@qbit/wallet-types';

// The extension APIs some screens reach for as they load; none of them takes
// part here: every property is another such stand-in, every call does nothing.
vi.hoisted(() => {
  const extensionApi = (): unknown =>
    new Proxy(() => undefined, {
      get: (_target, key) => (key === 'then' ? undefined : extensionApi()),
      apply: () => undefined
    });
  (globalThis as { chrome?: unknown }).chrome = extensionApi();
});

// The times each stood-in screen was shown.
const visits = vi.hoisted(() => ({ home: 0, plan: 0, receive: 0, approval: 0 }));
// Whether the plan's own screen is the real one (QbitSendPlanScreen, with
// useQbitSendPlanScreenLogic), which reads the plan as it mounts, or a
// stand-in that reads nothing.
const planScreen = vi.hoisted(() => ({ real: false }));

vi.mock('@/ui/pages/Main/WalletTabScreen', () => ({ default: () => <HomeStandIn /> }));
vi.mock('@/ui/pages/Wallet/QbitSendPlanScreen', async (importOriginal) => {
  const { default: RealPlanScreen } = await importOriginal<typeof import('@/ui/pages/Wallet/QbitSendPlanScreen')>();
  return {
    default: () =>
      planScreen.real ? (
        <CountedScreen visit="plan">
          <RealPlanScreen />
        </CountedScreen>
      ) : (
        <ScreenStandIn testId="plan-screen" visit="plan" />
      )
  };
});
vi.mock('@/ui/pages/Wallet/ReceiveScreen', () => ({
  default: () => <ScreenStandIn testId="receive-screen" visit="receive" />
}));
vi.mock('@/ui/pages/Approval/ApprovalScreen', () => ({
  default: () => <ScreenStandIn testId="approval-screen" visit="approval" />
}));

const PAYMENT_TXID = 'bb'.repeat(32);
const ORDINARY_TXID = 'cc'.repeat(32);

// Home as far as this test needs it: a lock on Home also asks for the unlock
// screen, as WalletTabScreen does; its buttons open the screens it leads to,
// the plan's as its card does.
function HomeStandIn() {
  const nav = useNavigation();
  const isUnlocked = useIsUnlocked();
  const resetUiTxCreateScreen = useResetUiTxCreateScreen();
  const resetFeeRateBar = useResetFeeRateBar();
  useCommitProbe('home');
  useEffect(() => {
    visits.home++;
  }, []);
  useEffect(() => {
    if (!isUnlocked) nav.navToLock({ autoUnlockByFace: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as WalletTabScreen does
  }, [isUnlocked]);
  return (
    <Layout>
      <div data-testid="home-screen" />
      <button data-testid="open-plan" onClick={() => nav.navigate('QbitSendPlanScreen')} />
      <button
        data-testid="open-plan-result"
        onClick={() => nav.navigate('TxSuccessScreen', { txid: PAYMENT_TXID, sendPlanId: 'plan-1' })}
      />
      <button data-testid="open-send-result" onClick={() => nav.navigate('TxSuccessScreen', { txid: ORDINARY_TXID })} />
      <button data-testid="open-receive" onClick={() => nav.navigate('ReceiveScreen')} />
      <button
        data-testid="send-button"
        onClick={() => {
          resetUiTxCreateScreen();
          resetFeeRateBar();
          nav.navigate('TxCreateScreen');
        }}
      />
    </Layout>
  );
}

function ScreenStandIn({ testId, visit }: { testId: string; visit: keyof typeof visits }) {
  useCommitProbe(visit);
  useEffect(() => {
    visits[visit]++;
  }, [visit]);
  return (
    <Layout>
      <div data-testid={testId} />
    </Layout>
  );
}

// A slow commit of a stood-in screen, as on a busy page, while `ms` is above
// 0: for each screen that mounts meanwhile, `seen` notes whether its mount
// effect had run at the first moment anything else could run after its
// commit, which is when the browser could show it.
const slowCommit = { ms: 0, seen: [] as string[] };

function useCommitProbe(visit: keyof typeof visits) {
  useLayoutEffect(() => {
    if (slowCommit.ms === 0) return;
    const before = visits[visit];
    // Past the 5 ms React's scheduler works before it yields to the browser.
    const until = performance.now() + slowCommit.ms;
    while (performance.now() < until) {
      // busy
    }
    queueMicrotask(() => {
      slowCommit.seen.push(`${visit}: mount effect ${visits[visit] > before ? 'run' : 'pending'}`);
    });
  }, [visit]);
}

// A real screen, counted as it is shown.
function CountedScreen({ visit, children }: { visit: keyof typeof visits; children: ReactNode }) {
  useEffect(() => {
    visits[visit]++;
  }, [visit]);
  return <>{children}</>;
}

const RECIPIENT = 'qb1zqqqsyqcyq5rqwzqfpg9scrgwpugpzysnzs23v9ccrydpk8qarc0sjq57mw';
const FEE_SUMMARY = {
  list: [
    { title: 'slow', desc: 'slow', feeRate: 1 },
    { title: 'avg', desc: 'avg', feeRate: 2 },
    { title: 'fast', desc: 'fast', feeRate: 3 }
  ]
};

function account(name: string, index: number) {
  return {
    type: KeyringType.HdKeyring,
    address: `qb1z${name}`,
    brandName: 'Qbit',
    alianName: name,
    displayBrandName: 'Qbit',
    index,
    balance: 0,
    pubkey: `pubkey-${name}`,
    key: `key-${name}`,
    flag: 0
  };
}
const FIRST_ACCOUNT = account('firstaccount', 0);
const SECOND_ACCOUNT = account('secondaccount', 1);

/** A plan of the first account on mainnet: one merge, then the payment, still signing. */
function signingPlan(): QbitSendPlanView {
  return {
    id: 'plan-1',
    chain: ChainType.QBIT_MAINNET,
    address: FIRST_ACCOUNT.address,
    recipient: RECIPIENT,
    target: 'amount',
    amount: 1_000_000,
    change: 5_000,
    feeRate: 1,
    totalFee: 588_827,
    steps: [
      { kind: 'merge', txid: 'aa'.repeat(32), inputCount: 106, fee: 398_827, status: 'planned' },
      { kind: 'payment', txid: PAYMENT_TXID, inputCount: 50, fee: 190_000, status: 'planned' }
    ],
    sent: false,
    phase: 'signing',
    actions: ['cancel'],
    signing: { step: 0, signed: 0, total: 106 },
    signaturesDone: 0,
    signaturesTotal: 156,
    paymentTxid: PAYMENT_TXID,
    createdAt: 1_000,
    updatedAt: 1_000,
    revision: 1
  };
}

/** That plan once its payment went out and confirmed. */
function completedPlan(): QbitSendPlanView {
  const plan = signingPlan();
  return {
    ...plan,
    steps: plan.steps.map((step) => ({ ...step, status: 'confirmed' as const })),
    sent: true,
    phase: 'completed',
    actions: [],
    signing: undefined,
    signaturesDone: 156,
    revision: 2
  };
}

// The background, as the page's wallet controller reaches it.
function createBackground() {
  const state = {
    unlocked: true,
    account: FIRST_ACCOUNT,
    chainType: ChainType.QBIT_MAINNET,
    // The open send plan; the background has one per account and network.
    plan: null as QbitSendPlanView | null,
    approval: undefined as undefined | { id: string; data: Record<string, unknown> }
  };
  const keyring = () => ({
    key: 'keyring-1',
    index: 0,
    type: KeyringType.HdKeyring,
    addressType: AddressType.P2TR,
    accounts: [FIRST_ACCOUNT, SECOND_ACCOUNT],
    alianName: 'Wallet 1',
    hdPath: ''
  });
  const wallet = {
    isReady: vi.fn(async () => true),
    isBooted: vi.fn(async () => true),
    hasVault: vi.fn(async () => true),
    isUnlocked: vi.fn(async () => state.unlocked),
    // Readable while locked: the page records it at its start (PageStartup).
    getWalletId: vi.fn(async () => 'wallet-1'),
    setOpenInSidePanel: vi.fn(async () => undefined),
    // While locked the background holds no wallets: it names no current
    // account, no accounts and no wallets (keyringService.setLocked empties
    // them), and the page's store gets its account from PageStartup's reads
    // after the unlock.
    getCurrentAccount: vi.fn(async () => (state.unlocked ? state.account : null)),
    getAccounts: vi.fn(async () => (state.unlocked ? [FIRST_ACCOUNT, SECOND_ACCOUNT] : [])),
    getKeyrings: vi.fn(async () => (state.unlocked ? [keyring()] : [])),
    getCurrentKeyring: vi.fn(async () => (state.unlocked ? keyring() : null)),
    getChainType: vi.fn(async () => state.chainType),
    getLocale: vi.fn(async () => 'en'),
    getSkippedVersion: vi.fn(async () => ''),
    getLatestVersionStatus: vi.fn(async () => ({ latestVersion: null, updateAvailable: false })),
    getAutoLockTimeId: vi.fn(async () => 3),
    getDeveloperMode: vi.fn(async () => false),
    getWalletConfig: vi.fn(async () => ({})),
    getAddressBalanceV2: vi.fn(async () => ({
      chainType: state.chainType,
      availableBalance: 0,
      unavailableBalance: 0,
      totalBalance: 0
    })),
    getBiometricUnlockStatus: vi.fn(async () => ({ enrolled: false })),
    // An unlock is broadcast to every page, this one too, before it returns.
    unlock: vi.fn(async () => {
      state.unlocked = true;
      uiEventBus.emit(BUS_METHODS.UNLOCKED);
    }),
    resolveUnlockApproval: vi.fn(async () => false),
    getApproval: vi.fn(async () => state.approval),
    rejectApproval: vi.fn(async () => false),
    getEnableRBF: vi.fn(async () => true),
    setEnableRBF: vi.fn(async () => undefined),
    getQbitUtxoSnapshot: vi.fn(async () => ({ address: state.account.address, chain: state.chainType, utxos: [] })),
    abandonQbitUtxoSnapshot: vi.fn(async () => undefined),
    getFeeSummary: vi.fn(async () => FEE_SUMMARY),
    getLowFeeSummary: vi.fn(async () => FEE_SUMMARY),
    // The selected account's plan on the selected network, if it has one.
    getQbitSendPlan: vi.fn(async () =>
      state.plan && state.plan.address === state.account.address && state.plan.chain === state.chainType
        ? state.plan
        : null
    ),
    dismissQbitSendPlan: vi.fn(async (planId: string) => {
      if (state.plan?.id === planId) state.plan = null;
    })
  };
  return { state, wallet };
}

let background: ReturnType<typeof createBackground>;
let store: ReturnType<typeof createAppStore>;
let hidden: boolean;

function renderWallet() {
  return render(
    <Provider store={store}>
      <WalletProvider wallet={background.wallet as never}>
        <AccountUpdater />
        <Main />
      </WalletProvider>
    </Provider>
  );
}

// The background locks: every page hears it.
async function lock() {
  await act(async () => {
    background.state.unlocked = false;
    uiEventBus.emit(BUS_METHODS.LOCKED);
  });
  await waitFor(() => expect(window.location.hash).toBe('#/account/unlock'));
  await screen.findByTestId('unlock-password-input');
}

async function unlockHere() {
  fireEvent.change(await screen.findByTestId('unlock-password-input'), { target: { value: 'password' } });
  await act(async () => {
    fireEvent.click(screen.getByTestId('unlock-button'));
  });
}

async function unlockInAnotherWindow() {
  await act(async () => {
    background.state.unlocked = true;
    uiEventBus.emit(BUS_METHODS.UNLOCKED);
  });
}

async function switchAccountInAnotherWindow() {
  await act(async () => {
    background.state.account = SECOND_ACCOUNT;
    uiEventBus.emit(BUS_METHODS.ACCOUNTS_CHANGED, SECOND_ACCOUNT);
  });
}

async function selectNetworkInAnotherWindow(chainType: ChainType) {
  await act(async () => {
    background.state.chainType = chainType;
    uiEventBus.emit(BUS_METHODS.CHAIN_CHANGED, { type: chainType });
  });
}

async function showPage() {
  await act(async () => {
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function back() {
  await act(async () => {
    window.history.back();
  });
}

async function forward() {
  await act(async () => {
    window.history.forward();
  });
}

const pause = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function expectHome() {
  await waitFor(() => expect(window.location.hash).toBe('#/main'));
  await screen.findByTestId('home-screen');
}

async function expectPlanScreen() {
  await waitFor(() => expect(window.location.hash).toBe('#/wallet/tx/plan'));
  await screen.findByTestId('plan-screen');
}

async function expectPlanResult(txid: string) {
  await waitFor(() => expect(window.location.hash).toBe('#/wallet/tx/success'));
  await waitFor(() => expect(screen.getByTestId('tx-success-txid').getAttribute('data-txid')).toBe(txid));
}

/** Holds the background's answer to the next plan read; returns its release with the answer. */
function holdPlanRead(): (answer: unknown) => Promise<void> {
  let answer!: (value: unknown) => void;
  background.wallet.getQbitSendPlan.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }) as never
  );
  return (value) =>
    act(async () => {
      answer(value);
    });
}

/**
 * Holds the background's answers to the page's reads of its current account
 * from now on, as the page's start-up reads make them after an unlock;
 * returns their release, which answers each with the account selected then.
 */
function holdAccountReads(): () => Promise<void> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = background.wallet.getCurrentAccount.getMockImplementation()!;
  background.wallet.getCurrentAccount.mockImplementation(async () => {
    await gate;
    return read();
  });
  return () =>
    act(async () => {
      release();
    });
}

type ActEnvironment = { IS_REACT_ACT_ENVIRONMENT?: boolean };
let actEnvironment: boolean | undefined;

function prepare() {
  // The background's answers land when they land, as they do in the page:
  // React is not told to expect every update inside act().
  actEnvironment = (globalThis as ActEnvironment).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as ActEnvironment).IS_REACT_ACT_ENVIRONMENT = false;
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  localStorage.clear();
  for (const key of Object.keys(visits) as (keyof typeof visits)[]) visits[key] = 0;
  background = createBackground();
}

// The page loads at `route` of `page`, in an entry of its own: no entry an
// earlier test left after it counts in the history's length.
function loadPageAt(route: string, page = '/popup.html') {
  window.history.pushState(null, '', `${page}#${route}`);
  store = createAppStore();
  renderWallet();
}

/** A page loaded on Home, unlocked. */
async function loadHome() {
  loadPageAt('/main');
  await screen.findByTestId('home-screen');
}

/**
 * A page loaded locked, which its start screen sends to the unlock screen. It
 * shows no account: the background names none while locked, and the page
 * loads it after the unlock.
 */
async function loadLocked(page = '/popup.html') {
  background.state.unlocked = false;
  loadPageAt('/', page);
  await waitFor(() => expect(window.location.hash).toBe('#/account/unlock'));
  await screen.findByTestId('unlock-password-input');
  expect(store.getState().accounts.current.address).toBe('');
}

function tearDown() {
  cleanup();
  planScreen.real = false;
  dropSendPlanOpening();
  (globalThis as ActEnvironment).IS_REACT_ACT_ENVIRONMENT = actEnvironment;
  delete (document as { hidden?: boolean }).hidden;
  forgetInterruptedSendForm();
}

describe('a lock on the plan’s own screen', () => {
  let entries: number;

  beforeEach(async () => {
    prepare();
    background.state.plan = signingPlan();
    await loadHome();
    fireEvent.click(screen.getByTestId('open-plan'));
    await expectPlanScreen();
    // Home, then the plan's screen.
    entries = window.history.length;
  });

  afterEach(tearDown);

  async function lockOnPlanScreen() {
    await lock();
    expect(getInterruptedSendPlanScreen()).toEqual({
      screen: 'progress',
      address: FIRST_ACCOUNT.address,
      chainType: ChainType.QBIT_MAINNET
    });
    expect(getInterruptedSendForm()).toBeUndefined();
    // Layout's redirect added the unlock screen's entry.
    expect(window.history.length).toBe(entries + 1);
  }

  it.each([
    ['this screen unlocks', unlockHere],
    ['another window unlocks', unlockInAnotherWindow]
  ])('steps back to the plan’s screen after %s, and Back gives Home', async (_label, unlockNow) => {
    await lockOnPlanScreen();
    const homeVisits = visits.home;

    await unlockNow();

    await expectPlanScreen();
    expect(visits.plan).toBe(2);
    expect(visits.home).toBe(homeVisits);
    expect(getInterruptedSendPlanScreen()).toBeUndefined();
    // The unlock entry is the one after the plan's now: no entry was added.
    expect(window.history.length).toBe(entries + 1);
    // Nor does anything else open: no read for an opening over Home.
    await pause(50);
    expect(window.location.hash).toBe('#/wallet/tx/plan');
    expect(background.wallet.getQbitSendPlan).not.toHaveBeenCalled();

    await back();
    await expectHome();
  });

  it('steps back to it once a hidden page is shown, after another window unlocked', async () => {
    await lockOnPlanScreen();
    hidden = true;

    await unlockInAnotherWindow();
    await pause(50);
    expect(window.location.hash).toBe('#/account/unlock');

    await showPage();

    await expectPlanScreen();
    expect(window.history.length).toBe(entries + 1);
  });

  it('goes Home after another window switched the account, and opens no plan of it', async () => {
    await lockOnPlanScreen();
    await switchAccountInAnotherWindow();

    await unlockHere();

    await expectHome();
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalled());
    await pause(50);
    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(1);
    expect(getInterruptedSendPlanScreen()).toBeUndefined();
  });

  it('gives Home the unlock entry Forward reaches after the return, reading no plan and opening nothing', async () => {
    await lockOnPlanScreen();
    await unlockHere();
    await expectPlanScreen();
    // [Home, plan*, (unlock)]: Back gives Home, Forward the plan's screen.
    await back();
    await expectHome();
    await forward();
    await expectPlanScreen();
    const planVisits = visits.plan;
    background.wallet.getQbitSendPlan.mockClear();

    // The unlock screen comes up on a wallet already unlocked, the plan still
    // open: no unlock happened there.
    await forward();

    await expectHome();
    await pause(50);
    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(planVisits);
    expect(background.wallet.getQbitSendPlan).not.toHaveBeenCalled();
    // [Home, plan, Home*]: Home took the unlock entry, and nothing was added.
    expect(window.history.length).toBe(entries + 1);
    await back();
    await expectPlanScreen();
  });

  it('is not remembered from a lock before the page has finished loading: the unlock steps nowhere back', async () => {
    // In a browser a redirect made that early takes the plan's entry instead
    // of adding one, so a step back would leave the plan's screen behind.
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
    try {
      await lock();
    } finally {
      readyState.mockRestore();
    }
    expect(getInterruptedSendPlanScreen()).toBeUndefined();
    const historyBack = vi.spyOn(window.history, 'back');

    try {
      await unlockHere();

      // Home, with the open plan's screen opened over it, as after any
      // unlock that goes Home: [Home, plan, Home, plan*].
      await expectPlanScreen();
      expect(historyBack).not.toHaveBeenCalled();
    } finally {
      historyBack.mockRestore();
    }
    expect(window.history.length).toBe(entries + 2);
    await back();
    await expectHome();
  });
});

// The real plan's screen (QbitSendPlanScreen and useQbitSendPlanScreenLogic):
// it reads the plan as it mounts, gives way to the "Transaction Sent" screen
// of a plan that completed, and to Home when there is none.
describe('a lock on the plan’s own screen, the plan having changed while the wallet was locked', () => {
  let entries: number;

  beforeEach(async () => {
    prepare();
    planScreen.real = true;
    background.state.plan = signingPlan();
    await loadHome();
    fireEvent.click(screen.getByTestId('open-plan'));
    await waitFor(() => expect(window.location.hash).toBe('#/wallet/tx/plan'));
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalled());
    expect(visits.plan).toBe(1);
    entries = window.history.length;
    await lock();
    expect(getInterruptedSendPlanScreen()?.screen).toBe('progress');
  });

  afterEach(tearDown);

  it('steps back to the plan’s screen, which gives way to the “Transaction Sent” screen of the completed plan; one Back removes the plan and gives Home', async () => {
    background.state.plan = completedPlan();

    await unlockHere();

    await expectPlanResult(PAYMENT_TXID);
    expect(visits.plan).toBe(2);
    // [Home, Transaction Sent*, (unlock)]: it took the plan screen's entry.
    expect(window.history.length).toBe(entries + 1);
    await pause(50);
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();

    await back();

    await expectHome();
    await waitFor(() => expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'));
    expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1);
  });

  it('steps back to the plan’s screen, which gives way to Home when the plan is gone, without an error', async () => {
    // Dismissed or cancelled in another window: the background has none.
    background.state.plan = null;
    const consoleError = vi.spyOn(console, 'error');

    try {
      await unlockHere();

      await expectHome();
      await pause(50);
      expect(window.location.hash).toBe('#/main');
      expect(screen.queryByTestId('qbit-send-plan-read-failed')).toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
    expect(visits.plan).toBe(2);
    // [Home, Home*, (unlock)]: Home took the plan screen's entry.
    expect(window.history.length).toBe(entries + 1);
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();
  });
});

describe('a lock on the “Transaction Sent” screen', () => {
  beforeEach(async () => {
    prepare();
    background.state.plan = completedPlan();
    await loadHome();
  });

  afterEach(tearDown);

  async function openPlanResult() {
    fireEvent.click(screen.getByTestId('open-plan-result'));
    await expectPlanResult(PAYMENT_TXID);
  }

  it.each([
    ['this screen unlocks', unlockHere],
    ['another window unlocks', unlockInAnotherWindow]
  ])(
    'keeps the completed plan through the lock and shows the same result after %s; Done then removes it',
    async (_label, unlockNow) => {
      await openPlanResult();
      const entries = window.history.length;
      await lock();
      expect(getInterruptedSendPlanScreen()).toEqual({
        screen: 'result',
        address: FIRST_ACCOUNT.address,
        chainType: ChainType.QBIT_MAINNET
      });
      await pause(50);
      // The lock is not the user leaving.
      expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();

      await unlockNow();

      await expectPlanResult(PAYMENT_TXID);
      expect(window.history.length).toBe(entries + 1);
      await pause(50);
      expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();
      expect(background.state.plan).not.toBeNull();

      fireEvent.click(screen.getByTestId('tx-success-done-button'));

      await expectHome();
      await waitFor(() => expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'));
      expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1);
    }
  );

  it('removes the plan when the user leaves by Back, as before', async () => {
    await openPlanResult();

    await back();

    await expectHome();
    await waitFor(() => expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'));
    expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1);
  });

  it('keeps the plan when Back from the unlock screen shows the screen locked again', async () => {
    await openPlanResult();
    await lock();

    // The screen comes back locked and sends the page to the unlock screen again.
    await back();
    await waitFor(() => expect(window.location.hash).toBe('#/account/unlock'));
    await screen.findByTestId('unlock-password-input');
    await pause(50);

    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();
    // Shown locked, it is not remembered; the plan still is, and opens over Home.
    expect(getInterruptedSendPlanScreen()).toBeUndefined();
    await unlockHere();
    await expectPlanResult(PAYMENT_TXID);
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();
  });

  it('goes Home from the screen of an ordinary send, as before', async () => {
    background.state.plan = null;
    fireEvent.click(screen.getByTestId('open-send-result'));
    await expectPlanResult(ORDINARY_TXID);
    await lock();
    expect(getInterruptedSendPlanScreen()).toBeUndefined();

    await unlockHere();

    await expectHome();
    await pause(50);
    expect(window.location.hash).toBe('#/main');
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();
  });
});

describe('an unlock that goes Home, with a send plan open', () => {
  beforeEach(() => {
    prepare();
    background.state.plan = signingPlan();
  });

  afterEach(tearDown);

  it.each([
    ['this screen unlocks', unlockHere],
    ['another window unlocks', unlockInAnotherWindow]
  ])(
    'opens the plan’s screen over Home in a page opened locked when %s; Back gives Home',
    async (_label, unlockNow) => {
      await loadLocked();
      const entries = window.history.length;

      await unlockNow();

      await expectPlanScreen();
      expect(visits.home).toBe(1);
      expect(visits.plan).toBe(1);
      // Home took the unlock screen's entry; the plan's screen is the one after it.
      expect(window.history.length).toBe(entries + 1);

      await back();
      await expectHome();
    }
  );

  it('opens the “Transaction Sent” screen of a completed plan, which stays open until the user leaves it', async () => {
    background.state.plan = completedPlan();
    await loadLocked();

    await unlockHere();

    await expectPlanResult(PAYMENT_TXID);
    // Opened as Home's card opens it, with the plan's stages (one merge), so
    // the screen shows them all done from its first paint.
    expect((window.history.state as { usr?: unknown }).usr).toEqual({
      txid: PAYMENT_TXID,
      sendPlanId: 'plan-1',
      sendPlanStages: { planId: 'plan-1', merges: 1, mergesConfirmed: true, signed: 2 }
    });
    expect(screen.getByTestId('qbit-send-plan-stages')).toBeTruthy();
    await pause(50);
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();

    await back();
    await expectHome();
    await waitFor(() => expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'));
  });

  it('opens it over the Home that took the unlock screen’s place after a lock on another screen', async () => {
    await loadHome();
    fireEvent.click(screen.getByTestId('open-receive'));
    await screen.findByTestId('receive-screen');
    const entries = window.history.length;
    await lock();

    await unlockHere();

    await expectPlanScreen();
    // [Home, Receive, Home, plan]
    expect(window.history.length).toBe(entries + 2);
    await back();
    await expectHome();
    await back();
    await screen.findByTestId('receive-screen');
  });

  it.each([
    ['the account has no plan', async () => undefined, null],
    [
      'the read fails',
      async () => {
        // Errors reach the page over the port as plain objects.
        background.wallet.getQbitSendPlan.mockRejectedValueOnce({ message: 'port closed', stack: '' });
      },
      signingPlan()
    ]
  ])('stays Home when %s', async (_label, arrange, plan) => {
    background.state.plan = plan;
    await loadLocked();
    await arrange();

    await unlockHere();

    await expectHome();
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    await pause(50);
    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it('stays Home when the read is slower than its bound, and its late answer opens nothing', async () => {
    await loadLocked();
    const answer = holdPlanRead();

    await unlockHere();
    await expectHome();
    await pause(SEND_PLAN_OPEN_READ_MS + 300);
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
    // Waits out the bound in real time.
  }, 10_000);

  it('opens nothing once the user has opened another screen from Home before the answer lands', async () => {
    await loadLocked();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();

    fireEvent.click(screen.getByTestId('open-receive'));
    await screen.findByTestId('receive-screen');
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/wallet/receive');
    expect(visits.plan).toBe(0);
  });

  it('opens nothing once the user has stepped back from Home before the answer lands', async () => {
    await loadHome();
    fireEvent.click(screen.getByTestId('open-receive'));
    await screen.findByTestId('receive-screen');
    await lock();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();

    await back();
    await screen.findByTestId('receive-screen');
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/wallet/receive');
    expect(visits.plan).toBe(0);
  });

  it('opens nothing once the user has stepped back from Home and forward to it again before the answer lands', async () => {
    await loadHome();
    fireEvent.click(screen.getByTestId('open-receive'));
    await screen.findByTestId('receive-screen');
    await lock();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();
    const entries = window.history.length;

    await back();
    await screen.findByTestId('receive-screen');
    await forward();
    // The very Home entry the unlock put there, with the page on it again.
    await expectHome();
    expect(window.history.length).toBe(entries);
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it.each([
    ['opens the plan of the network shown then', ChainType.QBIT_TESTNET4, true],
    ['opens no plan of the network left', ChainType.QBIT_MAINNET, false]
  ])('after another window switched the network while locked, %s', async (_label, planChain, opens) => {
    // The background has one plan, on `planChain`.
    background.state.plan = { ...signingPlan(), chain: planChain };
    await loadLocked();
    await selectNetworkInAnotherWindow(ChainType.QBIT_TESTNET4);
    await waitFor(() => expect(store.getState().settings.chainType).toBe(ChainType.QBIT_TESTNET4));

    await unlockHere();

    if (opens) {
      await expectPlanScreen();
      await back();
      await expectHome();
      return;
    }
    await expectHome();
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    await pause(50);
    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it('opens nothing for an answer that names the network the page has left by then', async () => {
    await loadLocked();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();

    await selectNetworkInAnotherWindow(ChainType.QBIT_TESTNET4);
    await waitFor(() => expect(store.getState().settings.chainType).toBe(ChainType.QBIT_TESTNET4));
    // The read started on mainnet, and answers with mainnet's plan.
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it('opens nothing when the answer lands after the wallet locked again', async () => {
    await loadLocked();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();

    await lock();
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/account/unlock');
    expect(visits.plan).toBe(0);
  });

  it('opens one screen once when the reads of two unlocks land out of order', async () => {
    await loadLocked();
    const entries = window.history.length;
    const answerFirst = holdPlanRead();
    await unlockHere();
    await expectHome();
    // A lock on Home: the unlock screen takes Home's entry.
    await lock();
    const answerSecond = holdPlanRead();
    await unlockHere();
    await expectHome();

    await answerSecond(signingPlan());
    await expectPlanScreen();
    await answerFirst(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/wallet/tx/plan');
    expect(visits.plan).toBe(1);
    expect(window.history.length).toBe(entries + 1);
    await back();
    await expectHome();
  });

  it('opens nothing for an answer that names another account than the page shows by then', async () => {
    await loadLocked();
    const answer = holdPlanRead();
    await unlockHere();
    await expectHome();

    await switchAccountInAnotherWindow();
    await waitFor(() => expect(store.getState().accounts.current.address).toBe(SECOND_ACCOUNT.address));
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it.each([
    ['this screen unlocks', unlockHere],
    ['another window unlocks', unlockInAnotherWindow]
  ])(
    'opens it in a page opened locked once the page has loaded its account, after the answer, when %s',
    async (_label, unlockNow) => {
      await loadLocked();
      const accountLoaded = holdAccountReads();

      await unlockNow();
      await expectHome();
      await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
      await pause(50);
      // The answer has landed; the page shows no account yet.
      expect(store.getState().accounts.current.address).toBe('');
      expect(window.location.hash).toBe('#/main');
      expect(visits.plan).toBe(0);

      await accountLoaded();

      await expectPlanScreen();
      expect(store.getState().accounts.current.address).toBe(FIRST_ACCOUNT.address);
      expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1);
      await back();
      await expectHome();
    }
  );

  it('stays Home when the page loads its account later than the bound, and opens nothing then', async () => {
    await loadLocked();
    const accountLoaded = holdAccountReads();

    await unlockHere();
    await expectHome();
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    // One bound for the read and the wait for the account after it.
    await pause(SEND_PLAN_OPEN_READ_MS + 300);
    await accountLoaded();
    await waitFor(() => expect(store.getState().accounts.current.address).toBe(FIRST_ACCOUNT.address));
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
    // Waits out the bound in real time.
  }, 10_000);

  it('opens nothing when the account the page loads is not the plan’s', async () => {
    await loadLocked();
    const accountLoaded = holdAccountReads();
    await unlockHere();
    await expectHome();
    // The answer names the first account's plan, then the page has none yet.
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    await pause(50);

    // Another window selects the second account before the page's read of
    // its account is answered: the page loads that one.
    background.state.account = SECOND_ACCOUNT;
    await accountLoaded();
    await waitFor(() => expect(store.getState().accounts.current.address).toBe(SECOND_ACCOUNT.address));
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it('opens nothing once the wallet locks again while the page waits for its account', async () => {
    await loadLocked();
    const accountLoaded = holdAccountReads();
    await unlockHere();
    await expectHome();
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    await pause(50);

    await lock();
    await accountLoaded();
    await pause(50);

    expect(window.location.hash).toBe('#/account/unlock');
    expect(visits.plan).toBe(0);
  });

  it('shows Home at once on a hidden page after another window unlocks, and opens the plan once the page is shown', async () => {
    await loadLocked();
    hidden = true;

    await unlockInAnotherWindow();
    await expectHome();
    await pause(50);
    expect(background.wallet.getQbitSendPlan).not.toHaveBeenCalled();
    expect(visits.plan).toBe(0);

    await showPage();

    await expectPlanScreen();
  });

  it('opens the plan after this screen’s own unlock on a page hidden meanwhile', async () => {
    await loadLocked();
    // Hidden after the password was sent, before the unlock lands.
    hidden = true;

    await unlockHere();

    await expectPlanScreen();
  });

  it('opens nothing on a page hidden while the read for another window’s unlock is out', async () => {
    await loadLocked();
    const answer = holdPlanRead();
    await unlockInAnotherWindow();
    await expectHome();

    hidden = true;
    await answer(signingPlan());
    await pause(50);

    expect(window.location.hash).toBe('#/main');
    expect(visits.plan).toBe(0);
  });

  it('returns to the send form a lock interrupted, and opens no plan', async () => {
    await loadHome();
    fireEvent.click(screen.getByTestId('send-button'));
    await screen.findByTestId('recipient-address-input');
    await lock();
    expect(getInterruptedSendForm()).toBeDefined();

    await unlockHere();

    await waitFor(() => expect(window.location.hash).toBe('#/wallet/tx/create'));
    await screen.findByTestId('recipient-address-input');
    await pause(SEND_PLAN_OPEN_READ_MS);
    expect(window.location.hash).toBe('#/wallet/tx/create');
    expect(visits.plan).toBe(0);
    // Waits out the bound in real time.
  }, 10_000);

  it('leaves an approval window to its approval', async () => {
    background.state.approval = { id: 'connect-request', data: { approvalComponent: 'Connect' } };
    await loadLocked('/notification.html');

    await unlockHere();

    await screen.findByTestId('approval-screen');
    await pause(SEND_PLAN_OPEN_READ_MS);
    expect(window.location.hash).toBe('#/approval');
    expect(visits.plan).toBe(0);
    expect(background.wallet.getQbitSendPlan).not.toHaveBeenCalled();
    // Waits out the bound in real time.
  }, 10_000);
});

// Rules 1 and 2 decide by the background's selection (decideUnlockReturn
// reads getCurrentAccount and getChainType after the unlock), not by the
// account the page's store shows: also right in a page opened locked, whose
// store had no account until its first unlock. The plan is made after that
// unlock, so that no plan opens over Home then, and its screen is opened from
// Home.
describe('a lock on a send plan’s screen in a page opened locked', () => {
  beforeEach(async () => {
    prepare();
    await loadLocked();
    await unlockHere();
    await expectHome();
    await waitFor(() => expect(store.getState().accounts.current.address).toBe(FIRST_ACCOUNT.address));
    await waitFor(() => expect(background.wallet.getQbitSendPlan).toHaveBeenCalledTimes(1));
    await pause(50);
    expect(window.location.hash).toBe('#/main');
  });

  afterEach(tearDown);

  it('steps back to the plan’s screen after the next lock', async () => {
    background.state.plan = signingPlan();
    fireEvent.click(screen.getByTestId('open-plan'));
    await expectPlanScreen();
    const entries = window.history.length;

    await lock();
    expect(getInterruptedSendPlanScreen()).toEqual({
      screen: 'progress',
      address: FIRST_ACCOUNT.address,
      chainType: ChainType.QBIT_MAINNET
    });
    await unlockInAnotherWindow();

    await expectPlanScreen();
    expect(visits.plan).toBe(2);
    expect(window.history.length).toBe(entries + 1);
    await back();
    await expectHome();
  });

  it('shows the same “Transaction Sent” screen after the next lock, keeping the plan until Done', async () => {
    background.state.plan = completedPlan();
    fireEvent.click(screen.getByTestId('open-plan-result'));
    await expectPlanResult(PAYMENT_TXID);
    const entries = window.history.length;

    await lock();
    expect(getInterruptedSendPlanScreen()).toEqual({
      screen: 'result',
      address: FIRST_ACCOUNT.address,
      chainType: ChainType.QBIT_MAINNET
    });
    await unlockHere();

    await expectPlanResult(PAYMENT_TXID);
    expect(window.history.length).toBe(entries + 1);
    await pause(50);
    expect(background.wallet.dismissQbitSendPlan).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('tx-success-done-button'));
    await expectHome();
    await waitFor(() => expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'));
    expect(background.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1);
  });
});

// Route changes are urgent updates (MainRoute's HashRouter, as with
// react-router 6): a screen a step back shows has run its mount effects by
// the time it can be shown, also after a commit slow enough that React's
// scheduler yields to the browser right after it. In a transition, the
// router's default since react-router 7, React would run them in a later
// task, after the screen could be shown; the unlock returns and the history
// helpers count on them having run.
describe('a screen a step back shows, after a slow commit (route updates stay urgent)', () => {
  beforeEach(async () => {
    prepare();
    background.state.plan = signingPlan();
    await loadHome();
    fireEvent.click(screen.getByTestId('open-plan'));
    await expectPlanScreen();
    slowCommit.seen = [];
  });

  afterEach(() => {
    slowCommit.ms = 0;
    tearDown();
  });

  // Neither in act(), which runs every effect before it returns: the step
  // back is the page's own, at the popstate of its traversal.
  it.each([
    [
      'this screen unlocks',
      () => {
        fireEvent.change(screen.getByTestId('unlock-password-input'), { target: { value: 'password' } });
        screen.getByTestId('unlock-button').click();
      }
    ],
    [
      'another window unlocks',
      () => {
        background.state.unlocked = true;
        uiEventBus.emit(BUS_METHODS.UNLOCKED);
      }
    ]
  ])('has run them on the plan’s screen the unlock steps back to, after %s', async (_label, unlockNow) => {
    await lock();
    slowCommit.ms = 20;

    unlockNow();

    await expectPlanScreen();
    expect(slowCommit.seen).toEqual(['plan: mount effect run']);
    expect(visits.plan).toBe(2);
  });

  it('has run them on Home, after Back from the plan’s screen', async () => {
    const homeVisits = visits.home;
    slowCommit.ms = 20;

    window.history.back();

    await expectHome();
    expect(slowCommit.seen).toEqual(['home: mount effect run']);
    expect(visits.home).toBe(homeVisits + 1);
  });
});

// History entries a page of 1.0.13 wrote, read by this build. Chrome keeps
// each entry's state with it and gives it back when it reopens the page, as
// after an update closed the page. 1.0.13's router (react-router 6.3.0, with
// history 5.3.0) kept { usr, key, idx } there: the screen's route state, an
// 8-character key and the entry's index. This build's router reads the same
// fields and rewrites none of them: like 6.3.0, it only adds an index to the
// entry it loads on when that entry has none.
describe('a send plan’s screen in a history entry a page of 1.0.13 wrote', () => {
  const HOME_ENTRY = { usr: null, key: 'h0me1013', idx: 0 };

  beforeEach(prepare);

  afterEach(tearDown);

  // The page opens at the last of `entries`, the others behind it.
  function reopenPage(entries: readonly { readonly route: string; readonly state: unknown }[]) {
    for (const { route, state } of entries) window.history.pushState(state, '', `/popup.html#${route}`);
    store = createAppStore();
    renderWallet();
  }

  it('shows the “Transaction Sent” screen of the plan its route state names, and an unlock after a lock returns to it', async () => {
    background.state.plan = completedPlan();
    const sentEntry = { usr: { txid: PAYMENT_TXID, sendPlanId: 'plan-1' }, key: 's3nt1013', idx: 1 };
    reopenPage([
      { route: '/main', state: HOME_ENTRY },
      { route: '/wallet/tx/success', state: sentEntry }
    ]);
    await expectPlanResult(PAYMENT_TXID);
    expect(window.history.state).toEqual(sentEntry);

    await lock();
    expect(getInterruptedSendPlanScreen()).toEqual({
      screen: 'result',
      address: FIRST_ACCOUNT.address,
      chainType: ChainType.QBIT_MAINNET
    });
    await unlockHere();

    await expectPlanResult(PAYMENT_TXID);
    expect(window.history.state).toEqual(sentEntry);
    await back();
    await expectHome();
    expect(window.history.state).toEqual(HOME_ENTRY);
  });

  it('steps back to the plan’s own screen in such an entry after a lock there', async () => {
    background.state.plan = signingPlan();
    const planEntry = { usr: null, key: 'p1an1013', idx: 1 };
    reopenPage([
      { route: '/main', state: HOME_ENTRY },
      { route: '/wallet/tx/plan', state: planEntry }
    ]);
    await expectPlanScreen();

    await lock();
    expect(getInterruptedSendPlanScreen()).toEqual({
      screen: 'progress',
      address: FIRST_ACCOUNT.address,
      chainType: ChainType.QBIT_MAINNET
    });
    await unlockInAnotherWindow();

    await expectPlanScreen();
    expect(visits.plan).toBe(2);
    expect(window.history.state).toEqual(planEntry);
    await back();
    await expectHome();
    expect(window.history.state).toEqual(HOME_ENTRY);
  });
});
