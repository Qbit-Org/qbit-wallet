import { useEffect, useState } from 'react';

import { parseAmount } from './links';

const URL = 'https://qbit.org/wallet/quote.json';
const problems = ['too_small', 'too_large', 'busy', 'paused', 'unavailable'] as const;
type Quote =
  | { receive: string; impact?: 'low' | 'high' | 'unknown' }
  | { problem: (typeof problems)[number]; minimum?: string };

const unavailable: Quote = { problem: 'unavailable' };

// Keep all eight decimals intact. Never display arbitrary service text.
function validValue(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 18 && parseAmount(value, 8, true) === value;
}

export function parseQuote(value: unknown, swap: boolean): Quote {
  if (!value || typeof value !== 'object') return unavailable;
  if ('problem' in value) {
    const problem = problems.find((name) => name === value.problem);
    if (!problem) return unavailable;
    if (problem === 'too_small' && 'minimum' in value && validValue(value.minimum)) {
      return { problem, minimum: value.minimum };
    }
    return { problem };
  }
  if (!('receive' in value) || !validValue(value.receive)) return unavailable;
  const impact = 'impact' in value ? value.impact : undefined;
  if (!swap) return impact === undefined ? { receive: value.receive } : unavailable;
  if (impact !== 'low' && impact !== 'high' && impact !== 'unknown') return unavailable;
  return { receive: value.receive, impact };
}

// BuyQuote is keyed by the normalized request, so an old figure disappears
// on the same render as a change of amount, coin, method or direction.
export function useQuote(body: string | null, swap: boolean) {
  const [quote, setQuote] = useState<Quote>();
  useEffect(() => {
    if (!body) return;
    let current: AbortController | undefined;
    let timer: number;
    const stop = () => {
      window.clearTimeout(timer);
      current?.abort();
      current = undefined;
    };

    const refresh = async () => {
      if (document.hidden) return;
      const controller = new AbortController();
      current = controller;
      setQuote(undefined);
      const finish = (next: Quote) => {
        if (current !== controller) return;
        current = undefined;
        window.clearTimeout(timer);
        setQuote(next);
        timer = window.setTimeout(refresh, 30_000);
      };
      timer = window.setTimeout(() => {
        controller.abort();
        finish(unavailable);
      }, 10_000);
      try {
        const response = await fetch(URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal
        });
        finish(response.ok ? parseQuote(await response.json(), swap) : unavailable);
      } catch {
        finish(unavailable);
      }
    };
    const schedule = () => {
      stop();
      setQuote(undefined);
      if (!document.hidden) timer = window.setTimeout(refresh, 550);
    };
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      document.removeEventListener('visibilitychange', schedule);
      stop();
    };
  }, [body, swap]);
  return quote;
}
