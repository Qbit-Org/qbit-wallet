import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../../_locales/en/messages.json';
import CreatePasswordScreen from './CreatePasswordScreen';

const { boot, navigate, page } = vi.hoisted(() => ({
  boot: vi.fn(),
  navigate: vi.fn(),
  page: {
    state: { isNewAccount: true } as Record<string, unknown>,
    biometricStep: false,
    saved: false,
    watched: [] as Array<{ unfinished: boolean; goBack: () => void }>
  }
}));
vi.mock('@/ui/web', () => ({ getUiType: () => ({ isPop: true }) }));
vi.mock('react-router-dom', () => ({ useLocation: () => ({ state: page.state }) }));
vi.mock('../MainRoute', () => ({ useNavigate: () => navigate }));
// Its own behaviour is covered in test/firstRunSetup.test.tsx.
vi.mock('@/ui/utils/firstRunSetup', () => ({
  useFirstRunSetup: (unfinished: boolean, goBack: () => void) => void page.watched.push({ unfinished, goBack })
}));
vi.mock('@qbit/wallet-state', async () => {
  const { useState } = await import('react');
  const t = (key: string) => en[key as keyof typeof en]?.message || key;
  return {
    useI18n: () => ({ t }),
    useBooted: () => page.saved,
    useCreatePasswordScreenLogic: () => {
      const [password, setPassword] = useState('');
      const [confirmation, setConfirmation] = useState('');
      return {
        strongTextRenderData: password ? { text: t(password.length < 8 ? 'not_long_enough' : 'strong') } : null,
        disabled: password.length < 8 || password !== confirmation,
        onPasswordChange: (event: any) => setPassword(typeof event === 'string' ? event : event.target.value),
        onConfirmPasswordChange: (event: any) => setConfirmation(typeof event === 'string' ? event : event.target.value),
        onClickConfirm: boot,
        biometricStepVisible: page.biometricStep
      };
    }
  };
});
vi.mock('@/ui/components', async () => {
  const View = ({ children, 'data-testid': testId }: any) => <div data-testid={testId}>{children}</div>;
  return {
    Column: View, Content: View, Layout: View,
    Text: ({ text, 'data-testid': testId }: any) => <span data-testid={testId}>{text}</span>,
    Input: ({ preset, ...props }: any) => <input type="password" {...props} />,
    Button: ({ text, preset, ...props }: any) => <button {...props}>{text}</button>
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.assign(page, { state: { isNewAccount: true }, biometricStep: false, saved: false, watched: [] });
});
const next = () => fireEvent.click(screen.getByTestId('create-password-continue-button'));
const enterPassword = (password = 'Example!42') => {
  fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: password } });
  next();
};

describe('a setup that was interrupted', () => {
  const notice = () => screen.queryByTestId('setup-interrupted')?.textContent;

  it('says so where the password is set again, and of the written phrase only when one was shown', () => {
    const view = render(<CreatePasswordScreen />);
    expect(notice()).toBeUndefined();
    page.state = { isNewAccount: true, setupInterrupted: true };
    view.rerender(<CreatePasswordScreen />);
    expect(notice()).toBe(en.setup_interrupted.message + en.setup_interrupted_phrase.message);
    page.state = { isNewAccount: false, setupInterrupted: true };
    view.rerender(<CreatePasswordScreen />);
    expect(notice()).toBe(en.setup_interrupted.message);
  });

  it('says nothing of it, nor of a phrase to discard, once a wallet is saved and Back returns here', () => {
    page.state = { isNewAccount: true, setupInterrupted: true };
    page.saved = true;
    render(<CreatePasswordScreen />);
    expect(notice()).toBeUndefined();
    expect(document.body.textContent).not.toContain(en.setup_interrupted_phrase.message);
  });

  it('comes back to this screen when the setup is lost on its Touch ID step', () => {
    const view = render(<CreatePasswordScreen />);
    enterPassword();
    // Nothing to lose before the password is set.
    expect(page.watched.every(({ unfinished }) => !unfinished)).toBe(true);
    page.biometricStep = true;
    view.rerender(<CreatePasswordScreen />);
    expect(screen.getByTestId('enable-touch-id-title')).toBeTruthy();
    const { unfinished, goBack } = page.watched[page.watched.length - 1];
    expect(unfinished).toBe(true);

    goBack();
    expect(navigate).toHaveBeenCalledWith(
      'CreatePasswordScreen',
      { isNewAccount: true, setupInterrupted: true },
      undefined,
      { replace: true }
    );
  });
});

describe('password onboarding steps', () => {
  it('requires the existing minimum before showing confirmation and never boots on the first step', () => {
    render(<CreatePasswordScreen />);
    expect(screen.getByText('Secure your wallet')).toBeTruthy();
    expect(screen.queryByPlaceholderText('Confirm password')).toBeNull();
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('0');
    enterPassword('1234567');
    expect(screen.queryByPlaceholderText('Confirm password')).toBeNull();
    enterPassword('12345678');
    expect(screen.getByPlaceholderText('Confirm password')).toBeTruthy();
    expect(boot).not.toHaveBeenCalled();
  });

  it('keeps Continue enabled, reports mismatches only on submit, and clears the error on editing', () => {
    render(<CreatePasswordScreen />);
    enterPassword();
    const input = screen.getByPlaceholderText('Confirm password');
    const error = screen.getByText('Confirm your passwords match');
    expect((screen.getByTestId('create-password-continue-button') as HTMLButtonElement).disabled).toBe(false);
    expect(error.style.visibility).toBe('hidden');
    next();
    expect(error.style.visibility).toBe('visible');
    expect(boot).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'wrong' } });
    expect(error.style.visibility).toBe('hidden');
    next();
    expect(error.style.visibility).toBe('visible');
    fireEvent.change(input, { target: { value: 'Example!42' } });
    expect(error.style.visibility).toBe('hidden');
    expect(boot).not.toHaveBeenCalled();
    next();
    expect(boot).toHaveBeenCalledTimes(1);
  });

  it('supports Enter on both steps and ignores composing or held keys', () => {
    render(<CreatePasswordScreen />);
    const input = screen.getByPlaceholderText('Password');
    fireEvent.change(input, { target: { value: 'Example!42' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', repeat: true });
    expect(screen.queryByPlaceholderText('Confirm password')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    const confirm = screen.getByPlaceholderText('Confirm password');
    fireEvent.keyDown(confirm, { key: 'Enter' });
    expect(boot).not.toHaveBeenCalled();
    fireEvent.change(confirm, { target: { value: 'Example!42' } });
    fireEvent.keyDown(confirm, { key: 'Enter' });
    expect(boot).toHaveBeenCalledTimes(1);
  });

  it('retains the password when going back but clears the previous confirmation and error', () => {
    render(<CreatePasswordScreen />);
    enterPassword();
    fireEvent.change(screen.getByPlaceholderText('Confirm password'), { target: { value: 'Example!42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect((screen.getByPlaceholderText('Password') as HTMLInputElement).value).toBe('Example!42');
    next();
    expect((screen.getByPlaceholderText('Confirm password') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Confirm your passwords match').style.visibility).toBe('hidden');
    next();
    expect(boot).not.toHaveBeenCalled();
  });
});
