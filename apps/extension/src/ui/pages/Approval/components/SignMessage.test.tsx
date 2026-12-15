import type { CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useCurrentAccountCapabilities, useI18n, useSignMessageLogic, useTools } from '@qbit/wallet-state';

import SignMessage from './SignMessage';

vi.mock('@/ui/components', async () => {
  const React = await import('react');
  const Container = ({
    children,
    style,
    'data-testid': dataTestId
  }: {
    children?: ReactNode;
    style?: CSSProperties;
    'data-testid'?: string;
  }) => React.createElement('div', { style, 'data-testid': dataTestId }, children);
  const Button = ({
    text,
    disabled,
    onClick,
    'data-testid': dataTestId
  }: {
    text?: string;
    disabled?: boolean;
    onClick?: () => void;
    'data-testid'?: string;
  }) => React.createElement('button', { disabled, onClick, 'data-testid': dataTestId }, text);
  const Checkbox = ({
    children,
    checked,
    onChange,
    'data-testid': dataTestId
  }: {
    children?: ReactNode;
    checked?: boolean;
    onChange?: (event: { target: { checked: boolean } }) => void;
    'data-testid'?: string;
  }) =>
    React.createElement(
      'label',
      null,
      React.createElement('input', {
        type: 'checkbox',
        checked,
        onChange,
        'data-testid': dataTestId
      }),
      children
    );
  const Text = ({ text, 'data-testid': dataTestId }: { text?: string; 'data-testid'?: string }) =>
    React.createElement('span', { 'data-testid': dataTestId }, text);

  return {
    Button,
    Card: Container,
    Checkbox,
    Column: Container,
    Content: Container,
    Footer: Container,
    Header: Container,
    Icon: Container,
    Input: () => null,
    Layout: Container,
    Row: Container,
    Text,
    Tooltip: Container
  };
});

vi.mock('@/ui/components/LoadingPage', () => ({ default: () => null }));
vi.mock('@/ui/components/PhishingDetection', () => ({ PhishingDetection: () => null }));
vi.mock('@/ui/components/WebsiteBar', () => ({ default: () => null }));
vi.mock('@/ui/theme/font', () => ({ fontSizes: { sm: 14 } }));
vi.mock('./SignPsbt/components/MultiSignDisclaimerModal', () => ({ default: () => null }));
vi.mock('./SignPsbt/components/Section', () => ({
  SignPsbtSection: ({ children }: { children?: ReactNode }) => children
}));

vi.mock('@qbit/wallet-shared', () => ({
  AccountSignMethod: {
    Local: 'local',
    ColdWallet: 'coldWallet',
    External: 'external',
    None: 'none'
  }
}));

vi.mock('@qbit/wallet-state', () => ({
  useCurrentAccountCapabilities: vi.fn(),
  useI18n: vi.fn(),
  useSignMessageLogic: vi.fn(),
  useTools: vi.fn()
}));

const context = {
  origin: 'https://approval.example',
  account: 'qbrt1zmessageaccount',
  chain: 'QBIT_TESTNET4',
  network: 'testnet4'
} as any;
const text = 'Qbit approval\n雪';
const toSignMessage = {
  text,
  type: 'p2mr',
  providerContext: context,
  signatureBudget: {
    required: 1,
    cached: 0,
    remainingBefore: 100,
    remainingAfter: 99,
    limit: 1073741824
  }
} as any;
const onClickSign = vi.fn();

const restoredMessage = (challengeId = 'challenge-7') =>
  ({
    ...toSignMessage,
    signatureBudget: {
      ...toSignMessage.signatureBudget,
      restoredFloorRisk: {
        recoveryStatus: 'seed-only-restored',
        counterConfidence: 'chain-floor-only',
        knownOnChainSignatures: 7,
        challengeId
      }
    }
  } as any);

function signMessageLogic(currentToSignMessage = toSignMessage) {
  return {
    loading: false,
    t: (key: string, substitutions?: string | string[]) =>
      substitutions === undefined
        ? key
        : `${key}:${Array.isArray(substitutions) ? substitutions.join(',') : substitutions}`,
    session: { origin: context.origin, icon: '', name: 'Approval' },
    showMultiSignView: false,
    disclaimerVisible: false,
    toSignMessages: [currentToSignMessage],
    currentToSignMessage,
    isScammer: false,
    allowQuickMultiSign: false,
    isAllSigned: false,
    signedCount: 0,
    multiSignList: [],
    onClickBack: vi.fn(),
    onClickSign,
    onQuickMultiSign: vi.fn(),
    onTryMultiSign: vi.fn(),
    onTrustSite: vi.fn(),
    readonlySignature: '',
    setReadonlySignature: vi.fn(),
    onDisclaimerModalClose: vi.fn()
  } as any;
}

describe('SignMessage Qbit provider approval details', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useCurrentAccountCapabilities).mockReturnValue({ signMethod: 'local' } as any);
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string, substitutions?: string | string[]) =>
        substitutions === undefined
          ? key
          : `${key}:${Array.isArray(substitutions) ? substitutions.join(',') : substitutions}`
    } as any);
    vi.mocked(useTools).mockReturnValue({ copyToClipboard: vi.fn(), toastError: vi.fn() } as any);
    vi.mocked(useSignMessageLogic).mockReturnValue(signMessageLogic());
  });

  afterEach(cleanup);

  it('shows the exact P2MR message bytes, context, and signature-budget impact', () => {
    render(
      <SignMessage
        params={{
          data: { toSignMessages: [toSignMessage] },
          context,
          session: { origin: context.origin, icon: '', name: 'Approval' }
        }}
      />
    );

    const contextCard = within(screen.getByTestId('qbit-provider-context'));
    expect(contextCard.getByText(context.origin)).not.toBeNull();
    expect(contextCard.getByText(context.account)).not.toBeNull();
    expect(contextCard.getByText(context.chain)).not.toBeNull();
    expect(contextCard.getByText(context.network)).not.toBeNull();
    expect(screen.getByTestId('p2mr-message-text').textContent).toBe(text);
    expect(screen.getByText('P2MR message proof v1')).not.toBeNull();
    expect(screen.getByText(`UTF-8 message bytes: ${new TextEncoder().encode(text).length}`)).not.toBeNull();
    expect(screen.getByText('New signatures: 1; cached: 0')).not.toBeNull();
    expect(screen.getByText('Signature budget: 100 before, 99 after')).not.toBeNull();
  });

  it('shows no restored-floor card for a request that still names a challenge, and signs it as any other', () => {
    // Message signing gets no challenge: a seed-only restored key signs with
    // none, and a key whose wallet is moving its funds is refused before the
    // approval opens. A request that names one anyway is shown and signed as
    // any other, and the keyring decides.
    const message = restoredMessage();
    vi.mocked(useSignMessageLogic).mockReturnValue(signMessageLogic(message));

    render(
      <SignMessage
        params={{
          data: { toSignMessages: [message] },
          context,
          session: { origin: context.origin, icon: '', name: 'Approval' }
        }}
      />
    );

    expect(screen.queryByTestId('qbit-restored-floor-signing-warning')).toBeNull();
    expect(screen.queryByTestId('qbit-restored-floor-signing-confirmation')).toBeNull();
    expect(screen.getByText('Signature budget: 100 before, 99 after')).not.toBeNull();
    const signButton = screen.getByTestId('sign-message-button') as HTMLButtonElement;
    expect(signButton.disabled).toBe(false);
    fireEvent.click(signButton);
    expect(onClickSign).toHaveBeenCalledTimes(1);
  });
});
