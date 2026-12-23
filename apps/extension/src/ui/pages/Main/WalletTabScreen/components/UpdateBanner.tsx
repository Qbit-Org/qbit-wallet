import { KeyboardEvent, MouseEvent } from 'react';

import { Card, Icon, Row, Text } from '@/ui/components';
import { colors } from '@/ui/theme/colors';
import { useI18n } from '@qbit/wallet-state';

/** Enter and Space press a control that is not a native button, as a button's would. */
function pressOnKey(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  event.currentTarget.click();
}

/**
 * The home screen's note that a newer release is out: one line, an Update
 * link to the store listing and a close control. Information, not a warning,
 * so it is a plain card in the neutral colours.
 */
export function UpdateBanner({
  version,
  onUpdate,
  onDismiss
}: {
  /** The newer release, as qbit.org named it (`x.y.z`). */
  version: string;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  return (
    <Card preset="style2" style={{ padding: '8px 10px 8px 12px', boxShadow: 'none' }} data-testid="update-banner">
      <Row justifyBetween itemsCenter fullX gap="md">
        <Row itemsCenter gap="sm" style={{ minWidth: 0, flex: 1 }}>
          <Icon icon="arrowUp" size={14} color="textDim" />
          <Text
            text={t('update_banner_available', [version])}
            size="xs"
            color="text"
            style={{ minWidth: 0 }}
            data-testid="update-banner-text"
          />
        </Row>
        <Row itemsCenter gap="md" style={{ flexShrink: 0 }}>
          <div
            role="link"
            tabIndex={0}
            onClick={(event: MouseEvent<HTMLDivElement>) => {
              event.stopPropagation();
              onUpdate();
            }}
            onKeyDown={pressOnKey}
            style={{ cursor: 'pointer' }}
            data-testid="update-banner-update"
          >
            <Text text={t('update_banner_update')} preset="bold" size="xs" style={{ color: colors.accentDark }} />
          </div>
          <div
            role="button"
            tabIndex={0}
            aria-label={t('update_banner_dismiss')}
            onClick={(event: MouseEvent<HTMLDivElement>) => {
              event.stopPropagation();
              onDismiss();
            }}
            onKeyDown={pressOnKey}
            style={{ display: 'flex', padding: 4, margin: -4, cursor: 'pointer' }}
            data-testid="update-banner-dismiss"
          >
            <Icon icon="close" size={14} color="textDim" />
          </div>
        </Row>
      </Row>
    </Card>
  );
}
