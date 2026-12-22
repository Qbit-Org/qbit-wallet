import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { browserTabsCreate } from '@/background/webapi/browser';
import BuyTabScreen from '@/ui/pages/Main/BuyTabScreen';
import { parseQuote } from '@/ui/pages/Main/BuyTabScreen/quote';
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
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('keeps drafts separate and hands off only the active form before the quote delay', async () => {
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

  const advance = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };
  const quoteUrl = 'https://qbit.org/wallet/quote.json';
  const start = () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValueOnce(Response.json({ asOf: Date.now(), wqbtUsd: 0.125 }));
    vi.stubGlobal('fetch', request);
    const view = render(<BuyTabScreen />);
    return { request, ...view };
  };

  it('debounces valid amounts, sends only the active draft and ignores superseded quotes', async () => {
    const { request } = start();
    let resolveFirst!: (response: Response) => void;
    request
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        })
      )
      .mockResolvedValueOnce(Response.json({ receive: '720.00000001', impact: 'high' }));
    await advance(1000);
    enter('1.0000001');
    await advance(1000);
    expect(request).toHaveBeenCalledTimes(1);
    enter('2');
    await advance(300);
    enter(' 025.50 ');
    await advance(549);
    expect(request).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(request).toHaveBeenLastCalledWith(quoteUrl, {
      method: 'POST',
      body: JSON.stringify({ coin: 'sol', amount: '25.50' }),
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal)
    });
    fireEvent.change(screen.getByTestId('buy-coin'), { target: { value: 'usdc-ethereum' } });
    expect(request.mock.calls[1][1].signal.aborted).toBe(true);
    await advance(550);
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({ coin: 'usdc-ethereum', amount: '25.50' });
    expect(screen.getByText('buy_impact_high')).toBeTruthy();
    await act(async () => resolveFirst(Response.json({ receive: '99', impact: 'low' })));
    expect(screen.getByTestId('buy-receive-amount').textContent).toBe('720.00000001');
    expect(screen.getByText('$0.125')).toBeTruthy();
    enter('0');
    expect(screen.queryByTestId('buy-receive-amount')).toBeNull();
    await advance(31000);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('quotes the two bridge directions separately and keeps the handoff usable on failure', async () => {
    const { request } = start();
    request
      .mockResolvedValueOnce(Response.json({ receive: '2.54221001' }))
      .mockResolvedValueOnce(Response.json({ receive: '2.54321001' }))
      .mockResolvedValueOnce(Response.json({ problem: 'too_small', minimum: '0.025' }))
      .mockResolvedValueOnce(new Response('offline', { status: 503 }));
    click('buy-bridge');
    enter('2.54321001');
    await advance(550);
    expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({ direction: 'withdraw', amount: '2.54321001' });
    expect(screen.getByText('buy_min_receive')).toBeTruthy();
    expect(screen.getByText('2.54221001')).toBeTruthy();
    click('buy-direction');
    expect(screen.queryByTestId('buy-receive-amount')).toBeNull();
    await advance(550);
    expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({ direction: 'deposit', amount: '2.54321001' });
    expect(screen.getByText('buy_estimate')).toBeTruthy();
    expect(screen.getByText('2.54321001')).toBeTruthy();
    enter('.001');
    await advance(550);
    expect(screen.getByText('buy_quote_minimum')).toBeTruthy();
    enter('4');
    await advance(550);
    expect(screen.getByText('buy_quote_unavailable')).toBeTruthy();
    expect(screen.queryByTestId('buy-receive-amount')).toBeNull();
    await act(async () => {
      proceed();
    });
    expect(browserTabsCreate).toHaveBeenLastCalledWith({
      url: 'https://qbit.org/bridge?direction=deposit&amount=4',
      active: true
    });
  });

  it('expires estimates, stops when hidden or locked and recovers from a stalled response', async () => {
    const { request, rerender } = start();
    request
      .mockResolvedValueOnce(Response.json({ receive: '100', impact: 'low' }))
      .mockImplementation(() => new Promise(() => {}));
    enter('1');
    await advance(550);
    expect(screen.getByText('100')).toBeTruthy();
    await advance(30000);
    expect(screen.queryByText('100')).toBeNull();
    expect(screen.getByText('buy_quoting')).toBeTruthy();
    await advance(10000);
    expect(request.mock.calls[2][1].signal.aborted).toBe(true);
    expect(screen.getByText('buy_quote_unavailable')).toBeTruthy();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    await advance(60000);
    expect(request).toHaveBeenCalledTimes(3);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    await advance(550);
    expect(request.mock.calls[4][0]).toBe(quoteUrl);
    vi.mocked(useIsUnlocked).mockReturnValueOnce(false);
    rerender(<BuyTabScreen />);
    expect(request.mock.calls[4][1].signal.aborted).toBe(true);
    await advance(60000);
    expect(request).toHaveBeenCalledTimes(5);
    expect(screen.queryByTestId('buy-quote')).toBeNull();
  });

  it('rejects malformed, out-of-range and mismatched quote responses', () => {
    for (const receive of ['0', '-1', '1e2', '3.000000001', '210000000.00000001', '01', '1 wQBT', 1, null]) {
      expect(parseQuote({ receive }, false)).toEqual({ problem: 'unavailable' });
    }
    expect(parseQuote({ receive: '1' }, true)).toEqual({ problem: 'unavailable' });
    expect(parseQuote({ receive: '1', impact: 'blocked' }, true)).toEqual({ problem: 'unavailable' });
    expect(parseQuote({ receive: '1', impact: 'high' }, false)).toEqual({ problem: 'unavailable' });
    expect(parseQuote({ problem: 'untrusted', receive: '1' }, false)).toEqual({ problem: 'unavailable' });
    expect(parseQuote({ receive: '209999999.99999999', impact: 'unknown' }, true)).toEqual({
      receive: '209999999.99999999',
      impact: 'unknown'
    });
  });
});
