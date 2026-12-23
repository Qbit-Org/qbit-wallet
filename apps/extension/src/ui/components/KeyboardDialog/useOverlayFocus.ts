import { useLayoutEffect, useRef } from 'react';

import { keepTabInside } from '@/ui/utils/keyboard';

// Account switching and destructive confirmations manage their own dialogs.
// Other overlays need a focus boundary even when dismissal is deliberately unavailable.
export function useOverlayFocus(onDismiss?: () => void, ready = true) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!ready || !node || node.querySelector('[aria-modal="true"]')) return;
    const previous = opener.current;
    node.setAttribute('role', 'dialog');
    node.setAttribute('aria-modal', 'true');
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected && node.contains(document.activeElement)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [ready]);

  return {
    ref,
    tabIndex: -1,
    onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
      if (event.defaultPrevented || (event.target as HTMLElement).closest('[aria-modal="true"]') !== ref.current)
        return;
      if (event.key === 'Escape' && onDismiss) {
        event.stopPropagation();
        event.preventDefault();
        onDismiss();
      }
      keepTabInside(event, ref.current);
    }
  };
}
