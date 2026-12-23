import { useCallback, useRef } from 'react';
import { HashRouter, Navigate, Route, Routes, useNavigate as useNavigateOrigin } from 'react-router-dom';

import { ErrorBoundary } from '../components/ErrorBoundary';
import { PageStartup } from '../components/PageStartup';
import { ApprovalProvider } from '../providers/ApprovalProvider';
import { NavigationProvider } from '../providers/NavigationProvider';
import AddKeyringScreen from './Account/AddKeyringScreen';
import CreateHDWalletScreen from './Account/CreateHDWalletScreen';
import CreatePasswordScreen from './Account/CreatePasswordScreen';
import CreateReadonlyWalletScreen from './Account/CreateReadonlyWalletScreen';
import CreateWatchWalletScreen from './Account/CreateWatchWalletScreen';
import UnlockScreen from './Account/UnlockScreen';
import ApprovalScreen from './Approval/ApprovalScreen';
import ConnectedSitesScreen from './Approval/ConnectedSitesScreen';
import BoostScreen from './Main/BoostScreen';
import BuyTabScreen from './Main/BuyTabScreen';
import DiscoverTabScreen from './Main/DiscoverTabScreen';
import MineTabScreen from './Main/MineTabScreen';
import SettingsTabScreen from './Main/SettingsTabScreen';
import WalletTabScreen from './Main/WalletTabScreen';
import { BalanceRefreshDelay } from './Main/WalletTabScreen/components/BalanceRefreshDelay';
import WelcomeScreen from './Main/WelcomeScreen';
import PhishingScreen from './Phishing/PhishingScreen';
import AboutUsScreen from './Settings/AboutUsScreen';
import AddressTypeScreen from './Settings/AddressTypeScreen';
import AdvancedScreen from './Settings/AdvancedScreen';
import { RegtestAccessScreen } from './Settings/AdvancedScreen/RegtestAccessScreen';
import ChangePasswordScreen from './Settings/ChangePasswordScreen';
import ContactsScreen from './Settings/ContactsScreen';
import EditContactScreen from './Settings/EditContactScreen';
import ExportMnemonicsScreen from './Settings/ExportMnemonicsScreen';
import ExportPrivateKeyScreen from './Settings/ExportPrivateKeyScreen';
import AppearanceScreen from './Settings/AppearanceScreen';
import BiometricUnlockScreen from './Settings/BiometricUnlockScreen';
import LanguageScreen from './Settings/LanguageScreen';
import NetworkTypeScreen from './Settings/NetworkTypeScreen';
import SecurityScreen from './Settings/SecurityScreen';
import { LockTimePage } from './Settings/SecurityScreen/LockTimePage';
import UpgradeNoticeScreen from './Settings/UpgradeNoticeScreen';
import TestScreen from './Test/TestScreen';
import HistoryScreen from './Wallet/HistoryScreen';
import QbitConsolidationScreen from './Wallet/QbitConsolidationScreen';
import QbitRecoveryMigrationScreen from './Wallet/QbitRecoveryMigrationScreen';
import QbitSendPlanReviewScreen from './Wallet/QbitSendPlanReviewScreen';
import QbitSendPlanScreen from './Wallet/QbitSendPlanScreen';
import ReceiveScreen from './Wallet/ReceiveScreen';
import TxConfirmScreen from './Wallet/TxConfirmScreen';
import TxCreateScreen from './Wallet/TxCreateScreen';
import TxFailScreen from './Wallet/TxFailScreen';
import TxSuccessScreen from './Wallet/TxSuccessScreen';
import './index.module.less';

const isDevelopment = process.env.NODE_ENV === 'development';

