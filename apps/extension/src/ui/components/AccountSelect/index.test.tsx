import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Account, QbitRecoveryState, WalletKeyring } from '@qbit/wallet-shared';
import { KeyringType } from '@qbit/wallet-shared';
import { useCurrentAccount, useCurrentKeyring, useI18n, useTools } from '@qbit/wallet-state';
import { copyToClipboard, shortAddress } from '@/ui/utils';

import AccountSelect from './index';

vi.mock('@/ui/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/ui/utils')>()),
  copyToClipboard: vi.fn()
}));

vi.mock('@qbit/wallet-state', () => ({
  useCurrentAccount: vi.fn(),
  useCurrentKeyring: vi.fn(),
  useI18n: vi.fn(),
  useTools: vi.fn()
}));

// The sheet has its own tests; here it only has to open and close.
vi.mock('@/ui/components/AccountSwitcher', async () => {
  const React = await import('react');
  return {
    AccountSwitcherSheet: ({ onClose }: { onClose: () => void }) =>
      React.createElement('button', { 'data-testid': 'switch-account-sheet', onClick: onClose }, 'sheet')
  };
});

const account: Account = {
  key: 'keyring_3#1',
  index: 1,
  type: KeyringType.QbitHdKeyring,
  address: 'qb1zcaq3examplecurrentaccountaddressmql2zw3m',
  pubkey: 'pubkey',
  alianName: 'Account 2',
  flag: 0
};

function keyring(overrides: Partial<WalletKeyring> = {}): WalletKeyring {
  return {
    key: 'keyring_3',
    index: 3,
    type: KeyringType.QbitHdKeyring,
    addressType: 9,
    accounts: [account],
    alianName: 'Qbit HD Wallet #4',
    color: 'teal',
    hdPath: '',
    ...overrides
  };
}

const recovery = (status: QbitRecoveryState['status']): QbitRecoveryState => ({
  status,
  acknowledgement: 'required',
  counterConfidence: 'local',
  knownOnChainSignatures: 0
});

