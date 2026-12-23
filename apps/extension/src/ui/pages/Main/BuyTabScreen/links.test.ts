import { describe, expect, it } from 'vitest';

import { buyUrl, coins } from './links';

describe('Buy form links', () => {
  it('hands off only the selected coin and the exact amount, or just the tab when left blank', () => {
    for (const coin of coins) {
      const amount = '0.' + '1'.repeat(coin[3]);
      expect(buyUrl({ tab: 'swap', coin, amount })).toBe(`https://qbit.org/buy?coin=${coin[0]}&send=${amount}`);
      expect(buyUrl({ tab: 'swap', coin, amount: amount + '2' })).toBeNull();
      expect(buyUrl({ tab: 'swap', coin, amount: '' })).toBe(`https://qbit.org/buy?coin=${coin[0]}`);
    }
  });

  it('preserves direction and all eight decimal places without setting a bridge recipient', () => {
    for (const direction of ['deposit', 'withdraw'] as const) {
      const link = (amount: string) => buyUrl({ tab: 'bridge', direction, amount });
      const base = `https://qbit.org/bridge?direction=${direction}`;
      expect(link('')).toBe(base);
      expect(link(' .5000 ')).toBe(base + '&amount=0.5000');
      expect(link('209999999.99999999')).toBe(base + '&amount=209999999.99999999');
      expect(link('210000000.00000001')).toBeNull();
    }
  });

  it.each([
    '0',
    '.',
    '0.000',
    '-2',
    '+2',
    'NaN',
    'Infinity',
    '1e2',
    '4.2.2',
    '2&recipient=bad',
    '1,000',
    '3.000000009'
  ])('rejects %s before handing off to the site', (amount) => {
    expect(buyUrl({ tab: 'bridge', direction: 'withdraw', amount })).toBeNull();
    expect(buyUrl({ tab: 'swap', coin: coins[0], amount })).toBeNull();
  });
});
