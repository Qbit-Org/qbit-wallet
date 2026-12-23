import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Lock } from 'lucide-react';

import { Button, Card, Column, Input, Row, Text } from '@/ui/components';
import { AddressTypeCard2 } from '@/ui/components/AddressTypeCard';
import { FooterButtonContainer } from '@/ui/components/FooterButtonContainer';
import { Spin } from '@/ui/components/Spin';
import { colors } from '@/ui/theme/colors';
import { ContextData, UpdateContextDataParams } from '@/ui/pages/Account/createHDWalletComponents/types';
import { useNavigate } from '@/ui/pages/MainRoute';
import { satoshisToAmount, walletErrorMessage } from '@/ui/utils';
import { checkFirstRunSetup, firstRunSetupStays } from '@/ui/utils/firstRunSetupCheck';
import { getPasswordStrengthWord } from '@/ui/utils/password-utils';
import {
  ADDRESS_TYPES,
  QbitRestoreReport,
  getAccountDerivationPath,
  getQbitHdPathForChainType
} from '@qbit/wallet-shared';
import {
  useChainType,
  useCreateAccountCallback,
  useI18n,
  useRestoreQbitWalletCallback,
  useTools,
  useWallet
} from '@qbit/wallet-state';
import { AddressType } from '@qbit/wallet-types';

function formatRestoreNetwork(network: QbitRestoreReport['network']) {
  return `${network.charAt(0).toUpperCase()}${network.slice(1)}`;
}

