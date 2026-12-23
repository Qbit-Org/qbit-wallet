import { Lock } from 'lucide-react';

import type { ActionMenuItem } from '@/ui/components/AccountSwitcher/ActionMenu';
import { useI18n, useNavigation, useTools, useWallet } from '@qbit/wallet-state';

export function useLockWalletAction(closeMenu: () => void): ActionMenuItem {
  const { t } = useI18n();
  const wallet = useWallet();
  const nav = useNavigation();
  const tools = useTools();

  const lockWallet = () => {
    closeMenu();
    // Navigate only after the lock round-trip succeeds; if the wallet is
    // still unlocked, the unlock screen would just bounce straight back to
    // main, so a failed lock surfaces a toast instead.
    wallet
      .lockWallet()
      .then(() => {
        nav.navToLock({
          autoUnlockByFace: false
        });
      })
      .catch((error: unknown) => {
        console.error('LockWalletButton error:', error);
        tools.toastError(t('failed_to_lock_wallet'));
      });
  };

  return {
    label: t('lock'),
    icon: <Lock size={18} />,
    onSelect: lockWallet,
    'data-testid': 'lock-wallet-button'
  };
}
