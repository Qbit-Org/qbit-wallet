/* eslint-disable quotes */
import { Button, Column, Content, Layout, Text } from '@/ui/components';
import { QbitHero } from '@/ui/components/Prism';
import { useI18n, useWallet } from '@qbit/wallet-state';

import { useNavigate } from '../MainRoute';

export default function WelcomeScreen() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { t } = useI18n();
  return (
    <Layout>
      <Content preset="middle" style={{ justifyContent: 'flex-start', width: '100%', padding: '0 0 24px' }}>
        <Column fullX full gap="xl" style={{ minHeight: 320 }}>
          <Column justifyCenter itemsCenter gap="zero" style={{ flex: 1, minHeight: 0 }} data-testid="welcome-title">
            <QbitHero />
            <Text text="Qbit Wallet" preset="title-bold" size="xxxl" disableTranslate data-testid="welcome-logo" />
            <Text
              text={t('welcome_tagline')}
              textCenter
              color="textDim"
              style={{
                marginTop: 10,
                maxWidth: 'min(260px, calc(100% - 44px))',
                textWrap: 'balance',
                lineHeight: '20px'
              }}
            />
          </Column>
          <Column
            fullX
            selfItemsCenter
            gap="lg"
            style={{ flexShrink: 0, maxWidth: 380, boxSizing: 'border-box', paddingInline: 22 }}
          >
            <Button
              text={t('welcome_create_wallet')}
              preset="primary"
              data-testid="create-new-wallet-button"
              onClick={async () => {
                const hasVault = await wallet.hasVault();
                if (hasVault) {
                  navigate('CreateHDWalletScreen', { isImport: false });
                } else {
                  navigate('CreatePasswordScreen', { isNewAccount: true });
                }
              }}
            />
            <Button
              text={t('welcome_restore_wallet')}
              preset="default"
              data-testid="import-wallet-button"
              onClick={async () => {
                const hasVault = await wallet.hasVault();
                if (hasVault) {
                  navigate('CreateHDWalletScreen', { isImport: true });
                } else {
                  navigate('CreatePasswordScreen', { isNewAccount: false });
                }
              }}
            />
          </Column>
        </Column>
      </Content>
    </Layout>
  );
}
