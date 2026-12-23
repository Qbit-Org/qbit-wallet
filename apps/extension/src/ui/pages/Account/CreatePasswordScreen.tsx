import { ArrowLeft, Fingerprint, Lock } from 'lucide-react';
import { CSSProperties, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { Button, Column, Content, Input, Layout, Text } from '@/ui/components';
import { colors } from '@/ui/theme/colors';
import { useFirstRunSetup } from '@/ui/utils/firstRunSetup';
import { activateOnKey } from '@/ui/utils/keyboard';
import { getUiType } from '@/ui/web';
import { useBooted, useCreatePasswordScreenLogic, useI18n } from '@qbit/wallet-state';

import { useNavigate } from '../MainRoute';

const onboardingContentStyle: CSSProperties = {
  justifyContent: 'flex-start',
  position: 'relative',
  width: 'min(285px, calc(100% - 40px))',
  paddingLeft: 0,
  paddingRight: 0,
  minHeight: 0
};

const onboardingActionsStyle: CSSProperties = {
  width: 'min(285px, calc(100% - 40px))',
  alignSelf: 'center',
  flexShrink: 0,
  padding: '16px 0 24px'
};

export default function CreatePasswordScreen() {
  const navigate = useNavigate();
  const { isNewAccount, setupInterrupted } = (useLocation().state ?? {}) as {
    isNewAccount?: boolean;
    setupInterrupted?: boolean;
  };
  // Back can return here once the setup was started over and its wallet saved:
  // no word then of a phrase to discard, which could be that wallet's.
  const saved = useBooted();
  const interrupted = setupInterrupted === true && !saved;
  const {
    strongTextRenderData,
    onClickConfirm,
    disabled,
    onConfirmPasswordChange,
    onPasswordChange,
    biometricStepVisible,
    biometricEnrolling,
    onEnableBiometric,
    onSkipBiometric
    // The TouchID sheet can close the browser-action popup mid-ceremony, so
    // the onboarding step is only offered in tab/sidepanel/notification
    // surfaces; popup users enable it later in Settings → Security.
  } = useCreatePasswordScreenLogic({ offerBiometrics: !getUiType().isPop });
  const { t } = useI18n();
  useFirstRunSetup(biometricStepVisible, () => {
    navigate('CreatePasswordScreen', { isNewAccount, setupInterrupted: true }, undefined, { replace: true });
  });

  const [step, setStep] = useState<'password' | 'confirm'>('password');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showMismatch, setShowMismatch] = useState(false);
  const confirming = step === 'confirm';
  // Reuse the existing strength assessment, including its minimum length rule.
  const canContinue = !!strongTextRenderData && strongTextRenderData.text !== t('not_long_enough');
  const strength = !strongTextRenderData ? 0 : !canContinue ? 1
    : strongTextRenderData.text === t('strong') ? 4
    : strongTextRenderData.text === t('average') ? 3 : 2;
  const meterColor = strength === 4 ? colors.success : strength === 3 ? colors.warning : colors.dangerText;

  const continueToNextStep = () => {
    if (!confirming) {
      if (canContinue) setStep('confirm');
      return;
    }
    // The confirmation button stays available; the existing hook guards validity.
    if (disabled) {
      setShowMismatch(true);
      return;
    }
    onClickConfirm();
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement> = (event) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.repeat) {
      event.preventDefault();
      continueToNextStep();
    }
  };

  if (biometricStepVisible) {
    return (
      <Layout>
        <Content preset="middle" style={onboardingContentStyle}>
          <Column fullX gap="xl" style={{ flexShrink: 0, marginTop: 'clamp(56px, 16vh, 140px)', paddingBottom: 24 }}>
            <Column gap="lg" style={{ alignItems: 'center' }}>
              <Fingerprint size={24} strokeWidth={1.6} color={colors.textDim} aria-hidden="true" />
              <Text text={t('enable_touch_id')} preset="title-bold" style={{ fontSize: 26 }} textCenter data-testid="enable-touch-id-title" />
            </Column>
            <Text text={t('touch_id_onboarding_desc')} preset="sub" textCenter />
          </Column>
        </Content>
        <Column gap="lg" style={onboardingActionsStyle}>
          <Button
            disabled={biometricEnrolling}
            text={t('enable_touch_id')}
            preset="primary"
            onClick={onEnableBiometric}
            data-testid="enable-touch-id-button"
          />
          <Button
            disabled={biometricEnrolling}
            text={t('skip')}
            preset="default"
            onClick={onSkipBiometric}
            data-testid="skip-touch-id-button"
          />
        </Column>
      </Layout>
    );
  }

  return (
    <Layout>
      <Content preset="middle" style={onboardingContentStyle}>
        {confirming && (
          <button
            type="button"
            aria-label={t('back')}
            data-testid="create-password-back-button"
            onClick={() => {
              setStep('password');
              setConfirmation('');
              onConfirmPasswordChange('');
              setShowMismatch(false);
            }}
            style={{ position: 'absolute', top: 20, left: 0, display: 'grid', placeItems: 'center', width: 40,
              height: 40, border: 0, borderRadius: 10, background: 'transparent', color: colors.text, cursor: 'pointer' }}
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </button>
        )}
        <Column fullX gap="xl" style={{ flexShrink: 0, marginTop: 'clamp(56px, 14vh, 120px)', paddingBottom: 24 }}>
          <Column gap="lg" style={{ alignItems: 'center', marginBottom: 8 }}>
            <Lock size={24} strokeWidth={1.6} color={colors.textDim} aria-hidden="true" />
            <Text
              text={t(confirming ? 'confirm_your_password' : 'secure_your_wallet')}
              preset="title-bold"
              style={{ fontSize: 26 }}
              textCenter
              data-testid="create-password-title"
            />
            {!confirming &&
              (interrupted ? (
                <div role="alert" data-testid="setup-interrupted">
                  <Text text={t('setup_interrupted')} preset="sub" color="warning" textCenter />
                  {isNewAccount && (
                    <Text text={t('setup_interrupted_phrase')} preset="sub" color="warning" textCenter mt="md" />
                  )}
                </div>
              ) : (
                <Text text={t('create_password_subtitle')} preset="sub" textCenter />
              ))}
          </Column>

          <Column gap="md">
            {confirming ? (
              <Input
                key="confirmation"
                preset="password"
                placeholder={t('confirm_password')}
                aria-label={t('confirm_password')}
                aria-invalid={showMismatch}
                aria-describedby="password-confirmation-error"
                value={confirmation}
                onChange={(event) => {
                  setConfirmation(event.target.value);
                  onConfirmPasswordChange(event);
                  setShowMismatch(false);
                }}
                onKeyDown={handleKeyDown}
                autoFocus
                data-testid="create-password-confirm-input"
              />
            ) : (
              <Input
                key="password"
                preset="password"
                placeholder={t('password')}
                aria-label={t('password')}
                aria-describedby="password-guidance"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  onPasswordChange(event);
                }}
                onKeyDown={handleKeyDown}
                autoFocus
                data-testid="create-password-input"
              />
            )}
            {confirming ? (
              <div
                id="password-confirmation-error"
                aria-live="polite"
                style={{ minHeight: 18, fontSize: 12, lineHeight: '18px', color: colors.dangerText }}
              >
                <span style={{ visibility: showMismatch ? 'visible' : 'hidden' }}>
                  {t('confirm_passwords_match')}
                </span>
              </div>
            ) : (
              <div
                role="meter"
                aria-label={t('password_strength')}
                aria-valuemin={0}
                aria-valuemax={4}
                aria-valuenow={strength}
                aria-valuetext={strongTextRenderData?.text || t('password_must_be_at_least_8_characters')}
                style={{ display: 'flex', gap: 4, padding: '4px 0' }}
              >
                {[1, 2, 3, 4].map((segment) => (
                  <span key={segment} style={{ flex: 1, height: 4, borderRadius: 2,
                    backgroundColor: segment <= strength ? meterColor : colors.line,
                    transition: 'background-color 150ms ease' }} />
                ))}
              </div>
            )}
          </Column>

          {!confirming && (
            <div id="password-guidance" style={{ fontSize: 12, lineHeight: '18px', color: colors.textDim, textAlign: 'center' }}>
              {strongTextRenderData?.tip || (!password ? t('password_must_be_at_least_8_characters') : '')}
            </div>
          )}
        </Column>
      </Content>
      <Column style={onboardingActionsStyle}>
        <Button
          disabled={!confirming && !canContinue}
          text={t('continue')}
          preset="primary"
          role="button"
          tabIndex={confirming || canContinue ? 0 : -1}
          onKeyDown={activateOnKey(continueToNextStep)}
          onClick={continueToNextStep}
          data-testid="create-password-continue-button"
        />
      </Column>
    </Layout>
  );
}
