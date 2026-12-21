import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { browserTabsCreate } from '@/background/webapi/browser';
import BuyTabScreen from '@/ui/pages/Main/BuyTabScreen';
import { useIsUnlocked } from '@qbit/wallet-state';
import { ChainType } from '@qbit/wallet-types';

vi.mock('@/background/webapi/browser', () => ({ browserTabsCreate: vi.fn().mockResolvedValue({}) }));
vi.mock('@qbit/wallet-state', () => ({
  useChainType: () => ChainType.QBIT_MAINNET,
  useIsUnlocked: vi.fn(() => true),
  useI18n: () => ({ locale: 'en', t: (key: string) => key })
}));
vi.mock('@/ui/components/NavTabBar', () => ({ NavTabBar: () => null }));
vi.mock('@/ui/components', () => {
  const Wrapper = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Layout: Wrapper,
    Content: Wrapper,
    Footer: Wrapper,
    Header: () => null,
    Text: () => null,
    Button: ({
      text,
      disabled,
      loading,
      onClick
    }: {
      text: string;
      disabled: boolean;
      loading: boolean;
      onClick: () => void;
    }) => (
      <button disabled={disabled || loading} onClick={onClick}>
        {text}
      </button>
    )
  };
});

const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const enter = (amount: string) => fireEvent.change(screen.getByTestId('buy-amount'), { target: { value: amount } });
const proceed = () => fireEvent.click(screen.getByText('buy_continue'));

describe('Buy tab', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('only retrieves public prices, keeps drafts separate, and hands off just the active form', async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ asOf: Date.now(), wqbtUsd: 0.125 }));
    vi.stubGlobal('fetch', request);
    render(<BuyTabScreen />);
    await screen.findByText('$0.125');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['buy_swap', 'buy_bridge']);
    fireEvent.change(screen.getByTestId('buy-coin'), { target: { value: 'usdc-base' } });
    enter('1.0000009');
    proceed();
    expect(browserTabsCreate).not.toHaveBeenCalled();
    enter('25.50');
    const launch = async (url: string) => {
      proceed();
      expect(browserTabsCreate).toHaveBeenLastCalledWith({ url, active: true });
      await waitFor(() => expect(screen.getByText('buy_continue').hasAttribute('disabled')).toBe(false));
    };
    await launch('https://qbit.org/buy?coin=usdc-base&send=25.50');
    fireEvent.keyDown(screen.getByTestId('buy-swap'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('buy-bridge'));
    expect((screen.getByTestId('buy-amount') as HTMLInputElement).value).toBe('');
    click('buy-direction');
    enter('.00000001');
    await launch('https://qbit.org/bridge?direction=deposit&amount=0.00000001');
    fireEvent.keyDown(screen.getByTestId('buy-bridge'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByTestId('buy-swap'));
    expect((screen.getByTestId('buy-amount') as HTMLInputElement).value).toBe('25.50');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('https://qbit.org/wallet/buy.json', {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: expect.any(AbortSignal)
    });
  });

  it('keeps the handoff available offline, handles a tab error and clears the draft on lock', async () => {
    const request = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', request);
    const { rerender } = render(<BuyTabScreen />);
    await screen.findByText('buy_price_on_site');
    enter('25');
    vi.mocked(browserTabsCreate).mockRejectedValueOnce(new Error('tab blocked'));
    proceed();
    await screen.findByText('buy_open_error');
    vi.mocked(useIsUnlocked).mockReturnValueOnce(false);
    rerender(<BuyTabScreen />);
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    rerender(<BuyTabScreen />);
    await screen.findByText('buy_price_on_site');
    expect((screen.getByTestId('buy-amount') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('buy_open_error')).toBeNull();
  });
});
