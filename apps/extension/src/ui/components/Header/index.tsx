import { ArrowLeft } from 'lucide-react';

import { useI18n } from '@qbit/wallet-state';
import { colors } from '@/ui/theme/colors';

import { Column } from '../Column';
import { Icon } from '../Icon';
import { Row } from '../Row';
import { Text } from '../Text';
import './index.module.less';

interface HeaderProps {
  onBack?: () => void;
  backDisabled?: boolean;
  title?: string;
  centerTitle?: boolean;
  LeftComponent?: React.ReactNode;
  RightComponent?: React.ReactNode;
  children?: React.ReactNode;
  hideLogo?: boolean;
  type?: 'style1' | 'style2' | 'home';
}

function HeaderContainer(props: { children: React.ReactNode; shotHeight?: boolean }) {
  return (
    <div
      style={{
        display: 'block',
        backgroundColor: colors.background
      }}
    >
      <Row
        justifyBetween
        itemsCenter
        style={{
          minHeight: props.shotHeight ? '48px' : '66px',
          paddingInline: 'clamp(12px, calc(14vw - 28px), 22px)'
        }}
      >
        {props.children}
      </Row>
    </div>
  );
}

export function Header(props: HeaderProps) {
  const { t } = useI18n();
  const { onBack, backDisabled, title, LeftComponent, RightComponent, children, type, centerTitle } = props;

  // Render the current children: a header whose content changes after the
  // first render, such as an approval's website bar once its check answers,
  // must show the new content.
  const CenterComponent = children ? children : title ? <Text text={title} textCenter={centerTitle} preset="title" style={{ fontSize: 20 }} /> : undefined;

  if (type === 'style2' || type === 'home') {
    return (
      <HeaderContainer shotHeight={type === 'home' ? false : true}>
        <Row>
          <Column selfItemsCenter>{LeftComponent}</Column>
        </Row>
        <Row>
          <Column selfItemsCenter>{RightComponent}</Column>
        </Row>
      </HeaderContainer>
    );
  }

  return (
    <HeaderContainer shotHeight={title ? false : true}>
      <Row style={{ flexShrink: 0 }}>
        <Column selfItemsCenter>
          {LeftComponent}
          {onBack && (
            <Row
              onClick={
                backDisabled
                  ? undefined
                  : (e) => {
                      onBack();
                    }
              }
              style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', background: colors.surface, border: `1px solid ${colors.border}`, ...(backDisabled ? { opacity: 0.4, cursor: 'not-allowed' } : {}) }}
              aria-label={t('back')}
              aria-disabled={backDisabled}
              data-testid="header-back-button"
            >
              <Icon>
                <ArrowLeft size="1em" />
              </Icon>
            </Row>
          )}
        </Column>
      </Row>

      <Row itemsCenter justifyCenter={centerTitle} style={{ flex: 1, minWidth: 0 }}>{CenterComponent}</Row>

      <Row justifyEnd style={centerTitle && onBack && !RightComponent ? { width: 36, flexShrink: 0 } : undefined}>
        <Column selfItemsCenter>{RightComponent}</Column>
      </Row>
    </HeaderContainer>
  );
}
