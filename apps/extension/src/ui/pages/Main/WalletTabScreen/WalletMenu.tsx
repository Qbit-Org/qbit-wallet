import { Menu, PanelRight, Settings } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { ActionMenu } from '@/ui/components/AccountSwitcher/ActionMenu';
import { useI18n, useNavigation } from '@qbit/wallet-state';

import { useLockWalletAction } from './LockWalletButton';
import { SidePanelExpand, useSidePanelToggle } from './SidePanelExpand';

export function WalletMenu() {
  const { t } = useI18n();
  const nav = useNavigation();
  const panel = useSidePanelToggle();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);
  const lock = useLockWalletAction(close);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, [open, close]);

  return (
    <>
      <SidePanelExpand {...panel} />
      <button
        type="button"
        ref={trigger}
        className="prism-icon"
        aria-label={t('wallet_menu')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-testid="wallet-menu-button"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Menu size={20} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div className="wallet-menu-layer" ref={setLayer}>
            {layer && trigger.current && (
              <ActionMenu
                id={id}
                anchor={trigger.current}
                container={layer}
                label={t('wallet_menu')}
                onDismiss={close}
                items={[
                  {
                    label: t('sidebar'),
                    icon: <PanelRight size={18} />,
                    'data-testid': 'wallet-menu-sidebar',
                    onSelect: () => {
                      close();
                      void panel.toggleSidePanel();
                    }
                  },
                  {
                    label: t('settings'),
                    icon: <Settings size={18} />,
                    'data-testid': 'wallet-menu-settings',
                    onSelect: () => {
                      close();
                      nav.navigate('SettingsTabScreen');
                    }
                  },
                  lock
                ]}
              />
            )}
          </div>,
          document.body
        )}
    </>
  );
}
