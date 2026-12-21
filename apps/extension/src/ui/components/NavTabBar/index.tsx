import { useState } from 'react';

import { colors } from '@/ui/theme/colors';
import { TabOption, useI18n, useNavigation } from '@qbit/wallet-state';

import { Column } from '../Column';
import { Grid } from '../Grid';
import { Icon, IconTypes } from '../Icon';
import { Text } from '../Text';
import { markMineTabSeen, readMineTabSeen } from './mineTabSeen';

export function NavTabBar({ tab }: { tab: TabOption }) {
  // Read once per mount: every tab screen mounts its own NavTabBar, so the
  // badge reflects the stored flag after each tab switch.
  const [mineTabSeen] = useState(readMineTabSeen);

  return (
    <Grid
      columns={4}
      style={{
        width: '100%',
        minHeight: '62px',
        borderTop: `1px solid ${colors.line}`,
        backgroundColor: colors.surface,
        padding: '7px clamp(4px, 2vw, 12px)',
        gap: 'clamp(2px, 1vw, 8px)',
        boxSizing: 'border-box'
      }}
    >
      <TabButton tabName="home" icon="qbitWallet" iconSize={26.45} isActive={tab === 'home'} data-testid="tab-home" />
      <TabButton tabName="buy" icon="buy" isActive={tab === 'buy'} data-testid="tab-buy" />
      <TabButton
        tabName="mine"
        icon="mine"
        isActive={tab === 'mine'}
        showNewBadge={!mineTabSeen && tab !== 'mine'}
        data-testid="tab-mine"
      />
      <TabButton tabName="discover" icon="compass" isActive={tab === 'discover'} data-testid="tab-discover" />
    </Grid>
  );
}

function TabButton({
  tabName,
  icon,
  iconSize = 20,
  isActive,
  showNewBadge = false,
  'data-testid': dataTestId
}: {
  tabName: Exclude<TabOption, 'settings'>;
  icon: IconTypes;
  iconSize?: number;
  isActive: boolean;
  showNewBadge?: boolean;
  'data-testid'?: string;
}) {
  const nav = useNavigation();
  const { t } = useI18n();

  return (
    <Column
      classname="wallet-tab"
      aria-current={isActive ? 'page' : undefined}
      justifyCenter
      itemsCenter
      onClick={(e) => {
        if (tabName === 'home') {
          nav.navigate('MainScreen');
        } else if (tabName === 'buy') {
          nav.navigate('BuyTabScreen');
        } else if (tabName === 'mine') {
          markMineTabSeen();
          nav.navigate('MineTabScreen');
        } else if (tabName === 'discover') {
          nav.navigate('DiscoverTabScreen');
        }
      }}
      data-testid={dataTestId}
      style={{ borderRadius: 10, gap: 4 }}
    >
      <div style={{ position: 'relative', display: 'flex' }}>
        <Icon size={iconSize} icon={icon} color={isActive ? 'accentDark' : 'muted'} />
        {showNewBadge && <NewBadge />}
      </div>
      <Text
        text={t(`nav_${tabName}`)}
        size="xxs"
        textCenter
        style={{ fontSize: 'clamp(10px, 3.3vw, 12px)' }}
        color={isActive ? 'accentDark' : 'textDim'}
      />
    </Column>
  );
}

function NewBadge() {
  return (
    <span
      data-testid="tab-new-badge"
      style={{
        position: 'absolute',
        top: -7,
        right: 'clamp(-32px, calc(15px - 12vw), -14px)',
        padding: '1px 4px',
        borderRadius: 5,
        fontSize: 'clamp(8px, 2.5vw, 9px)',
        fontWeight: 700,
        lineHeight: 1.3,
        letterSpacing: 0.4,
        color: colors.onPrimary,
        backgroundColor: colors.primary,
        whiteSpace: 'nowrap',
        pointerEvents: 'none'
      }}
    >
      NEW
    </span>
  );
}
