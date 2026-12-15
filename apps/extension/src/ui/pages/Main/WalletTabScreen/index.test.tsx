import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getCurrentTab } from '@/ui/web/tabs';
import { KeyringType } from '@qbit/keyring-service/types';
import { BUS_METHODS } from '@qbit/wallet-shared';
import {
  uiEventBus,
  useChain,
  useCurrentAccount,
  useCurrentKeyring,
  useIsUnlocked,
  useNavigation,
  useSkipVersionCallback,
  useTools,
  useVersionInfo,
  useWallet
} from '@qbit/wallet-state';

import WalletTabScreen from './index';

vi.mock('@/ui/components', async () => {
  const React = await import('react');
  const Container = ({
    children,
    style,
    'data-testid': dataTestId
  }: {
    children?: ReactNode;
    style?: CSSProperties;
    'data-testid'?: string;
  }) => React.createElement('div', { style, 'data-testid': dataTestId }, children);
  const Header = ({ LeftComponent, RightComponent }: { LeftComponent?: ReactNode; RightComponent?: ReactNode }) =>
    React.createElement('header', null, LeftComponent, RightComponent);
  const Text = ({ text }: { text?: string }) => React.createElement('span', null, text);
  const Icon = ({ icon }: { icon?: string }) => React.createElement('span', { 'data-icon': icon });
  const Tooltip = ({ children }: { children?: ReactNode }) => React.createElement(React.Fragment, null, children);
  return {
    Card: Container,
    Column: Container,
    Content: Container,
    Footer: Container,
    Header,
    Icon,
    Layout: Container,
    Row: Container,
    Text,
    Tooltip
  };
});

// What the account card showed at each commit: its wallet name, its wallet tile's color and its tags.
const cardCommits = vi.hoisted(() => [] as string[]);

