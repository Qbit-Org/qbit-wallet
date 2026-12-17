import { useState } from 'react';

import { Column, Icon, Row, Text } from '@/ui/components';
import { AddressText } from '@/ui/components/AddressText';
import { colors } from '@/ui/theme/colors';
import { numUtils } from '@qbit/base-utils';
import {
  DecodedPsbt,
  DecodedPsbtInput,
  DecodedPsbtOpReturnOutput,
  DecodedPsbtOutput,
  DecodedPsbtScriptOutput,
  ToSignData
} from '@qbit/wallet-shared';
import { useCurrentAddress, useI18n, useQbitUnit } from '@qbit/wallet-state';

/**
 * How an output with no address is named in place of its recipient: a fee
 * anchor is a pay-to-anchor output the background classified as within the
 * anchor bound, and `p2a` one over it.
 */
const SCRIPT_OUTPUT_LABELS: Record<
  DecodedPsbtScriptOutput['type'] | 'fee_anchor',
  { title: string; warning: string; color: 'dangerText' | 'warning' | 'textDim' }
> = {
  fee_anchor: {
    title: 'Fee anchor',
    warning: 'Lets anyone add fee to speed up this transaction. Anyone can spend its value.',
    color: 'textDim'
  },
  p2a: {
    title: 'P2A anchor (anyone can spend)',
    warning: 'Anyone can spend the value of this output once the transaction confirms.',
    color: 'dangerText'
  },
  unknown_script: {
    title: 'Unknown script',
    warning: 'The wallet cannot decode this output script. Review the raw script in details.',
    color: 'warning'
  }
};

function OpReturnOutputItem({
  index,
  outputInfo,
  qbitUnit
}: {
  index: number;
  outputInfo: DecodedPsbtOpReturnOutput;
  qbitUnit: string;
}) {
  const { opReturn } = outputInfo;

  return (
    <Row
      data-testid={`psbt-op-return-output-${index}`}
      style={index === 0 ? {} : { borderColor: colors.border, borderTopWidth: 1, paddingTop: 10 }}
      itemsCenter
    >
      <Column fullX>
        <Row fullX mb="md">
          <Icon icon="psbt_opreturn" size={28} />

          <Column fullX style={{ minWidth: 0 }}>
            <Row justifyBetween fullX>
              <Text text="OP_RETURN / Public data" color="ticker_color2" preset="bold" />
              <Text text={`${numUtils.satoshisToAmount(outputInfo.value)} ${qbitUnit}`} preset="bold" color="text" />
            </Row>

            <Column fullX gap="sm">
              <Text text="Raw script (hex)" color="textDim" size="xs" />
              <Text
                data-testid="op-return-script-hex"
                text={opReturn.scriptPubKeyHex}
                color="text"
                size="xs"
                selectText
                wrap
                disableTranslate
              />

              {opReturn.chunks.map((chunk, chunkIndex) => (
                <Column key={chunkIndex} fullX gap="zero" data-testid={`op-return-chunk-${chunkIndex}`}>
                  <Text
                    text={`Chunk ${chunkIndex + 1}: push header ${chunk.pushHeaderHex}; data bytes [${chunk.dataStartByte}, ${chunk.dataEndByte}); ${chunk.dataByteLength} bytes`}
                    color="textDim"
                    size="xs"
                  />
                  <Text
                    data-testid={`op-return-chunk-${chunkIndex}-hex`}
                    text={chunk.dataHex || '(empty)'}
                    color="text"
                    size="xs"
                    selectText
                    wrap
                    disableTranslate
                  />
                  {chunk.utf8Preview !== undefined && (
                    <Text
                      data-testid={`op-return-chunk-${chunkIndex}-preview`}
                      text={`UTF-8 preview (supplemental): ${JSON.stringify(chunk.utf8Preview)}`}
                      color="textDim"
                      size="xs"
                    />
                  )}
                </Column>
              ))}

              {opReturn.decodeWarning && (
                <Text
                  data-testid="op-return-decode-warning"
                  text="Decode warning: unable to fully decode this OP_RETURN script. Review the raw script hex above."
                  color="dangerText"
                  size="xs"
                  wrap
                />
              )}

              <Text
                data-testid="op-return-public-warning"
                text="If broadcast, this data will be public and permanently recorded."
                color="dangerText"
                size="xs"
                wrap
              />
            </Column>
          </Column>
        </Row>
      </Column>
    </Row>
  );
}

