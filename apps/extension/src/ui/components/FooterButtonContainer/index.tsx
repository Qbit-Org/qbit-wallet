import React from 'react';

import { colors } from '@/ui/theme/colors';
import { Column } from '../Column';
import { Footer } from '../Footer';
import { Row } from '../Row';
import { Text } from '../Text';

export function FooterButtonContainer({ children, compact = false, hint }: { children: React.ReactNode; compact?: boolean; hint?: string }) {
  return (
    <Column>
      <Row style={compact ? { height: hint ? 102 : 76, flexShrink: 0 } : { height: 60 }}></Row>
      <Footer
        style={{
          position: 'absolute',
          height: compact ? 'auto' : 60,
          ...(compact ? { padding: '12px 20px', paddingBottom: 12 } : {}),
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: colors.surface,
          borderTop: `1px solid ${colors.border}`
        }}
      >
        {hint ? <Column gap="md"><Text text={hint} size="xs" color="textFaint" textCenter />{children}</Column> : children}
      </Footer>
    </Column>
  );
}