// The real account card renders; only the sheet it opens is left out.
vi.mock('@/ui/components/AccountSwitcher', () => ({ AccountSwitcherSheet: () => null }));
vi.mock('@/ui/components/AccountSelect', async (importOriginal) => {
  const React = await import('react');
  const { default: AccountSelect } = await importOriginal<typeof import('@/ui/components/AccountSelect')>();
  function RecordedAccountSelect(props: ComponentProps<typeof AccountSelect>) {
    React.useLayoutEffect(() => {
      const name = document.querySelector('[data-testid="account-select-wallet-name"]')?.textContent;
      const color = document.querySelector('[data-testid="account-select-wallet-tile"]')?.getAttribute('data-color');
      const tags = Array.from(document.querySelectorAll('[data-testid^="account-select-tag-"]'), (tag) =>
        tag.getAttribute('data-testid')?.replace('account-select-tag-', '')
      );
      cardCommits.push(`${name} (${color}): ${tags.join(',')}`);
    });
    return React.createElement(AccountSelect, props);
  }
  return { default: RecordedAccountSelect };
});
vi.mock('@/ui/components/FeeRateIcon', () => ({ FeeRateIcon: () => null }));
vi.mock('@/ui/components/LoadingPage', () => ({ default: () => null }));
vi.mock('@/ui/components/NavTabBar', () => ({ NavTabBar: () => null }));
vi.mock('@/ui/components/SwitchNetworkBar', () => ({ SwitchNetworkBar: () => null }));
vi.mock('@/ui/components/ThemeToggle', () => ({ ThemeToggle: () => null }));
vi.mock('@/ui/components/VersionNotice', async () => {
  const React = await import('react');
  return {
    VersionNotice: ({ notice, onClose }: { notice: { title: string }; onClose(): void }) =>
      React.createElement(
        'div',
        { 'data-testid': 'version-notice' },
        React.createElement('span', { 'data-testid': 'version-notice-title' }, notice.title),
        React.createElement('button', { onClick: onClose, 'data-testid': 'version-notice-close' }, 'Got it')
      )
  };
});
vi.mock('@/ui/web/tabs', () => ({ getCurrentTab: vi.fn(async () => undefined) }));
const navigateMock = vi.hoisted(() => vi.fn());
vi.mock('../../MainRoute', () => ({ useNavigate: () => navigateMock }));
vi.mock('../../Settings/SwitchChainModal', () => ({ SwitchChainModal: () => null }));
vi.mock('@/ui/web', () => ({ getUiType: () => ({ isSidePanel: false }) }));
vi.mock('./components/BalanceCard', async () => {
  const React = await import('react');
  return { BalanceCard: () => React.createElement('div', { 'data-testid': 'balance-card' }) };
});
vi.mock('./components/RecentActivity', () => ({ RecentActivity: () => null }));
vi.mock('./components/HomeTips', async () => {
  const React = await import('react');
  return { HomeTips: () => React.createElement('div', { 'data-testid': 'home-tips' }) };
});
vi.mock('./components/QbitSendPlanResumeCard', async () => {
  const React = await import('react');
  return { QbitSendPlanResumeCard: () => React.createElement('div', { 'data-testid': 'send-plan-resume-card' }) };
});
vi.mock('./components/WalletActions', async () => {
  const React = await import('react');
  return {
    WalletActions: ({ hideReceive }: { hideReceive?: boolean }) =>
      React.createElement('div', {
        'data-testid': 'wallet-actions',
        'data-hide-receive': hideReceive ? 'true' : 'false'
      })
  };
});
vi.mock('./components/QbitRecoveryWarning', async () => {
  const React = await import('react');
  return {
    QbitRecoveryWarning: ({
      state,
      onMoveFunds
    }: {
      state: { status: string; knownOnChainSignatures: number };
      onMoveFunds(): void;
    }) => {
      // Internal UI state standing in for the real card's: the parent must
      // reset it per keyring through a remount.
      const [expanded, setExpanded] = React.useState(false);
      return React.createElement(
        'div',
        null,
        React.createElement('span', { 'data-testid': 'known-signatures' }, state.knownOnChainSignatures),
        React.createElement('span', { 'data-testid': 'recovery-status' }, state.status),
        React.createElement('span', { 'data-testid': 'banner-expanded' }, expanded ? 'expanded' : 'collapsed'),
        React.createElement(
          'button',
          { onClick: () => setExpanded((value: boolean) => !value), 'data-testid': 'toggle-banner' },
          'toggle'
        ),
        React.createElement('button', { onClick: onMoveFunds, 'data-testid': 'move-funds' }, 'move funds')
      );
    }
  };
});

vi.mock('@qbit/wallet-state', () => {
  const listeners: Record<string, Array<(params?: unknown) => void>> = {};
  return {
    uiEventBus: {
      addEventListener: (type: string, fn: (params?: unknown) => void) => {
        (listeners[type] ||= []).push(fn);
      },
      removeEventListener: (type: string, fn: (params?: unknown) => void) => {
        listeners[type] = (listeners[type] || []).filter((item) => item !== fn);
      },
      emit: (type: string, params?: unknown) => {
        (listeners[type] || []).forEach((fn) => fn(params));
      }
    },
    useChain: vi.fn(),
    useCurrentAccount: vi.fn(),
    useCurrentKeyring: vi.fn(),
    useI18n: vi.fn(() => ({
      t: (key: string, substitutions?: string[]) => (substitutions ? `${key}(${substitutions.join('|')})` : key)
    })),
    useIsUnlocked: vi.fn(),
    useNavigation: vi.fn(),
    useSkipVersionCallback: vi.fn(),
    useTools: vi.fn(),
    useVersionInfo: vi.fn(),
    useWallet: vi.fn()
  };
});

const seedOnlyRecovery = {
  status: 'seed-only-restored',
  acknowledgement: 'required',
  counterConfidence: 'chain-floor-only',
  knownOnChainSignatures: 4
} as any;

