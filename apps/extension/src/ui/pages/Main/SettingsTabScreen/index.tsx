import { Column, Content, Footer, Header, Icon, Layout, Row, Text } from '@/ui/components';
import { NavTabBar } from '@/ui/components/NavTabBar';
import { SwitchNetworkBar } from '@/ui/components/SwitchNetworkBar';
import { fontSizes } from '@/ui/theme/font';
import { DISCORD_URL, TWITTER_URL } from '@qbit/wallet-shared';
import {
  SettingsItemType,
  useChain,
  useI18n,
  useNavigation,
  useSettingsTabScreenLogic,
  useVersionInfo
} from '@qbit/wallet-state';

import { SettingsItemRow } from './SettingsItemRow';

export default function SettingsTabScreen() {
  const versionInfo = useVersionInfo();
  const nav = useNavigation();
  const { t } = useI18n();
  const { websiteUrl } = useChain();
  const {
    settings_connectedSites,
    settings_switchNetwork,
    settings_addressBook,
    settings_security,
    settings_appearance,
    settings_advanced,
    settings_aboutus,
    settings_lockwallet
  } = useSettingsTabScreenLogic();

  const renderGroup = (items: SettingsItemType[]) => (
    <Column fullX classname="quiet-settings-group" style={{ gap: 0 }}>
      {items
        .filter((v) => v)
        .map((item) => (
          <SettingsItemRow key={item.key} item={item} />
        ))}
    </Column>
  );

  return (
    <Layout>
      <Header
        type="home"
        LeftComponent={
          <Row>
            <Text preset="title" text={t('settings')} style={{ fontSize: 'clamp(18px, 6.6vw, 26px)' }} />
          </Row>
        }
        RightComponent={
          <Row itemsCenter gap="sm">
            <button
              type="button"
              className="prism-icon"
              aria-label={t('language')}
              onClick={() => nav.navigate('LanguageScreen')}
            >
              <Icon icon="language" size={20} color="textDim" />
            </button>
            <SwitchNetworkBar />
          </Row>
        }
      />
      <Content style={{ paddingTop: 4 }}>
        <Column>
          <Column style={{ alignItems: 'center' }}>
            <Column fullX>
              {renderGroup([settings_connectedSites, settings_switchNetwork, settings_addressBook])}
              {renderGroup([settings_security, settings_appearance, settings_advanced])}
              {renderGroup([settings_lockwallet, settings_aboutus])}
            </Column>
          </Column>

          <Row justifyCenter gap="xl" mt="sm">
            {([
              ['website', t('official_qbit_website'), websiteUrl],
              ['discord', 'Discord', DISCORD_URL],
              ['twitter', 'X', TWITTER_URL]
            ] as const).map(([icon, label, url]) => (
              <button key={icon} className="prism-icon" type="button" aria-label={label} onClick={() => nav.navToUrl(url)}>
                <Icon icon={icon} size={fontSizes.iconMiddle} color="textDim" />
              </button>
            ))}
          </Row>
          <Text text={`${t('version')} ${versionInfo.currentVesion}`} preset="sub" textCenter />
        </Column>
      </Content>
      <Footer px="zero" py="zero">
        <NavTabBar tab="settings" />
      </Footer>
    </Layout>
  );
}
