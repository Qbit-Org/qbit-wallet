import { afterEach, describe, expect, it, vi } from 'vitest';

import { colors } from '@/ui/theme/colors';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { Button } from '.';

describe('Button border hover state', () => {
  afterEach(() => {
    cleanup();
  });

  it('restores the default border colour of a home button after hover-off', () => {
    render(<Button preset="home" text="Receive" data-testid="home-button" />);

    const button = screen.getByTestId('home-button');
    expect(button.style.borderColor).toBe(colors.border);

    fireEvent.mouseEnter(button);
    expect(button.style.borderColor).toBe(colors.accent);

    // Hover-off must fall back to the preset border colour, not to an unset
    // value that the browser resolves as currentColor (the dark text colour).
    fireEvent.mouseLeave(button);
    expect(button.style.borderColor).toBe(colors.border);
    expect(button.style.borderColor).not.toBe('');
  });

  it.each([
    ['default', 'transparent', 'transparent'],
    ['primary', 'transparent', colors.accentHover],
    ['defaultV2', 'transparent', 'transparent'],
    ['primaryV2', 'transparent', colors.accentHover],
    ['homeGold', colors.accent, colors.accentHover],
    ['neutral', colors.surface, colors.surface]
  ] as const)(
    'restores the default border colour of a %s button after hover-off',
    (preset, baseBorderColor, hoverBorderColor) => {
      render(<Button preset={preset} text="Action" data-testid={`${preset}-button`} />);

      const button = screen.getByTestId(`${preset}-button`);
      expect(button.style.borderColor).toBe(baseBorderColor);

      fireEvent.mouseEnter(button);
      expect(button.style.borderColor).toBe(hoverBorderColor);

      fireEvent.mouseLeave(button);
      expect(button.style.borderColor).toBe(baseBorderColor);
    }
  );
});

describe('Button neutral preset', () => {
  afterEach(() => {
    cleanup();
  });

  it('stays clear of the accent on hover', () => {
    render(<Button preset="neutral" text="Try again" data-testid="neutral-button" />);

    const button = screen.getByTestId('neutral-button');
    fireEvent.mouseEnter(button);
    expect(button.style.backgroundColor).toBe(colors.surface);
    expect(button.style.borderColor).toBe(colors.surface);
    expect(button.style.opacity).toBe('0.85');
  });
});

describe('Button loading state', () => {
  afterEach(() => {
    cleanup();
  });

  it('ignores clicks and shows a spinner while loading', () => {
    const onClick = vi.fn();
    render(<Button preset="primary" text="Create" loading onClick={onClick} data-testid="loading-button" />);

    const button = screen.getByTestId('loading-button');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();

    expect(button.querySelector('.icon-spin')).toBeTruthy();
    expect(button.style.cursor).toBe('not-allowed');
  });

  it('suppresses the hover style while loading', () => {
    render(<Button preset="primary" text="Create" loading data-testid="loading-button" />);

    const button = screen.getByTestId('loading-button');
    fireEvent.mouseEnter(button);
    expect(button.style.borderColor).toBe('transparent');
  });

  it('clicks through and hides the spinner when not loading', () => {
    const onClick = vi.fn();
    render(<Button preset="primary" text="Create" onClick={onClick} data-testid="idle-button" />);

    const button = screen.getByTestId('idle-button');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.querySelector('.icon-spin')).toBeNull();
  });

  it.each([
    'default',
    'primary',
    'danger',
    'delete',
    'approval',
    'bar',
    'defaultV2',
    'primaryV2',
    'home',
    'homeGold',
    'minimal',
    'minimal2',
    'swap'
  ] as const)('shows the spinner and ignores clicks for a loading %s button', (preset) => {
    const onClick = vi.fn();
    render(<Button preset={preset} text="Action" loading onClick={onClick} data-testid={`${preset}-loading`} />);

    const button = screen.getByTestId(`${preset}-loading`);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button.querySelector('.icon-spin')).toBeTruthy();
  });
});

describe('Button keyboard access', () => {
  afterEach(() => {
    cleanup();
  });

  it('passes the role, tab stop and key handler a caller gives it', () => {
    const onKeyDown = vi.fn();
    render(<Button text="Add" role="button" tabIndex={0} onKeyDown={onKeyDown} data-testid="keyboard-button" />);

    const button = screen.getByTestId('keyboard-button');
    expect(button.getAttribute('role')).toBe('button');
    expect(button.tabIndex).toBe(0);
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['disabled', { disabled: true }],
    ['loading', { loading: true }]
  ])('ignores keys while %s, as it ignores clicks', (_state, props) => {
    const onKeyDown = vi.fn();
    const onClick = vi.fn();
    render(
      <Button text="Add" role="button" onKeyDown={onKeyDown} onClick={onClick} data-testid="keyboard-button" {...props} />
    );

    const button = screen.getByTestId('keyboard-button');
    fireEvent.keyDown(button, { key: 'Enter' });
    fireEvent.click(button);
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });
});