export function Step2({
  contextData,
  updateContextData
}: {
  contextData: ContextData;
  updateContextData: (params: UpdateContextDataParams) => void;
}) {
  const wallet = useWallet();
  const tools = useTools();
  const { t } = useI18n();
  const chainType = useChainType();
  const qbitHdPath = useMemo(() => getQbitHdPathForChainType(chainType), [chainType]);

  const hdPathOptions = useMemo(() => {
    const p2mr = ADDRESS_TYPES.find((v) => v.value === AddressType.P2MR);
    if (!p2mr) {
      return [];
    }
    return [
      {
        label: p2mr.name,
        hdPath: qbitHdPath,
        addressType: p2mr.value,
        usesBip44Path: false
      }
    ];
  }, [qbitHdPath]);

  const [previewAddresses, setPreviewAddresses] = useState<string[]>(hdPathOptions.map((v) => ''));

  const [addressAssets, setAddressAssets] = useState<{
    [key: string]: { totalAmount: string; satoshis: number };
  }>({});

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // After a restore: the report (facts only), then one page about restored
  // wallets, which explains the rebuilt signature count and offers to move
  // the funds to a new wallet with a new seed phrase.
  const [phase, setPhase] = useState<'form' | 'scanning' | 'report' | 'about'>('form');
  const [report, setReport] = useState<QbitRestoreReport | null>(null);
  const [retrying, setRetrying] = useState(false);
  // The restored wallet's own two-live-wallet signs: its latched hint, and
  // what the restore's scan of that wallet found. Other wallets' hints say
  // nothing about this phrase.
  const [concurrentHint, setConcurrentHint] = useState(false);
  const [ownScanConcurrent, setOwnScanConcurrent] = useState(false);
  // Set once the hint read has answered (or cannot be made), so a check that
  // no notice shows does not pass before the read could show one.
  const [concurrentChecked, setConcurrentChecked] = useState(false);
  const restoreInProgress = useRef(false);
  // Authoritative passphrase: seeded at mount, then written only by the input's
  // onChange. Never synced back from contextData — a stale parent update must
  // not be able to overwrite what the user typed.
  const passphraseRef = useRef(contextData.passphrase);
  const [passphrase, setPassphrase] = useState(contextData.passphrase);
  const [passphraseExpanded, setPassphraseExpanded] = useState(!!contextData.passphrase);
  const [passphraseConfirmation, setPassphraseConfirmation] = useState('');
  const confirmationRef = useRef('');
  const [showPassphraseMismatch, setShowPassphraseMismatch] = useState(false);
  const passphrasesMatch = contextData.isRestore || passphrase === passphraseConfirmation;
  const strengthData = passphrase ? getPasswordStrengthWord(passphrase, t) : null;
  const strength = !strengthData ? 0 : strengthData.text === t('not_long_enough') ? 1
    : strengthData.text === t('strong') ? 4 : strengthData.text === t('average') ? 3 : 2;
  const meterColor = strength === 4 ? colors.success : strength === 3 ? colors.warning : colors.dangerText;
  const previewGeneration = useRef(0);

  const createAccount = useCreateAccountCallback();
  const restoreQbitWallet = useRestoreQbitWalletCallback();
  const navigate = useNavigate();

  const [recommendedTypeIndex, setRecommendedTypeIndex] = useState(0);

  useEffect(() => {
    const option = hdPathOptions[recommendedTypeIndex];
    if (option) {
      updateContextData({ addressType: option.addressType, addressTypeIndex: recommendedTypeIndex });
    }
  }, [recommendedTypeIndex]);

  // The back button and step tabs live in the parent screen; mirror the
  // scanning phase into shared context so it can lock them while a chain
  // scan is in flight. Floor-scan retries re-enter the same uncancellable
  // scan from the report, so they hold the lock too. Effects run only after
  // paint while the restore RPC starts immediately, so the scan entry points
  // below also raise the flag imperatively — this mirror reconciles it and
  // clears it when scanning ends. The cleanup keeps the flag from sticking
  // if this step ever unmounts mid-scan.
  // Once the restore is done the wallet exists: the step tabs stay locked so
  // the seed form cannot run the restore again, and Back only steps from the
  // page about restored wallets to the report.
  useEffect(() => {
    updateContextData({
      restoreScanning: phase === 'scanning' || retrying,
      restoreFinished: phase === 'report' || phase === 'about',
      restoreBack: phase === 'about' ? () => setPhase('report') : undefined
    });
    return () => {
      updateContextData({ restoreScanning: false, restoreBack: undefined });
    };
  }, [phase, retrying, updateContextData]);

  const generateAddress = async () => {
    // Previews are re-requested on every passphrase change while older
    // derivations may still be in flight; only the newest generation may
    // publish its result.
    const generation = ++previewGeneration.current;
    const addresses: string[] = [];
    for (let i = 0; i < hdPathOptions.length; i++) {
      const options = hdPathOptions[i];
      try {
        const keyring = await wallet.createTmpKeyringWithMnemonics(
          contextData.mnemonics,
          options.hdPath,
          contextData.passphrase,
          options.addressType,
          1
        );
        if (generation !== previewGeneration.current) {
          return;
        }
        // const address = keyring.accounts[0].address;
        // addresses.push(address);
        keyring.accounts.forEach((v) => {
          addresses.push(v.address);
        });
      } catch (e) {
        console.log(e);
        if (generation !== previewGeneration.current) {
          return;
        }
        setError(walletErrorMessage(e, t('unknown_error')));
        return;
      }
    }
    // A preview that succeeds takes back the refusal an earlier one showed,
    // so Continue is not held for a passphrase that has been corrected.
    setError('');
    setPreviewAddresses(addresses);
  };

  useEffect(() => {
    generateAddress();
  }, [contextData.passphrase, qbitHdPath]);

  const fetchAddressesBalance = async () => {
    if (!contextData.isRestore) {
      return;
    }

    const addresses = previewAddresses;
    if (!addresses[0]) return;

    setLoading(true);
    const balances = await wallet.getMultiAddressSummaries(addresses.join(','));
    setLoading(false);

    const addressAssets: { [key: string]: { totalAmount: string; satoshis: number } } = {};
    let maxSatoshis = 0;
    let recommended = 0;
    for (let i = 0; i < addresses.length; i++) {
      const address = addresses[i];
      const balance = balances[i];
      const satoshis = balance.totalSatoshis;
      addressAssets[address] = {
        totalAmount: satoshisToAmount(balance.totalSatoshis),
        satoshis
      };
      if (satoshis > maxSatoshis) {
        maxSatoshis = satoshis;
        recommended = i;
      }
    }
    if (maxSatoshis > 0) {
      setRecommendedTypeIndex(recommended);
    }

    setAddressAssets(addressAssets);
  };

  useEffect(() => {
    fetchAddressesBalance();
  }, [previewAddresses]);

  const disabled = useMemo(() => {
    if (!error) {
      return false;
    } else {
      return true;
    }
  }, [error]);

  const onNext = async () => {
    if (!contextData.isRestore && passphraseRef.current !== confirmationRef.current) {
      setShowPassphraseMismatch(true);
      return;
    }
    try {
      const option = hdPathOptions[contextData.addressTypeIndex];
      if (!option) {
        throw new Error(t('not_supported'));
      }

      if (contextData.isRestore) {
        // Once a restore succeeds the keyring exists, so the orchestration
        // never re-runs from this mount; the guard clears only on failure.
        if (restoreInProgress.current) {
          return;
        }
        restoreInProgress.current = true;
        // Lock the parent's back/tab controls in the same render pass as the
        // scanning UI; leaving during the pre-effect gap would unmount this
        // step and orphan the already running restore.
        updateContextData({ restoreScanning: true });
        setPhase('scanning');
        if (!(await checkFirstRunSetup())) return;
        const restoreReport = await restoreQbitWallet(
          contextData.mnemonics,
          option.hdPath,
          passphraseRef.current,
          contextData.addressType
        );
        setReport(restoreReport);
        setOwnScanConcurrent(
          Boolean(
            restoreReport.restoredKeyring &&
              restoreReport.floorsCompleted &&
              restoreReport.floorScan.possibleConcurrentInstance
          )
        );
        setPhase('report');
        return;
      }

      // Asked first: a setup whose connection dropped is over, and another
      // page may have saved its own wallet since, which this one must not join.
      if (!(await checkFirstRunSetup())) return;
      await createAccount(
        contextData.mnemonics,
        option.hdPath,
        passphraseRef.current,
        contextData.addressType,
        1
      );
      navigate('MainScreen');
    } catch (e) {
      // A connection that dropped meanwhile leaves the outcome unknown here: the
      // wallet may be saved all the same. The check waits for that, and takes
      // the page to the wallet, or back to the password if none was saved.
      if (!(await firstRunSetupStays())) return;
      restoreInProgress.current = false;
      tools.toastError(walletErrorMessage(e, t('unknown_error')));
      setPhase('form');
    }
  };

  // The migration screen for the wallet just restored, named by the restore
  // itself: the current wallet can be another one by now, as another window
  // may have switched wallets during the floor scan. The restore screen is
  // replaced by home first, so Back from the migration returns home instead
  // of to a seed form that would run the restore again.
  const moveFundsToNewWallet = () => {
    const restored = report?.restoredKeyring;
    if (!restored) {
      // A background older than the report's wallet identity: never guess.
      tools.toastError(t('unknown_error'));
      return;
    }
    navigate('MainScreen', undefined, undefined, { replace: true });
    navigate('QbitRecoveryMigrationScreen', {
      sourceKeyringIndex: restored.index,
      sourceAnchorPubkey: restored.anchorPubkey
    });
  };

  const refreshConcurrentHint = () => {
    const restored = report?.restoredKeyring;
    // A background older than the report's wallet identity can only answer
    // for every wallet at once, which may be another wallet's hint.
    if (!restored) {
      setConcurrentChecked(true);
      return;
    }
    wallet
      .getQbitConcurrentInstanceHint(restored)
      .then((hint) => setConcurrentHint(hint))
      .catch(() => undefined)
      .finally(() => setConcurrentChecked(true));
  };

  useEffect(() => {
    if (phase !== 'report' && phase !== 'about') {
      return;
    }
    refreshConcurrentHint();
  }, [phase, report]);

  const retryFloorScan = async () => {
    if (!report || report.floorsCompleted) {
      return;
    }
    // Same pre-effect gap as onNext: the retry re-enters the uncancellable
    // scan immediately, so the parent lock cannot wait for the mirror effect.
    updateContextData({ restoreScanning: true });
    setRetrying(true);
    try {
      const summary = await wallet.runQbitRestoreFloorScan();
      const stillPending = await wallet.getQbitRestoreFloorsPending();
      if (stillPending) {
        // The scan resolved without lifting the signing gate; keep the
        // failure card and retry affordance visible.
        tools.toastError(t('qbit_restore_floors_incomplete_warning'));
        return;
      }
      setReport({
        network: report.network,
        accountsRestored: report.accountsRestored,
        discovery: report.discovery,
        ...(report.restoredKeyring ? { restoredKeyring: report.restoredKeyring } : {}),
        floorsCompleted: true,
        floorScan: summary
      });
    } catch (e) {
      const floorError = walletErrorMessage(e, t('unknown_error'));
      // The failure card shows why the latest attempt failed, which can
      // differ from the restore's; the toast alone closes after a few seconds.
      setReport({
        network: report.network,
        accountsRestored: report.accountsRestored,
        discovery: report.discovery,
        ...(report.restoredKeyring ? { restoredKeyring: report.restoredKeyring } : {}),
        floorsCompleted: false,
        floorError
      });
      tools.toastError(floorError);
    } finally {
      // A failed or partial retry may still have latched the persisted
      // two-live-wallet hint; refresh it regardless of outcome.
      refreshConcurrentHint();
      setRetrying(false);
    }
  };

  if (phase === 'scanning') {
    return (
      <Column full itemsCenter justifyCenter gap="xl" data-testid="restore-scanning">
        <Spin size="large" data-testid="restore-scanning-spinner" />
        <Text text={t('qbit_restore_scanning')} preset="sub" textCenter />
      </Column>
    );
  }

  // Activity beyond the restored addresses: another copy of this phrase may
  // be signing too. Shown on the report, which a closed popup or an auto-lock
  // may be the last of, and again beside the offer to move the funds.
  const possibleConcurrentUse = Boolean(report?.restoredKeyring) && (ownScanConcurrent || concurrentHint);

  if (phase === 'report' && report) {
    // Accounts whose history is too long to enumerate had their floor read
    // from the explorer's address statistics; name them so support can tell.
    const statsFloorIndexes = report.floorsCompleted
      ? [
          ...new Set(
            report.floorScan.floorSources
              .filter((record) => record.source === 'address-stats')
              .map((record) => record.index)
          )
        ].sort((left, right) => left - right)
      : [];
    return (
      <Column data-testid="restore-report-page">
        <Text
          text={t('qbit_restore_report_title')}
          preset="title-bold"
          textCenter
          data-testid="restore-report"
        />

        <Row justifyBetween data-testid="restore-report-network-row">
          <Text text={t('qbit_restore_network')} preset="bold" />
          <Text text={formatRestoreNetwork(report.network)} data-testid="restore-report-network" />
        </Row>
        <Row justifyBetween data-testid="restore-report-accounts-row">
          <Text text={t('qbit_restore_accounts_restored')} preset="bold" />
          <Text text={`${report.accountsRestored}`} data-testid="restore-report-accounts" />
        </Row>

        {statsFloorIndexes.length > 0 && (
          <Text
            text={t('qbit_restore_stats_floor_notice', [statsFloorIndexes.join(', ')])}
            preset="sub"
            data-testid="restore-report-stats-floor"
          />
        )}

        {report.discovery.truncated && (
          <Text text={t('qbit_restore_scan_truncated_warning')} color="warning" data-testid="restore-report-truncated" />
        )}

        {possibleConcurrentUse && (
          <Card data-testid="restore-report-concurrent">
            <Text text={t('qbit_restore_concurrent_use_notice')} color="warning" />
          </Card>
        )}
        {concurrentChecked && <span hidden data-testid="restore-report-concurrent-checked" />}

        {!report.floorsCompleted && (
          <Column>
            <Card data-testid="restore-report-floors-incomplete">
              <Column>
                <Text text={t('qbit_restore_floors_incomplete_warning')} color="error" />
                <Text text={report.floorError} color="error" />
              </Column>
            </Card>
            <Button
              text={t('qbit_restore_retry_floor_scan')}
              onClick={retryFloorScan}
              disabled={retrying}
              data-testid="restore-retry-button"
            />
          </Column>
        )}

        <FooterButtonContainer compact>
          <Button
            text={t('continue')}
            preset="primary"
            onClick={() => setPhase('about')}
            disabled={retrying}
            data-testid="restore-report-continue"
          />
        </FooterButtonContainer>
      </Column>
    );
  }

  if (phase === 'about' && report) {
    return (
      <Column gap="lg" data-testid="restore-about-page">
        <Text text={t('qbit_restore_about_title')} preset="title-bold" textCenter data-testid="restore-about" />
        <Text text={t('qbit_restore_about_body')} data-testid="restore-about-body" />
        <Text text={t('qbit_restore_about_move_hint')} data-testid="restore-about-move-hint" />

        {possibleConcurrentUse && (
          <Card data-testid="restore-about-concurrent">
            <Text text={t('qbit_restore_concurrent_use_notice')} color="warning" />
          </Card>
        )}

        <Column gap="sm">
          <Button
            text={t('qbit_recovery_move_funds')}
            preset="defaultV2"
            // Moving funds signs, which the restore's floor scan keeps locked
            // until it completes.
            disabled={!report.floorsCompleted}
            onClick={moveFundsToNewWallet}
            full
            data-testid="restore-about-move-funds"
          />
          {!report.floorsCompleted && (
            <Text
              text={t('qbit_restore_move_funds_after_scan')}
              preset="sub"
              data-testid="restore-about-move-funds-unavailable"
            />
          )}
        </Column>

        <Text text={t('qbit_restore_about_later')} preset="sub" data-testid="restore-about-later" />

        <FooterButtonContainer compact>
          <Button
            text={t('qbit_restore_continue_to_wallet')}
            preset="primary"
            onClick={() => navigate('MainScreen', undefined, undefined, { replace: true })}
            data-testid="restore-about-continue"
          />
        </FooterButtonContainer>
      </Column>
    );
  }

  return (
    <Column gap="xl">
      {!contextData.isRestore && (
        <Column gap="xl">
          <Column gap="sm" style={{ paddingBottom: 20, borderBottom: '1px solid var(--qbit-line)' }}>
            <Text text={t('address_type')} size="xs" color="textDim" data-testid="address-type-title" />
            <Row itemsCenter gap="sm">
              <Lock size={16} strokeWidth={1.6} color={colors.textDim} aria-hidden="true" />
              <Text text={hdPathOptions[0]?.label} preset="bold" size="sm" />
            </Row>
          </Column>
          <Column gap="sm" style={{ paddingBottom: 20, borderBottom: '1px solid var(--qbit-line)' }}>
            <Text text={t('seed_phrase')} size="xs" color="textDim" />
            <Row itemsCenter gap="sm">
              <Check size={16} strokeWidth={1.8} color={colors.green} aria-hidden="true" />
              <Text
                text={t(contextData.mnemonics.trim().split(/\s+/).length === 24 ? 'setup_seed_24_words' : 'setup_seed_12_words')}
                preset="bold"
                size="sm"
                data-testid="wallet-details-seed-length"
              />
            </Row>
          </Column>
        </Column>
      )}
      {contextData.isRestore && <Text text={t('address_type')} preset="bold" data-testid="address-type-title" />}

      {contextData.isRestore && hdPathOptions.map((item, index) => {
        const address = previewAddresses[index];
        const assets = addressAssets[address] || {
          totalAmount: '--',
          satoshis: 0
        };
        const hasVault = contextData.isRestore && assets.satoshis > 0;
        if (item.usesBip44Path && !hasVault) {
          return null;
        }

        const hdPath = getAccountDerivationPath(item.hdPath, 0, false);
        return (
          <AddressTypeCard2
            key={index}
            label={`${item.label}`}
            items={[
              {
                address,
                satoshis: assets.satoshis,
                path: hdPath
              }
            ]}
            checked={index == contextData.addressTypeIndex}
            onClick={() => {
              updateContextData({
                addressTypeIndex: index,
                addressType: item.addressType
              });
            }}
            data-testid={`address-type-card-${index}`}
          />
        );
      })}

      {error && <Text text={error} color="error" />}

      <Column gap="md">
        <Row itemsCenter justifyBetween>
          <Text text={t('setup_passphrase_optional')} preset="bold" size="sm" />
          {!contextData.isRestore && !passphraseExpanded && (
            <button
              type="button"
              aria-expanded={false}
              aria-controls="setup-passphrase-fields"
              onClick={() => setPassphraseExpanded(true)}
              data-testid="passphrase-add-button"
              style={{ padding: '4px 0 4px 12px', border: 0, background: 'transparent', color: colors.green,
                fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
              {t('setup_add_passphrase')}
            </button>
          )}
        </Row>
        {(contextData.isRestore || passphraseExpanded) && (
          <div id="setup-passphrase-fields" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div id="setup-passphrase-guidance" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Text text={t('setup_passphrase_explanation')} size="xs" color="textDim" />
              <Text text={t('setup_passphrase_unlock_difference')} size="xs" color="textDim" />
            </div>
            <Input
              preset="password"
              placeholder={t('setup_passphrase_placeholder')}
              aria-label={t('setup_passphrase_optional')}
              aria-describedby="setup-passphrase-guidance"
              autoFocus={!contextData.isRestore && !contextData.passphrase}
              value={passphrase}
              onChange={(e) => {
                passphraseRef.current = e.target.value;
                setPassphrase(e.target.value);
                setShowPassphraseMismatch(false);
                updateContextData({ passphrase: e.target.value });
              }}
              data-testid="passphrase-input"
            />
            {!contextData.isRestore && (
              <>
                <div
                  role="meter"
                  aria-label={t('setup_passphrase_strength')}
                  aria-valuemin={0}
                  aria-valuemax={4}
                  aria-valuenow={strength}
                  aria-valuetext={strength ? t(strength === 4 ? 'strong' : strength === 3 ? 'average' : 'weak') : undefined}
                  style={{ display: 'flex', gap: 4, padding: '4px 0' }}>
                  {[1, 2, 3, 4].map(segment => (
                    <span key={segment} style={{ flex: 1, height: 4, borderRadius: 2,
                      backgroundColor: segment <= strength ? meterColor : colors.line,
                      transition: 'background-color 150ms ease' }} />
                  ))}
                </div>
                <Input
                  preset="password"
                  placeholder={t('setup_confirm_passphrase')}
                  aria-label={t('setup_confirm_passphrase')}
                  aria-invalid={showPassphraseMismatch}
                  aria-describedby="setup-passphrase-error"
                  value={passphraseConfirmation}
                  onChange={(e) => {
                    confirmationRef.current = e.target.value;
                    setPassphraseConfirmation(e.target.value);
                    setShowPassphraseMismatch(false);
                  }}
                  onBlur={() => setShowPassphraseMismatch(!passphrasesMatch && !!passphraseConfirmation)}
                  data-testid="passphrase-confirm-input"
                />
                <div id="setup-passphrase-error" aria-live="polite"
                  style={{ minHeight: 18, fontSize: 12, lineHeight: '18px', color: colors.dangerText }}>
                  <span style={{ visibility: showPassphraseMismatch ? 'visible' : 'hidden' }}>
                    {t('setup_passphrases_must_match')}
                  </span>
                </div>
              </>
            )}
          </div>
        )}
      </Column>

      <FooterButtonContainer compact>
        <Button
          text={t(contextData.isRestore ? 'continue' : 'setup_create_wallet')}
          preset="primary"
          onClick={onNext}
          disabled={disabled || !passphrasesMatch}
          data-testid="address-type-continue-button"
        />
      </FooterButtonContainer>

      {loading && <Spin />}
    </Column>
  );
}
