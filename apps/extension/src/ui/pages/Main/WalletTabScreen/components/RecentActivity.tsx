import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { HistoryItem, toHistoryGroups } from '@/ui/pages/Wallet/HistoryScreen';
import { ActivityIcon } from '@/ui/pages/Wallet/HistoryScreen/ActivityIcon';
import { HistoryDetail } from '@/ui/pages/Wallet/HistoryScreen/HistoryDetail';
import { isMixedFundingTransaction } from '@/ui/pages/Wallet/HistoryScreen/historyOwnership';
import {
  useAppSelector,
  useAccountAddress,
  useChain,
  useCurrentKeyring,
  useHistory,
  useHistoryAutoRefresh,
  useHistoryScopeKey,
  useI18n,
  useNavigation
} from '@qbit/wallet-state';

import './recentActivity.less';

function ActivityRow({ item, hidden, onOpen }: { item: HistoryItem; hidden: boolean; onOpen: () => void }) {
  const { t, locale } = useI18n();
  const chain = useChain();
  const mixed = isMixedFundingTransaction(item.transaction);
  const self = !mixed && item.type === 'self';
  const positive = !self && item.qbitAmount > 0;
  const status = item.replaced ? 'replaced' : item.confirmations === 0 ? 'pending' : 'confirmed';
  const language = locale.replace('_', '-');
  const time =
    item.timestamp > 0
      ? new Date(item.timestamp).toLocaleString(language, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit'
        })
      : t('date_unavailable');
  const amount = hidden
    ? '****'
    : item.qbitAmount.toLocaleString(language, {
        maximumFractionDigits: 8,
        signDisplay: self ? 'never' : 'exceptZero'
      });

  return (
    <button type="button" className="activity-row" data-testid="recent-activity-row" onClick={onOpen}>
      <ActivityIcon direction={mixed ? 'mixed' : item.type} />
      <span>
        {t(mixed ? 'mixed' : self ? 'self_transfer' : item.type === 'receive' ? 'received' : 'sent')}
        <small>{time}</small>
      </span>
      <span className="activity-value" data-positive={positive && !item.replaced && !hidden}>
        {amount} {chain.unit}
        <small data-status={status}>{t(status)}</small>
      </span>
    </button>
  );
}

export function RecentActivity() {
  const { t } = useI18n();
  const nav = useNavigation();
  const scope = useHistoryScopeKey();
  const address = useAccountAddress();
  const keyring = useCurrentKeyring();
  const chain = useChain();
  const history = useHistory();
  const retry = useHistoryAutoRefresh();
  const hidden = useAppSelector((state) => state.ui.isBalanceHidden);
  const rows = history.expired
    ? []
    : toHistoryGroups(history.list.slice(0, 3), address, t('date_unavailable')).flatMap((group) => group.historyItems);
  const message = history.error
    ? rows.length
      ? 'history_stale'
      : 'history_load_error'
    : history.expired
      ? history.list.length
        ? 'history_expired'
        : 'loading'
      : !rows.length
        ? 'this_account_has_no_transactions'
        : undefined;
  return (
    <section className="recent-activity" aria-labelledby="activity-heading">
      <header>
        <h2 id="activity-heading">{t('recent_activity')}</h2>
        <button type="button" data-testid="history-button" onClick={() => nav.navigate('HistoryScreen')}>
          {t('view_all')} <ChevronRight size={14} aria-hidden="true" />
        </button>
      </header>
      {message && (
        <div className="activity-note" role="status">
          {t(message)}
          {history.error && (
            <button type="button" onClick={() => retry().catch(() => undefined)}>
              {t('try_again')}
            </button>
          )}
        </div>
      )}
      <ActivityRows
        key={JSON.stringify([keyring.key, chain.enum, scope, address, hidden])}
        rows={rows}
        hidden={hidden}
      />
    </section>
  );
}

// A selection belongs only to the currently visible account, network and privacy mode.
function ActivityRows({ rows, hidden }: { rows: HistoryItem[]; hidden: boolean }) {
  const [txid, setTxid] = useState<string>();
  const detail = rows.find((row) => row.txid === txid);
  return (
    <>
      {rows.map((item) => (
        <ActivityRow key={item.txid} item={item} hidden={hidden} onOpen={() => setTxid(item.txid)} />
      ))}
      {detail && <HistoryDetail detail={detail} hidden={hidden} close={() => setTxid(undefined)} />}
    </>
  );
}
