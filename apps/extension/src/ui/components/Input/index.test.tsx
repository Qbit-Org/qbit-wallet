import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Input } from '.';

vi.mock('@qbit/wallet-state', () => ({
  useChain: () => ({ enum: 'QBIT_MAINNET' }),
  useI18n: () => ({ t: (key: string) => key })
}));

vi.mock('@/ui/components', async () => {
  const React = await import('react');
  const View = ({ children }: { children?: ReactNode }) => React.createElement('div', null, children);
  return {
    Icon: () => null,
    Row: View,
    Text: ({ text }: { text?: string }) => React.createElement('span', null, text)
  };
});

vi.mock('@/ui/utils/qbit-utils', () => ({ isValidAddress: () => true }));
vi.mock('../ContactsModal', () => ({ ContactsModal: () => null }));

describe('Input key handlers', () => {
  afterEach(() => {
    cleanup();
  });

  it('skips reveal in the Tab order and requires deliberate activation after F2', () => {
    const submit = vi.fn();
    const { getByLabelText, getByRole } = render(
      <div onClick={submit}>
        <Input preset="password" />
        <button type="button">Continue</button>
      </div>
    );
    const field = getByLabelText('password');
    if (!(field instanceof HTMLInputElement)) throw new Error('Expected a password input');
    const eye = getByRole('button', { name: 'show_password' });
    expect(eye.tabIndex).toBe(-1);
    field.focus();
    userEvent.tab();
    expect(document.activeElement).toBe(getByRole('button', { name: 'Continue' }));
    userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(field);
    expect(field.type).toBe('password');
    fireEvent.keyDown(field, { key: 'F2' });
    expect(document.activeElement).toBe(eye);
    expect(field.type).toBe('password');
    fireEvent.click(eye);
    expect(field.type).toBe('text');
    fireEvent.click(getByRole('button', { name: 'hide_password' }));
    expect(field.type).toBe('password');
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['password', 'text'] as const)('hands a keydown in the %s field to onKeyDown', (preset) => {
    const onKeyDown = vi.fn();

    const { container } = render(<Input preset={preset} onKeyDown={onKeyDown} />);
    const field = container.querySelector('input');
    if (!field) throw new Error('no input rendered');
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onKeyDown.mock.calls[0][0].key).toBe('Enter');
  });
});