function recoveredKeyring(recovery = seedOnlyRecovery, overrides: Record<string, unknown> = {}) {
  return {
    key: 'keyring-2',
    index: 2,
    type: KeyringType.QbitHdKeyring,
    alianName: 'Recovered wallet',
    color: 'orange',
    accounts: [{ address: 'qbrt1qrecovered', pubkey: 'anchor-pubkey-2' }],
    qbitRecovery: recovery,
    ...overrides
  } as any;
}

describe('WalletTabScreen recovery cards', () => {
  let walletMock: {
    getCurrentConnectedSite: ReturnType<typeof vi.fn>;
    getQbitRecoveryState: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));
    walletMock = {
      getCurrentConnectedSite: vi.fn(),
      getQbitRecoveryState: vi.fn(async () => seedOnlyRecovery)
    };
    vi.mocked(useChain).mockReturnValue({} as any);
    vi.mocked(useCurrentAccount).mockReturnValue({ address: 'qbrt1qrecovered' } as any);
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring());
    vi.mocked(useIsUnlocked).mockReturnValue(true);
    vi.mocked(useNavigation).mockReturnValue({ navToLock: vi.fn() } as any);
    vi.mocked(useSkipVersionCallback).mockReturnValue(vi.fn());
    vi.mocked(useTools).mockReturnValue({ toastError: vi.fn() } as any);
    vi.mocked(useVersionInfo).mockReturnValue({
      currentVesion: '1.0.0',
      skipped: true,
      newVersion: '1.0.0'
    } as any);
    vi.mocked(useWallet).mockReturnValue(walletMock as any);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('puts the send plan card after the recovery card and before the balance and actions (#188)', async () => {
    const migrating = { ...seedOnlyRecovery, status: 'migrating', acknowledgement: 'accepted' };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrating));
    walletMock.getQbitRecoveryState.mockResolvedValue(migrating);
    render(<WalletTabScreen />);
    await screen.findByTestId('recovery-status');

    const order = ['recovery-status', 'send-plan-resume-card', 'balance-card', 'wallet-actions'].map((testId) =>
      screen.getByTestId(testId)
    );
    order.slice(1).forEach((element, index) => {
      expect(order[index]?.compareDocumentPosition(element) ?? 0).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });

  it.each([
    ['an acknowledgement still required', { acknowledgement: 'required' }],
    ['an accepted acknowledgement', { acknowledgement: 'accepted' }],
    ['an accepted and dismissed warning', { acknowledgement: 'accepted', warningDismissed: true }]
  ])('shows no recovery card for a seed-only restored wallet with %s', async (_name, recorded) => {
    const restored = { ...seedOnlyRecovery, ...recorded };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(restored));
    walletMock.getQbitRecoveryState.mockResolvedValue(restored);
    render(<WalletTabScreen />);

    await waitFor(() => expect(walletMock.getQbitRecoveryState).toHaveBeenCalledWith(2, 'anchor-pubkey-2'));
    await screen.findByTestId('wallet-actions');
    expect(screen.queryByTestId('recovery-status')).toBeNull();
    expect(screen.getByTestId('wallet-actions').getAttribute('data-hide-receive')).toBe('false');
    // Nor a tag beside its name.
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(0);
  });

  it('opens the migration screen from a recovery card with the anchor identity', async () => {
    const migrating = { ...seedOnlyRecovery, status: 'migrating', acknowledgement: 'accepted' };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrating));
    walletMock.getQbitRecoveryState.mockResolvedValue(migrating);
    render(<WalletTabScreen />);

    fireEvent.click(await screen.findByTestId('move-funds'));
    expect(navigateMock).toHaveBeenCalledWith('QbitRecoveryMigrationScreen', {
      sourceKeyringIndex: 2,
      sourceAnchorPubkey: 'anchor-pubkey-2'
    });
  });

  it('keeps wallet actions after archival but hides the receive option', async () => {
    const migrating = { ...seedOnlyRecovery, status: 'migrating' };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrating));
    walletMock.getQbitRecoveryState.mockResolvedValue(migrating);
    const { rerender } = render(<WalletTabScreen />);

    expect((await screen.findByTestId('wallet-actions')).getAttribute('data-hide-receive')).toBe('false');
    await waitFor(() => expect(screen.getByTestId('recovery-status').textContent).toBe('migrating'));

    const migrated = { ...seedOnlyRecovery, status: 'migrated' };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrated));
    walletMock.getQbitRecoveryState.mockResolvedValue(migrated);
    rerender(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('wallet-actions').getAttribute('data-hide-receive')).toBe('true'));
  });

  it('collapses the card again when switching to another migrating wallet', async () => {
    const migrating = { ...seedOnlyRecovery, status: 'migrating', acknowledgement: 'accepted' };
    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrating));
    walletMock.getQbitRecoveryState.mockResolvedValue(migrating);
    const { rerender } = render(<WalletTabScreen />);

    fireEvent.click(await screen.findByTestId('toggle-banner'));
    expect(screen.getByTestId('banner-expanded').textContent).toBe('expanded');

    vi.mocked(useCurrentKeyring).mockReturnValue(recoveredKeyring(migrating, { key: 'keyring-3', index: 3 }));
    rerender(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('banner-expanded').textContent).toBe('collapsed'));
  });

  it('shows migration progress when returning home while a migration is running', async () => {
    walletMock.getQbitRecoveryState.mockResolvedValue({
      ...seedOnlyRecovery,
      status: 'migrating',
      acknowledgement: 'accepted'
    });
    render(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('recovery-status').textContent).toBe('migrating'));
    expect(await screen.findByTestId('wallet-actions')).toBeTruthy();
  });

  it('refreshes recovery state when the background broadcasts an account change', async () => {
    render(<WalletTabScreen />);
    await waitFor(() => expect(walletMock.getQbitRecoveryState).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('recovery-status')).toBeNull();

    walletMock.getQbitRecoveryState.mockResolvedValue({ ...seedOnlyRecovery, status: 'migrating' });
    await act(async () => {
      (uiEventBus as unknown as { emit(type: string): void }).emit(BUS_METHODS.ACCOUNTS_CHANGED);
    });

    await waitFor(() => expect(screen.getByTestId('recovery-status').textContent).toBe('migrating'));
    // The refresh resolves the wallet by its anchor identity: keyring removal
    // compacts indexes, and the captured index alone could load another
    // wallet's lifecycle after a compaction.
    expect(walletMock.getQbitRecoveryState).toHaveBeenLastCalledWith(2, 'anchor-pubkey-2');
  });

  it('ignores a late recovery response after switching keyrings', async () => {
    let resolveFirst: (state: unknown) => void = () => undefined;
    const firstRequest = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    walletMock.getQbitRecoveryState.mockImplementation((index: number) =>
      index === 2
        ? firstRequest
        : Promise.resolve({ ...seedOnlyRecovery, status: 'migrating', knownOnChainSignatures: 9 })
    );

    const { rerender } = render(<WalletTabScreen />);

    vi.mocked(useCurrentKeyring).mockReturnValue(
      recoveredKeyring(
        { ...seedOnlyRecovery, status: 'migrating', knownOnChainSignatures: 7 },
        { key: 'keyring-3', index: 3 }
      )
    );
    rerender(<WalletTabScreen />);
    await waitFor(() => expect(screen.getByTestId('known-signatures').textContent).toBe('9'));

    await act(async () => {
      resolveFirst({ ...seedOnlyRecovery, status: 'migrated', knownOnChainSignatures: 4 });
    });

    expect(screen.getByTestId('known-signatures').textContent).toBe('9');
    expect(screen.getByTestId('recovery-status').textContent).toBe('migrating');
  });

  it('tags the account card from the fetched recovery state, not the stale snapshot', async () => {
    walletMock.getQbitRecoveryState.mockResolvedValue({ ...seedOnlyRecovery, status: 'migrated' });
    render(<WalletTabScreen />);

    // The snapshot says restored, which carries no tag; the fetched state says archived.
    await waitFor(() => expect(screen.getByTestId('account-select-tag-archived')).toBeTruthy());
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(1);
    expect(screen.getByTestId('account-select-wallet-name').textContent).toBe('Recovered wallet');
    expect(screen.getByTestId('account-select-wallet-tile').getAttribute('data-color')).toBe('orange');
  });

  it('never shows the recovery tag of the wallet switched from on the card of the wallet switched to', async () => {
    const clean = { ...seedOnlyRecovery, status: 'clean' };
    const archived = { ...seedOnlyRecovery, status: 'migrated' };
    walletMock.getQbitRecoveryState.mockImplementation(async (index: number) => (index === 2 ? archived : clean));
    const { rerender } = render(<WalletTabScreen />);
    await waitFor(() => expect(screen.getByTestId('account-select-tag-archived')).toBeTruthy());
    cardCommits.length = 0;

    // Switch to another Qbit HD wallet, which is clean and teal, where the archived one is orange.
    vi.mocked(useCurrentKeyring).mockReturnValue(
      recoveredKeyring(clean, {
        key: 'keyring-3',
        index: 3,
        alianName: 'Clean wallet',
        color: 'teal',
        accounts: [{ address: 'qbrt1qclean', pubkey: 'anchor-pubkey-3' }]
      })
    );
    rerender(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('account-select-wallet-name').textContent).toBe('Clean wallet'));
    await waitFor(() => expect(walletMock.getQbitRecoveryState).toHaveBeenLastCalledWith(3, 'anchor-pubkey-3'));
    // Every commit that shows the clean wallet, by its name or by its tile, shows both and no tag.
    const cleanWalletCommits = cardCommits.filter(
      (commit) => commit.startsWith('Clean wallet ') || commit.includes(' (teal):')
    );
    expect(cleanWalletCommits.length).toBeGreaterThan(0);
    expect(new Set(cleanWalletCommits)).toEqual(new Set(['Clean wallet (teal): ']));
    // The recovery cards below the card follow the fetched state as before.
    expect(screen.queryByTestId('recovery-status')).toBeNull();
  });

  it('hides the receive action when the authoritative state reports archival', async () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(
      recoveredKeyring({ ...seedOnlyRecovery, status: 'migrating', acknowledgement: 'accepted' })
    );
    walletMock.getQbitRecoveryState.mockResolvedValue({
      ...seedOnlyRecovery,
      status: 'migrated',
      acknowledgement: 'accepted'
    });
    render(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('wallet-actions').getAttribute('data-hide-receive')).toBe('true'));
    expect(screen.getByTestId('recovery-status').textContent).toBe('migrated');
  });
});

