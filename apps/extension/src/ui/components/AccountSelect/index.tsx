import { ArrowRightLeft, Check, Copy } from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useId, useRef, useState } from 'react';

import { AccountSwitcherSheet } from '@/ui/components/AccountSwitcher';
import { WalletTags, walletTagsFor } from '@/ui/components/WalletIdentity';
import { WALLET_COLOR_VALUES } from '@/ui/theme/walletColors';
import { shortAddress } from '@/ui/utils';
import { useCopyAddress } from '@/ui/utils/useCopyAddress';
import { QbitRecoveryState, resolveWalletColor } from '@qbit/wallet-shared';
import { useCurrentAccount, useCurrentKeyring, useI18n } from '@qbit/wallet-state';

import './index.less';

interface AccountSelectProps {
  /**
   * The current wallet's recovery state as the home screen last fetched it.
   * The keyring snapshot in the store goes stale after a recovery change, so
   * the tags follow this, as the recovery cards do.
   */
  recoveryState?: QbitRecoveryState;
}

/**
 * The home screen's account card: which wallet and account are open. Tapping
 * the address copies it; tapping anywhere else opens the account switcher.
 */
const AccountSelect = ({ recoveryState }: AccountSelectProps) => {
  const currentKeyring = useCurrentKeyring();
  const currentAccount = useCurrentAccount();
  const copyAddress = useCopyAddress();
  const { t } = useI18n();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);

  const address = currentAccount.address;
  const [copied, setCopied] = useState<{ address: string }>();
  const CopyIcon = copied?.address === address ? Check : Copy;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const walletName = currentKeyring.alianName;
  const walletLabel = useId();
  const color = resolveWalletColor(currentKeyring.color, currentKeyring.index);
  const tint = WALLET_COLOR_VALUES[color];
  const accountName = currentAccount.alianName ?? '';
  const tags = walletTagsFor(currentKeyring, recoveryState ?? currentKeyring.qbitRecovery);

  const closeSwitcher = useCallback(() => {
    setSwitcherOpen(false);
    // The card stays mounted after a switch, so focus can go back to it.
    openButtonRef.current?.focus();
  }, []);

  return (
    <>
      <div className="account-card" role="group" aria-labelledby={walletLabel}>
        <span hidden id={walletLabel} data-testid="account-select-wallet-name">
          {walletName}
        </span>
        {/* Covers the whole card under the copy control, so a tap anywhere else opens the switcher.
            Being on top of the names, it also carries them in full for the pointer. */}
        <button
          ref={openButtonRef}
          type="button"
          className="account-card__open"
          aria-haspopup="dialog"
          aria-expanded={switcherOpen}
          aria-label={t('account_switcher_open_label', [accountName, walletName])}
          title={`${walletName}\n${accountName}`}
          onClick={() => setSwitcherOpen(true)}
          data-testid="account-select"
        />
        <span
          className="account-card__color"
          data-testid="account-select-wallet-tile"
          data-color={color}
          aria-hidden="true"
          style={{ '--account-light': tint.light, '--account-dark': tint.dark } as CSSProperties}
        />
        <div className="account-card__text">
          <div className="account-card__name-line">
            <span className="account-card__account-name" data-testid="account-select-account-name">
              {accountName}
            </span>
            <WalletTags tags={tags} testIdFor={(tag) => `account-select-tag-${tag}`} />
          </div>
          <button
            type="button"
            className="account-card__copy"
            aria-label={t('account_switcher_copy_address_label', [accountName])}
            onClick={async () => {
              setCopied((await copyAddress(address)) ? { address } : undefined);
            }}
            data-testid="account-select-copy"
          >
            <span className="account-card__address">{shortAddress(address)}</span>
            <CopyIcon size={16} aria-hidden="true" focusable="false" />
          </button>
        </div>
        <span className="account-card__chevron" aria-hidden="true">
          <ArrowRightLeft size={18} focusable="false" />
        </span>
      </div>
      {switcherOpen && <AccountSwitcherSheet onClose={closeSwitcher} />}
    </>
  );
};

export default AccountSelect;
