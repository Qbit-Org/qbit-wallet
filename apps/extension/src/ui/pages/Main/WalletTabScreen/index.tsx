import { useEffect, useState } from 'react';

import { Column, Content, Footer, Header, Layout, Row } from '@/ui/components';
import AccountSelect from '@/ui/components/AccountSelect';
import { FeeRateIcon } from '@/ui/components/FeeRateIcon';
import LoadingPage from '@/ui/components/LoadingPage';
import { NavTabBar } from '@/ui/components/NavTabBar';
import { ThemeToggle } from '@/ui/components/ThemeToggle';
import { UpgradePopover } from '@/ui/components/UpgradePopover';
import { VersionNotice } from '@/ui/components/VersionNotice';
import { getCurrentTab } from '@/ui/web/tabs';
import { KeyringType } from '@qbit/keyring-service/types';
import { BUS_METHODS, QbitRecoveryState, VersionDetail } from '@qbit/wallet-shared';
import '@qbit/wallet-state';
import {
  uiEventBus,
  useCurrentAccount,
  useCurrentKeyring,
  useIsUnlocked,
  useNavigation,
  useSkipVersionCallback,
  useVersionInfo,
  useWallet
} from '@qbit/wallet-state';

import { useNavigate } from '../../MainRoute';
import { SwitchChainModal } from '../../Settings/SwitchChainModal';
import { LockWalletButton } from './LockWalletButton';
import { SidePanelExpand } from './SidePanelExpand';
import { BalanceCard } from './components/BalanceCard';
import { HomeTips } from './components/HomeTips';
import { WalletActions } from './components/WalletActions';
import { QbitRecoveryWarning } from './components/QbitRecoveryWarning';
import { QbitSendPlanResumeCard } from './components/QbitSendPlanResumeCard';

import './index.less';

const STORAGE_VERSION_KEY = 'version_detail';