describe('WalletTabScreen header and account card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));
    vi.mocked(useChain).mockReturnValue({} as never);
    vi.mocked(useCurrentAccount).mockReturnValue({
      key: 'keyring_4#1',
      address: 'qbrt1qsecondaccountaddressvalue',
      alianName: 'Account 2'
    } as never);
    vi.mocked(useCurrentKeyring).mockReturnValue({
      key: 'keyring_4',
      index: 4,
      type: KeyringType.HdKeyring,
      alianName: 'Wallet 3',
      color: 'violet',
      accounts: [{ address: 'qbrt1qsecondaccountaddressvalue', pubkey: 'pubkey-4' }]
    } as never);
    vi.mocked(useIsUnlocked).mockReturnValue(true);
    vi.mocked(useNavigation).mockReturnValue({ navToLock: vi.fn() } as never);
    vi.mocked(useSkipVersionCallback).mockReturnValue(vi.fn());
    vi.mocked(useTools).mockReturnValue({ toastError: vi.fn(), copyToClipboard: vi.fn() } as never);
    vi.mocked(useVersionInfo).mockReturnValue({ currentVesion: '1.0.0', skipped: true, newVersion: '1.0.0' } as never);
    vi.mocked(useWallet).mockReturnValue({ getCurrentConnectedSite: vi.fn() } as never);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('keeps wallet actions in a keyboard-accessible menu without a wallet chip in the header', () => {
    render(<WalletTabScreen />);

    expect(screen.queryByTestId('wallet-management-entry')).toBeNull();
    expect(screen.queryByText('switch_wallet')).toBeNull();
    expect(screen.queryByTestId('lock-wallet-button')).toBeNull();
    const menu = screen.getByTestId('wallet-menu-button');
    fireEvent.click(menu);
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.dataset.testid)).toEqual(['wallet-menu-settings', 'lock-wallet-button']);
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it('keeps the menu open and focused when Chrome resizes the popup after a click', () => {
    render(<WalletTabScreen />);
    const trigger = screen.getByTestId('wallet-menu-button');
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu');
    const lock = screen.getByTestId('lock-wallet-button');
    fireEvent.keyDown(screen.getByTestId('wallet-menu-settings'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(lock);

    const layer = menu.parentElement;
    if (!layer) throw new Error('Missing menu layer');
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(304, 9, 32, 32));
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 357, 600));
    fireEvent(window, new Event('resize'));

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(menu.style.right).toBe('21px');
    expect(document.activeElement).toBe(lock);
    fireEvent.keyDown(lock, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
  });

  it('names the wallet and the account on the account card, with the wallet tile', () => {
    render(<WalletTabScreen />);

    expect(screen.getByTestId('account-select-wallet-name').textContent).toBe('Wallet 3');
    expect(screen.getByTestId('account-select-account-name').textContent).toBe('Account 2');
    expect(screen.getByTestId('account-select-wallet-tile').getAttribute('data-color')).toBe('violet');
    expect(screen.getByRole('button', { name: 'account_switcher_open_label(Account 2|Wallet 3)' })).toBe(
      screen.getByTestId('account-select')
    );
  });
});

