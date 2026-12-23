import { useCallback, useEffect, useId, useRef } from 'react';

import { Button, Column, Text } from '@/ui/components';
import { BottomModal } from '@/ui/components/BottomModal';
import { activateOnKey, keepTabInside } from '@/ui/utils/keyboard';

export function SetupConfirmation({
  title,
  description,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
  testId,
  confirmFirst = false
}: {
  title: string;
  description: string;
  confirmText: string;
  cancelText: string;
  onConfirm: () => void;
  onCancel: () => void;
  testId: string;
  confirmFirst?: boolean;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const attachDialog = useCallback((element: HTMLDivElement | null) => {
    dialog.current = element;
    element?.querySelector<HTMLElement>('[data-cancel] [tabindex]')?.focus({ preventScroll: true });
  }, []);

  const confirmButton = (
    <Button text={confirmText} preset={confirmFirst ? 'primary' : 'default'} role="button" tabIndex={0}
      onKeyDown={activateOnKey(onConfirm)} onClick={onConfirm} data-testid={`${testId}-confirm`} />
  );

  return (
    <BottomModal onClose={onCancel} maxWidth={400}>
      <div ref={attachDialog} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
        data-testid={testId} onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); onCancel(); }
          if (event.key === 'Tab') keepTabInside(event, dialog.current);
        }}>
        <Column gap="xl">
          <div id={titleId}><Text text={title} preset="title-bold" textCenter /></div>
          <div id={descriptionId}><Text text={description} preset="sub" textCenter /></div>
          <Column gap="lg">
            {confirmFirst && confirmButton}
            <div data-cancel>
              <Button text={cancelText} preset={confirmFirst ? 'default' : 'primary'} role="button" tabIndex={0}
                onKeyDown={activateOnKey(onCancel)} onClick={onCancel} data-testid={`${testId}-cancel`} />
            </div>
            {!confirmFirst && confirmButton}
          </Column>
        </Column>
      </div>
    </BottomModal>
  );
}
