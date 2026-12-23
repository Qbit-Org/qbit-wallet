import { X } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { FeeSummary } from '@qbit/wallet-shared';
import { useChainType, useI18n, useWallet } from '@qbit/wallet-state';

import { BottomModal, useBottomModal } from '../BottomModal';
import { Icon } from '../Icon';
import { Text } from '../Text';
import { Tooltip } from '../Tooltip';

enum FeeRateType {
  SLOW,
  AVG,
  FAST,
  CUSTOM
}

const FEE_TITLES = ['low_priority', 'medium_priority', 'high_priority'];
const FEE_ICONS = ['fee-low', 'fee-medium', 'fee-high'] as const;

interface FeeOption {
  title: string;
  desc?: string;
  feeRate: number;
}
export function FeeRateIcon() {
  const wallet = useWallet();
  const { t } = useI18n();
  const [feeSummary, setFeeSummary] = useState<FeeSummary>();

  const [feeOptionVisible, setFeeOptionVisible] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const chainType = useChainType();
  useEffect(() => {
    wallet.getFeeSummary().then((v) => {
      setFeeSummary(v);
    });
  }, [chainType]);

  const feeOptions = feeSummary?.list ?? [];
  const feeEstimateUnavailable = feeSummary?.quote?.availability === 'unavailable';
  const feeRate = !feeEstimateUnavailable && feeOptions[FeeRateType.AVG] ? feeOptions[FeeRateType.AVG].feeRate : 0;

  const highlighted = isHovered && !feeEstimateUnavailable;
  return (
    <>
      <Tooltip
        title={t('network_fees')}
        overlayStyle={{
          minWidth: '70px',
          fontSize: '12px'
        }}
        placement="bottom"
      >
        <button
          type="button"
          aria-label={t('network_fees')}
          aria-haspopup="dialog"
          aria-expanded={feeOptionVisible && !feeEstimateUnavailable}
          disabled={feeEstimateUnavailable}
          data-testid="network-fees-button"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onClick={
            feeEstimateUnavailable
              ? undefined
              : () => {
                  setFeeOptionVisible(true);
                }
          }
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            background: 'transparent',
            border: 0,
            minHeight: 32,
            padding: 0,
            gap: 6,
            opacity: feeEstimateUnavailable ? 0.8 : 1,
            cursor: feeEstimateUnavailable ? 'default' : 'pointer'
          }}
        >
          <Icon icon="gas" size={18} color={highlighted ? 'accentDark' : 'muted'} />
          <Text text={feeRate > 0 ? feeRate : '-'} size="xs" color={highlighted ? 'accentDark' : 'muted'} />
        </button>
      </Tooltip>

      {feeOptionVisible && !feeEstimateUnavailable && (
        <BottomModal ariaLabel={t('network_fees')} maxWidth={560} onClose={() => setFeeOptionVisible(false)}>
          <FeeOptions feeOptions={feeOptions} />
        </BottomModal>
      )}
    </>
  );
}

function FeeOptions({ feeOptions }: { feeOptions: FeeOption[] }) {
  const { t } = useI18n();
  const { requestClose } = useBottomModal();
  return (
    <section className="wallet-detail-sheet" data-testid="network-fees-popover">
      <header>
        <h2>{t('network_fees')}</h2>
        <button
          type="button"
          className="prism-icon"
          data-testid="popover-close"
          aria-label={t('close')}
          onClick={requestClose}
        >
          <X size={20} aria-hidden />
        </button>
      </header>
      <dl>
        {feeOptions.map(({ title, feeRate }, i) => (
          <div key={i}>
            <dt>
              {FEE_ICONS[i] && (
                <Icon icon={FEE_ICONS[i]} size={16} color="textDim" data-testid={`fee-priority-${FEE_ICONS[i]}`} />
              )}
              <span>{t(FEE_TITLES[i] || title)}</span>
            </dt>
            <dd>
              {feeRate} <small>bits/vB</small>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
