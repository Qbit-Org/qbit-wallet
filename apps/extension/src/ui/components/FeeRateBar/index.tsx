import { CSSProperties, ReactNode } from 'react';

import { clickOnKey } from '@/ui/utils/keyboard';
import { colors } from '@/ui/theme/colors';
import { useFeeRateBarLogic, useI18n } from '@qbit/wallet-state';

import { Column } from '../Column';
import { Input } from '../Input';
import { Row } from '../Row';
import { Text } from '../Text';

export function FeeRateBar({
  readonly,
  quote,
  headerRight
}: Parameters<typeof useFeeRateBarLogic>[0] & { headerRight?: ReactNode }) {
  const {
    feeOptions,
    feeOptionIndex,
    setFeeOptionIndex,
    isSpecialLocale,
    isCustomOption,
    feeRateInputVal,
    adjustFeeRateInput,
    minFeeRate,
    showCustomInput,
    toggleCustomInput,
    feeEstimateUnavailable,
    fallbackFeeRate
  } = useFeeRateBarLogic({
    readonly,
    quote
  });

  const { t } = useI18n();

  return (
    <Column>
      <Row justifyBetween itemsCenter fullX>
        <Text text={t('network_fee_2')} />
        {headerRight}
      </Row>

      <div className="fee-options" data-long-labels={isSpecialLocale}>
        {feeOptions.map((v) => {
          const index = v.index;
          let selected = index === feeOptionIndex;
          if (readonly) {
            selected = false;
          }

          return (
            <div
              key={v.title}
              role="button"
              aria-pressed={selected}
              aria-disabled={readonly}
              tabIndex={readonly ? -1 : 0}
              onKeyDown={readonly ? undefined : clickOnKey}
              onClick={() => {
                if (readonly) {
                  return;
                }
                setFeeOptionIndex(index);
                if (index === feeOptionIndex && !isCustomOption(v)) {
                  toggleCustomInput(!showCustomInput);
                }
              }}
              style={Object.assign(
                {},
                {
                  border: '1px solid var(--qbit-control)',
                  backgroundColor: colors.surface,
                  minHeight: 68,
                  flex: 1,
                  minWidth: 0,
                  textAlign: 'center',
                  padding: 4,
                  borderRadius: 13,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  cursor: 'pointer'
                } as CSSProperties,
                selected ? { border: `1px solid ${colors.accentDark}`, backgroundColor: colors.accentWash } : {}
              )}
              data-selected={selected}
              data-testid={`fee-rate-option-${index}`}
            >
              <Text
                text={v.title}
                textCenter
                style={{
                  color: selected ? colors.accentDark : colors.text,
                  fontSize: 12
                }}
              />
              {!isCustomOption(v) && (
                <Text
                  text={`${v.feeRate} bits/vB`}
                  size="xs"
                  textCenter
                  style={{ color: selected ? colors.accentDark : colors.text }}
                />
              )}
              {!isCustomOption(v) && (
                <Text
                  text={`${v.desc}`}
                  size="xs"
                  textCenter
                  style={{ color: selected ? colors.accentDark : colors.textDim }}
                />
              )}
            </div>
          );
        })}
      </div>

      {feeEstimateUnavailable ? (
        <Text
          text={
            fallbackFeeRate === undefined
              ? t('fee_estimates_unavailable')
              : t('fee_estimates_unavailable_using_default', [String(fallbackFeeRate)])
          }
          size="xs"
          color="warning"
          data-testid="fee-estimates-unavailable"
        />
      ) : null}

      {showCustomInput && (
        <Input
          preset="amount"
          placeholder={'bits/vB'}
          value={feeRateInputVal}
          decimalPlaces={2}
          onAmountInputChange={(amount) => {
            adjustFeeRateInput(amount);
          }}
          autoFocus={true}
          enableStepper={true}
          step={0.01}
          min={minFeeRate}
        />
      )}
    </Column>
  );
}
