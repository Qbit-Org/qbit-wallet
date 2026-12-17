import { CSSProperties, useMemo } from 'react';

import { colors } from '@/ui/theme/colors';
import { spacing, spacingGap } from '@/ui/theme/spacing';
import { getUiType } from '@/ui/web';

import { BaseView, BaseViewProps } from '../BaseView';
import './index.less';

type Presets = keyof typeof $viewPresets;
export interface ContentProps extends BaseViewProps {
  preset?: Presets;
}
const $contentStyle = {
  backgroundColor: colors.background,
  display: 'flex',
  boxSizing: 'border-box',
  minHeight: 0,
  flex: 1,
  flexDirection: 'column',
  justifyItems: 'center',
  gap: spacingGap.lg,

  alignSelf: 'stretch',
  overflowY: 'auto',
  overflowX: 'hidden'
} as CSSProperties;

const $viewPresets = {
  large: Object.assign({}, $contentStyle, {
    alignItems: 'stretch',
    padding: `16px ${spacing.gutter}px`
  }),
  middle: Object.assign({}, $contentStyle, {
    alignItems: 'center',
    justifyContent: 'safe center',
    width: 'min(324px, calc(100% - 44px))',
    alignSelf: 'center'
  } as CSSProperties)
};

export function Content(props: ContentProps) {
  const { style: $styleOverride, preset, ...rest } = props;
  const { isNotification, isPop, isSidePanel } = getUiType();

  const $sidePanelPresets = useMemo(
    () => ({
      large: Object.assign({}, $contentStyle, {
        alignItems: 'stretch',
        padding: `16px ${spacing.gutter}px`
      }),
      middle: Object.assign({}, $contentStyle, {
        alignItems: 'center',
        justifyContent: 'safe center',
        width: '100%',
        maxWidth: '400px',
        alignSelf: 'center',
        padding: '0 20px'
      } as CSSProperties)
    }),
    []
  );

  const presetToUse = isSidePanel ? $sidePanelPresets[preset || 'large'] : $viewPresets[preset || 'large'];
  const $popupStyle = isPop || isNotification ? { paddingTop: spacing.medium } : {};
  const $style = Object.assign({}, presetToUse, $popupStyle, $styleOverride);

  return <BaseView style={$style} {...rest} />;
}
