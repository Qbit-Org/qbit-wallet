import { useEffect, useRef } from 'react';

import { BUS_METHODS } from '@qbit/wallet-shared';
import { uiEventBus, useBooted, useWallet } from '@qbit/wallet-state';

import { noteFirstRunSetup } from './firstRunSetupCheck';
import { reopenAfterLostSetup, reopenOnBootRoute } from './walletReset';

/** The pause before the background is asked again when it could not answer, as while it starts. */
const RETRY_MS = 1_000;
/** The failed tries after which whoever waits for the answer is told of the failure. The setup is asked about on. */
const TRIES = 3;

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
    // The setup was lost, its wallet was saved, or its screen closed: a check
    // still out answers that it cannot go on, so nothing waiting for it does.
    let over = false;
    const ask = async (onFailure: (error: unknown) => void): Promise<boolean> => {
      for (let failures = 1; !over; failures++) {
        let state: Awaited<ReturnType<typeof wallet.getOnboardingState>>;
        try {
          state = await wallet.getOnboardingState();
        } catch (error) {
          if (failures === TRIES) onFailure(error);
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          continue;
        }
        if (over) break;
        if (state === 'active') return true;
        over = true;
        if (state === 'saved') {
          reopenOnBootRoute();
        } else {
          goBackRef.current();
          reopenAfterLostSetup();
        }
      }
      return false;
    };
    const watch = () => void ask(() => undefined);
    const forget = noteFirstRunSetup(() => new Promise((resolve, reject) => void ask(reject).then(resolve)));
    uiEventBus.addEventListener(BUS_METHODS.LOCKED, watch);
    watch();
    return () => {
      over = true;
      forget();
      uiEventBus.removeEventListener(BUS_METHODS.LOCKED, watch);
    };
  }, [watched, wallet]);
}
