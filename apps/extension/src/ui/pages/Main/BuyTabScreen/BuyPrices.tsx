import { useI18n } from '@qbit/wallet-state';

import type { Prices } from './pricing';

export function BuyPrices({ prices }: { prices: Prices | null | undefined }) {
  const { t, locale } = useI18n();
  const usd = prices?.wqbtUsd;
  const display =
    usd && Number.isFinite(usd)
      ? new Intl.NumberFormat(locale.replace('_', '-'), {
          currency: 'USD',
          style: 'currency',
          maximumSignificantDigits: 4
        }).format(usd)
      : null;
  return (
    <div className="buy-price" role="status" data-testid="buy-price">
      <span>{t('buy_market_price')}</span>
      {display ? (
        <strong>{display}</strong>
      ) : (
        <span>{prices === undefined ? t('loading') : t('buy_price_on_site')}</span>
      )}
    </div>
  );
}
