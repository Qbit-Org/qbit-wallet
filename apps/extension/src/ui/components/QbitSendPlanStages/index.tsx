import { Card, Column, Icon, Progress, Row, Text } from '@/ui/components';
import { Spin } from '@/ui/components/Spin';
import { fontSizes } from '@/ui/theme/font';
import type { QbitSendPlanSigningView, QbitSendPlanStage } from '@qbit/wallet-state';

function StageIcon({ state }: { state: QbitSendPlanStage['state'] }) {
  if (state === 'done') return <Icon icon="circle-check" size={fontSizes.md} color="green" />;
  if (state === 'active') return <Spin size="small" />;
  return <Icon icon="circle" size={fontSizes.md} color="textDim" />;
}

/**
 * The stages of a send plan (#188) and the state of each, as the plan's
 * progress screen and the success screen of its payment show them. While
 * the plan signs, `signing` says how far it has got, under the signing
 * stage. Nothing is drawn without stages.
 *
 * The signing stage's detail is drawn beside it only with
 * `showSigningDetail`, as the success screen asks: the progress screen
 * says how far signing got under the stage instead.
 */
export function QbitSendPlanStages({
  stages,
  signing,
  showSigningDetail = false
}: {
  stages: QbitSendPlanStage[];
  signing?: QbitSendPlanSigningView;
  showSigningDetail?: boolean;
}) {
  if (stages.length === 0) return null;
  return (
    <Card preset="style2" style={{ padding: '10px 12px' }} data-testid="qbit-send-plan-stages">
      <Column gap="md" fullX>
        {stages.map((stage) => (
          <Column key={stage.key} gap="sm" fullX data-testid={`qbit-send-plan-stage-${stage.key}`}>
            <span data-testid={`qbit-send-plan-stage-${stage.key}-state`} data-state={stage.state} hidden />
            <Row justifyBetween itemsCenter fullX gap="md">
              <Row itemsCenter gap="md">
                <StageIcon state={stage.state} />
                <Text
                  text={stage.label}
                  size="sm"
                  preset={stage.state === 'active' ? 'bold' : 'regular'}
                  color={stage.state === 'pending' ? 'textDim' : 'text'}
                />
              </Row>
              {stage.detail && (stage.key !== 'signing' || showSigningDetail) ? (
                <Text text={stage.detail} size="xs" color="textDim" />
              ) : null}
            </Row>
            {stage.key === 'signing' && signing ? (
              <Column gap="sm" fullX>
                <Progress
                  percent={signing.percent}
                  showInfo={false}
                  ariaLabel={stage.label}
                  ariaValueText={signing.count}
                  data-testid="qbit-send-plan-signing-bar"
                />
                <Row justifyBetween itemsCenter fullX gap="sm">
                  <Text text={signing.count} size="xs" data-testid="qbit-send-plan-signing-count" />
                  {signing.timeLeft ? (
                    <Text text={signing.timeLeft} size="xs" color="textDim" data-testid="qbit-send-plan-time-left" />
                  ) : null}
                </Row>
                {signing.transaction ? (
                  <Text
                    text={signing.transaction}
                    size="xs"
                    color="textDim"
                    data-testid="qbit-send-plan-signing-transaction"
                  />
                ) : null}
              </Column>
            ) : null}
          </Column>
        ))}
      </Column>
    </Card>
  );
}
