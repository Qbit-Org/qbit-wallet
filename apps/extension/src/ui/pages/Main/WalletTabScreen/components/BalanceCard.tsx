import { LockKeyhole } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';

import { Icon, Text, Tooltip } from '@/ui/components';
import { ColorTypes, colors } from '@/ui/theme/colors';
import { fontSizes } from '@/ui/theme/font';
import { spacing, spacingGap } from '@/ui/theme/spacing';
import { useBalanceCardLogic } from '@qbit/wallet-state';

import {
  BALANCE_SPLIT_DIMMED_OPACITY,
  BALANCE_COMPACT_LINE_HEIGHT,
  BALANCE_TOTAL_DIMMED_OPACITY,
  BALANCE_MAIN_LINE_HEIGHT,
  VISUALLY_HIDDEN
} from './balanceCardLayout';
import { BalanceDetails } from './BalanceDetails';
import { BalanceLineLoader } from './BalanceLineLoader';
import { BalanceRefreshControl } from './BalanceRefreshControl';
import { BalanceRefreshVisible } from './BalanceRefreshDelay';
import { BalanceStatusText } from './BalanceStatusText';
import { QbitDisplay } from './QbitDisplay';
import './balanceDetails.less';

type BalanceCardProps = {
  accountKey: string;
  accountName: string;
  walletName: string;
};

export function BalanceCard({ accountKey, ...props }: BalanceCardProps) {
  const logic = useBalanceCardLogic();
  // Only the presentation resets on a switch. The existing hook owns all reads.
  return <BalancePanel key={`${logic.chain.enum}:${accountKey}`} {...props} logic={logic} />;
}

