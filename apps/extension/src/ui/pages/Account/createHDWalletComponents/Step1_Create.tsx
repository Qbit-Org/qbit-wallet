import { useEffect, useMemo, useRef, useState } from 'react';

import { Button, Checkbox, Column, Radio, RadioGroup, Row, Text } from '@/ui/components';
import type { CheckboxChangeEvent } from '@/ui/components/Checkbox';
import { FooterButtonContainer } from '@/ui/components/FooterButtonContainer';
import { ContextData, TabType, UpdateContextDataParams } from '@/ui/pages/Account/createHDWalletComponents/types';
import { SetupConfirmation } from './SetupConfirmation';
import { fontSizes } from '@/ui/theme/font';
import { walletErrorMessage } from '@/ui/utils';
import { checkFirstRunSetup } from '@/ui/utils/firstRunSetupCheck';
import { WordsType } from '@qbit/wallet-shared';
import { useI18n, useWallet } from '@qbit/wallet-state';
import './Step1_Create.less';

export function Step1_Create({
  contextData,
  updateContextData,
  hideTitle = false
}: {
  contextData: ContextData;
  hideTitle?: boolean;
  updateContextData: (params: UpdateContextDataParams) => void;
}) {
  const [checked, setChecked] = useState(false);
  const [pendingWordsType, setPendingWordsType] = useState<WordsType | null>(null);
  const [confirmationVisible, setConfirmationVisible] = useState(true);
  // Why no phrase could be made, and the tries asked for after that.
  const [failure, setFailure] = useState<string>();
  const [retries, setRetries] = useState(0);
  const confirmation = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  const wallet = useWallet();
  const mnemonicStrength = useMemo(() => (contextData.wordsType === WordsType.WORDS_24 ? 256 : 128), [contextData.wordsType]);
  const mnemonicWordCount = contextData.mnemonics.trim() ? contextData.mnemonics.trim().split(/\s+/).length : 0;
  const expectedWordCount = mnemonicStrength === 256 ? 24 : 12;
  const mnemonicReady = mnemonicWordCount === expectedWordCount;

  useEffect(() => {
    let active = true;

    const init = async () => {
      // This step remounts when the user returns from verification. Reuse the
      // phrase held by the parent wizard unless the selected word count changed.
      if (mnemonicReady) {
        return;
      }
      setChecked(false);
      setFailure(undefined);
      let _mnemonics: string;
      try {
        _mnemonics = await wallet.generatePreMnemonic(mnemonicStrength);
      } catch (error) {
        // A setup that lost its password leaves this screen, and says why.
        if ((await checkFirstRunSetup()) && active) setFailure(walletErrorMessage(error, t('unknown_error')));
        return;
      }
      if (!active) {
        return;
      }
      updateContextData({
        mnemonics: _mnemonics,
        step1CreateWordsCompleted: false
      });
    };

    init();
    return () => {
      active = false;
    };
  }, [mnemonicStrength, mnemonicWordCount, retries]);

  useEffect(() => {
    const target = confirmation.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setConfirmationVisible(entry.isIntersecting), {
      root: target.closest('[data-testid="hd-wallet-content"]'),
      rootMargin: '0px 0px -104px 0px',
      threshold: 1
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [mnemonicReady, contextData.wordsType]);

  const onChange = (e: CheckboxChangeEvent) => {
    const val = e.target.checked;
    setChecked(val);
    updateContextData({ step1CreateWordsCompleted: false });
  };

  const btnClick = () => {
    updateContextData({
      tabType: TabType.VERIFY_WORDS
    });
  };

  const words = mnemonicReady ? contextData.mnemonics.trim().split(/\s+/) : [];
  return (
    <Column gap="xl">
      {!hideTitle && <Text text={t('seed_phrase')} preset="title-bold" textCenter data-testid="mnemonic-title" />}
      <Text text={t('this_phrase_is_the_only_way_to_recover_your_wallet')} color="warning" textCenter />
      <Row justifyCenter>
        <RadioGroup
          onChange={(value) => {
            if (value !== contextData.wordsType) setPendingWordsType(value);
          }}
          value={contextData.wordsType}>
          <Radio value={WordsType.WORDS_12}>{t('mnemonics_12_words')}</Radio>
          <Radio value={WordsType.WORDS_24}>{t('mnemonics_24_words')}</Radio>
        </RadioGroup>
      </Row>

      {failure !== undefined && !mnemonicReady && (
        <div role="alert" data-testid="mnemonic-error">
          <Column gap="lg">
            <Text text={failure} color="error" textCenter />
            <Button text={t('try_again')} onClick={() => setRetries(retries + 1)} data-testid="mnemonic-retry-button" />
          </Column>
        </div>
      )}

      <div
        className="seed-phrase-panel notranslate"
        translate="no"
        data-testid="mnemonic-phrase"
        onCopy={(event) => {
          const selectedText = window.getSelection()?.toString();
          if (!selectedText) return;
          event.clipboardData.setData('text/plain', selectedText.trim().replace(/\s+/g, ' '));
          event.preventDefault();
        }}>
        {words.map((word, index) => (
          <span className="seed-phrase-word" data-number={`${index + 1}.`} key={index}>
            <span data-index={index} data-testid={`mnemonic-word-${index}`}>{word}</span>{' '}
          </span>
        ))}
      </div>

      <div ref={confirmation} style={{ display: 'flex', justifyContent: 'center' }}>
        <Checkbox
          disabled={!mnemonicReady}
          onChange={onChange}
          checked={checked}
          style={{ fontSize: fontSizes.sm }}
          data-testid="mnemonic-saved-checkbox">
          <Text text={t('i_saved_my_secret_recovery_phrase')} />
        </Checkbox>
      </div>

      <FooterButtonContainer compact hint={!confirmationVisible && !checked ? t('scroll_to_bottom_to_confirm') : undefined}>
        <Button
          disabled={!checked || !mnemonicReady}
          text={t('continue')}
          preset="primary"
          onClick={btnClick}
          data-testid="mnemonic-continue-button"
        />
      </FooterButtonContainer>
      {pendingWordsType !== null && (
        <SetupConfirmation
          title={t('regenerate_seed_title')}
          description={t('regenerate_seed_description')}
          cancelText={t('keep_current_phrase')}
          confirmText={t('generate_new_phrase')}
          confirmFirst
          testId="regenerate-seed"
          onCancel={() => setPendingWordsType(null)}
          onConfirm={() => {
            setChecked(false);
            updateContextData({ wordsType: pendingWordsType, mnemonics: '', step1CreateWordsCompleted: false });
            setPendingWordsType(null);
          }}
        />
      )}
    </Column>
  );
}
