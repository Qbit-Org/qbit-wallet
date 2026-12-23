import { useEffect, useRef } from 'react';

import { BUS_METHODS } from '@qbit/wallet-shared';
import { uiEventBus, useBooted, useWallet } from '@qbit/wallet-state';

import { noteFirstRunSetup } from './firstRunSetupCheck';
import { reopenAfterLostSetup, reopenOnBootRoute } from './walletReset';

/** The pause before the background is asked again when it could not answer, as while it starts. */
export const SETUP_CHECK_RETRY_MS = 1_000;

/**
 * Watches a first-run setup while a screen of it shows (`unfinished`) and no
 * wallet is saved yet. Until then the chosen password is only in the
 * background's memory, tied to this page's connection: a dropped connection,
 * a page reload, a background that starts again and a lock, as at the end of
 * the setup's ten minutes, each lose it, and every step after that fails. So
 * the page asks what became of the setup (getOnboardingState) as the screen
 * opens, at each lock, and whenever walletReset asks (checkFirstRunSetup): once
 * its connection comes back, and when the background refuses it as out of
 * date. For a setup that is gone, `goBack` goes to where the password is set
 * again, and the page reopens there; a wallet saved meanwhile reopens the
 * page on it.
 */
export function useFirstRunSetup(unfinished: boolean, goBack: () => void): void {
  const wallet = useWallet();
  const saved = useBooted();
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  const watched = unfinished && !saved;

  useEffect(() => {
    if (!watched) return undefined;
    // What a check still out answers once this is over: false when the setup
    // was lost, true when its screen closed or its wallet was saved.
    let over: boolean | undefined;
    const check = async (): Promise<boolean> => {
      while (over === undefined) {
        let state: Awaited<ReturnType<typeof wallet.getOnboardingState>>;
        try {
          state = await wallet.getOnboardingState();
        } catch {
          await new Promise((resolve) => setTimeout(resolve, SETUP_CHECK_RETRY_MS));
          continue;
        }
        if (over !== undefined) break;
        if (state === 'active') return true;
        over = false;
        if (state === 'saved') {
          reopenOnBootRoute();
        } else {
          goBackRef.current();
          reopenAfterLostSetup();
        }
      }
      return over;
    };
    const onLock = () => void check();
    const forget = noteFirstRunSetup(check);
    uiEventBus.addEventListener(BUS_METHODS.LOCKED, onLock);
    void check();
    return () => {
      over ??= true;
      forget();
      uiEventBus.removeEventListener(BUS_METHODS.LOCKED, onLock);
    };
  }, [watched, wallet]);
}
