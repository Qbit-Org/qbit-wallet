import type { CSSProperties } from 'react';

import { Button, Card, Column, Text } from '@/ui/components';
import { colors } from '@/ui/theme/colors';
import type { QbitRecoveryState } from '@qbit/wallet-shared';
import { useI18n } from '@qbit/wallet-state';

const $warningCardStyle: CSSProperties = {
  border: `1px solid ${colors.warning_content}`,
  backgroundColor: 'rgba(244, 182, 44, 0.08)'
};

/**
 * The home card of a recovered wallet whose funds are moving to a new
 * wallet, or have moved there; a wallet that is only seed-only restored
 * gets no card.
 */
export function QbitRecoveryWarning({ state, onMoveFunds }: { state: QbitRecoveryState; onMoveFunds: () => void }) {
  const { t } = useI18n();
  const confirmedPlans = state.migration?.plans.filter((plan) => plan.status === 'confirmed').length || 0;
  const totalPlans = state.migration?.plans.length || 0;

  if (state.status === 'migrated') {
    return (
      <Card data-testid="qbit-recovery-archived" style={$warningCardStyle}>
        <Column gap="lg" fullX>
          <Text text={t('qbit_recovery_archived_title')} preset="bold" color="warning" />
          <Text text={t('qbit_recovery_archived_body')} color="textDim" />
          {state.otherNetworksPendingRecovery ? (
            <Text
              text={t('qbit_recovery_other_networks_hint')}
              color="warning"
              data-testid="qbit-recovery-other-networks-hint"
            />
          ) : null}
          <Button
            preset="defaultV2"
            text={t('qbit_recovery_check_new_funds')}
            onClick={onMoveFunds}
            data-testid="qbit-recovery-resume-button"
          />
        </Column>
      </Card>
    );
  }

  if (state.status === 'migrating') {
    return (
      <Card data-testid="qbit-recovery-migrating">
        <Column gap="sm" fullX>
          <Text text={t('qbit_recovery_migrating_title')} preset="bold" color="warning" />
          <Text text={t('qbit_recovery_migrating_body')} color="textDim" />
          {state.migration?.destinationAddress ? (
            <Text text={t('qbit_recovery_destination_value', state.migration.destinationAddress)} wrap selectText />
          ) : null}
          <Text text={t('qbit_recovery_progress', [confirmedPlans.toString(), totalPlans.toString()])} />
          <Button
            preset="primary"
            text={t('qbit_recovery_resume_migration')}
            onClick={onMoveFunds}
            data-testid="qbit-recovery-resume-button"
          />
        </Column>
      </Card>
    );
  }

  // A seed-only restored wallet signs as any other does: SLH-DSA is
  // stateless, and the restore flow explained the rebuilt signature count
  // once. Whatever an earlier release stored as its acknowledgement or
  // dismissal, the home screen shows nothing for it.
  return null;
}
