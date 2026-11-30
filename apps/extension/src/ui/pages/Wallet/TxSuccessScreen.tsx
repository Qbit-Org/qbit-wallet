import { Button, Column, Content, Footer, Header, Icon, Layout, Row, Text } from '@/ui/components';
import { QbitSendPlanStages } from '@/ui/components/QbitSendPlanStages';
import { spacing } from '@/ui/theme/spacing';
import { shortAddress } from '@/ui/utils';
import { useTxSuccessScreenLogic } from '@qbit/wallet-state';

export default function TxSuccessScreen() {
  const { onClickDone, onClickContinueConsolidation, consolidation, sendPlanStages, t, txid, txAction } =
    useTxSuccessScreenLogic();
  // A send plan's stages go above the result, which then sits closer to
  // them so the result and Done stay in view at the popup's height.
  const planStages = sendPlanStages.length > 0;

  return (
    <Layout>
      <Header title={t('tx_sent_title')} />

      <Content style={{ gap: spacing.small }}>
        {planStages ? <QbitSendPlanStages stages={sendPlanStages} showSigningDetail /> : null}
        <Column justifyCenter mt={planStages ? 'md' : 'xxl'} gap={planStages ? 'lg' : 'xl'}>
          <Row justifyCenter>
            <Icon icon="success" size={50} style={{ alignSelf: 'center' }} />
          </Row>

          <Text preset="title" text={t('tx_sent_title')} textCenter />
          <Text preset="sub" text={t('tx_sent_desc')} color="textDim" textCenter />

          {txAction.type === 'explorer' ? (
            <Row justifyCenter itemsCenter clickable onClick={txAction.onClick}>
              <Icon icon="eye" color="textDim" />
              <Text preset="regular-bold" text={t('view_on_block_explorer')} color="textDim" />
            </Row>
          ) : (
            <Row justifyCenter itemsCenter clickable onClick={txAction.onClick}>
              <Icon icon="copy" color="textDim" />
              <Text preset="regular-bold" text={shortAddress(txid)} color="textDim" />
            </Row>
          )}
          <span data-testid="tx-success-txid" data-txid={txid} hidden />
        </Column>
      </Content>
      <Footer>
        <Column>
          {consolidation ? (
            <Button
              full
              preset="primary"
              text={t('consolidation_next_batch')}
              onClick={onClickContinueConsolidation}
              data-testid="tx-success-consolidate-button"
            />
          ) : null}
          <Button full text={t('done')} onClick={onClickDone} data-testid="tx-success-done-button" />
        </Column>
      </Footer>
    </Layout>
  );
}
