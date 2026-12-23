import { X } from 'lucide-react';

import { Card, Icon, Text } from '@/ui/components';
import { useI18n } from '@qbit/wallet-state';

import './updateBanner.less';

/**
 * The home screen's note that a newer release is out: a short line, an Update
 * button that opens the store listing and a close button. Information, not a
 * warning, so it is a plain card in the neutral colours.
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
    <Card preset="style2" classname="update-banner" style={{ padding: '2px 4px 2px 12px' }} data-testid="update-banner">
      <Icon icon="arrowUp" size={14} color="textDim" />
      <Text
        text={t('update_banner_available', [version])}
        size="xs"
        style={{ minWidth: 0, flex: 1 }}
        data-testid="update-banner-text"
      />
      <button type="button" className="update-banner__update" onClick={onUpdate} data-testid="update-banner-update">
        {t('update_banner_update')}
      </button>
      <button
        type="button"
        className="prism-icon"
        aria-label={t('update_banner_dismiss')}
        onClick={onDismiss}
        data-testid="update-banner-dismiss"
      >
        <X size={16} aria-hidden />
      </button>
    </Card>
  );
}
