import { useEffect, useState } from 'react';

import { colors } from '@/ui/theme/colors';
import type { FeeSummary } from '@qbit/wallet-shared';
import { useChainType, useI18n, useWallet } from '@qbit/wallet-state';

import { Card } from '../Card';
import { Column } from '../Column';
import { Icon } from '../Icon';
import { Popover } from '../Popover';
import { Row } from '../Row';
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
            height: 20,
            padding: 0,
            gap: 4,
            opacity: highlighted ? 1 : 0.8,
            cursor: feeEstimateUnavailable ? 'default' : 'pointer'
          }}
        >
          <Icon icon="gas" size={20} color={highlighted ? 'accent' : 'muted'} />
          <Text text={feeRate > 0 ? feeRate : '-'} size="xs" color={highlighted ? 'accent' : 'muted'} />
        </button>
      </Tooltip>

      {/* Rendered outside the clickable button so clicks inside the popover
          (including its close button) cannot bubble into the opener. */}
      {feeOptionVisible && !feeEstimateUnavailable ? (
        <FeeOptionsPopover
          feeOptions={feeOptions}
          onClose={() => {
            setFeeOptionVisible(false);
          }}
        />
      ) : null}
    </>
  );
}

function FeeOptionsPopover({ feeOptions, onClose }: { feeOptions: FeeOption[]; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Popover onClose={onClose} closeOnOverlayClick data-testid="network-fees-popover">
      <Column>
        <Row style={{ marginBottom: 10 }}>
          <Text text={t('network_fees')} preset="bold" />
        </Row>
        {feeOptions.map((v, i) => {
          return (
            <Card
              key={i}
              mb="sm"
              preset="style1"
              itemsCenter
              style={{
                height: 50,
                minHeight: 50,
                backgroundColor: colors.surfaceMuted
              }}
            >
              <Row justifyBetween full itemsCenter>
                <Row itemsCenter>
                  {FEE_ICONS[i] && (
                    <Icon icon={FEE_ICONS[i]} size={16} color="textDim" data-testid={`fee-priority-${FEE_ICONS[i]}`} />
                  )}
                  <Text color={'textDim'} size="sm" text={t(FEE_TITLES[i] || v.title)}></Text>
                </Row>

                <Row>
                  <Text color="text" size="sm" text={v.feeRate}></Text>
                  <Text color={'textDim'} size="sm" text="bits/vB"></Text>
                </Row>
              </Row>
            </Card>
          );
        })}
      </Column>
    </Popover>
  );
}
