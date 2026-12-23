import { CSSProperties, useMemo } from 'react';

import { colors } from '@/ui/theme/colors';
import { getUiType } from '@/ui/web';
import { BaseView, BaseViewProps } from '../BaseView';

export type FooterProps = BaseViewProps;

const $footerBaseStyle = {
  display: 'block',
  flexShrink: 0,
  minHeight: 20,
  padding: 10,
  paddingBottom: 20,
  bottom: 0
} as CSSProperties;

export function Footer(props: FooterProps) {
  const { style: $styleOverride, ...rest } = props;
  const { isSidePanel } = getUiType();

  // No surface sets a width: the footer is a block in the column layout, or
  // placed with left and right, so it spans the window with its padding
  // inside. A width of 100% added the padding to it, and in the side panel
  // pushed the footer and its buttons past the window's right edge.
  const footerStyle = useMemo(() => {
    return {
      ...$footerBaseStyle,
      backgroundColor: isSidePanel ? colors.surface : undefined
    };
  }, [isSidePanel]);

  const $style = Object.assign({}, footerStyle, $styleOverride);
  return <BaseView style={$style} {...rest} />;
}
