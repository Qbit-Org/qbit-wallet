import type { CSSProperties, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useI18n } from '@qbit/wallet-state';

import { QbitRecoveryWarning } from './QbitRecoveryWarning';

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
  const Text = ({ text, 'data-testid': dataTestId }: { text?: string; 'data-testid'?: string }) =>
    React.createElement('span', { 'data-testid': dataTestId }, text);

  return {
    Button,
    Card: Container,
    Column: Container,
    Text
  };
});

vi.mock('@qbit/wallet-state', () => ({
  useI18n: vi.fn()
}));

const seedOnlyState = {
  status: 'seed-only-restored',
  acknowledgement: 'required',
  counterConfidence: 'chain-floor-only',
  knownOnChainSignatures: 13
} as any;

describe('QbitRecoveryWarning', () => {
  beforeEach(() => {
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string, substitutions?: string | string[]) =>
        substitutions === undefined
          ? key
          : `${key}:${Array.isArray(substitutions) ? substitutions.join(',') : substitutions}`
    } as any);
  });
  afterEach(cleanup);

  it.each([
    ['an acknowledgement still required', { acknowledgement: 'required' }],
    ['an accepted acknowledgement', { acknowledgement: 'accepted' }],
    ['an accepted and dismissed warning', { acknowledgement: 'accepted', warningDismissed: true }],
    [
      'a migration record kept from another network',
      {
        acknowledgement: 'accepted',
        migration: {
          destinationKeyringIndex: 3,
          destinationAddress: 'qbrt1zdestination',
          network: 'regtest',
          plans: []
        }
      }
    ]
  ])('renders nothing for a seed-only restored wallet with %s', (_name, recorded) => {
    const { container } = render(
      <QbitRecoveryWarning state={{ ...seedOnlyState, ...recorded }} onMoveFunds={vi.fn()} />
    );

    expect(container.innerHTML).toBe('');
  });

  it('renders nothing for a clean wallet', () => {
    const { container } = render(
      <QbitRecoveryWarning
        state={
          { status: 'clean', acknowledgement: 'accepted', counterConfidence: 'local', knownOnChainSignatures: 0 } as any
        }
        onMoveFunds={vi.fn()}
      />
    );

    expect(container.innerHTML).toBe('');
  });

  it('keeps the migrating and archived cards with their resume actions', () => {
    const onMoveFunds = vi.fn();
    const { rerender } = render(
      <QbitRecoveryWarning
        onMoveFunds={onMoveFunds}
        state={{
          ...seedOnlyState,
          status: 'migrating',
          acknowledgement: 'accepted',
          migration: {
            destinationAddress: 'qbrt1zdestination',
            plans: [
              { id: 'one', status: 'confirmed' },
              { id: 'two', status: 'broadcast' }
            ]
          }
        }}
      />
    );
    expect(screen.getByTestId('qbit-recovery-migrating')).toBeTruthy();
    expect(screen.getByText('qbit_recovery_migrating_title')).toBeTruthy();
    expect(screen.getByText('qbit_recovery_destination_value:qbrt1zdestination')).toBeTruthy();
    expect(screen.getByText('qbit_recovery_progress:1,2')).toBeTruthy();
    fireEvent.click(screen.getByTestId('qbit-recovery-resume-button'));
    expect(onMoveFunds).toHaveBeenCalledTimes(1);

    rerender(
      <QbitRecoveryWarning
        onMoveFunds={onMoveFunds}
        state={{
          ...seedOnlyState,
          status: 'migrated',
          acknowledgement: 'accepted',
          migration: { destinationAddress: 'qbrt1zdestination', plans: [] }
        }}
      />
    );
    expect(screen.getByTestId('qbit-recovery-archived')).toBeTruthy();
    expect(screen.getByText('qbit_recovery_archived_title')).toBeTruthy();
    expect(screen.queryByTestId('qbit-recovery-other-networks-hint')).toBeNull();
    fireEvent.click(screen.getByTestId('qbit-recovery-resume-button'));
    expect(onMoveFunds).toHaveBeenCalledTimes(2);
  });

  it('hints that other networks still await recovery on the archived card', () => {
    render(
      <QbitRecoveryWarning
        state={{
          ...seedOnlyState,
          status: 'migrated',
          acknowledgement: 'accepted',
          migration: { destinationAddress: 'qbrt1zdestination', plans: [] },
          otherNetworksPendingRecovery: true
        }}
        onMoveFunds={vi.fn()}
      />
    );

    expect(screen.getByTestId('qbit-recovery-other-networks-hint')).toBeTruthy();
    expect(screen.getByText('qbit_recovery_other_networks_hint')).toBeTruthy();
  });
});
