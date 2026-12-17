import { useI18n } from '@qbit/wallet-state';
import { Card, Column, Row, Text } from '@/ui/components';
import type { QbitProviderApprovalContext } from '@qbit/wallet-shared';

export default function ProviderContextCard({ context }: { context?: QbitProviderApprovalContext }) {
  const { t } = useI18n();
  if (!context) return null;

  return (
    <Card data-testid="qbit-provider-context" style={{ padding: '10px 12px' }}>
      <Column gap="sm" fullX>
        {[
          [t('provider_origin'), context.origin],
          [t('provider_account'), context.account || t('no_active_account')],
          [t('provider_chain'), context.chain],
          [t('network'), context.network]
        ].map(([label, value]) => (
          <Row key={label} justifyBetween fullX style={{ alignItems: 'baseline' }}>
            <Text text={label} color="textDim" size="xs" style={{ flexShrink: 0, maxWidth: '40%' }} />
            <Text text={value} wrap style={{ minWidth: 0, textAlign: 'right', fontVariantLigatures: 'none' }} />
          </Row>
        ))}
      </Column>
    </Card>
  );
}