describe('WalletTabScreen lock wallet button', () => {
  let lockWallet: ReturnType<typeof vi.fn>;
  let navToLock: ReturnType<typeof vi.fn>;
  let toastError: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));
    lockWallet = vi.fn(async () => undefined);
    navToLock = vi.fn();
    toastError = vi.fn();
    vi.mocked(useChain).mockReturnValue({} as any);
    vi.mocked(useCurrentAccount).mockReturnValue({ address: 'qbrt1qplain' } as any);
    vi.mocked(useCurrentKeyring).mockReturnValue({
      key: 'keyring-1',
      index: 1,
      type: KeyringType.HdKeyring,
      alianName: 'Main wallet',
      accounts: [{ address: 'qbrt1qplain', pubkey: 'pubkey-1' }]
    } as any);
    vi.mocked(useIsUnlocked).mockReturnValue(true);
    vi.mocked(useNavigation).mockReturnValue({ navToLock } as any);
    vi.mocked(useSkipVersionCallback).mockReturnValue(vi.fn());
    vi.mocked(useTools).mockReturnValue({ toastError } as any);
    vi.mocked(useVersionInfo).mockReturnValue({
      currentVesion: '1.0.0',
      skipped: true,
      newVersion: '1.0.0'
    } as any);
    vi.mocked(useWallet).mockReturnValue({
      getCurrentConnectedSite: vi.fn(),
      lockWallet
    } as any);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('locks the wallet and navigates to the lock screen on click', async () => {
    render(<WalletTabScreen />);

    fireEvent.click(screen.getByTestId('wallet-menu-button'));
    const button = screen.getByTestId('lock-wallet-button');
    expect(button.querySelector('svg')).toBeTruthy();

    fireEvent.click(button);

    expect(lockWallet).toHaveBeenCalledTimes(1);
    // Navigation waits for the lock call to settle so the lock state
    // propagates before the unlock screen mounts.
    expect(navToLock).not.toHaveBeenCalled();
    await waitFor(() => expect(navToLock).toHaveBeenCalledWith({ autoUnlockByFace: false }));
  });

  it('stays on main and surfaces a toast when lockWallet rejects', async () => {
    lockWallet.mockRejectedValue(new Error('lock failed'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      render(<WalletTabScreen />);

      fireEvent.click(screen.getByTestId('wallet-menu-button'));
      fireEvent.click(screen.getByTestId('lock-wallet-button'));

      expect(lockWallet).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(toastError).toHaveBeenCalledWith('failed_to_lock_wallet'));
      // Navigating while the wallet is still unlocked would bounce the unlock
      // screen straight back to main, so a failed lock must stay put.
      expect(navToLock).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledWith('LockWalletButton error:', expect.any(Error));
    } finally {
      consoleError.mockRestore();
    }
  });
});

