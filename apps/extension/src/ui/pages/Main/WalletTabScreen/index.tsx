import { useEffect, useState } from 'react';

import { Content, Footer, Layout } from '@/ui/components';
import AccountSelect from '@/ui/components/AccountSelect';
import { FeeRateIcon } from '@/ui/components/FeeRateIcon';
import LoadingPage from '@/ui/components/LoadingPage';
import { NavTabBar } from '@/ui/components/NavTabBar';
import { Waves } from '@/ui/components/Prism';
import { ThemeToggle } from '@/ui/components/ThemeToggle';
import { VersionNotice } from '@/ui/components/VersionNotice';
import { getCurrentTab } from '@/ui/web/tabs';
import { KeyringType } from '@qbit/keyring-service/types';
import { BUS_METHODS, CHROME_WEB_STORE_LISTING_URL, QbitRecoveryState, VersionDetail } from '@qbit/wallet-shared';
import '@qbit/wallet-state';
import {
  uiEventBus,
  useChain,
  useCurrentAccount,
  useCurrentKeyring,
  useIsUnlocked,
  useNavigation,
  useSkipVersionCallback,
  useVersionInfo,
  useWallet
} from '@qbit/wallet-state';
import { ChainType } from '@qbit/wallet-types';

import { useNavigate } from '../../MainRoute';
import { WalletMenu } from './WalletMenu';
import { BalanceCard } from './components/BalanceCard';
import { VISUALLY_HIDDEN } from './components/balanceCardLayout';
import { HomeTips } from './components/HomeTips';
import { RecentActivity } from './components/RecentActivity';
import { WalletActions } from './components/WalletActions';
import { QbitRecoveryWarning } from './components/QbitRecoveryWarning';
import { QbitSendPlanResumeCard } from './components/QbitSendPlanResumeCard';
import { UpdateBanner } from './components/UpdateBanner';

import './index.less';

const STORAGE_VERSION_KEY = 'version_detail';

export default function WalletTabScreen() {
  const navigate = useNavigate();

  const chain = useChain();
  const currentKeyring = useCurrentKeyring();
  const currentAccount = useCurrentAccount();

  const wallet = useWallet();
  const [connected, setConnected] = useState(false);
  // The recovery state shown, with the wallet it was read for.
  const [recovery, setRecovery] = useState<{ keyringKey: string; state: QbitRecoveryState | undefined }>({
    keyringKey: currentKeyring.key,
    state: currentKeyring.qbitRecovery
  });
  const recoveryState = recovery.keyringKey === currentKeyring.key ? recovery.state : currentKeyring.qbitRecovery;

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

  if (!isUnlocked || !currentAccount.address) {
    return <LoadingPage />;
  }
  return (
    <Layout>
      <Content classname="wallet-home-content" style={{ padding: 0, paddingTop: 0 }}>
        <div className="wallet-home">
          <section className="wallet-overview" data-theme="dark">
            <Waves />
            <header className="wallet-home-header">
              <div className="wallet-fees">
                <FeeRateIcon />
                <span
                  data-testid="wallet-network"
                  style={chain.enum === ChainType.QBIT_MAINNET ? VISUALLY_HIDDEN : undefined}
                >
                  {chain.iconLabel}
                </span>
              </div>
              <ThemeToggle />
              <WalletMenu />
            </header>
            <div className="wallet-notices">
              <HomeTips />

              {!versionInfo.skipped ? (
                <UpdateBanner
                  version={versionInfo.newVersion}
                  onUpdate={() => nav.navToUrl(CHROME_WEB_STORE_LISTING_URL)}
                  onDismiss={() => skipVersion(versionInfo.newVersion)}
                />
              ) : null}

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
            </div>

            <BalanceCard
              accountKey={`${currentKeyring.key}:${currentAccount.address}`}
              walletName={currentKeyring.alianName}
              accountName={currentAccount.alianName ?? ''}
            />
          </section>
          <AccountSelect recoveryState={recoveryState} />
          <WalletActions hideReceive={recoveryState?.status === 'migrated'} />
          <RecentActivity />
        </div>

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
