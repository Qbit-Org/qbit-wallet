/* eslint-disable quotes */
import { Button, Column, Content, Layout, Logo, Row } from '@/ui/components';
import { useI18n, useWallet } from '@qbit/wallet-state';

import { useNavigate } from '../MainRoute';

export default function WelcomeScreen() {
  const navigate = useNavigate();
  const wallet = useWallet();
  const { t } = useI18n();
  return (
    <Layout>
      <Content preset="middle" style={{ justifyContent: 'flex-start', width: 'min(285px, calc(100% - 40px))', padding: '0 0 24px' }}>
        <Column fullX full gap="zero" style={{ minHeight: 320 }}>
          <Row justifyCenter itemsCenter style={{ flex: 1 }} data-testid="welcome-title">
            <Logo preset="large" text="Qbit Wallet" iconSize={32} data-testid="welcome-logo" />
          </Row>
          <Column gap="lg" style={{ flexShrink: 0 }}>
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
