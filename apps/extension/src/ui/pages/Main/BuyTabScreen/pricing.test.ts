import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { parsePrices, useBuyPrices } from './pricing';

const now = 1_790_000_000_000;
const data = { asOf: now, wqbtUsd: 0.125 };

describe('Buy prices', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('rejects stale and future snapshots and reads only the market price', () => {
    for (const asOf of [undefined, now - 120001, now + 60001, NaN]) {
      expect(parsePrices({ ...data, asOf }, now)).toBeNull();
    }
    expect(parsePrices({ ...data, plans: [{ id: 'pro' }] }, now)).toEqual(data);
    for (const wqbtUsd of ['1', 0, -1, Infinity, NaN]) {
      expect(parsePrices({ ...data, wqbtUsd }, now)).toEqual({ ...data, wqbtUsd: null });
    }
  });

  it('stops hidden and unmounted requests, ignoring late responses even when the transport ignores abort', async () => {
    vi.useFakeTimers({ now });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    let finish!: (response: Response) => void;
    const request = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          })
      )
      .mockResolvedValue(Response.json(data));
    vi.stubGlobal('fetch', request);
    const { result, unmount } = renderHook(useBuyPrices);
    const signal = request.mock.calls[0][1]?.signal;
    hidden.mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(signal?.aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current).toEqual(data);
    await act(async () => {
      finish(Response.json({ ...data, wqbtUsd: 1 }));
    });
    expect(result.current).toEqual(data);
    unmount();
    await vi.advanceTimersByTimeAsync(120000);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('expires a cached price while waiting for a refresh and retries after a failure', async () => {
    vi.useFakeTimers({ now });
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...data, asOf: now - 59000 }))
      .mockImplementationOnce(
        (_, init) =>
          new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
          })
      )
      .mockResolvedValue(Response.json({ ...data, asOf: now + 128000 }));
    vi.stubGlobal('fetch', request);
    const { result } = renderHook(useBuyPrices);
    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    await advance(60000);
    expect(result.current?.wqbtUsd).toBe(data.wqbtUsd);
    await advance(1001);
    expect(result.current).toBeNull();
    await advance(66999);
    expect(result.current?.wqbtUsd).toBe(data.wqbtUsd);
    expect(request).toHaveBeenCalledTimes(3);
  });
});
