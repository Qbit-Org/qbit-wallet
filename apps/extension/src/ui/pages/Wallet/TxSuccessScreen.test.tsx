import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, render, screen } from '@testing-library/react';
import { type QbitSendPlanStage, useTxSuccessScreenLogic } from '@qbit/wallet-state';

import TxSuccessScreen from './TxSuccessScreen';

vi.mock('@qbit/wallet-state', () => ({ useI18n: () => ({ t: (key: string) => key }), useTxSuccessScreenLogic: vi.fn() }));

vi.mock('@/ui/utils', () => ({
  shortAddress: (value: string) => `${value.slice(0, 6)}...${value.slice(-6)}`
}));

/** The props the mocked components read. */
type MockProps = {
  children?: ReactNode;
  text?: string;
  icon?: string;
  mt?: string;
  gap?: string;
  onClick?: () => void;
  'data-testid'?: string;
};

vi.mock('@/ui/components', async () => {
  const React = await import('react');
  // The real Header: what it draws for the props it is given is what is tested.
  const { Header } = await vi.importActual<typeof import('@/ui/components/Header')>('@/ui/components/Header');
  const View = ({ children, 'data-testid': testId }: MockProps) =>
    React.createElement('div', { 'data-testid': testId }, children);
  return {
    Button: ({ text, onClick, 'data-testid': testId }: MockProps) =>
      React.createElement('button', { onClick, 'data-testid': testId }, text),
    Card: View,
    // The spacing the result's column takes, which the send plan's stages change.
    Column: ({ children, mt, gap, 'data-testid': testId }: MockProps) =>
      React.createElement('div', { 'data-testid': testId, 'data-mt': mt, 'data-gap': gap }, children),
    Content: View,
    Footer: View,
    Header,
    Icon: ({ icon }: MockProps) => React.createElement('i', { 'data-icon': icon }),
    Layout: View,
    Progress: View,
    Row: ({ children, onClick, 'data-testid': testId }: MockProps) =>
      React.createElement('div', { onClick, 'data-testid': testId }, children),
    Text: ({ text, 'data-testid': testId }: MockProps) => React.createElement('span', { 'data-testid': testId }, text)
  };
});

const TXID = 'ab'.repeat(32);

const t = (key: string) => key;

const STAGES: QbitSendPlanStage[] = [
  { key: 'signing', label: 'Signing', state: 'done', detail: '3 signed' },
  { key: 'combining', label: 'Combining your funds', state: 'done', detail: '2 of 2 confirmed' },
  { key: 'paying', label: 'Sending the payment', state: 'done' },
  { key: 'done', label: 'Payment sent', state: 'done' }
];

function renderScreen(sendPlanStages: QbitSendPlanStage[], consolidation = false) {
  vi.mocked(useTxSuccessScreenLogic).mockReturnValue({
    txid: TXID,
    txAction: { type: 'explorer', onClick: vi.fn() },
    consolidation,
    sendPlanStages,
    onClickExploreTx: vi.fn(),
    onClickDone: vi.fn(),
    onClickContinueConsolidation: vi.fn(),
    onClickCopy: vi.fn(),
    t
  } as ReturnType<typeof useTxSuccessScreenLogic>);
  return render(<TxSuccessScreen />);
}

describe('TxSuccessScreen', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the stages of a send plan, all done, above the result', () => {
    const { container } = renderScreen(STAGES);
    const box = screen.getByTestId('qbit-send-plan-stages');
    expect(
      STAGES.map((stage) => screen.getByTestId(`qbit-send-plan-stage-${stage.key}-state`).getAttribute('data-state'))
    ).toEqual(['done', 'done', 'done', 'done']);
    expect(box.textContent).toContain('Payment sent');
    expect(box.textContent).toContain('2 of 2 confirmed');
    expect(container.querySelectorAll('[data-icon="circle-check"]')).toHaveLength(4);

    // Above the success icon and the title.
    const title = bodyTitle();
    expect(box.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const icon = container.querySelector('[data-icon="success"]');
    expect(icon && box.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The result sits closer under the stages.
    const result = screen.getByTestId('tx-success-txid').parentElement;
    expect(result?.getAttribute('data-mt')).toBe('md');
    expect(result?.getAttribute('data-gap')).toBe('lg');
  });

  it('shows no stages for an ordinary send, laid out as before', () => {
    renderScreen([]);
    expect(screen.queryByTestId('qbit-send-plan-stages')).toBeNull();
    const result = screen.getByTestId('tx-success-txid').parentElement;
    expect(result?.getAttribute('data-mt')).toBe('xxl');
    expect(result?.getAttribute('data-gap')).toBe('xl');
    expect(bodyTitle()).toBeTruthy();
    expect(screen.getByTestId('tx-success-done-button')).toBeTruthy();
  });

  it('says how many transactions were signed beside Signing', () => {
    renderScreen(STAGES);
    const signing = screen.getByTestId('qbit-send-plan-stage-signing');
    expect(signing.textContent).toBe('Signing3 signed');
  });

  it.each<[string, QbitSendPlanStage[], boolean]>([
    ['a send plan', STAGES, false],
    ['an ordinary payment', [], false],
    ['a consolidation batch', [], true]
  ])('titles its header "Transaction Sent" for %s, with no back arrow', (_name, stages, consolidation) => {
    const { container } = renderScreen(stages, consolidation);
    expect(screen.getAllByText('tx_sent_title')).toHaveLength(2);
    // The header's title comes first: above the stages, if any, and the check mark.
    const [header] = screen.getAllByText('tx_sent_title');
    const icon = container.querySelector('[data-icon="success"]');
    expect(icon && header.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const box = screen.queryByTestId('qbit-send-plan-stages');
    if (box) expect(header.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId('header-back-button')).toBeNull();
    // The large title under the check mark stays.
    expect(bodyTitle()).toBeTruthy();
    if (consolidation) expect(screen.getByTestId('tx-success-consolidate-button')).toBeTruthy();
  });
});

/** The large title under the check mark: the last "tx_sent_title". */
function bodyTitle(): HTMLElement {
  const titles = screen.getAllByText('tx_sent_title');
  return titles[titles.length - 1];
}
