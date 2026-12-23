import { X } from 'lucide-react';

import { Icon, Tooltip } from '@/ui/components';
import { BottomModal, useBottomModal } from '@/ui/components/BottomModal';
import { BulletedTip } from '@/ui/components/Tooltip/BulletedTip';
import { useBalanceCardLogic, useQbitDisplayLogic } from '@qbit/wallet-state';

import { BALANCE_SPLIT_DIMMED_OPACITY, BALANCE_TOTAL_DIMMED_OPACITY } from './balanceCardLayout';
import { QbitDisplay } from './QbitDisplay';

type DetailsProps = {
  logic: ReturnType<typeof useBalanceCardLogic>;
  walletName: string;
  accountName: string;
};

export function BalanceDetails({ onClose, ...props }: DetailsProps & { onClose: () => void }) {
  return (
    <BottomModal ariaLabel={props.logic.t('wallet_balance')} maxWidth={560} onClose={onClose}>
      <BalanceBreakdown {...props} />
    </BottomModal>
  );
}

function BalanceBreakdown({ logic, walletName, accountName }: DetailsProps) {
  const { requestClose } = useBottomModal();
  const {
    t,
    status,
    balanceValue,
    availableAmount,
    unavailableAmount,
    isBalanceHidden,
    balanceErrorText,
    balanceSplitUnknown,
    balanceSplitUnknownText,
    outputsUnreadDetailText,
    unavailableTipText,
    totalDimmed,
    splitDimmed,
    qbitUnit,
    statusText
  } = logic;
  const splitKnown = status.kind !== 'loading' && status.kind !== 'failed-empty' && status.shown.split.kind === 'known';
  const totalOpacity = totalDimmed ? BALANCE_TOTAL_DIMMED_OPACITY : 1;
  const splitOpacity = splitDimmed ? BALANCE_SPLIT_DIMMED_OPACITY : 1;

  return (
    <section className="wallet-detail-sheet balance-sheet">
      <header>
        <h2>{t('wallet_balance')}</h2>
        <button className="prism-icon" type="button" aria-label={t('close')} onClick={requestClose}>
          <X size={20} aria-hidden />
        </button>
      </header>
      <p>{[walletName, accountName].filter(Boolean).join(' · ')}</p>
      <div className="balance-sheet-figure" style={{ opacity: totalOpacity }}>
        <QbitDisplay
          balance={balanceValue}
          hideBalance={isBalanceHidden}
          dimmed={totalDimmed}
          room="min(500px, calc(100vw - 62px))"
          fullPrecision
          data-testid="balance-sheet-figure"
        />
      </div>
      {balanceErrorText ? (
        <p role="alert">{balanceErrorText}</p>
      ) : (
        status.kind !== 'failed' && status.busy && <p role="status">{statusText ?? t('balance_loading')}</p>
      )}
      <dl>
        {(
          [
            ['available', availableAmount],
            ['unavailable', unavailableAmount]
          ] as const
        ).map(([name, amount]) => (
          <div key={name} className="balance-sheet-row">
            <dt>
              <span aria-hidden className={name} />
              {t(name)}
              {name === 'unavailable' && splitKnown && (
                <Tooltip title={<BulletedTip text={unavailableTipText} />} overlayStyle={{ fontSize: 12 }}>
                  <span tabIndex={0} aria-label={unavailableTipText}>
                    <Icon icon="circle-question" color="textDim" size={14} />
                  </span>
                </Tooltip>
              )}
            </dt>
            <dd style={{ opacity: splitOpacity }}>
              <ExactBalance amount={amount} hidden={isBalanceHidden} unit={qbitUnit} />
            </dd>
          </div>
        ))}
      </dl>
      {balanceSplitUnknown ? (
        <p data-testid="balance-split-unknown-note">{balanceSplitUnknownText}</p>
      ) : outputsUnreadDetailText ? (
        <p data-testid="balance-outputs-detail-note">{outputsUnreadDetailText}</p>
      ) : (
        splitKnown && <p data-testid="balance-unavailable-reason">{t('balance_unavailable_reason')}</p>
      )}
    </section>
  );
}

function ExactBalance({ amount, hidden, unit }: { amount: string; hidden: boolean; unit: string }) {
  const { exactAmount } = useQbitDisplayLogic(amount);
  return (
    <>
      {hidden ? '****' : (exactAmount ?? '--')} <small>{unit}</small>
    </>
  );
}
