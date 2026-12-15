import { afterEach, describe, expect, it, vi } from 'vitest';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { UpdateBanner } from './UpdateBanner';

// The real card, layout, text and icon components; the index also loads
// screens that need the browser.
vi.mock('@/ui/components', async () => ({
  Card: (await import('@/ui/components/Card')).Card,
  Icon: (await import('@/ui/components/Icon')).Icon,
  Row: (await import('@/ui/components/Row')).Row,
  Text: (await import('@/ui/components/Text')).Text
}));
vi.mock('@qbit/wallet-state', () => ({
  useI18n: () => ({
    t: (key: string, substitutions?: string[]) => (substitutions ? `${key}(${substitutions.join('|')})` : key)
  })
}));

function renderBanner() {
  const onUpdate = vi.fn();
  const onDismiss = vi.fn();
  render(<UpdateBanner version="1.0.14" onUpdate={onUpdate} onDismiss={onDismiss} />);
  return { onUpdate, onDismiss };
}

describe('UpdateBanner', () => {
  afterEach(() => {
    cleanup();
  });

  it('says in one line which release is out, with an Update link and a labelled close control', () => {
    renderBanner();

    expect(screen.getByTestId('update-banner-text').textContent).toBe('update_banner_available(1.0.14)');
    expect(screen.getByRole('link', { name: 'update_banner_update' })).toBe(screen.getByTestId('update-banner-update'));
    expect(screen.getByRole('button', { name: 'update_banner_dismiss' })).toBe(
      screen.getByTestId('update-banner-dismiss')
    );
  });

  it('is information, not a warning: a neutral card without the warning colours', () => {
    renderBanner();

    const style = screen.getByTestId('update-banner').getAttribute('style') ?? '';
    expect(style).toContain('var(--qbit-paper)');
    expect(style).toContain('var(--qbit-line)');
    expect(style).not.toMatch(/245, 84, 84|244, 182, 44|warning|danger|orange|red/i);
  });

  it('calls Update and close separately, by click and from the keyboard', () => {
    const { onUpdate, onDismiss } = renderBanner();

    fireEvent.click(screen.getByTestId('update-banner-update'));
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId('update-banner-update'), { key: 'Enter' });
    expect(onUpdate).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(screen.getByTestId('update-banner-dismiss'), { key: ' ' });
    expect(onDismiss).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('update-banner-dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(2);
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });
});
