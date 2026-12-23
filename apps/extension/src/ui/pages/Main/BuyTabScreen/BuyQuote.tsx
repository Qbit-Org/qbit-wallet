import { useI18n } from '@qbit/wallet-state';

import type { Draft } from './links';
import { useQuote } from './quote';

export function BuyQuote({ body, draft }: { body: string | null; draft: Draft }) {
  const { t } = useI18n();
  const swap = draft.tab === 'swap';
  const withdrawal = !swap && draft.direction === 'withdraw';
  const quote = useQuote(body, swap);
  const unit = withdrawal ? 'QBT' : 'wQBT';
  const network = withdrawal ? 'Qbit' : 'Ethereum';
  const label = withdrawal ? 'buy_min_receive' : 'buy_estimate';
  let notice: string | undefined;
  if (quote && 'problem' in quote) {
    notice = quote.minimum
      ? t('buy_quote_minimum', [quote.minimum, swap ? 'USD' : withdrawal ? 'wQBT' : 'QBT'])
      : t('buy_quote_' + quote.problem);
  } else if (quote?.impact === 'high' || quote?.impact === 'unknown') {
    notice = t('buy_impact_' + quote.impact);
  }

  return (
    <>
      <span className="buy-caption">{t(body ? label : 'buy_receive')}</span>
      <div className="buy-result">
        {quote && 'receive' in quote ? (
          <strong data-testid="buy-receive-amount">{quote.receive}</strong>
        ) : (
          <span className="buy-caption">{body && !quote ? t('buy_quoting') : '—'}</span>
        )}
        <span className="buy-destination">
          <strong>{unit}</strong>
          <span className="buy-caption">{network}</span>
        </span>
      </div>
      {notice && <p className="buy-warning">{notice}</p>}
    </>
  );
}
