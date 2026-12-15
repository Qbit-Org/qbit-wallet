import type { CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { copyToClipboard as writeClipboard } from '@/ui/utils';
import { p2mrAddressFromRoot, parseQbitUri as parseProtocolQbitUri } from '@qbit-oss/protocol';
import { parseQbitUri } from '@qbit/wallet-shared';
import type {
  QbitCounterProvenance,
  QbitReceiveAddressState,
  QbitReceiveState,
  QbitSignatureBudgetState
} from '@qbit/wallet-shared';
import { useAccountAddress, useChain, useCurrentAccount, useI18n, useTools, useWallet } from '@qbit/wallet-state';

import ReceiveScreen from './index';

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

  return {
    Column: Container,
    Content: Container,
    Header: ({ title }: { title?: string }) => React.createElement('header', null, title),
    Icon: () => React.createElement('span', { 'data-testid': 'icon' }),
    Layout: Container,
    Row: Container,
    Text: ({ text }: { text?: string }) => React.createElement('span', null, text)
  };
});

vi.mock('@/ui/utils', async () => ({
  copyToClipboard: vi.fn(),
  shortAddress: (address = '', length = 8) =>
    address.length > length * 2 ? `${address.slice(0, length)}...${address.slice(-length)}` : address,
  // The real helper: the screen's toasts and alerts depend on what it makes of a rejection.
  walletErrorMessage: (await vi.importActual<typeof import('@/ui/utils')>('@/ui/utils')).walletErrorMessage
}));

vi.mock('@/shared/constant', () => ({
  IMAGE_SOURCE_MAP: { qbitMainnet: 'mainnet.svg', qbitTestnet: 'testnet.svg' }
}));

vi.mock('qrcode.react', async () => {
  const React = await import('react');
  return {
    default: ({ value }: { value: string }) =>
      React.createElement('div', { 'data-testid': 'qrcode-value', 'data-value': value })
  };
});

vi.mock('@qbit/wallet-state', () => ({
  useAccountAddress: vi.fn(),
  useChain: vi.fn(),
  useCurrentAccount: vi.fn(),
  useI18n: vi.fn(),
  useQbitUnit: () => 'QBT',
  useTools: vi.fn(),
  useWallet: vi.fn()
}));

function addressState(
  index: number,
  state: QbitSignatureBudgetState,
  provenance: QbitCounterProvenance,
  used: boolean
): QbitReceiveAddressState {
  const remaining = { normal: 900, warning: 200, critical: 20, exhausted: 0 }[state];
  return {
    index,
    address: p2mrAddressFromRoot(
      Uint8Array.from({ length: 32 }, (_, byte) => (byte === 31 ? index + 1 : 0)),
      'mainnet'
    ),
    used,
    signatureCounter: {
      count: 1000 - remaining,
      limit: 1000,
      remaining,
      state,
      provenance,
      knownOnChainSignatures: provenance === 'restored-floor' ? 12 : 0
    }
  };
}

function receiveState(overrides: Partial<QbitReceiveState> = {}): QbitReceiveState {
  return {
    network: 'mainnet',
    current: addressState(0, 'normal', 'local', false),
    previous: [
      addressState(1, 'warning', 'local', true),
      addressState(2, 'critical', 'restored-floor', false),
      addressState(3, 'exhausted', 'restored-floor', true)
    ],
    gap: {
      limit: 20,
      highestUsedIndex: 1,
      trailingUnusedCount: 2,
      remainingIntentCapacity: 18,
      canCreate: true
    },
    activityStatus: 'live',
    floorsPending: false,
    concurrentInstanceHint: false,
    ...overrides
  };
}

