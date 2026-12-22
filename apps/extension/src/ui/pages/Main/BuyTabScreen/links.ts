// Match the Buy card's public form links. A link can only fill the form,
// never identify a wallet, create an order or choose a recipient.
export const buyTabs = ['swap', 'bridge'] as const;
export type BuyTab = (typeof buyTabs)[number];
export type Direction = 'withdraw' | 'deposit';

// qbit.org's supported payment assets and input precision, with the popular ones first.
export const coins = [
  ['btc', 'BTC', 'Bitcoin', 8],
  ['eth', 'ETH', 'Ethereum', 8],
  ['sol', 'SOL', 'Solana', 6],
  ['usdc-ethereum', 'USDC', 'Ethereum', 6],
  ['usdt-tron', 'USDT', 'Tron', 6],
  ['usdt-ethereum', 'USDT', 'Ethereum', 6],
  ['wbtc-ethereum', 'WBTC', 'Ethereum', 8],
  ['dai-ethereum', 'DAI', 'Ethereum', 6],
  ['link-ethereum', 'LINK', 'Ethereum', 6],
  ['uni-ethereum', 'UNI', 'Ethereum', 6],
  ['aave-ethereum', 'AAVE', 'Ethereum', 6],
  ['usdc-solana', 'USDC', 'Solana', 6],
  ['usdt-solana', 'USDT', 'Solana', 6],
  ['eth-base', 'ETH', 'Base', 8],
  ['usdc-base', 'USDC', 'Base', 6],
  ['eth-arbitrum', 'ETH', 'Arbitrum', 8],
  ['usdc-arbitrum', 'USDC', 'Arbitrum', 6],
  ['usdt-arbitrum', 'USDT', 'Arbitrum', 6],
  ['eth-optimism', 'ETH', 'Optimism', 8],
  ['usdc-optimism', 'USDC', 'Optimism', 6],
  ['pol', 'POL', 'Polygon', 6],
  ['usdc-polygon', 'USDC', 'Polygon', 6],
  ['usdt-polygon', 'USDT', 'Polygon', 6],
  ['bnb', 'BNB', 'BNB Chain', 8],
  ['usdc-bnb', 'USDC', 'BNB Chain', 6],
  ['usdt-bnb', 'USDT', 'BNB Chain', 6],
  ['avax', 'AVAX', 'Avalanche', 8],
  ['usdc-avalanche', 'USDC', 'Avalanche', 6],
  ['trx', 'TRX', 'Tron', 6]
] as const;

export type Coin = (typeof coins)[number];

export type Draft =
  | { tab: 'swap'; coin: Coin; amount: string }
  | { tab: 'bridge'; direction: Direction; amount: string };

// Keep amounts as decimal strings all the way to the site's form.
// An empty amount lets someone continue straight to that tab.
export function parseAmount(raw: string, decimals: number, bridge: boolean): string | null {
  const value = raw.trim();
  if (!value) return '';
  if (!/^\d*(?:\.\d*)?$/.test(value) || !/[1-9]/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) return null;
  const integer = whole.replace(/^0+/, '') || '0';
  if (integer.length > 15) return null;
  if (bridge && (Number(integer) > 210000000 || (integer === '210000000' && /[1-9]/.test(fraction)))) return null;
  return fraction ? `${integer}.${fraction}` : integer;
}

function draftAmount(draft: Draft) {
  return draft.tab === 'swap' ? parseAmount(draft.amount, draft.coin[3], false) : parseAmount(draft.amount, 8, true);
}

// Serialize only the same validated input that can be handed off to the site.
export function quoteBody(draft: Draft): string | null {
  const amount = draftAmount(draft);
  if (!amount) return null;
  return JSON.stringify(
    draft.tab === 'swap' ? { coin: draft.coin[0], amount } : { direction: draft.direction, amount }
  );
}

export function buyUrl(draft: Draft): string | null {
  const amount = draftAmount(draft);
  if (amount === null) return null;
  const paths = { swap: '/buy', bridge: '/bridge' };
  const url = new URL(paths[draft.tab], 'https://qbit.org');
  if (draft.tab === 'swap') {
    url.searchParams.set('coin', draft.coin[0]);
    if (amount) url.searchParams.set('send', amount);
  } else {
    url.searchParams.set('direction', draft.direction);
    if (amount) url.searchParams.set('amount', amount);
  }
  return url.href;
}