function BalancePanel({
  logic,
  ...details
}: Omit<BalanceCardProps, 'accountKey'> & { logic: ReturnType<typeof useBalanceCardLogic> }) {
  const {
    status,
    statusText,
    statusShortText,
    liveText,
    balanceErrorText,
    outputsUnread,
    outputsUnreadText,
    totalDimmed,
    splitDimmed,
    availableAmount,
    unavailableAmount,
    balanceValue,
    t,
    utxoLimitExceeded,
    utxoLimitExceededText,
    isBalanceHidden,
    handleHiddenToggle,
    refreshBalance,
    canRefresh
  } = logic;

  // A sheet belongs to this visit, even if an older version saved the inline breakdown open.
  const [open, setOpen] = useState(false);
  const showRefresh = useContext(BalanceRefreshVisible);
  const nothingShown = status.kind === 'failed-empty';
  useEffect(() => {
    if (nothingShown) setOpen(false);
  }, [nothingShown]);
  const onCard: ColorTypes = nothingShown ? 'textDim' : 'text';
  const failing = status.kind === 'failed' || nothingShown;
  const shown = status.kind === 'loading' || nothingShown ? undefined : status.shown;
  const split = shown?.split;
  const totalLoading = status.kind === 'loading' && !isBalanceHidden;
  const splitLoading = (!split || split.kind === 'loading') && !outputsUnread && !isBalanceHidden;
  const showProportions = !isBalanceHidden && shown && split?.kind === 'known' && shown.total > 0;
  const showDetails = open && !nothingShown;
  const trigger = {
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': showDetails,
    onClick: () => setOpen(true)
  };

  function amount(name: 'available' | 'unavailable' | 'total', value: string) {
    const total = name === 'total';
    const height = total ? BALANCE_MAIN_LINE_HEIGHT : BALANCE_COMPACT_LINE_HEIGHT;
    const dimmed = total ? totalDimmed : splitDimmed;
    const opacity = dimmed ? (total ? BALANCE_TOTAL_DIMMED_OPACITY : BALANCE_SPLIT_DIMMED_OPACITY) : 1;
    return (
      <div data-testid={`balance-${name}-line`} className="balance-line" style={{ height, opacity }}>
        <div data-testid={`balance-${name}`} className="balance-value">
          {(total ? totalLoading : splitLoading) ? (
            <BalanceLineLoader
              height={height}
              label={t('balance_loading')}
              announce={total || (name === 'available' && !totalLoading)}
              data-testid={total ? 'balance-loading' : `balance-${name}-loading`}
            />
          ) : (
            <QbitDisplay
              preset={total ? 'main' : 'compact'}
              room={total ? 'calc(100cqw - 14px)' : 'calc(100cqw - 4px)'}
              balance={value}
              hideBalance={isBalanceHidden}
              dimmed={dimmed}
              data-testid={total ? 'wallet-balance-figure' : `wallet-${name}-figure`}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="wallet-home-balance"
      data-testid="wallet-balance-card"
      data-status={status.kind}
      data-detail-open={showDetails}
      aria-busy={status.busy}
      style={nothingShown ? { backgroundColor: colors.surfaceMuted } : undefined}
    >
      <div className="balance-controls">
        <div className="balance-caption">
          <span data-testid="balance-label">{t('total_balance')}</span>
          <Tooltip
            title={t(isBalanceHidden ? 'show_balance' : 'hide_balance')}
            overlayStyle={{ fontSize: fontSizes.xs }}
          >
            <button
              type="button"
              className="prism-icon"
              data-testid="balance-visibility-toggle"
              aria-label={t(isBalanceHidden ? 'show_balance' : 'hide_balance')}
              onClick={() => handleHiddenToggle()}
            >
              <Icon color="text" icon={isBalanceHidden ? 'balance-eyes-closed' : 'balance-eyes'} size={18} />
            </button>
          </Tooltip>
        </div>
        <div className="balance-progress">
          {/* Told to a screen reader politely as the card starts updating, not on every count or poll. */}
          <span aria-live="polite" data-testid="balance-live" style={VISUALLY_HIDDEN}>
            {liveText ?? ''}
          </span>
          {/* A failure asks for a refresh, so it shows the control at once. */}
          {(showRefresh || failing) && (
            <Tooltip title={statusText ?? t('refresh_balance')} overlayStyle={{ fontSize: fontSizes.xs }}>
              <BalanceRefreshControl
                busy={status.busy}
                label={t('refresh_balance')}
                description={statusText}
                failing={failing}
                readable={canRefresh}
                color="text"
                onRefresh={refreshBalance}
              />
            </Tooltip>
          )}
          <BalanceStatusText text={statusShortText} color={colors[onCard]} />
        </div>
      </div>

      {!nothingShown && (
        <button type="button" {...trigger} className="balance-summary" data-testid="balance-total-button">
          <span style={VISUALLY_HIDDEN}>{t('total_balance')}</span>
          <div className="balance-figure" aria-live="polite">
            {amount('total', balanceValue)}
          </div>
          <div
            className="balance-bar"
            aria-hidden="true"
            style={{ opacity: splitDimmed ? BALANCE_SPLIT_DIMMED_OPACITY : 1 }}
          >
            {showProportions && (
              <>
                {split.available > 0 && <span className="available" style={{ flexGrow: split.available }} />}
                {split.unavailable > 0 && <span className="unavailable" style={{ flexGrow: split.unavailable }} />}
              </>
            )}
          </div>
          <div className="balance-split">
            <div className="balance-column">
              <span className="balance-kind">
                <span className="available" aria-hidden />
                {t('available')}
              </span>
              {amount('available', availableAmount)}
            </div>
            <div className="balance-column balance-locked" data-testid="balance-unavailable-button">
              <span className="balance-kind">
                <LockKeyhole size={13} aria-hidden />
                {t('unavailable')}
              </span>
              {amount('unavailable', unavailableAmount)}
            </div>
          </div>
        </button>
      )}
      {balanceErrorText ? (
        // A quiet box, the surface's own colours in either theme: it says
        // what failed once (`role="alert"`); the refresh control reads again.
        <div
          role="alert"
          data-testid="balance-error"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: spacingGap.md,
            backgroundColor: colors.surface,
            color: colors.text,
            padding: `${spacing.extraSmall}px ${spacing.small}px`
          }}
        >
          <Icon icon="alert" color="text" size={16} />
          <Text
            size="xs"
            text={balanceErrorText}
            style={{ flex: 1, color: colors.text }}
            data-testid="balance-error-note"
          />
        </div>
      ) : null}
      {outputsUnreadText ? (
        // The total stands; its outputs could not be read. Said once, where
        // the limit note sits, as plain text on the card.
        <div role="alert">
          <Text size="xs" text={outputsUnreadText} style={{ color: colors.text }} data-testid="balance-outputs-note" />
        </div>
      ) : null}
      {utxoLimitExceeded ? (
        <Text
          size="xs"
          text={utxoLimitExceededText}
          style={{ color: colors.text }}
          data-testid="balance-utxo-limit-note"
        />
      ) : null}

      {showDetails && <BalanceDetails {...details} logic={logic} onClose={() => setOpen(false)} />}
    </div>
  );
}