describe('AccountSelect', () => {
  const toastSuccess = vi.fn();
  const toastError = vi.fn();

  beforeEach(() => {
    vi.mocked(useCurrentAccount).mockReturnValue(account);
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring());
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string, substitutions?: string[]) => (substitutions ? `${key}(${substitutions.join('|')})` : key)
    } as unknown as ReturnType<typeof useI18n>);
    vi.mocked(useTools).mockReturnValue({ toastSuccess, toastError } as unknown as ReturnType<typeof useTools>);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('shows the account and short address, retaining the wallet name for assistive technology', () => {
    render(<AccountSelect />);

    const walletName = screen.getByTestId('account-select-wallet-name');
    const accountName = screen.getByTestId('account-select-account-name');
    expect(walletName.textContent).toBe('Qbit HD Wallet #4');
    expect(accountName.textContent).toBe('Account 2');
    expect(walletName.hidden).toBe(true);
    const tile = screen.getByTestId('account-select-wallet-tile');
    expect(tile.getAttribute('data-color')).toBe('teal');
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.querySelector('svg')).toBeNull();
    expect(screen.getByTestId('account-select-copy').textContent).toBe(shortAddress(account.address));

    // The open button over the card names both too.
    const card = screen.getByTestId('account-select');
    expect(screen.getByRole('button', { name: 'account_switcher_open_label(Account 2|Qbit HD Wallet #4)' })).toBe(card);
    expect(card.getAttribute('title')).toBe('Qbit HD Wallet #4\nAccount 2');
  });

  it('keeps recovery tags on the account line above the address', () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery('migrated') }));
    render(<AccountSelect />);

    const name = screen.getByTestId('account-select-account-name');
    expect(Array.from(name.parentElement?.children ?? [])).toEqual([
      name,
      screen.getByTestId('account-select-tag-archived')
    ]);
    expect(name.parentElement?.nextElementSibling).toBe(screen.getByTestId('account-select-copy'));
  });

  it('keeps only the account name on the first line without tags', () => {
    render(<AccountSelect />);
    const name = screen.getByTestId('account-select-account-name');
    expect(Array.from(name.parentElement?.children ?? [])).toEqual([name]);
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(0);
  });

  it('shows the slot color when the store has no color yet', () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ color: undefined as unknown as 'teal', index: 9 }));
    render(<AccountSelect />);

    expect(screen.getByTestId('account-select-wallet-tile').getAttribute('data-color')).toBe('blue');
  });

  it('shows a check for two seconds from the last successful address copy', async () => {
    vi.useFakeTimers();
    render(<AccountSelect />);
    const button = screen.getByTestId('account-select-copy');
    const copy = () =>
      act(async () => {
        fireEvent.click(button);
      });
    await copy();
    expect(copyToClipboard).toHaveBeenCalledWith(account.address);
    expect(toastSuccess).toHaveBeenCalledWith('qbit_receive_address_copied');
    expect(screen.queryByTestId('switch-account-sheet')).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    await copy();
    act(() => vi.advanceTimersByTime(1999));
    expect(button.querySelector('.lucide-check')).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(button.querySelector('.lucide-copy')).toBeTruthy();
  });

  it('keeps the copy icon if the clipboard write fails', async () => {
    vi.mocked(copyToClipboard).mockRejectedValueOnce(new Error());
    render(<AccountSelect />);
    const button = screen.getByTestId('account-select-copy');
    await act(async () => {
      fireEvent.click(button);
    });
    expect(toastError).toHaveBeenCalledWith('address_copy_failed');
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(button.querySelector('.lucide-copy')).toBeTruthy();
  });

  it('opens the switcher from the rest of the card and gives focus back when it closes', () => {
    render(<AccountSelect />);
    const card = screen.getByTestId('account-select');

    expect(card.tagName).toBe('BUTTON');
    expect(card.getAttribute('aria-expanded')).toBe('false');
    expect(card.getAttribute('aria-label')).toBe('account_switcher_open_label(Account 2|Qbit HD Wallet #4)');
    fireEvent.click(card);

    expect(screen.getByTestId('switch-account-sheet')).toBeTruthy();
    expect(card.getAttribute('aria-expanded')).toBe('true');
    expect(copyToClipboard).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('switch-account-sheet'));
    expect(screen.queryByTestId('switch-account-sheet')).toBeNull();
    expect(document.activeElement).toBe(card);
  });

  it('shows the full wallet and account names on hover over the part that opens the switcher', () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ alianName: 'WWWWWWWWWWWWWWWWWWWW' }));
    vi.mocked(useCurrentAccount).mockReturnValue({ ...account, alianName: 'MMMMMMMMMMMMMMMMMMMM' });
    render(<AccountSelect />);

    // The open button lies over the names, so the hover lands on it.
    const card = screen.getByTestId('account-select');
    expect(card.getAttribute('title')).toBe('WWWWWWWWWWWWWWWWWWWW\nMMMMMMMMMMMMMMMMMMMM');
    // Its accessible name stays as it was.
    expect(card.getAttribute('aria-label')).toBe(
      'account_switcher_open_label(MMMMMMMMMMMMMMMMMMMM|WWWWWWWWWWWWWWWWWWWW)'
    );
  });

  it('labels the copy control with the account it copies', () => {
    render(<AccountSelect />);

    expect(screen.getByTestId('account-select-copy').getAttribute('aria-label')).toBe(
      'account_switcher_copy_address_label(Account 2)'
    );
  });

  it('tags the wallet from the recovery state the home screen fetched, not the stale snapshot', () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery('seed-only-restored') }));
    const { rerender } = render(<AccountSelect recoveryState={recovery('migrated')} />);

    expect(screen.getByTestId('account-select-tag-archived').textContent).toBe('wallet_tag_archived');
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(1);

    // And the other way: a snapshot that says archived does not outlive a fresher state.
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery('migrated') }));
    rerender(<AccountSelect recoveryState={recovery('clean')} />);
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(0);
  });

  it('falls back to the snapshot when no fresh state was given', () => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery('migrated') }));
    render(<AccountSelect />);

    expect(screen.getByTestId('account-select-tag-archived')).toBeTruthy();
  });

  it.each(['seed-only-restored', 'migrating'] as const)('gives a %s wallet no tag', (status) => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery(status) }));
    const { rerender } = render(<AccountSelect />);
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(0);

    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ qbitRecovery: recovery('clean') }));
    rerender(<AccountSelect recoveryState={recovery(status)} />);
    expect(screen.queryAllByTestId(/^account-select-tag-/)).toHaveLength(0);
  });

  it.each([
    [KeyringType.ReadonlyKeyring, 'account-select-tag-read-only', 'wallet_tag_read_only'],
    [KeyringType.WatchAddressKeyring, 'account-select-tag-read-only', 'wallet_tag_read_only'],
    [KeyringType.ColdWalletKeyring, 'account-select-tag-cold', 'linked_to_cold_wallet']
  ])('tags a %s wallet', (type, testId, label) => {
    vi.mocked(useCurrentKeyring).mockReturnValue(keyring({ type }));
    render(<AccountSelect />);

    expect(screen.getByTestId(testId).textContent).toBe(label);
  });
});
