import { useEffect, useState } from 'react';

// The only Buy request. Its URL and body never depend on the account or form.
const URL = 'https://qbit.org/wallet/buy.json';
const MINUTE = 60_000;

export interface Prices {
  asOf: number;
  wqbtUsd: number | null;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && value > 0 && Number.isFinite(value);
}

export function parsePrices(value: unknown, now: number): Prices | null {
  if (!value || typeof value !== 'object') return null;
  const { asOf, wqbtUsd } = value as Partial<Prices>;
  if (!positive(asOf) || asOf > now + MINUTE || now - asOf > 2 * MINUTE) return null;
  return { asOf, wqbtUsd: positive(wqbtUsd) ? wqbtUsd : null };
}

// undefined while loading, null on failure. No cache across visits or wallet locks.
export function useBuyPrices() {
  const [prices, setPrices] = useState<Prices | null>();
  // A slow refresh must not extend the life of an already cached response.
  useEffect(() => {
    if (!prices) return;
    const expiry = window.setTimeout(() => setPrices(null), prices.asOf + 2 * MINUTE - Date.now());
    return () => window.clearTimeout(expiry);
  }, [prices]);

  useEffect(() => {
    let current: AbortController | undefined;
    let timer: number;
    const stop = () => {
      window.clearTimeout(timer);
      current?.abort();
      current = undefined;
    };
    const refresh = async () => {
      stop();
      if (document.hidden) {
        setPrices(undefined);
        return;
      }
      const controller = new AbortController();
      current = controller;
      timer = window.setTimeout(() => controller.abort(), 8000);
      let next: Prices | null = null;
      try {
        const response = await fetch(URL, {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal
        });
        if (response.ok) next = parsePrices(await response.json(), Date.now());
      } catch {
        // Keep the link available when a price cannot be read.
      }
      if (current !== controller) return;
      window.clearTimeout(timer);
      setPrices(controller.signal.aborted ? null : next);
      timer = window.setTimeout(refresh, MINUTE);
    };
    document.addEventListener('visibilitychange', refresh);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      stop();
    };
  }, []);
  return prices;
}