function expandPreviousAddresses() {
  const toggle = screen.queryByTestId('previous-addresses-toggle');
  if (toggle?.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
}

describe('ReceiveScreen custody flow', () => {
  const ensureQbitReceiveIntent = vi.fn();
  const createQbitReceiveIntent = vi.fn();
  const getQbitReceiveState = vi.fn();
  const copyToClipboard = vi.mocked(writeClipboard);
  const toastError = vi.fn();
  const toastWarning = vi.fn();
  let chain: { enum: string; icon: 'qbitMainnet' | 'qbitTestnet' };

  beforeEach(() => {
    vi.clearAllMocks();
    copyToClipboard.mockReset().mockResolvedValue(undefined);
    chain = { enum: 'QBIT_MAINNET', icon: 'qbitMainnet' };
    const initialState = receiveState();
    ensureQbitReceiveIntent.mockResolvedValue(initialState);
    createQbitReceiveIntent.mockResolvedValue(initialState);
    getQbitReceiveState.mockResolvedValue(initialState);
    vi.mocked(useAccountAddress).mockReturnValue(initialState.current!.address);
    vi.mocked(useChain).mockImplementation(() => chain as any);
    vi.mocked(useCurrentAccount).mockReturnValue({
      key: 'keyring_0#0',
      pubkey: 'pubkey-0',
      p2mr: true,
      alianName: 'Primary'
    } as any);
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string, ...args: string[]) => (args.length ? `${key}(${args.join(',')})` : key)
    } as any);
    vi.mocked(useTools).mockReturnValue({
      copyToClipboard,
      toastError,
      toastWarning
    } as any);
    vi.mocked(useWallet).mockReturnValue({
      ensureQbitReceiveIntent,
      createQbitReceiveIntent,
      getQbitReceiveState
    } as any);
  });

  afterEach(() => {
    cleanup();
  });

  it('ensures without creating on repeated renders and visits', async () => {
    const first = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    first.rerender(<ReceiveScreen />);
    expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(1);
    expect(createQbitReceiveIntent).not.toHaveBeenCalled();

    first.unmount();
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(2);
    expect(createQbitReceiveIntent).not.toHaveBeenCalled();
  });

  it('creates exactly one intent only from New Address', async () => {
    const initial = receiveState();
    const next = receiveState({
      current: addressState(4, 'normal', 'local', false),
      previous: [initial.current!, ...initial.previous]
    });
    createQbitReceiveIntent.mockResolvedValue(next);
    render(<ReceiveScreen />);

    await screen.findByTestId('receive-qr');
    fireEvent.click(await screen.findByTestId('new-address'));

    await waitFor(() =>
      expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(`qbit:${next.current!.address}`)
    );
    expect(createQbitReceiveIntent).toHaveBeenCalledTimes(1);
    expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(1);
  });

  it('reloads for the account New Address selects and clears the amount', async () => {
    const initial = receiveState();
    const next = receiveState({
      current: addressState(4, 'normal', 'local', false),
      previous: [initial.current!, ...initial.previous]
    });
    let account = {
      key: 'keyring_0#0',
      pubkey: 'pubkey-0',
      p2mr: true,
      alianName: 'Primary'
    };
    let resolveCreate!: (state: QbitReceiveState) => void;
    vi.mocked(useCurrentAccount).mockImplementation(() => account as any);
    ensureQbitReceiveIntent.mockResolvedValueOnce(initial).mockResolvedValueOnce(next);
    createQbitReceiveIntent.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve;
      })
    );
    const view = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    fireEvent.change(screen.getByLabelText('qbit_receive_amount_optional'), {
      target: { value: '1.25' }
    });

    fireEvent.click(screen.getByTestId('new-address'));
    account = { ...account, key: 'keyring_0#4', pubkey: 'pubkey-4' };
    view.rerender(<ReceiveScreen />);
    await act(async () => {
      resolveCreate(next);
    });

    await waitFor(() =>
      expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(`qbit:${next.current!.address}`)
    );
    expect((screen.getByLabelText('qbit_receive_amount_optional') as HTMLInputElement).value).toBe('');
    expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(2);
    expect(createQbitReceiveIntent).toHaveBeenCalledTimes(1);
  });

  it('reloads the receive state after a refused New Address and keeps the error', async () => {
    ensureQbitReceiveIntent
      .mockResolvedValueOnce(receiveState())
      .mockResolvedValueOnce(receiveState({ current: addressState(0, 'normal', 'local', true) }));
    createQbitReceiveIntent.mockRejectedValueOnce(new Error('The new receive address already has activity'));
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    expect(screen.queryByTestId('current-address-used-warning')).toBeNull();

    fireEvent.click(screen.getByTestId('new-address'));

    expect(await screen.findByTestId('current-address-used-warning')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('already has activity');
    expect(toastError).toHaveBeenCalledWith('The new receive address already has activity');
    expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(2);
  });

  // Rejections reach the page as plain objects, not Errors: the toast and the
  // alert under the address show their message, or unknown_error, and never
  // "[object Object]".
  describe.each([
    [
      'a plain rejection with a message',
      { code: -32603, message: 'Receive state unavailable' },
      'Receive state unavailable'
    ],
    ['a plain rejection without a message', { code: -32603 }, 'unknown_error']
  ])('a refused receive call, %s', (_name, rejection, shown) => {
    const shownOnly = () => {
      expect(toastError.mock.calls.map(([text]) => text)).toEqual([shown]);
      expect(toastError).not.toHaveBeenCalledWith('[object Object]');
    };
    const alertText = () => screen.getByRole('alert').querySelector('span')?.textContent;
    const retry = () => fireEvent.click(screen.getByRole('button', { name: 'qbit_receive_retry' }));

    it('shows it under the address when the first load is refused', async () => {
      ensureQbitReceiveIntent.mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);

      await waitFor(() => expect(alertText()).toBe(shown));
      expect(screen.getByRole('alert').textContent).not.toContain('[object Object]');
      expect(screen.queryByTestId('receive-qr')).toBeNull();
      expect(toastError).not.toHaveBeenCalled();
    });

    it('shows it under the address when Retry after a refused first load is refused', async () => {
      ensureQbitReceiveIntent.mockRejectedValueOnce(new Error('Explorer unavailable')).mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);
      await waitFor(() => expect(alertText()).toBe('Explorer unavailable'));

      retry();

      await waitFor(() => expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(alertText()).toBe(shown));
      expect(screen.getByRole('alert').textContent).not.toContain('[object Object]');
      expect(toastError).not.toHaveBeenCalled();
    });

    it('shows it under the address when Retry after a refused New Address is refused', async () => {
      createQbitReceiveIntent.mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);
      await screen.findByTestId('receive-qr');
      fireEvent.click(screen.getByTestId('new-address'));
      await waitFor(() => expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(alertText()).toBe(shown));
      ensureQbitReceiveIntent.mockRejectedValueOnce(rejection);

      retry();

      await waitFor(() => expect(ensureQbitReceiveIntent).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(alertText()).toBe(shown));
      expect(screen.getByRole('alert').textContent).not.toContain('[object Object]');
      // The one toast is New Address's own.
      shownOnly();
    });

    it('shows it for New Address, as a toast and under the address', async () => {
      createQbitReceiveIntent.mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);
      await screen.findByTestId('receive-qr');

      fireEvent.click(screen.getByTestId('new-address'));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      shownOnly();
      expect(screen.getByRole('alert').textContent).toContain(shown);
    });

    it('shows it when the refresh before copying a previous address is refused', async () => {
      ensureQbitReceiveIntent.mockResolvedValueOnce(receiveState()).mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);
      await screen.findByTestId('receive-qr');

      expandPreviousAddresses();
      fireEvent.click(screen.getByRole('button', { name: 'copy_address 1' }));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      shownOnly();
      expect(copyToClipboard).not.toHaveBeenCalled();
    });

    it('shows it when the refresh before copying the current address is refused', async () => {
      ensureQbitReceiveIntent.mockResolvedValueOnce(receiveState()).mockRejectedValueOnce(rejection);
      render(<ReceiveScreen />);
      await screen.findByTestId('receive-qr');

      fireEvent.click(screen.getByLabelText('copy_address'));

      await waitFor(() => expect(toastError).toHaveBeenCalled());
      shownOnly();
      expect(copyToClipboard).not.toHaveBeenCalled();
    });
  });

  it('keeps the amount when New Address leaves the selected address on screen', async () => {
    createQbitReceiveIntent.mockResolvedValueOnce(receiveState());
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    fireEvent.change(screen.getByLabelText('qbit_receive_amount_optional'), {
      target: { value: '1.25' }
    });

    fireEvent.click(screen.getByTestId('new-address'));

    await waitFor(() => expect(createQbitReceiveIntent).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((screen.getByTestId('new-address') as HTMLButtonElement).disabled).toBe(false));
    expect((screen.getByLabelText('qbit_receive_amount_optional') as HTMLInputElement).value).toBe('1.25');
  });

  it("hides the previous account's address while loading the newly selected account's", async () => {
    let account = {
      key: 'keyring_0#0',
      pubkey: 'pubkey-0',
      p2mr: true,
      alianName: 'Primary'
    };
    let resolveSelected!: (state: QbitReceiveState) => void;
    vi.mocked(useCurrentAccount).mockImplementation(() => account as any);
    ensureQbitReceiveIntent.mockResolvedValueOnce(receiveState()).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSelected = resolve;
      })
    );
    const view = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    account = { ...account, key: 'keyring_0#2', pubkey: 'pubkey-2' };
    view.rerender(<ReceiveScreen />);

    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.getByTestId('receive-loading')).toBeTruthy();

    const selectedState = receiveState({ current: addressState(2, 'critical', 'restored-floor', false) });
    await act(async () => {
      resolveSelected(selectedState);
    });
    await screen.findByTestId('receive-qr');
    expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(
      `qbit:${selectedState.current!.address}`
    );
    expect(createQbitReceiveIntent).not.toHaveBeenCalled();
  });

  it('re-enables copy when the account changes while a copy is checking', async () => {
    let account = {
      key: 'keyring_0#0',
      pubkey: 'pubkey-0',
      p2mr: true,
      alianName: 'Primary'
    };
    let resolveCopyCheck!: (state: QbitReceiveState) => void;
    vi.mocked(useCurrentAccount).mockImplementation(() => account as any);
    const selectedState = receiveState({ current: addressState(2, 'normal', 'local', false) });
    ensureQbitReceiveIntent
      .mockResolvedValueOnce(receiveState())
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCopyCheck = resolve;
        })
      )
      .mockResolvedValueOnce(selectedState);
    const view = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    fireEvent.click(screen.getByLabelText('copy_address'));
    expect((screen.getByLabelText('copy_address') as HTMLButtonElement).disabled).toBe(true);
    account = { ...account, key: 'keyring_0#2', pubkey: 'pubkey-2' };
    view.rerender(<ReceiveScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(
        `qbit:${selectedState.current!.address}`
      )
    );

    expect((screen.getByLabelText('copy_address') as HTMLButtonElement).disabled).toBe(false);
    await act(async () => {
      resolveCopyCheck(receiveState());
    });
    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it('keeps a used selected address on screen with the reuse note', async () => {
    ensureQbitReceiveIntent.mockResolvedValue(receiveState({ current: addressState(0, 'normal', 'local', true) }));
    render(<ReceiveScreen />);

    const note = await screen.findByTestId('current-address-used-warning');
    expect(note.textContent).toBe('qbit_receive_reuse_warning');
    // A used address is an ordinary state: the note is advice without the
    // warning's fill, and copying the address shown as used raises no warning.
    expect(note.className).toBe('receive-notice reuse');
    fireEvent.click(screen.getByLabelText('copy_address'));
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledTimes(1));
    expect(toastWarning).not.toHaveBeenCalled();
    expect(screen.getByTestId('receive-qr')).toBeTruthy();
    expect((screen.getByTestId('new-address') as HTMLButtonElement).disabled).toBe(false);
    expect(createQbitReceiveIntent).not.toHaveBeenCalled();
  });

  it('offers New Address when the selected address cannot be offered', async () => {
    const initial = receiveState();
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({
        current: null,
        previous: [addressState(0, 'exhausted', 'local', true), ...initial.previous]
      })
    );
    render(<ReceiveScreen />);

    expect(await screen.findByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
    fireEvent.click(screen.getByTestId('new-address'));

    await waitFor(() => expect(createQbitReceiveIntent).toHaveBeenCalledTimes(1));
  });

  it('points to New Address, not a full gap, when New Address is offered', async () => {
    const initial = receiveState();
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({
        current: null,
        previous: [addressState(0, 'exhausted', 'local', true), ...initial.previous]
      })
    );
    render(<ReceiveScreen />);

    const notice = await screen.findByTestId('no-safe-receive-address');
    expect(notice.textContent).toContain('qbit_receive_no_safe_new_address');
    expect(screen.queryByText('qbit_receive_no_safe')).toBeNull();
    expect(screen.queryByTestId('gap-limit-warning')).toBeNull();
    expect(screen.getByTestId('new-address')).toBeTruthy();
  });

  it('keeps the gap-full notice when New Address is not offered', async () => {
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({
        current: null,
        previous: [addressState(19, 'exhausted', 'restored-floor', true)],
        gap: {
          limit: 20,
          highestUsedIndex: -1,
          trailingUnusedCount: 20,
          remainingIntentCapacity: 0,
          canCreate: false
        }
      })
    );
    render(<ReceiveScreen />);

    expect(await screen.findByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.getByText('qbit_receive_no_safe')).toBeTruthy();
    expect(screen.queryByText('qbit_receive_no_safe_new_address')).toBeNull();
    expect(screen.getByTestId('gap-limit-warning')).toBeTruthy();
    expect(screen.queryByTestId('new-address')).toBeNull();
  });

  it('hides stale receive state while switching networks', async () => {
    let resolveTestnet!: (state: QbitReceiveState) => void;
    ensureQbitReceiveIntent.mockResolvedValueOnce(receiveState()).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveTestnet = resolve;
      })
    );
    const view = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    chain = { enum: 'QBIT_TESTNET4', icon: 'qbitTestnet' };
    view.rerender(<ReceiveScreen />);

    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.getByTestId('receive-loading')).toBeTruthy();

    const testnetState = receiveState({
      network: 'testnet4',
      current: addressState(9, 'normal', 'local', false)
    });
    await act(async () => {
      resolveTestnet(testnetState);
    });
    await screen.findByTestId('receive-qr');
    expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(`qbit:${testnetState.current!.address}`);
  });

  it('does not copy an old-network address when the network changes during refresh', async () => {
    let resolveRefresh!: (state: QbitReceiveState) => void;
    const mainnetState = receiveState();
    const testnetState = receiveState({
      network: 'testnet4',
      current: addressState(8, 'normal', 'local', false)
    });
    ensureQbitReceiveIntent
      .mockResolvedValueOnce(mainnetState)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
      )
      .mockResolvedValueOnce(testnetState);
    const view = render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    fireEvent.click(screen.getByLabelText('copy_address'));
    chain = { enum: 'QBIT_TESTNET4', icon: 'qbitTestnet' };
    view.rerender(<ReceiveScreen />);
    await waitFor(() =>
      expect(screen.getByTestId('qrcode-value').getAttribute('data-value')).toBe(
        `qbit:${testnetState.current!.address}`
      )
    );

    await act(async () => {
      resolveRefresh(mainnetState);
    });
    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it('keeps payment details in the QR while the main action copies only the full address', async () => {
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    const currentAddress = receiveState().current?.address;
    if (!currentAddress) throw new Error('missing current-address fixture');
    expect(screen.getByText(currentAddress)).toBeTruthy();
    expect(screen.getByLabelText('copy_address')).toBe(screen.getByTestId('copy-receive-address'));
    expect(document.querySelector('.receive-address-row button')).toBeNull();
    for (const address of receiveState().previous) expect(screen.getByText(address.address)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('qbit_receive_amount_optional'), {
      target: { value: '1.25000000' }
    });
    fireEvent.change(screen.getByLabelText('qbit_receive_label_optional'), {
      target: { value: 'Coffee & croissant' }
    });

    const uri = screen.getByTestId('qrcode-value').getAttribute('data-value')!;
    expect(parseQbitUri(uri)).toEqual({
      address: receiveState().current!.address,
      amount: '1.25000000',
      label: 'Coffee & croissant'
    });
    expect(parseProtocolQbitUri(uri, 'mainnet')).toMatchObject({
      address: receiveState().current!.address,
      network: 'mainnet',
      amount: '1.25000000',
      label: 'Coffee & croissant'
    });

    fireEvent.click(screen.getByTestId('copy-receive-address'));
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(currentAddress));
    expect(copyToClipboard).not.toHaveBeenCalledWith(uri);

    fireEvent.change(screen.getByLabelText('qbit_receive_amount_optional'), {
      target: { value: '01.0' }
    });
    expect(screen.queryByTestId('qrcode-value')).toBeNull();
    expect(screen.getByTestId('receive-qr-invalid')).toBeTruthy();
    const copyButton = screen.getByTestId('copy-receive-address') as HTMLButtonElement;
    expect(copyButton.disabled).toBe(false);
    copyToClipboard.mockClear();
    fireEvent.click(copyButton);
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(currentAddress));
  });

  it('shows copied only after the clipboard succeeds and resets three seconds after the latest copy', async () => {
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    const button = screen.getByLabelText('copy_address') as HTMLButtonElement;
    const label = () => button.querySelector('.receive-copy-label')?.getAttribute('data-copied');
    let finishCopy: () => void = () => undefined;
    copyToClipboard.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishCopy = resolve;
      })
    );
    vi.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.click(button);
      });
      expect(button.disabled).toBe(true);
      expect(label()).toBe('false');
      await act(async () => {
        finishCopy();
      });
      expect(button.disabled).toBe(false);
      expect(label()).toBe('true');
      expect(button.querySelector('.receive-copy-label > span[aria-hidden="false"]')?.textContent).toBe(
        'qbit_receive_address_copied'
      );
      act(() => vi.advanceTimersByTime(2_000));
      await act(async () => {
        fireEvent.click(button);
      });
      act(() => vi.advanceTimersByTime(2_999));
      expect(label()).toBe('true');
      act(() => vi.advanceTimersByTime(1));
      expect(label()).toBe('false');
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it('does not show copied when the clipboard write fails', async () => {
    copyToClipboard.mockRejectedValueOnce(new Error('Clipboard unavailable'));
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    const button = screen.getByLabelText('copy_address') as HTMLButtonElement;
    fireEvent.click(button);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Clipboard unavailable'));
    expect(button.querySelector('.receive-copy-label')?.getAttribute('data-copied')).toBe('false');
    expect(button.disabled).toBe(false);
  });

  it('warns before copying when activity appeared on the current address', async () => {
    const initialState = receiveState();
    const observedCurrent = { ...initialState.current!, used: true };
    ensureQbitReceiveIntent
      .mockResolvedValueOnce(initialState)
      .mockResolvedValueOnce(receiveState({ current: observedCurrent }));
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    expect(screen.queryByTestId('current-address-used-warning')).toBeNull();

    fireEvent.click(screen.getByLabelText('copy_address'));

    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith('qbit_receive_reuse_warning'));
    expect(copyToClipboard).toHaveBeenCalledWith(initialState.current!.address);
    expect(screen.getByTestId('current-address-used-warning')).toBeTruthy();
  });

  it('omits approximate signature counts for every receive address while keeping low-budget warnings', async () => {
    ensureQbitReceiveIntent.mockResolvedValueOnce(
      receiveState({
        previous: [
          addressState(1, 'normal', 'local', true),
          addressState(2, 'warning', 'local', false),
          addressState(3, 'critical', 'local', false),
          addressState(4, 'exhausted', 'local', true)
        ]
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    expect(screen.queryByTestId('budget-state-normal')).toBeNull();
    expect(screen.queryByTestId('counter-provenance-local')).toBeNull();
    expect(screen.queryByTestId('counter-provenance-restored-floor')).toBeNull();
    expect(screen.queryByText('qbit_receive_local_counter_help')).toBeNull();
    expect(screen.getByText('receive QBT')).toBeTruthy();
    expect(screen.queryByTestId('signing-details')).toBeNull();
    expect(screen.queryByText(/qbit_receive_budget_available/)).toBeNull();
    for (const state of ['warning', 'critical', 'exhausted']) {
      expect(screen.getByTestId(`budget-state-${state}`)).toBeTruthy();
    }
    expect(screen.getByText('qbit_receive_budget_exhausted')).toBeTruthy();
  });

  it('does not show a previous-address section when there are no previous addresses', async () => {
    ensureQbitReceiveIntent.mockResolvedValueOnce(receiveState({ previous: [] }));
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    expect(screen.queryByTestId('previous-addresses-toggle')).toBeNull();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it.each([1, 3, 6])('previews one of %s previous addresses and reveals the full list on request', async (count) => {
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({ previous: Array.from({ length: count }, (_, i) => addressState(i + 1, 'normal', 'local', false)) })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    const toggle = screen.getByTestId('previous-addresses-toggle');
    expect(toggle.textContent).toBe('qbit_receive_show_previous');
    expect(document.querySelectorAll('.receive-previous-preview article')).toHaveLength(1);
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(document.querySelector('.receive-preview-card')?.hasAttribute('inert')).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('article')).toHaveLength(count);
    expect(document.querySelector('.receive-preview-card')?.hasAttribute('inert')).toBe(false);
    expandPreviousAddresses();
    fireEvent.click(screen.getByRole('button', { name: `copy_address ${count}` }));
    await waitFor(() =>
      expect(copyToClipboard).toHaveBeenCalledWith(addressState(count, 'normal', 'local', false).address)
    );
    const hide = screen.getByTestId('previous-addresses-hide');
    expect(hide.textContent).toBe('qbit_receive_hide_previous');
    fireEvent.click(hide);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it('collapses previous addresses again when switching accounts', async () => {
    const state = receiveState({
      previous: Array.from({ length: 5 }, (_, i) => addressState(i + 1, 'normal', 'local', false))
    });
    ensureQbitReceiveIntent.mockResolvedValue(state);
    const view = render(<ReceiveScreen />);
    fireEvent.click(await screen.findByTestId('previous-addresses-toggle'));
    expect(screen.getAllByRole('article')).toHaveLength(5);
    vi.mocked(useCurrentAccount).mockReturnValue({
      key: 'keyring_0#8', pubkey: 'pubkey-8', p2mr: true
    } as ReturnType<typeof useCurrentAccount>);
    view.rerender(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    expect(screen.getByTestId('previous-addresses-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it('keeps low-budget badges visible on restored floors while hiding their normal claim', async () => {
    ensureQbitReceiveIntent.mockResolvedValueOnce(
      receiveState({
        previous: [
          addressState(1, 'warning', 'local', true),
          addressState(2, 'critical', 'restored-floor', false),
          addressState(3, 'exhausted', 'restored-floor', true),
          addressState(4, 'normal', 'restored-floor', false)
        ]
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    for (const state of ['warning', 'critical', 'exhausted']) {
      expect(screen.getAllByTestId(`budget-state-${state}`).length).toBeGreaterThan(0);
    }
    // No address claims a "Normal" budget, and only a restored floor names
    // where its count comes from.
    expect(screen.queryByTestId('budget-state-normal')).toBeNull();
    expect(screen.queryByTestId('counter-provenance-local')).toBeNull();
    expect(screen.getAllByTestId('counter-provenance-restored-floor')).toHaveLength(3);
    // One plain line per restored-floor address, with the chain floor.
    const restoredDetails = screen.getAllByTestId('restored-floor-budget-details');
    expect(restoredDetails).toHaveLength(3);
    restoredDetails.forEach((details) => expect(details.textContent).toBe('qbit_receive_restored_count(12+)'));
    expect(screen.queryByText('qbit_recovery_status_migrating')).toBeNull();
    expect(screen.queryByText('qbit_counter_confidence_chain_floor_only')).toBeNull();
    expect(screen.queryByText('qbit_known_onchain_usage_lower_bound(12+)')).toBeNull();
    expect(screen.queryByText('qbit_receive_budget_available(12)')).toBeNull();

    expandPreviousAddresses();
    const exhaustedCopy = screen.getByRole('button', { name: 'copy_address 3' });
    expect((exhaustedCopy as HTMLButtonElement).disabled).toBe(true);

    // Address 1 is shown as used, so copying it raises no warning.
    expandPreviousAddresses();
    fireEvent.click(screen.getByRole('button', { name: 'copy_address 1' }));
    await waitFor(() => expect(copyToClipboard).toHaveBeenCalledWith(receiveState().previous[0].address));
    expect(toastWarning).not.toHaveBeenCalled();
  });

  it('warns before copying when activity appeared on a previous address', async () => {
    const initialState = receiveState();
    const unusedPrevious = initialState.previous.find((address) => !address.used);
    if (!unusedPrevious) throw new Error('missing unused previous-address fixture');
    ensureQbitReceiveIntent.mockResolvedValueOnce(initialState).mockResolvedValueOnce(
      receiveState({
        previous: initialState.previous.map((address) =>
          address === unusedPrevious ? { ...address, used: true } : address
        )
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    expandPreviousAddresses();
    fireEvent.click(screen.getByRole('button', { name: `copy_address ${unusedPrevious.index}` }));

    await waitFor(() => expect(toastWarning).toHaveBeenCalledWith('qbit_receive_reuse_warning'));
    expect(copyToClipboard).toHaveBeenCalledWith(unusedPrevious.address);
  });

  it('blocks a previous address that became exhausted before copy', async () => {
    const initialState = receiveState();
    const selected = initialState.previous[1];
    if (!selected) throw new Error('missing previous-address fixture');
    ensureQbitReceiveIntent.mockResolvedValueOnce(initialState).mockResolvedValueOnce(
      receiveState({
        previous: [
          initialState.previous[0],
          addressState(selected.index, 'exhausted', 'restored-floor', selected.used),
          initialState.previous[2]
        ]
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    expandPreviousAddresses();
    fireEvent.click(screen.getByRole('button', { name: 'copy_address 2' }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('qbit_receive_exhausted_copy_blocked'));
    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'qbit_receive_no_safe_new_address'],
    [false, 'qbit_receive_no_safe']
  ])('refuses to copy a current address gone after the refresh (canCreate %s)', async (canCreate, message) => {
    const initialState = receiveState();
    // A recovery sweep now pays the address, so it is neither current nor listed.
    ensureQbitReceiveIntent.mockResolvedValueOnce(initialState).mockResolvedValueOnce(
      receiveState({
        current: null,
        gap: { ...initialState.gap, canCreate }
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    fireEvent.click(screen.getByLabelText('copy_address'));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(message));
    expect(copyToClipboard).not.toHaveBeenCalled();
    expect(screen.getByTestId('no-safe-receive-address').textContent).toContain(message);
  });

  it('blocks a current address that became exhausted and offers New Address instead', async () => {
    const initialState = receiveState();
    const exhaustedCurrent = addressState(0, 'exhausted', 'local', false);
    ensureQbitReceiveIntent.mockResolvedValueOnce(initialState).mockResolvedValueOnce(
      receiveState({
        current: null,
        previous: [exhaustedCurrent, ...initialState.previous]
      })
    );
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');

    fireEvent.click(screen.getByLabelText('copy_address'));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('qbit_receive_exhausted_copy_blocked'));
    expect(copyToClipboard).not.toHaveBeenCalled();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.getByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.getByTestId('new-address')).toBeTruthy();
  });

  it('offers no receive address until restored counter reconstruction completes', async () => {
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({
        current: null,
        previous: [],
        floorsPending: true,
        gap: {
          limit: 20,
          highestUsedIndex: -1,
          trailingUnusedCount: 0,
          remainingIntentCapacity: 20,
          canCreate: false
        }
      })
    );
    render(<ReceiveScreen />);

    expect(await screen.findByTestId('floors-pending-warning')).toBeTruthy();
    expect(screen.getByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.queryByTestId('gap-limit-warning')).toBeNull();
    expect(createQbitReceiveIntent).not.toHaveBeenCalled();
  });

  it('offers no receive address and blocks copy when activity refresh is unavailable', async () => {
    const initial = receiveState();
    const cached = receiveState({
      activityStatus: 'cached',
      gap: { ...initial.gap, canCreate: false }
    });
    ensureQbitReceiveIntent.mockResolvedValueOnce(cached);
    render(<ReceiveScreen />);

    expect(await screen.findByTestId('activity-cached-warning')).toBeTruthy();
    expect(screen.getByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.queryByText('qbit_receive_previous')).toBeNull();

    ensureQbitReceiveIntent.mockResolvedValueOnce(initial).mockResolvedValueOnce(cached);
    cleanup();
    render(<ReceiveScreen />);
    await screen.findByTestId('receive-qr');
    fireEvent.click(screen.getByLabelText('copy_address'));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('qbit_receive_activity_cached'));
    expect(copyToClipboard).not.toHaveBeenCalled();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
  });

  it('never suggests an exhausted address when the restoration gap is full', async () => {
    ensureQbitReceiveIntent.mockResolvedValue(
      receiveState({
        current: null,
        previous: [addressState(19, 'exhausted', 'restored-floor', true)],
        gap: {
          limit: 20,
          highestUsedIndex: -1,
          trailingUnusedCount: 20,
          remainingIntentCapacity: 0,
          canCreate: false
        }
      })
    );
    render(<ReceiveScreen />);

    expect(await screen.findByTestId('no-safe-receive-address')).toBeTruthy();
    expect(screen.getByTestId('gap-limit-warning')).toBeTruthy();
    expect(screen.queryByTestId('receive-qr')).toBeNull();
    expect(screen.queryByTestId('new-address')).toBeNull();
    expandPreviousAddresses();
    expect((screen.getByRole('button', { name: 'copy_address 19' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
