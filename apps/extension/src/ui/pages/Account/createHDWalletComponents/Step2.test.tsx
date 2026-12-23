import type { ChangeEventHandler, CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  useChainType,
  useCreateAccountCallback,
  useI18n,
  useRestoreQbitWalletCallback,
  useTools,
  useWallet
} from '@qbit/wallet-state';
import { AddressType } from '@qbit/wallet-types';

import englishMessages from '../../../../_locales/en/messages.json';
import { Step2 } from './Step2';

const englishTranslations = englishMessages as Record<string, { message: string }>;

vi.mock('@/ui/components', async () => {
  const React = await import('react');
  const Container = ({
    children,
    style,
    full,
    itemsCenter,
    justifyCenter,
    gap,
    size,
    'data-testid': dataTestId
  }: {
    children?: ReactNode;
    style?: CSSProperties;
    full?: boolean;
    itemsCenter?: boolean;
    justifyCenter?: boolean;
    gap?: string;
    size?: number | string;
    'data-testid'?: string;
  }) =>
    React.createElement(
      'div',
      {
        style,
        'data-testid': dataTestId,
        'data-full': full ? 'true' : undefined,
        'data-items-center': itemsCenter ? 'true' : undefined,
        'data-justify-center': justifyCenter ? 'true' : undefined,
        'data-gap': gap,
        'data-size': size
      },
      children
    );
  const Button = ({
    text,
    onClick,
    disabled,
    'data-testid': dataTestId
  }: {
    text?: string;
    onClick?: () => void;
    disabled?: boolean;
    'data-testid'?: string;
  }) =>
    React.createElement(
      'button',
      { onClick: disabled ? undefined : onClick, disabled, 'data-testid': dataTestId },
      text
    );
  const Text = ({
    text,
    preset,
    color,
    textCenter,
    'data-testid': dataTestId
  }: {
    text?: string;
    preset?: string;
    color?: string;
    textCenter?: boolean;
    'data-testid'?: string;
  }) =>
    React.createElement(
      'span',
      {
        'data-testid': dataTestId,
        'data-preset': preset,
        'data-color': color,
        'data-text-center': textCenter ? 'true' : undefined
      },
      text
    );
  const Input = ({
    defaultValue,
    value,
    onChange,
    'data-testid': dataTestId
  }: {
    defaultValue?: string;
    value?: string;
    onChange?: ChangeEventHandler<HTMLInputElement>;
    'data-testid'?: string;
  }) => React.createElement('input', { defaultValue, value, onChange, 'data-testid': dataTestId });

  return {
    Button,
    Card: Container,
    Column: Container,
    Icon: Container,
    Input,
    Row: Container,
    Text
  };
});

vi.mock('@/ui/components/AddressTypeCard', () => ({ AddressTypeCard2: () => null }));
vi.mock('@/ui/components/FooterButtonContainer', async () => {
  const React = await import('react');
  return {
    FooterButtonContainer: ({ children }: { children?: ReactNode }) =>
      React.createElement('div', null, children)
  };
});
const navigateMock = vi.fn();
vi.mock('@/ui/pages/MainRoute', () => ({
  useNavigate: () => navigateMock
}));
vi.mock('@/ui/utils', async () => ({
  satoshisToAmount: () => '0',
  // The real helper: the step's toasts and errors depend on what it makes of a rejection.
  walletErrorMessage: (await vi.importActual<typeof import('@/ui/utils')>('@/ui/utils')).walletErrorMessage
}));

vi.mock('@qbit/wallet-shared', async () => {
  const { AddressType: RealAddressType } = await import('@qbit/wallet-types');
  return {
    ADDRESS_TYPES: [{ name: 'P2MR', value: RealAddressType.P2MR, hdPath: '' }],
    getAccountDerivationPath: (hdPath: string, index: number) => `${hdPath}/${index}`,
    getQbitHdPathForChainType: () => "m/87'/0'/0'/0"
  };
});

vi.mock('@qbit/wallet-state', () => ({
  useChainType: vi.fn(),
  useCreateAccountCallback: vi.fn(),
  useI18n: vi.fn(),
  useRestoreQbitWalletCallback: vi.fn(),
  useTools: vi.fn(),
  useWallet: vi.fn()
}));

const P2MR = AddressType.P2MR;

function completedReport(overrides: Record<string, unknown> = {}) {
  return {
    network: 'mainnet',
    accountsRestored: 3,
    discovery: { activeIndexes: [0, 2], highestActiveIndex: 2, scannedCount: 23, truncated: false },
    restoredKeyring: { index: 2, anchorPubkey: 'restored-anchor' },
    floorsCompleted: true,
    floorScan: {
      network: 'mainnet',
      keyringsScanned: 1,
      accountsScanned: 3,
      totalObservedSignatures: 5,
      restoredFloorCount: 2,
      floorSources: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false
    },
    ...overrides
  };
}