describe('WalletTabScreen version notice', () => {
  let getVersionDetail: ReturnType<typeof vi.fn>;

  const noticeDetail = {
    version: '1.0.1',
    title: 'New in 1.0.1',
    changelogs: [],
    notice: 'Unlock with Touch ID\nFaster balance refresh'
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getVersionDetail = vi.fn(async () => noticeDetail);
    vi.mocked(useChain).mockReturnValue({} as any);
    vi.mocked(useCurrentAccount).mockReturnValue({ address: 'qbrt1qplain' } as any);
    vi.mocked(useCurrentKeyring).mockReturnValue({
      key: 'keyring-1',
      index: 1,
      type: KeyringType.HdKeyring,
      alianName: 'Main wallet',
      accounts: [{ address: 'qbrt1qplain', pubkey: 'pubkey-1' }]
    } as any);
    vi.mocked(useIsUnlocked).mockReturnValue(true);
    vi.mocked(useNavigation).mockReturnValue({ navToLock: vi.fn() } as any);
    vi.mocked(useSkipVersionCallback).mockReturnValue(vi.fn());
    vi.mocked(useTools).mockReturnValue({ toastError: vi.fn() } as any);
    vi.mocked(useVersionInfo).mockReturnValue({
      currentVesion: '1.0.1',
      skipped: true,
      newVersion: '1.0.1'
    } as any);
    vi.mocked(useWallet).mockReturnValue({
      getCurrentConnectedSite: vi.fn(),
      getVersionDetail
    } as any);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows the bundled notice after an update and caches only on dismissal', async () => {
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));

    render(<WalletTabScreen />);

    await waitFor(() => expect(screen.getByTestId('version-notice')).toBeTruthy());
    expect(getVersionDetail).toHaveBeenCalledWith('1.0.1');
    expect(screen.getByTestId('version-notice-title').textContent).toBe('New in 1.0.1');
    // Nothing is cached until the user dismisses, so an unread notice can reappear.
    expect(JSON.parse(localStorage.getItem('version_detail') || '{}').version).toBe('1.0.0');

    fireEvent.click(screen.getByTestId('version-notice-close'));
    expect(screen.queryByTestId('version-notice')).toBeNull();
    // The dismissal caches the detail so the popover cannot reappear for this version.
    expect(JSON.parse(localStorage.getItem('version_detail') || '{}').version).toBe('1.0.1');
  });

  it('seeds the cache silently on a fresh install without showing the notice', async () => {
    render(<WalletTabScreen />);

    await waitFor(() => expect(JSON.parse(localStorage.getItem('version_detail') || '{}').version).toBe('1.0.1'));
    // First-run users have no prior version to be updated from.
    expect(getVersionDetail).not.toHaveBeenCalled();
    expect(screen.queryByTestId('version-notice')).toBeNull();
  });

  it('shows the notice again when the popup closed before it was dismissed', async () => {
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));

    const first = render(<WalletTabScreen />);
    await waitFor(() => expect(first.getByTestId('version-notice')).toBeTruthy());

    // Popup lost focus and closed: the component unmounts without a dismissal.
    first.unmount();
    expect(JSON.parse(localStorage.getItem('version_detail') || '{}').version).toBe('1.0.0');

    render(<WalletTabScreen />);
    await waitFor(() => expect(screen.getByTestId('version-notice')).toBeTruthy());
    expect(getVersionDetail).toHaveBeenCalledTimes(2);
  });

  it('skips the fetch entirely when the cached version matches', async () => {
    localStorage.setItem('version_detail', JSON.stringify(noticeDetail));

    render(<WalletTabScreen />);

    await waitFor(() => expect(getCurrentTab).toHaveBeenCalled());
    expect(getVersionDetail).not.toHaveBeenCalled();
    expect(screen.queryByTestId('version-notice')).toBeNull();
  });

  it('shows nothing for a version without bundled notice copy and caches immediately', async () => {
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.0' }));
    getVersionDetail.mockResolvedValue({ version: '1.0.1', title: '', changelogs: [], notice: '' });

    render(<WalletTabScreen />);

    await waitFor(() => expect(getVersionDetail).toHaveBeenCalledWith('1.0.1'));
    // With no notice to show there is nothing to dismiss, so the version caches right away.
    await waitFor(() => expect(JSON.parse(localStorage.getItem('version_detail') || '{}').version).toBe('1.0.1'));
    expect(screen.queryByTestId('version-notice')).toBeNull();
  });
});