export function InputItem(props: {
  index: number;
  inputInfo?: DecodedPsbtInput;
  outputInfo?: DecodedPsbtOutput;
  decodedPsbt: DecodedPsbt;
  toSignData?: ToSignData;
}) {
  const { index, inputInfo, outputInfo, decodedPsbt, toSignData } = props;
  const currentAddress = useCurrentAddress();
  const itemInfo = (inputInfo || outputInfo)!;
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  const isToSign = inputInfo && toSignData?.toSignInputs.find((input) => input.index === index);
  const signingKeyCount = inputInfo
    ? (toSignData?.qbitP2mrSigningKeys || []).filter((key) => key.inputIndex === index).length
    : 0;
  const isMyAddress = itemInfo.address === currentAddress;
  const outputRole = outputInfo ? decodedPsbt.spendSummary?.outputRoles[index] : undefined;
  // Neither the wallet's nor the recipient the request named, as the background classified it.
  const isUnrecognised = outputRole === 'unrecognised';
  // Change, a payment to this account or another of the wallet's accounts, as the background labelled it.
  const outputOwner = outputInfo ? decodedPsbt.outputOwners?.[index] : undefined;
  const isChange = outputOwner === 'change';
  const isThisAccount = outputOwner === 'this_account';
  const isOtherAccount = outputOwner === 'other_account';
  const scriptOutputLabel =
    outputInfo?.type === 'p2a' && outputRole === 'anchor'
      ? SCRIPT_OUTPUT_LABELS.fee_anchor
      : outputInfo?.type === 'p2a' || outputInfo?.type === 'unknown_script'
        ? SCRIPT_OUTPUT_LABELS[outputInfo.type]
        : undefined;
  const qbitUnit = useQbitUnit();
  const { t } = useI18n();

  if (outputInfo?.type === 'op_return') {
    return <OpReturnOutputItem index={index} outputInfo={outputInfo} qbitUnit={qbitUnit} />;
  }

  return (
    <Row
      data-testid={inputInfo ? `psbt-input-item-${index}` : `psbt-output-item-${index}`}
      style={index === 0 ? {} : { borderColor: colors.border, borderTopWidth: 1, paddingTop: 10 }}
      itemsCenter
    >
      <Column fullX>
        <Row fullX mb="md">
          {inputInfo && <Icon icon="psbt_input" size={28} />}
          {outputInfo &&
            (outputInfo.address.startsWith('OP') ? (
              <Icon icon="psbt_opreturn" size={28} />
            ) : (
              <Icon icon="psbt_output" size={28} />
            ))}

          <Column fullX style={{ minWidth: 0 }}>
            <Row justifyBetween itemsCenter fullX>
              <Text text={`${numUtils.satoshisToAmount(itemInfo.value)} ${qbitUnit}`} preset="bold" color="text" />
              {(inputInfo || outputInfo?.scriptPubKeyHex) && (
                <Row
                  itemsCenter
                  gap="sm"
                  onClick={() => setDetailsExpanded(!detailsExpanded)}
                  data-testid={`psbt-${inputInfo ? 'input' : 'output'}-details-toggle-${index}`}
                >
                  <Text text={t('details')} size="xs" color="textDim" />
                  <Icon icon={detailsExpanded ? 'up' : 'down'} color="textDim" size={12} />
                </Row>
              )}
            </Row>

            <Row justifyBetween itemsCenter fullX>
              {scriptOutputLabel ? (
                <Text
                  data-testid={`psbt-output-script-label-${index}`}
                  text={scriptOutputLabel.title}
                  color={scriptOutputLabel.color}
                  preset="bold"
                />
              ) : (
                <AddressText address={itemInfo.address} color="accentDark" bold showEye />
              )}
              {isChange ? (
                <Row
                  style={{ padding: '2px 8px', backgroundColor: colors.accent, borderRadius: 8 }}
                  data-testid={`psbt-output-change-${index}`}
                >
                  <Text text={t('psbt_output_change')} color="onPrimary" size="xxs" />
                </Row>
              ) : isThisAccount ? (
                <Row
                  style={{ padding: '2px 8px', backgroundColor: colors.accent, borderRadius: 8 }}
                  data-testid={`psbt-output-this-account-${index}`}
                >
                  <Text text={t('psbt_output_this_account')} color="onPrimary" size="xxs" />
                </Row>
              ) : (
                isMyAddress && (
                  <Row style={{ padding: '2px 8px', backgroundColor: colors.accent, borderRadius: 8 }}>
                    <Text text={t('my_address')} color="onPrimary" size="xxs" />
                  </Row>
                )
              )}
              {isOtherAccount && (
                <Row
                  style={{ padding: '2px 8px', border: `1px solid ${colors.accentDark}`, borderRadius: 8 }}
                  data-testid={`psbt-output-other-account-${index}`}
                >
                  <Text text={t('psbt_output_other_account')} color="accentDark" size="xxs" />
                </Row>
              )}
              {isUnrecognised && (
                <Row
                  style={{ padding: '2px 8px', border: `1px solid ${colors.warning}`, borderRadius: 8 }}
                  data-testid={`psbt-output-unrecognised-${index}`}
                >
                  <Text text={t('unrecognised_output')} color="warning" size="xxs" />
                </Row>
              )}
            </Row>

            {scriptOutputLabel && (
              <Text
                data-testid={`psbt-output-script-warning-${index}`}
                text={scriptOutputLabel.warning}
                color={scriptOutputLabel.color}
                size="xs"
                wrap
              />
            )}

            {isToSign && (
              <Row itemsCenter>
                <Row style={{ borderWidth: 1, borderColor: colors.accent, borderRadius: 8, padding: '2px 8px' }}>
                  <Text
                    text={
                      signingKeyCount > 0
                        ? `Signs with ${signingKeyCount} P2MR ${signingKeyCount === 1 ? 'key' : 'keys'}`
                        : t('to_sign')
                    }
                    color="gold"
                    size="xxs"
                  />
                </Row>
              </Row>
            )}

            {detailsExpanded && inputInfo && (
              <Column fullX gap="sm" mt="sm">
                <Column fullX gap="zero">
                  <Text text="PREVOUT" preset="bold" size="xs" color="textDim" />
                  <Text
                    data-testid={`psbt-input-outpoint-${index}`}
                    text={`${inputInfo.txid}:${inputInfo.vout}`}
                    color="textDim"
                    size="xs"
                    selectText
                    wrap
                    disableTranslate
                  />
                </Column>
                {inputInfo.witnessUtxoScriptHex && (
                  <Column fullX gap="zero">
                    <Text text="WITNESS SCRIPT" preset="bold" size="xs" color="textDim" />
                    <Text
                      data-testid={`psbt-input-script-${index}`}
                      text={inputInfo.witnessUtxoScriptHex}
                      color="textDim"
                      size="xs"
                      selectText
                      wrap
                      disableTranslate
                    />
                  </Column>
                )}
                {inputInfo.sequence !== undefined && (
                  <Column fullX gap="zero">
                    <Text text="SEQUENCE" preset="bold" size="xs" color="textDim" />
                    <Text
                      data-testid={`psbt-input-sequence-${index}`}
                      text={`${inputInfo.sequence}`}
                      color="textDim"
                      size="xs"
                      selectText
                      disableTranslate
                    />
                  </Column>
                )}
              </Column>
            )}

            {detailsExpanded && outputInfo?.scriptPubKeyHex && (
              <Column fullX gap="zero" mt="sm">
                <Text text="OUTPUT SCRIPT" preset="bold" size="xs" color="textDim" />
                <Text
                  data-testid={`psbt-output-script-${index}`}
                  text={outputInfo.scriptPubKeyHex}
                  color="textDim"
                  size="xs"
                  selectText
                  wrap
                  disableTranslate
                />
              </Column>
            )}
          </Column>
        </Row>
      </Column>
    </Row>
  );
}