function contextData(isRestore: boolean) {
  return {
    mnemonics: 'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango',
    hdPath: '',
    passphrase: '',
    addressType: P2MR,
    addressTypeIndex: 0,
    isRestore
  } as any;
}

describe('Step2 restore flow', () => {
  const createAccount = vi.fn();
  const restoreQbitWallet = vi.fn();
  const toastError = vi.fn();
  const runQbitRestoreFloorScan = vi.fn();
  const getQbitRestoreFloorsPending = vi.fn();
  const getQbitConcurrentInstanceHint = vi.fn();
  const getCurrentKeyring = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string) => englishTranslations[key]?.message ?? key
    } as any);
    vi.mocked(useTools).mockReturnValue({ toastError } as any);
    vi.mocked(useChainType).mockReturnValue('QBIT_MAINNET' as any);
    vi.mocked(useCreateAccountCallback).mockReturnValue(createAccount);
    vi.mocked(useRestoreQbitWalletCallback).mockReturnValue(restoreQbitWallet);
    vi.mocked(useWallet).mockReturnValue({
      createTmpKeyringWithMnemonics: vi.fn(async () => ({
        accounts: [{ address: 'qb1qpreview0' }]
      })),
      getMultiAddressSummaries: vi.fn(async () => [{ totalSatoshis: 0 }]),
      runQbitRestoreFloorScan,
      getQbitRestoreFloorsPending,
      getQbitConcurrentInstanceHint,
      getCurrentKeyring
    } as any);
    getQbitConcurrentInstanceHint.mockResolvedValue(false);
    // Another window switched wallets during the floor scan: the current
    // wallet is not the restored one.
    getCurrentKeyring.mockResolvedValue({ index: 0, accounts: [{ pubkey: 'other-wallet-anchor' }] });
  });

  afterEach(() => {
    cleanup();
  });

  function renderStep2(isRestore: boolean) {
    return render(<Step2 contextData={contextData(isRestore)} updateContextData={() => undefined} />);
  }

  it('runs restore orchestration and blocks navigation behind the report', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    expect(restoreQbitWallet).toHaveBeenCalledWith(
      'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango',
      "m/87'/0'/0'/0",
      '',
      P2MR
    );
    expect(createAccount).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    // The report keeps to facts; the restored-wallet explanation comes next.
    expect(screen.queryByTestId('restore-report-warning-counters')).toBeNull();
    expect(screen.queryByTestId('restore-report-warning-concurrent')).toBeNull();
    expect(screen.queryByTestId('restore-report-concurrent')).toBeNull();
    expect(screen.queryByTestId('restore-about')).toBeNull();
  });

  it('submits the latest passphrase when input and continue occur before a parent rerender', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.change(await screen.findByTestId('passphrase-input'), {
      target: { value: 'latest recovery passphrase' }
    });
    fireEvent.click(screen.getByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    expect(restoreQbitWallet).toHaveBeenCalledWith(
      'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango',
      "m/87'/0'/0'/0",
      'latest recovery passphrase',
      P2MR
    );
  });

  it('ignores duplicate submissions while restore orchestration is pending', async () => {
    let resolveRestore!: (report: ReturnType<typeof completedReport>) => void;
    restoreQbitWallet.mockReturnValue(
      new Promise((resolve) => {
        resolveRestore = resolve;
      })
    );
    renderStep2(true);

    const continueButton = await screen.findByTestId('address-type-continue-button');
    fireEvent.click(continueButton);
    fireEvent.click(continueButton);
    await act(async () => undefined);

    expect(restoreQbitWallet).toHaveBeenCalledTimes(1);
    resolveRestore(completedReport());
    await screen.findByTestId('restore-report');
  });

  it('centers and enlarges the restore progress indicator', async () => {
    let resolveRestore!: (report: ReturnType<typeof completedReport>) => void;
    restoreQbitWallet.mockReturnValue(
      new Promise((resolve) => {
        resolveRestore = resolve;
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    const scanning = await screen.findByTestId('restore-scanning');
    expect(scanning.getAttribute('data-full')).toBe('true');
    expect(scanning.getAttribute('data-items-center')).toBe('true');
    expect(scanning.getAttribute('data-justify-center')).toBe('true');
    expect(scanning.getAttribute('data-gap')).toBe('xl');
    const spinnerRing = screen.getByTestId('restore-scanning-spinner').querySelector<HTMLElement>('.icon-spin');
    expect(spinnerRing?.style.width).toBe('32px');
    expect(scanning.querySelector('[data-text-center="true"]')).toBeTruthy();

    resolveRestore(completedReport());
    await screen.findByTestId('restore-report');
  });

  it('raises the restoreScanning flag while the scan runs and clears it on the report', async () => {
    let resolveRestore!: (report: ReturnType<typeof completedReport>) => void;
    restoreQbitWallet.mockReturnValue(
      new Promise((resolve) => {
        resolveRestore = resolve;
      })
    );
    const updateContextData = vi.fn();
    render(<Step2 contextData={contextData(true)} updateContextData={updateContextData} />);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-scanning');
    expect(updateContextData).toHaveBeenLastCalledWith(expect.objectContaining({ restoreScanning: true }));

    resolveRestore(completedReport());
    await screen.findByTestId('restore-report');
    // The wallet now exists: the parent keeps the step tabs locked and Back
    // disabled on the report.
    expect(updateContextData).toHaveBeenLastCalledWith({
      restoreScanning: false,
      restoreFinished: true,
      restoreBack: undefined
    });
  });

  it('requests the parent scan lock before starting the restore call', async () => {
    let resolveRestore!: (report: ReturnType<typeof completedReport>) => void;
    restoreQbitWallet.mockReturnValue(
      new Promise((resolve) => {
        resolveRestore = resolve;
      })
    );
    const updateContextData = vi.fn();
    render(<Step2 contextData={contextData(true)} updateContextData={updateContextData} />);
    updateContextData.mockClear();

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    await waitFor(() => expect(restoreQbitWallet).toHaveBeenCalledTimes(1));

    // The mirror effect only runs after paint; during that gap the parent's
    // back/tab controls would stay interactive while the uncancellable
    // restore is already in flight, so the lock must be requested
    // synchronously before the restore call starts.
    const lockCallIndex = updateContextData.mock.calls.findIndex(
      ([params]) => (params as { restoreScanning?: boolean }).restoreScanning === true
    );
    expect(lockCallIndex).toBeGreaterThanOrEqual(0);
    expect(updateContextData.mock.invocationCallOrder[lockCallIndex]!).toBeLessThan(
      restoreQbitWallet.mock.invocationCallOrder[0]!
    );

    resolveRestore(completedReport());
    await screen.findByTestId('restore-report');
  });

  it('holds the restoreScanning lock while a floor-scan retry is in flight', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'esplora unreachable'
      })
    );
    let resolveFloorScan!: (summary: Record<string, unknown>) => void;
    runQbitRestoreFloorScan.mockReturnValue(
      new Promise((resolve) => {
        resolveFloorScan = resolve;
      })
    );
    getQbitRestoreFloorsPending.mockResolvedValue(false);
    const updateContextData = vi.fn();
    render(<Step2 contextData={contextData(true)} updateContextData={updateContextData} />);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    await screen.findByTestId('restore-report-floors-incomplete');
    expect(updateContextData).toHaveBeenLastCalledWith(expect.objectContaining({ restoreScanning: false }));

    fireEvent.click(screen.getByTestId('restore-retry-button'));
    await waitFor(() => {
      expect(updateContextData).toHaveBeenLastCalledWith(expect.objectContaining({ restoreScanning: true }));
    });

    resolveFloorScan({
      network: 'mainnet',
      keyringsScanned: 1,
      accountsScanned: 3,
      totalObservedSignatures: 4,
      restoredFloorCount: 1,
      floorSources: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false
    });
    await waitFor(() => {
      expect(screen.queryByTestId('restore-report-floors-incomplete')).toBeNull();
    });
    expect(updateContextData).toHaveBeenLastCalledWith(expect.objectContaining({ restoreScanning: false }));
  });

  it('disables the report continue button while a floor-scan retry is in flight', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'esplora unreachable'
      })
    );
    let resolveFloorScan!: (summary: Record<string, unknown>) => void;
    runQbitRestoreFloorScan.mockReturnValue(
      new Promise((resolve) => {
        resolveFloorScan = resolve;
      })
    );
    getQbitRestoreFloorsPending.mockResolvedValue(false);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    await screen.findByTestId('restore-report-floors-incomplete');

    fireEvent.click(screen.getByTestId('restore-retry-button'));
    const continueButton = screen.getByTestId('restore-report-continue') as HTMLButtonElement;
    expect(continueButton.disabled).toBe(true);
    fireEvent.click(continueButton);
    expect(navigateMock).not.toHaveBeenCalled();

    resolveFloorScan({
      network: 'mainnet',
      keyringsScanned: 1,
      accountsScanned: 3,
      totalObservedSignatures: 4,
      restoredFloorCount: 1,
      floorSources: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false
    });
    await waitFor(() => {
      expect((screen.getByTestId('restore-report-continue') as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId('restore-report-continue'));
    expect(await screen.findByTestId('restore-about')).toBeTruthy();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('clears the restoreScanning flag when the restore fails', async () => {
    restoreQbitWallet.mockRejectedValue(new Error('esplora unreachable'));
    const updateContextData = vi.fn();
    render(<Step2 contextData={contextData(true)} updateContextData={updateContextData} />);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await waitFor(() => {
      expect(toastError).toHaveBeenCalled();
    });
    expect(updateContextData).toHaveBeenLastCalledWith({
      restoreScanning: false,
      restoreFinished: false,
      restoreBack: undefined
    });
  });

  it('surfaces the concurrent-use notice, at warning level, on the report and on the page about restored wallets', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorScan: {
          network: 'mainnet',
          keyringsScanned: 1,
          accountsScanned: 3,
          totalObservedSignatures: 5,
          restoredFloorCount: 2,
          floorSources: [],
          gapIndexesWithActivity: [7],
          possibleConcurrentInstance: true
        }
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    // The report is where a closed popup or an auto-lock may leave the user,
    // so the notice is there too, under the facts.
    expect(screen.queryByTestId('restore-report-warning-concurrent')).toBeNull();
    const reportNotice = screen.getByTestId('restore-report-concurrent');
    expect(reportNotice.textContent).toBe(englishTranslations.qbit_restore_concurrent_use_notice.message);
    expect(reportNotice.querySelector('[data-color="warning"]')).toBeTruthy();
    expect(reportNotice.querySelector('[data-color="error"]')).toBeNull();
    const reportChildren = Array.from(screen.getByTestId('restore-report-page').children);
    expect(reportChildren.indexOf(reportNotice)).toBeGreaterThan(
      reportChildren.indexOf(screen.getByTestId('restore-report-accounts-row'))
    );
    fireEvent.click(screen.getByTestId('restore-report-continue'));

    const notice = await screen.findByTestId('restore-about-concurrent');
    expect(notice.textContent).toBe(englishTranslations.qbit_restore_concurrent_use_notice.message);
    expect(notice.querySelector('[data-color="warning"]')).toBeTruthy();
    expect(notice.querySelector('[data-color="error"]')).toBeNull();
  });

  it('shows no concurrent-use notice for a hint another wallet latched, and asks only about the restored one', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    // An earlier restore of another phrase latched its hint: only a read for
    // every wallet at once, or for that wallet, says so.
    getQbitConcurrentInstanceHint.mockImplementation(
      async (restored?: { anchorPubkey: string }) => restored?.anchorPubkey !== 'restored-anchor'
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    await screen.findByTestId('restore-report');
    await waitFor(() =>
      expect(getQbitConcurrentInstanceHint).toHaveBeenCalledWith({ index: 2, anchorPubkey: 'restored-anchor' })
    );
    expect(getQbitConcurrentInstanceHint.mock.calls.every(([restored]) => restored !== undefined)).toBe(true);
    // The read has answered; only then does "no notice" mean anything.
    await screen.findByTestId('restore-report-concurrent-checked');
    expect(screen.queryByTestId('restore-report-concurrent')).toBeNull();

    fireEvent.click(screen.getByTestId('restore-report-continue'));
    await screen.findByTestId('restore-about');
    await waitFor(() => expect(getQbitConcurrentInstanceHint).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('restore-about-concurrent')).toBeNull();
  });

  it('shows no concurrent-use notice when the restore did not name its wallet', async () => {
    // A background older than the report's wallet identity: its hint and its
    // scan flag cover every wallet, so neither speaks for this one.
    const { restoredKeyring: _omitted, ...withoutIdentity } = completedReport({
      floorScan: { ...completedReport().floorScan, gapIndexesWithActivity: [7], possibleConcurrentInstance: true }
    });
    restoreQbitWallet.mockResolvedValue(withoutIdentity);
    getQbitConcurrentInstanceHint.mockResolvedValue(true);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    await screen.findByTestId('restore-report');
    expect(screen.queryByTestId('restore-report-concurrent')).toBeNull();
    fireEvent.click(screen.getByTestId('restore-report-continue'));
    await screen.findByTestId('restore-about');
    expect(screen.queryByTestId('restore-about-concurrent')).toBeNull();
    expect(getQbitConcurrentInstanceHint).not.toHaveBeenCalled();
  });

  it('names the accounts whose floor was read from address statistics', async () => {
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string, substitutions?: string[]) =>
        (englishTranslations[key]?.message ?? key).replace('$1', substitutions?.[0] ?? '$1')
    } as any);
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorScan: {
          ...completedReport().floorScan,
          floorSources: [
            { index: 0, pubkey: 'pubkey-a', source: 'history' },
            { index: 7, pubkey: 'pubkey-h', source: 'address-stats' },
            { index: 2, pubkey: 'pubkey-c', source: 'address-stats' }
          ]
        }
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    // Each statistics-read account once, in derivation order.
    expect(screen.getByTestId('restore-report-stats-floor').textContent).toBe(
      englishTranslations.qbit_restore_stats_floor_notice.message.replace('$1', '2, 7')
    );
  });

  it('omits the statistics notice when every floor came from enumerated history', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorScan: {
          ...completedReport().floorScan,
          floorSources: [{ index: 0, pubkey: 'pubkey-a', source: 'history' }]
        }
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    expect(screen.queryByTestId('restore-report-stats-floor')).toBeNull();
  });

  it('explains restored wallets once, in calm words, after the report', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));

    const title = await screen.findByTestId('restore-about');
    expect(title.textContent).toBe('About restored wallets');
    expect(screen.getByTestId('restore-about-body').textContent).toBe(
      englishTranslations.qbit_restore_about_body.message
    );
    expect(screen.getByTestId('restore-about-move-hint').textContent).toBe(
      englishTranslations.qbit_restore_about_move_hint.message
    );
    expect(screen.getByTestId('restore-about-later').textContent).toBe(
      englishTranslations.qbit_restore_about_later.message
    );
    expect(screen.getByTestId('restore-about-continue').textContent).toBe('Continue to wallet');
    expect(screen.getByTestId('restore-about-move-funds').textContent).toBe('Move funds to a new wallet');
    expect((screen.getByTestId('restore-about-move-funds') as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId('restore-about-move-funds-unavailable')).toBeNull();
    // Nothing to acknowledge, and nothing in warning or error colours.
    const page = screen.getByTestId('restore-about-page');
    expect(page.querySelector('input')).toBeNull();
    expect(page.querySelector('[data-color="warning"], [data-color="error"]')).toBeNull();
    expect(page.textContent).not.toMatch(/risk|warning|danger|critical|strongly recommended/i);
    expect(screen.queryByTestId('restore-about-concurrent')).toBeNull();
  });

  it('goes from the page about restored wallets to the wallet, in place of the restore screen', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));
    fireEvent.click(await screen.findByTestId('restore-about-continue'));

    expect(navigateMock.mock.calls).toEqual([['MainScreen', undefined, undefined, { replace: true }]]);
  });

  it('opens the migration screen for the wallet the restore named, not the current one, over home', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));
    fireEvent.click(await screen.findByTestId('restore-about-move-funds'));

    // Back from the migration returns home, never to a seed form that would
    // run the restore again.
    await waitFor(() => {
      expect(navigateMock.mock.calls).toEqual([
        ['MainScreen', undefined, undefined, { replace: true }],
        ['QbitRecoveryMigrationScreen', { sourceKeyringIndex: 2, sourceAnchorPubkey: 'restored-anchor' }]
      ]);
    });
    expect(getCurrentKeyring).not.toHaveBeenCalled();
  });

  it('opens nothing, and says so, when the restore did not name its wallet', async () => {
    // A background older than the report's wallet identity.
    const { restoredKeyring: _omitted, ...withoutIdentity } = completedReport();
    restoreQbitWallet.mockResolvedValue(withoutIdentity);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));
    fireEvent.click(await screen.findByTestId('restore-about-move-funds'));

    expect(toastError).toHaveBeenCalledWith(englishTranslations.unknown_error.message);
    expect(navigateMock).not.toHaveBeenCalled();
    expect(getCurrentKeyring).not.toHaveBeenCalled();
  });

  it('keeps moving funds unavailable, and says why, while the floor scan is incomplete', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({ floorsCompleted: false, floorScan: undefined, floorError: 'esplora unreachable' })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));

    const moveFunds = (await screen.findByTestId('restore-about-move-funds')) as HTMLButtonElement;
    expect(moveFunds.disabled).toBe(true);
    fireEvent.click(moveFunds);
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('restore-about-move-funds-unavailable').textContent).toBe(
      englishTranslations.qbit_restore_move_funds_after_scan.message
    );
  });

  it("steps back from the page about restored wallets to the report through the parent's Back", async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    const updateContextData = vi.fn();
    render(<Step2 contextData={contextData(true)} updateContextData={updateContextData} />);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));
    await screen.findByTestId('restore-about');
    const lastParams = updateContextData.mock.calls.at(-1)![0] as {
      restoreFinished?: boolean;
      restoreBack?: () => void;
    };
    expect(lastParams.restoreFinished).toBe(true);
    expect(typeof lastParams.restoreBack).toBe('function');

    act(() => lastParams.restoreBack!());

    await screen.findByTestId('restore-report');
    expect(screen.queryByTestId('restore-about')).toBeNull();
    expect(updateContextData).toHaveBeenLastCalledWith({
      restoreScanning: false,
      restoreFinished: true,
      restoreBack: undefined
    });
  });

  it.each([
    ['mainnet', 'Mainnet'],
    ['testnet4', 'Testnet4'],
    ['regtest', 'Regtest']
  ] as const)('capitalizes the %s network name in the restore report', async (network, expected) => {
    restoreQbitWallet.mockResolvedValue(completedReport({ network }));
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    expect(screen.getByTestId('restore-report-network').textContent).toBe(expected);
  });

  it('centers and capitalizes the restore title and lists the network first', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    const title = await screen.findByTestId('restore-report');
    expect(title.textContent).toBe('Wallet Restored');
    expect(title.getAttribute('data-text-center')).toBe('true');

    const reportPage = screen.getByTestId('restore-report-page');
    const networkRow = screen.getByTestId('restore-report-network-row');
    const accountsRow = screen.getByTestId('restore-report-accounts-row');
    const reportChildren = Array.from(reportPage.children);
    expect(reportChildren.indexOf(networkRow)).toBeLessThan(reportChildren.indexOf(accountsRow));
    expect(accountsRow.textContent).toContain('Addresses Restored');
  });

  it('hides the no-activity notice after restore', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        discovery: { activeIndexes: [], highestActiveIndex: -1, scannedCount: 20, truncated: false }
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report');
    expect(screen.queryByTestId('restore-report-no-activity')).toBeNull();
  });

  it('keeps the failure card until a floor-scan retry succeeds', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'qbit address history changed while scanning'
      })
    );
    runQbitRestoreFloorScan.mockResolvedValue({
      network: 'mainnet',
      keyringsScanned: 1,
      accountsScanned: 3,
      totalObservedSignatures: 4,
      restoredFloorCount: 1,
      floorSources: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false
    });
    getQbitRestoreFloorsPending.mockResolvedValue(false);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report-floors-incomplete');
    fireEvent.click(screen.getByTestId('restore-retry-button'));

    await waitFor(() => {
      expect(screen.queryByTestId('restore-report-floors-incomplete')).toBeNull();
    });
    expect(runQbitRestoreFloorScan).toHaveBeenCalledTimes(1);

    // The retried report keeps the wallet the restore named.
    fireEvent.click(screen.getByTestId('restore-report-continue'));
    fireEvent.click(await screen.findByTestId('restore-about-move-funds'));
    expect(navigateMock).toHaveBeenLastCalledWith('QbitRecoveryMigrationScreen', {
      sourceKeyringIndex: 2,
      sourceAnchorPubkey: 'restored-anchor'
    });
  });

  it('surfaces the persisted concurrent hint even when floors failed', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'esplora unreachable'
      })
    );
    getQbitConcurrentInstanceHint.mockResolvedValue(true);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report-floors-incomplete');
    await screen.findByTestId('restore-report-concurrent');
    fireEvent.click(screen.getByTestId('restore-report-continue'));
    await screen.findByTestId('restore-about-concurrent');
  });

  it('keeps the failure card when a retry resolves without lifting the gate', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'esplora unreachable'
      })
    );
    runQbitRestoreFloorScan.mockResolvedValue({
      network: 'mainnet',
      keyringsScanned: 0,
      accountsScanned: 0,
      totalObservedSignatures: 0,
      restoredFloorCount: 0,
      floorSources: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false
    });
    getQbitRestoreFloorsPending.mockResolvedValue(true);
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await screen.findByTestId('restore-report-floors-incomplete');
    fireEvent.click(screen.getByTestId('restore-retry-button'));

    await waitFor(() => {
      expect(getQbitRestoreFloorsPending).toHaveBeenCalled();
    });
    expect(screen.getByTestId('restore-report-floors-incomplete')).toBeTruthy();
    expect(toastError).toHaveBeenCalled();
  });

  // The background words a summed-floor refusal with its own translation of
  // these messages, so the restore screen shows what to do as it arrives.
  const message = (key: string, substitutions: string[]) =>
    englishTranslations[key]!.message.replace(/\$(\d)/g, (_, digit: string) => substitutions[Number(digit) - 1]!);
  const summedFloorRefusal = message('qbit_restore_summed_floor_testnet4', [
    '0',
    message('qbit_restore_summed_floor_share_testnet4_stats', ['134,217,728']),
    message('qbit_restore_summed_floor_share_regtest_stats', ['134,217,728']),
    '268,435,456'
  ]);

  it('shows a summed-floor refusal and what to do in the failure card', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: summedFloorRefusal
      })
    );
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    const card = await screen.findByTestId('restore-report-floors-incomplete');
    expect(card.textContent).toContain(englishTranslations.qbit_restore_floors_incomplete_warning.message);
    expect(card.textContent).toContain(summedFloorRefusal);
    expect(summedFloorRefusal).toContain(
      "The Testnet4 explorer's address statistics report 134,217,728 signatures. The local Regtest service's address statistics report 134,217,728 signatures."
    );
    expect(summedFloorRefusal).toContain('Stop the local Regtest service, or turn off Local Regtest');
    expect(screen.getByTestId('restore-retry-button')).toBeTruthy();
  });

  it('shows the refusal of a failed retry in the failure card as well as the toast', async () => {
    restoreQbitWallet.mockResolvedValue(
      completedReport({
        floorsCompleted: false,
        floorScan: undefined,
        floorError: 'esplora unreachable'
      })
    );
    // Over the port a rejection arrives as a plain object carrying the message.
    runQbitRestoreFloorScan.mockRejectedValue({ message: summedFloorRefusal });
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    const card = await screen.findByTestId('restore-report-floors-incomplete');
    expect(card.textContent).toContain('esplora unreachable');
    fireEvent.click(screen.getByTestId('restore-retry-button'));

    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(summedFloorRefusal);
    });
    const updated = screen.getByTestId('restore-report-floors-incomplete');
    expect(updated.textContent).toContain(summedFloorRefusal);
    expect(updated.textContent).not.toContain('esplora unreachable');
    expect(getQbitRestoreFloorsPending).not.toHaveBeenCalled();
    expect(screen.getByTestId('restore-retry-button')).toBeTruthy();
  });

  // Rejections reach the page as plain objects, not Errors: the toast (and
  // the failure card) show their message, or unknown_error, and never
  // "[object Object]" or nothing.
  describe.each([
    [
      'a plain rejection with a message',
      { code: -32603, message: 'esplora refused the request' },
      'esplora refused the request'
    ],
    ['a plain rejection without a message', { code: -32603 }, englishTranslations.unknown_error.message]
  ])('a refused call, %s', (_name, rejection, shown) => {
    const shownOnly = () => {
      expect(toastError.mock.calls.map(([text]) => text)).toEqual([shown]);
      expect(toastError).not.toHaveBeenCalledWith('[object Object]');
    };

    it.each([
      ['the restore', true],
      ['the creation', false]
    ])('shows it when %s is refused', async (_which, isRestore) => {
      restoreQbitWallet.mockRejectedValue(rejection);
      createAccount.mockRejectedValue(rejection);
      renderStep2(isRestore);

      fireEvent.click(await screen.findByTestId('address-type-continue-button'));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      shownOnly();
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it('shows it, in the toast and the failure card, when a floor-scan retry is refused', async () => {
      restoreQbitWallet.mockResolvedValue(
        completedReport({ floorsCompleted: false, floorScan: undefined, floorError: 'esplora unreachable' })
      );
      runQbitRestoreFloorScan.mockRejectedValue(rejection);
      renderStep2(true);

      fireEvent.click(await screen.findByTestId('address-type-continue-button'));
      await screen.findByTestId('restore-report-floors-incomplete');
      fireEvent.click(screen.getByTestId('restore-retry-button'));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      shownOnly();
      const card = screen.getByTestId('restore-report-floors-incomplete');
      expect(card.textContent).toContain(shown);
      expect(card.textContent).not.toContain('[object Object]');
    });
  });

  // The address preview shows its refusal on the step and holds Continue.
  it.each([
    ['a plain rejection with a message', { code: -32603, message: 'Invalid mnemonic' }, 'Invalid mnemonic'],
    ['a plain rejection without a message', { code: -32603 }, englishTranslations.unknown_error.message],
    [
      'a rejection whose message is not a string',
      { code: -32603, message: { code: 4 } },
      englishTranslations.unknown_error.message
    ]
  ])('shows %s when the address preview is refused', async (_name, rejection, shown) => {
    vi.mocked(useWallet).mockReturnValue({
      createTmpKeyringWithMnemonics: vi.fn().mockRejectedValue(rejection),
      getMultiAddressSummaries: vi.fn(async () => [{ totalSatoshis: 0 }]),
      runQbitRestoreFloorScan,
      getQbitRestoreFloorsPending,
      getQbitConcurrentInstanceHint
    } as unknown as ReturnType<typeof useWallet>);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      renderStep2(true);

      expect(await screen.findByText(shown)).toBeTruthy();
      expect(screen.queryByText('[object Object]')).toBeNull();
      expect(screen.getByTestId('address-type-continue-button').hasAttribute('disabled')).toBe(true);
      expect(toastError).not.toHaveBeenCalled();
    } finally {
      consoleLog.mockRestore();
    }
  });

  it('takes the refusal back, and lets Continue go on, once a later preview succeeds', async () => {
    const createTmpKeyringWithMnemonics = vi
      .fn()
      .mockRejectedValueOnce({ code: -32603, message: 'Invalid mnemonic' })
      .mockResolvedValue({ accounts: [{ address: 'qb1zpreviewaddress' }] });
    vi.mocked(useWallet).mockReturnValue({
      createTmpKeyringWithMnemonics,
      getMultiAddressSummaries: vi.fn(async () => [{ totalSatoshis: 0 }]),
      runQbitRestoreFloorScan,
      getQbitRestoreFloorsPending,
      getQbitConcurrentInstanceHint
    } as unknown as ReturnType<typeof useWallet>);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const view = renderStep2(true);
      expect(await screen.findByText('Invalid mnemonic')).toBeTruthy();
      expect(screen.getByTestId('address-type-continue-button').hasAttribute('disabled')).toBe(true);

      // Another passphrase asks for the preview again, and this one is given.
      view.rerender(
        <Step2 contextData={{ ...contextData(true), passphrase: 'corrected' }} updateContextData={() => undefined} />
      );

      await waitFor(() => expect(screen.queryByText('Invalid mnemonic')).toBeNull());
      expect(screen.getByTestId('address-type-continue-button').hasAttribute('disabled')).toBe(false);
    } finally {
      consoleLog.mockRestore();
    }
  });

  it('reaches the wallet only through the page about restored wallets', async () => {
    restoreQbitWallet.mockResolvedValue(completedReport());
    renderStep2(true);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));
    fireEvent.click(await screen.findByTestId('restore-report-continue'));

    await screen.findByTestId('restore-about');
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('leaves the create flow on the direct path without a report', async () => {
    createAccount.mockResolvedValue(undefined);
    renderStep2(false);

    fireEvent.click(await screen.findByTestId('address-type-continue-button'));

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith('MainScreen');
    });
    expect(createAccount).toHaveBeenCalled();
    expect(restoreQbitWallet).not.toHaveBeenCalled();
    expect(screen.queryByTestId('restore-report')).toBeNull();
  });

  it('keeps passphrase optional, but requires an exact confirmation when one is entered', async () => {
    createAccount.mockResolvedValue(undefined);
    renderStep2(false);
    expect(screen.queryByTestId('passphrase-input')).toBeNull();
    fireEvent.click(screen.getByTestId('passphrase-add-button'));
    const passphrase = screen.getByTestId('passphrase-input');
    const confirmation = screen.getByTestId('passphrase-confirm-input');
    const submit = screen.getByTestId('address-type-continue-button') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
    fireEvent.change(passphrase, { target: { value: 'a ' } });
    expect(submit.disabled).toBe(true);
    fireEvent.change(confirmation, { target: { value: 'a' } });
    fireEvent.click(submit);
    expect(createAccount).not.toHaveBeenCalled();
    fireEvent.change(confirmation, { target: { value: 'a ' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(createAccount).toHaveBeenCalledWith(
      contextData(false).mnemonics, "m/87'/0'/0'/0", 'a ', P2MR, 1
    ));
  });

  it('shows a retained passphrase and requires confirmation again after returning to the step', async () => {
    render(<Step2 contextData={{ ...contextData(false), passphrase: 'retained phrase' }} updateContextData={() => undefined} />);
    expect((screen.getByTestId('passphrase-input') as HTMLInputElement).value).toBe('retained phrase');
    expect(screen.queryByTestId('passphrase-add-button')).toBeNull();
    expect((screen.getByTestId('address-type-continue-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('blocks a mismatched passphrase submitted before the next render', async () => {
    renderStep2(false);
    fireEvent.click(screen.getByTestId('passphrase-add-button'));
    act(() => {
      fireEvent.change(screen.getByTestId('passphrase-input'), { target: { value: 'new secret' } });
      fireEvent.click(screen.getByTestId('address-type-continue-button'));
    });
    expect(createAccount).not.toHaveBeenCalled();
  });
});
