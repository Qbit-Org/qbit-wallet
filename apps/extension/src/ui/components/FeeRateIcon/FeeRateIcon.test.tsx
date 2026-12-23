import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FeeSummary } from '@qbit/wallet-shared';
import { useChainType, useI18n, useWallet } from '@qbit/wallet-state';
import { ChainType } from '@qbit/wallet-types';

import { FeeRateIcon } from '.';

vi.mock('@qbit/wallet-state', () => ({
  useChainType: vi.fn(),
  useI18n: vi.fn(),
  useWallet: vi.fn()
}));

vi.mock('../Text', () => ({
  Text: ({ text, color }: { text?: string | number; color?: string }) => (
    <span data-testid="fee-rate-text" data-color={color}>
      {text}
    </span>
  )
}));

function feeSummary(normalFeeRate: number, quote?: FeeSummary['quote']): FeeSummary {
  return {
    list: [
      { title: 'Slow', desc: 'slow', feeRate: normalFeeRate },
      { title: 'Normal', desc: 'normal', feeRate: normalFeeRate },
      { title: 'Fast', desc: 'fast', feeRate: normalFeeRate }
    ],
    ...(quote ? { quote } : {})
  };
}

describe('FeeRateIcon', () => {
  const getFeeSummary = vi.fn();

  beforeEach(() => {
    vi.mocked(useChainType).mockReturnValue(ChainType.QBIT_MAINNET);
    vi.mocked(useI18n).mockReturnValue({
      t: (key: string) => key
    } as ReturnType<typeof useI18n>);
    vi.mocked(useWallet).mockReturnValue({ getFeeSummary } as unknown as ReturnType<typeof useWallet>);
  });

  afterEach(() => {
    cleanup();
  });

  async function renderSummary(summary: FeeSummary) {
    let resolveSummary: ((value: FeeSummary) => void) | undefined;
    getFeeSummary.mockReturnValue(
      new Promise<FeeSummary>((resolve) => {
        resolveSummary = resolve;
      })
    );

    render(<FeeRateIcon />);

    const resolve = resolveSummary;
    if (!resolve) {
      throw new Error('Fee summary request was not started');
    }
    await act(async () => {
      resolve(summary);
    });

    return screen.getByTestId('fee-rate-text');
  }

  it('suppresses the fallback headline and popover when qbit estimates are unavailable', async () => {
    const headline = await renderSummary(
      feeSummary(1, {
        source: 'esplora',
        availability: 'unavailable',
        freshness: 'fallback',
        fallbackReason: 'unavailable'
      })
    );

    expect(headline.textContent).toBe('-');
    expect(headline.getAttribute('data-color')).toBe('muted');

    fireEvent.click(headline);

    expect(screen.queryByText('low_priority')).toBeNull();
    expect(screen.queryByText('medium_priority')).toBeNull();
    expect(screen.queryByText('high_priority')).toBeNull();
    expect(screen.queryByText('network_fees')).toBeNull();
  });

  it.each([
    [
      'available qbit quote',
      feeSummary(15, {
        source: 'esplora',
        availability: 'available',
        freshness: 'live'
      })
    ],
    ['quote-less summary', feeSummary(15)]
  ])('keeps the existing numeric headline for an %s', async (_caseName, summary) => {
    const headline = await renderSummary(summary);

    expect(headline.textContent).toBe('15');
    expect(headline.getAttribute('data-color')).toBe('muted');

    fireEvent.click(headline);

    expect(screen.getByText('low_priority')).not.toBeNull();
    expect(screen.getByText('network_fees')).not.toBeNull();
    // Each priority box carries its speed icon beside the label.
    expect(screen.getByTestId('fee-priority-fee-low')).not.toBeNull();
    expect(screen.getByTestId('fee-priority-fee-medium')).not.toBeNull();
    expect(screen.getByTestId('fee-priority-fee-high')).not.toBeNull();
  });

  it('shows a live Normal rate below 1 bit/vB as it is', async () => {
    const headline = await renderSummary(
      feeSummary(0.5, {
        source: 'mempool-qbit',
        availability: 'available',
        freshness: 'live'
      })
    );

    expect(headline.textContent).toBe('0.5');
    expect(headline.getAttribute('data-color')).toBe('muted');
  });

  it('closes from the overlay but stays open for clicks inside the fee popup', async () => {
    await renderSummary(feeSummary(15));
    const opener = screen.getByTestId('network-fees-button');
    fireEvent.click(opener);
    const popup = screen.getByTestId('network-fees-popover');

    fireEvent.click(popup);
    fireEvent.click(screen.getByText('low_priority'));
    expect(screen.getByTestId('network-fees-popover')).toBe(popup);

    fireEvent.click(popup.closest('.popover-container')!);
    await waitFor(() => expect(screen.queryByTestId('network-fees-popover')).toBeNull());

    fireEvent.click(opener);
    fireEvent.click(screen.getByTestId('popover-close'));
    await waitFor(() => expect(screen.queryByTestId('network-fees-popover')).toBeNull());
  });
});