export default function WalletTabScreen() {
  const navigate = useNavigate();

  const currentKeyring = useCurrentKeyring();
  const currentAccount = useCurrentAccount();

  const wallet = useWallet();
  const [connected, setConnected] = useState(false);
  // The recovery state shown, with the wallet it was read for.
  const [recovery, setRecovery] = useState<{ keyringKey: string; state: QbitRecoveryState | undefined }>({
    keyringKey: currentKeyring.key,
    state: currentKeyring.qbitRecovery
  });
  const recoveryState = recovery.state;

  const skipVersion = useSkipVersionCallback();

  const versionInfo = useVersionInfo();

  const [showVersionNotice, setShowVersionNotice] = useState<VersionDetail | null>(null);

  const nav = useNavigation();
  const isUnlocked = useIsUnlocked();

  useEffect(() => {
    if (!isUnlocked) {
      nav.navToLock({
        autoUnlockByFace: false
      });
    }
  }, [isUnlocked]);

  useEffect(() => {
    const run = async () => {
      const activeTab = await getCurrentTab();
      if (!activeTab) return;
      const site = await wallet.getCurrentConnectedSite(activeTab.id);
      if (site) {
        setConnected(site.isConnected);
      }
    };
    run();
  }, []);

  useEffect(() => {
    setRecovery({ keyringKey: currentKeyring.key, state: currentKeyring.qbitRecovery });
  }, [currentKeyring.key, currentKeyring.index, currentKeyring.qbitRecovery]);

  useEffect(() => {
    if (currentKeyring.type !== KeyringType.QbitHdKeyring) {
      return;
    }

    const keyringIndex = currentKeyring.index;
    const keyringKey = currentKeyring.key;
    // Keyring removal compacts indexes while this screen stays mounted, so
    // the refresh resolves the wallet by its anchor pubkey; the captured
    // index only breaks ties.
    const anchorPubkey = currentKeyring.accounts[0]?.pubkey;

    let cancelled = false;
    let latestRequestId = 0;
    const refresh = () => {
      const requestId = ++latestRequestId;
      wallet
        .getQbitRecoveryState(keyringIndex, anchorPubkey)
        .then((state) => {
          if (cancelled || requestId !== latestRequestId) return;
          setRecovery({ keyringKey, state });
        })
        .catch(() => {
          // Keep the last known snapshot; the next mutation broadcast retries.
        });
    };

    // The redux keyring snapshot only refreshes when the selected account key
    // changes, so recovery lifecycle mutations (migration transitions) leave
    // it stale. Fetch the authoritative state on mount and whenever the
    // background broadcasts an account change.
    refresh();
    uiEventBus.addEventListener(BUS_METHODS.ACCOUNTS_CHANGED, refresh);
    return () => {
      cancelled = true;
      uiEventBus.removeEventListener(BUS_METHODS.ACCOUNTS_CHANGED, refresh);
    };
  }, [currentKeyring.key, currentKeyring.index, currentKeyring.type, wallet]);

  useEffect(() => {
    const run = async () => {
      try {
        const item = localStorage.getItem(STORAGE_VERSION_KEY);
        if (!item) {
          // A missing cache means a fresh install (or cleared storage), not an
          // update; seed it silently so only genuine version changes surface
          // the notice.
          localStorage.setItem(STORAGE_VERSION_KEY, JSON.stringify({ version: versionInfo.currentVesion }));
          return;
        }
        const cached: VersionDetail = JSON.parse(item);
        if (cached.version === versionInfo.currentVesion) {
          return;
        }
        const versionDetail = await wallet.getVersionDetail(versionInfo.currentVesion);

        if (versionDetail && versionDetail.notice) {
          // Cached only on dismiss, so a popup closed mid-notice shows it again.
          setShowVersionNotice(versionDetail);
        } else {
          localStorage.setItem(STORAGE_VERSION_KEY, JSON.stringify(versionDetail));
        }
      } catch (e) {
        console.log(e);
      }
    };
    run();
  }, []);

  const [switchChainModalVisible, setSwitchChainModalVisible] = useState(false);

  if (!currentAccount.address) {
    return <LoadingPage />;
  }
  return (
    <Layout>
      <div className="wallet-home-header">
        <Header
          type="home"
          LeftComponent={
            <img
              src="./images/logo/wallet-logo.png"
              alt="Qbit"
              width={24}
              height={24}
              style={{ display: 'block' }}
              data-testid="wallet-home-logo"
            />
          }
          RightComponent={
            <Row gap="lg" itemsCenter>
              <FeeRateIcon />
              <ThemeToggle />
              <SidePanelExpand />
              <LockWalletButton />
            </Row>
          }
        />
      </div>

      <Content classname="wallet-home-content" style={{ paddingTop: 12 }}>
        {/* Only a state read for the wallet on the card: right after a switch, until the
            state of the wallet switched to is set, the card shows that wallet's own snapshot. */}
        <AccountSelect recoveryState={recovery.keyringKey === currentKeyring.key ? recoveryState : undefined} />

        <Column gap="lg2" mt="md">
          <HomeTips />

          {/* Only a wallet whose funds are moving or have moved gets a card; a
              seed-only restored wallet was told about its rebuilt signature
              count once, when it was restored. */}
          {recoveryState && (recoveryState.status === 'migrating' || recoveryState.status === 'migrated') ? (
            <QbitRecoveryWarning
              key={currentKeyring.key}
              state={recoveryState}
              onMoveFunds={() =>
                navigate('QbitRecoveryMigrationScreen', {
                  sourceKeyringIndex: currentKeyring.index,
                  sourceAnchorPubkey: currentKeyring.accounts[0]?.pubkey
                })
              }
            />
          ) : null}

          <QbitSendPlanResumeCard />

          <BalanceCard />
          <WalletActions hideReceive={recoveryState?.status === 'migrated'} />
        </Column>
        {!versionInfo.skipped && (
          <UpgradePopover
            onClose={() => {
              skipVersion(versionInfo.newVersion);
            }}
          />
        )}

        {switchChainModalVisible && (
          <SwitchChainModal
            onClose={() => {
              setSwitchChainModalVisible(false);
            }}
          />
        )}

        {showVersionNotice && (
          <VersionNotice
            notice={showVersionNotice}
            onClose={() => {
              localStorage.setItem(STORAGE_VERSION_KEY, JSON.stringify(showVersionNotice));
              setShowVersionNotice(null);
            }}
          />
        )}
      </Content>
      <Footer px="zero" py="zero">
        <NavTabBar tab="home" />
      </Footer>
    </Layout>
  );
}
