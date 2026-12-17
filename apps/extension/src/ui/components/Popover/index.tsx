import React from 'react';

import { useI18n } from '@qbit/wallet-state';
import { useOverlayFocus } from '../KeyboardDialog/useOverlayFocus';
import { colors } from '@/ui/theme/colors';
import { Icon } from '../Icon';
import { Row } from '../Row';

export const Popover = (props: {
  children: React.ReactNode;
  onClose?: () => void;
  closeOnOverlayClick?: boolean;
  contentStyle?: React.CSSProperties;
  'data-testid'?: string;
}) => {
  const { children, onClose, closeOnOverlayClick = false, contentStyle, 'data-testid': dataTestId, ...rest } = props;
  const { t } = useI18n();
  const focus = useOverlayFocus(onClose);
  return (
    <div
      {...focus}
      className="popover-container"
      onClick={(event) => {
        if (closeOnOverlayClick && event.target === event.currentTarget) onClose?.();
      }}
      style={{
        backgroundColor: colors.overlay
      }}
    >
      <div
        style={{
          backgroundColor: colors.surface,
          width: 340,
          maxWidth: 'calc(100vw - 24px)',
          boxSizing: 'border-box',
          // Auto margins center the card while it fits and collapse to zero
          // when it outgrows the overlay, keeping both edges scrollable.
          margin: 'auto',
          padding: 20,
          borderRadius: 14,
          border: `1px solid ${colors.border}`,
          boxShadow: `0 24px 54px rgba(7, 17, 11, 0.14)`,
          position: 'relative',
          ...contentStyle
        }}
        data-testid={dataTestId}
      >
        {onClose && (
          <Row
            aria-label={t('close')}
            style={{ position: 'absolute', top: 10, right: 10, padding: 10, borderRadius: 14 }}
            justifyEnd
            onClick={() => {
              onClose();
            }}
            data-testid="popover-close"
          >
            <Icon icon="close" size={12} />
          </Row>
        )}

        {children}
      </div>
    </div>
  );
};