describe('WalletTabScreen update banner', () => {
  let navToUrl: ReturnType<typeof vi.fn>;
  let skipVersion: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('version_detail', JSON.stringify({ version: '1.0.13' }));
    navToUrl = vi.fn();
    skipVersion = vi.fn();
    vi.mocked(useChain).mockReturnValue({} as never);
    vi.mocked(useCurrentAccount).mockReturnValue({ address: 'qbrt1qplain' } as never);
    vi.mocked(useCurrentKeyring).mockReturnValue({
      key: 'keyring-1',
      index: 1,
      type: KeyringType.HdKeyring,
      alianName: 'Main wallet',
      accounts: [{ address: 'qbrt1qplain', pubkey: 'pubkey-1' }]
    } as never);
    vi.mocked(useIsUnlocked).mockReturnValue(true);
    vi.mocked(useNavigation).mockReturnValue({ navToLock: vi.fn(), navToUrl } as never);
    vi.mocked(useSkipVersionCallback).mockReturnValue(skipVersion);
    vi.mocked(useTools).mockReturnValue({ toastError: vi.fn() } as never);
    vi.mocked(useWallet).mockReturnValue({ getCurrentConnectedSite: vi.fn() } as never);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  const offer = (skipped: boolean) =>
    vi.mocked(useVersionInfo).mockReturnValue({
      currentVesion: '1.0.13',
      newVersion: '1.0.14',
      latestVersion: '1.0.14',
      skipped
    });

  it('shows one line for a newer release right after the home tips, before the balance', () => {
    offer(false);
    render(<WalletTabScreen />);

    const banner = screen.getByTestId('update-banner');
    expect(banner.textContent).toContain('update_banner_available(1.0.14)');
    expect(screen.getByTestId('home-tips').compareDocumentPosition(banner)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(banner.compareDocumentPosition(screen.getByTestId('balance-card'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('opens the bundled Chrome Web Store listing from Update, and closes the banner for that version', () => {
    offer(false);
    render(<WalletTabScreen />);

    fireEvent.click(screen.getByTestId('update-banner-update'));
    expect(navToUrl).toHaveBeenCalledExactlyOnceWith(
      'https://chromewebstore.google.com/detail/qbit-wallet/cokokejgpemlpcpgkogdefcifipdpbhm'
    );
    expect(skipVersion).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'update_banner_dismiss' }));
    expect(skipVersion).toHaveBeenCalledExactlyOnceWith('1.0.14');
  });

  it('shows no banner when there is no update to offer or it was closed', () => {
    offer(true);
    render(<WalletTabScreen />);

    expect(screen.getByTestId('balance-card')).toBeTruthy();
    expect(screen.queryByTestId('update-banner')).toBeNull();
  });
});