export const routes = {
  BoostScreen: {
    path: '/',
    element: <BoostScreen />
  },
  WelcomeScreen: {
    path: '/welcome',
    element: <WelcomeScreen />
  },
  MainScreen: {
    path: '/main',
    element: <WalletTabScreen />
  },
  BuyTabScreen: {
    path: '/buy',
    element: <BuyTabScreen />
  },
  MineTabScreen: {
    path: '/mine',
    element: <MineTabScreen />
  },
  DiscoverTabScreen: {
    path: '/discover',
    element: <DiscoverTabScreen />
  },
  AppTabScreen: {
    path: '/app',
    element: <Navigate to="/discover" replace />
  },
  SettingsTabScreen: {
    path: '/settings',
    element: <SettingsTabScreen />
  },
  CreateHDWalletScreen: {
    path: '/account/create-hd-wallet',
    element: <CreateHDWalletScreen />
  },
  // The New account screen became a dialog over the account switcher (#177);
  // a URL kept from a build that had the screen opens the home screen.
  CreateAccountScreenRedirect: {
    path: '/account/create',
    element: <Navigate to="/main" replace />
  },
  CreatePasswordScreen: {
    path: '/account/create-password',
    element: <CreatePasswordScreen />
  },
  UnlockScreen: {
    path: '/account/unlock',
    element: <UnlockScreen />
  },
  ReceiveScreen: {
    path: '/wallet/receive',
    element: <ReceiveScreen />
  },
  QbitRecoveryMigrationScreen: {
    path: '/wallet/qbit-recovery-migration',
    element: <QbitRecoveryMigrationScreen />
  },

  TxCreateScreen: {
    path: '/wallet/tx/create',
    element: <TxCreateScreen />
  },
  QbitConsolidationScreen: {
    path: '/wallet/tx/consolidate',
    element: <QbitConsolidationScreen />
  },
  TxConfirmScreen: {
    path: '/wallet/tx/confirm',
    element: <TxConfirmScreen />
  },
  QbitSendPlanReviewScreen: {
    path: '/wallet/tx/plan/review',
    element: <QbitSendPlanReviewScreen />
  },
  QbitSendPlanScreen: {
    path: '/wallet/tx/plan',
    element: <QbitSendPlanScreen />
  },
  TxSuccessScreen: {
    path: '/wallet/tx/success',
    element: <TxSuccessScreen />
  },
  TxFailScreen: {
    path: '/wallet/tx/fail',
    element: <TxFailScreen />
  },

  NetworkTypeScreen: {
    path: '/settings/network-type',
    element: <NetworkTypeScreen />
  },
  SecurityScreen: {
    path: '/settings/security',
    element: <SecurityScreen />
  },
  ChangePasswordScreen: {
    path: '/settings/password',
    element: <ChangePasswordScreen />
  },
  BiometricUnlockScreen: {
    path: '/settings/biometric',
    element: <BiometricUnlockScreen />
  },
  ExportMnemonicsScreen: {
    path: '/settings/export-mnemonics',
    element: <ExportMnemonicsScreen />
  },
  ExportPrivateKeyScreen: {
    path: '/settings/export-privatekey',
    element: <ExportPrivateKeyScreen />
  },
  AdvancedScreen: {
    path: '/settings/advanced',
    element: <AdvancedScreen />
  },
  LanguageScreen: {
    path: '/settings/language',
    element: <LanguageScreen />
  },
  AppearanceScreen: {
    path: '/settings/appearance',
    element: <AppearanceScreen />
  },
  LockTimePage: {
    path: '/settings/lock-time',
    element: <LockTimePage />
  },
  RegtestAccessScreen: {
    path: '/settings/regtest-access',
    element: <RegtestAccessScreen />
  },
  HistoryScreen: {
    path: '/wallet/history',
    element: <HistoryScreen />
  },
  ApprovalScreen: {
    path: '/approval',
    element: <ApprovalScreen />
  },
  ConnectedSitesScreen: {
    path: '/connected-sites',
    element: <ConnectedSitesScreen />
  },
  AddKeyringScreen: {
    path: '/account/add-keyring',
    element: <AddKeyringScreen />
  },
  CreateReadonlyWalletScreen: {
    path: '/account/create-readonly-wallet',
    element: <CreateReadonlyWalletScreen />
  },

  UpgradeNoticeScreen: {
    path: '/settings/upgrade-notice',
    element: <UpgradeNoticeScreen />
  },
  AddressTypeScreen: {
    path: '/settings/address-type',
    element: <AddressTypeScreen />
  },
  ContactsScreen: {
    path: '/settings/contacts',
    element: <ContactsScreen />
  },
  EditContactScreen: {
    path: '/settings/contacts/edit',
    element: <EditContactScreen />
  },
  EditContactWithChainScreen: {
    path: '/settings/contact/:address/:chain',
    element: <EditContactScreen />
  },
  phishing: {
    path: '/phishing',
    element: <PhishingScreen />
  },

  AboutUsScreen: {
    path: '/settings/about-us',
    element: <AboutUsScreen />
  }
};

if (isDevelopment) {
  routes['TestScreen'] = {
    path: '/test',
    element: <TestScreen />
  };

  routes['CreateWatchWalletScreen'] = {
    path: '/account/create-watch-wallet',
    element: <CreateWatchWalletScreen />
  };
}

export type RouteTypes = keyof typeof routes;

export function useNavigate() {
  const navigate = useNavigateOrigin();
  const navigatingRef = useRef(false);

  return useCallback(
    (routKey: RouteTypes | '#back', state?: any, pathState?: any, options?: { replace?: boolean }) => {
      /** Prevent duplicate route entries while navigation is in flight. */
      if (navigatingRef.current) {
        return;
      }

      navigatingRef.current = true;
      // A new history entry, unless `replace` takes the current one's place.
      const replace = options?.replace === true;

      if (routKey === '#back') {
        window.history.back();
        navigatingRef.current = false;
        return;
      }

      if (!routes[routKey]) {
        navigatingRef.current = false;
        return;
      }

      const route: any = routes[routKey];
      if (route.getDynamicPath) {
        const path = route.getDynamicPath(pathState);
        navigate(path, { replace, state });
        navigatingRef.current = false;
        return;
      }

      navigate(
        {
          pathname: route.path
        },
        { replace, state }
      );

      navigatingRef.current = false;
    },
    [navigate]
  );
}

// Route changes stay urgent updates, as they were with react-router 6. Version
// 7 wraps them in React.startTransition unless told not to, and a screen can
// then paint before its mount effects have run, most often after a step back
// on a busy page. The unlock returns (sendFormReturn.ts, sendPlanReturn.ts)
// and the history helpers were written for a screen whose effects have run
// once it shows: without this, the step back to a send plan's screen after an
// unlock failed under load. The tests "route updates stay urgent" in
// test/sendPlanReturn.test.tsx fail without it.
const Main = () => (
  <PageStartup>
    <HashRouter useTransitions={false}>
      <NavigationProvider>
        <ApprovalProvider>
          <BalanceRefreshDelay>
            <Routes>
              {Object.keys(routes)
                .map((v) => routes[v])
                .map((v) => (
                  <Route key={v.path} path={v.path} element={<ErrorBoundary>{v.element}</ErrorBoundary>} />
                ))}
            </Routes>
          </BalanceRefreshDelay>
        </ApprovalProvider>
      </NavigationProvider>
    </HashRouter>
  </PageStartup>
);

export default Main;
