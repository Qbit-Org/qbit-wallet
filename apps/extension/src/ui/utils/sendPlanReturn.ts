import { useCallback, useMemo, useRef } from 'react';
import { useStore } from 'react-redux';

import {
  type AppState,
  qbitSendPlanShownScreen,
  type QbitSendPlanShownScreen,
  useNavigation,
  useWallet
} from '@qbit/wallet-state';

import { shownHistoryEntry } from './sendFormReturn';

/**
 * How long the read of the account's send plan may take, after an unlock
 * that put Home in the unlock screen's place, before the page stays Home:
 * the read and, on a page that shows no account yet, the wait for the one
 * its start-up reads load after the unlock. Each is a request or two to the
 * background, answered within milliseconds; a second is far past that, also
 * on a busy page, and short enough that a screen does not open over a Home
 * the user has started to use. Home is shown meanwhile: the read keeps no one
 * on the unlock screen or on a spinner.
 */
export const SEND_PLAN_OPEN_READ_MS = 1000;

/** What opening a send plan's screen over Home needs of the page. */
export interface SendPlanOpenPage {
  /** Whether the page's store has the wallet unlocked, now. */
  isUnlocked(): boolean;
  /** Calls `listener` after each change of the page's store; returns its removal. */
  subscribe(listener: () => void): () => void;
  /** The account's open send plan, as `getQbitSendPlan` answers it. */
  readPlan(): unknown;
  /**
   * The account and network the page shows, now. The address is empty while
   * the page shows no account: a page opened locked has none until its
   * start-up reads load it after the unlock (PageStartup).
   */
  shownFor(): { address: string; chainType: string };
  /** Opens `screen` in a new history entry. */
  open(screen: QbitSendPlanShownScreen): void;
}

export interface SendPlanOpening {
  /** Still waiting for the page to be shown, or for the read. */
  isPending(): boolean;
  /**
   * For an unlock found to be this page's own: read now if still waiting for
   * the page to be shown, and open the screen also on a page hidden by then.
   */
  stopWaiting(): void;
  /** Open nothing. */
  drop(): void;
}

// At most one opening at a time, for the latest unlock that went Home.
let pendingOpening: SendPlanOpening | undefined;

// The history entry shown, as the router keeps it: its address, and the key
// the router gives each entry in the entry's own state.
function shownEntry(): string {
  const { key } = shownHistoryEntry();
  return `${window.location.hash} ${typeof key === 'string' ? key : ''}`;
}

/**
 * After an unlock that put Home in the unlock screen's place, open the
 * account's open send plan on top of that Home, as Home's card would: the
 * plan's own screen, or once its payment went out the "Transaction Sent"
 * screen of that payment (qbitSendPlanShownScreen). Back then leads Home.
 * Call it right after Home's entry took the unlock screen's place.
 *
 * As for the send form's return, with `waitUntilShown` a hidden page waits
 * until it is shown, and `stopWaiting` ends the wait for an unlock found to
 * be this page's own. The plan is then read once, and the screen opened
 * once the answer has landed and the page shows an account, if both come
 * within `SEND_PLAN_OPEN_READ_MS` of the read, and only if the page is then
 * still unlocked with no lock since, still on that same Home entry (no step
 * back or forward, no other screen opened, no Welcome in its place), shown
 * unless the unlock was its own, and the answer names a plan of the account
 * and network the page shows. A page opened locked shows no account when the
 * answer lands: its start-up reads load it after the unlock, a request or
 * two later, and the screen opens when they have; the plan's screens read
 * the plan for the account the page shows. An account loaded that is not the
 * plan's, as when another window switched the account between the two
 * reads, opens nothing: the page shows that account's Home, which shows
 * that account's plan, if it has one. Anything else, a failed read or no
 * plan included, leaves the page Home. A later opening drops an earlier one,
 * so two unlocks never open two screens.
 */
export function openSendPlanOverHome(page: SendPlanOpenPage, waitUntilShown: boolean): SendPlanOpening {
  pendingOpening?.drop();
  const home = shownEntry();
  let wait = waitUntilShown;
  let state: 'waiting' | 'reading' | 'opened' | 'dropped' = 'waiting';
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The read's answer, once it has landed.
  let landed: { readonly answer: unknown } | undefined;

  const end = (next: 'opened' | 'dropped'): void => {
    state = next;
    unsubscribe();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('popstate', onPopState);
    if (pendingOpening === opening) pendingOpening = undefined;
  };
  function onVisibilityChange(): void {
    if (state === 'waiting' && !document.hidden) read();
  }
  // Back or Forward: the page has left that Home, even to come back to it.
  function onPopState(): void {
    end('dropped');
  }
  function read(): void {
    state = 'reading';
    document.removeEventListener('visibilitychange', onVisibilityChange);
    // One bound for the read and the wait for the page's account after it.
    timer = setTimeout(() => end('dropped'), SEND_PLAN_OPEN_READ_MS);
    // The port throws when it refuses a request: a failed read, as a rejection is.
    new Promise<unknown>((resolve) => resolve(page.readPlan()))
      .then((answer) => {
        if (state !== 'reading') return;
        landed = { answer };
        settle();
      })
      .catch(() => {
        if (state === 'reading') end('dropped');
      });
  }
  // Once the answer has landed; again at each change of the store while the
  // page shows no account.
  function settle(): void {
    if (state !== 'reading' || landed === undefined) return;
    if (!page.isUnlocked() || shownEntry() !== home || (wait && document.hidden)) {
      end('dropped');
      return;
    }
    const { address, chainType } = page.shownFor();
    if (address === '') return;
    const screen = qbitSendPlanShownScreen(landed.answer, chainType, address);
    if (!screen) {
      end('dropped');
      return;
    }
    end('opened');
    page.open(screen);
  }

  // A lock ends the unlock this opening is for, whether it waits or reads;
  // any other change may be the account the page loads, looked at once the
  // dispatches made in one go with it are over: nothing opens in the middle
  // of them. The page's start-up may still have reads of its own to make
  // after that; the plan's screens need none of what those load.
  const unsubscribe = page.subscribe(() => {
    if (state !== 'waiting' && state !== 'reading') return;
    if (!page.isUnlocked()) {
      end('dropped');
      return;
    }
    if (landed !== undefined) queueMicrotask(settle);
  });
  window.addEventListener('popstate', onPopState);

  const opening: SendPlanOpening = {
    isPending: () => state === 'waiting' || state === 'reading',
    stopWaiting: () => {
      wait = false;
      if (state === 'waiting') read();
    },
    drop: () => {
      if (state === 'waiting' || state === 'reading') end('dropped');
    }
  };
  pendingOpening = opening;
  if (wait && document.hidden) {
    document.addEventListener('visibilitychange', onVisibilityChange);
  } else {
    read();
  }
  return opening;
}

/** Drop the opening still pending, if any. */
export function dropSendPlanOpening(): void {
  pendingOpening?.drop();
}

/**
 * The unlock screen's way to open the account's send plan over the Home an
 * unlock put in its place. `open` starts it right after Home took the unlock
 * screen's place, as for an unlock in another window: the store's route
 * cannot tell which unlock it saw. `stopWaiting` then ends the wait for this
 * screen's own unlock. The opening outlives the unlock screen, which is gone
 * once Home shows.
 */
export function useSendPlanOverHome(): { open(): void; stopWaiting(): void } {
  const store = useStore<AppState>();
  const wallet = useWallet();
  const navigation = useNavigation();
  const openingRef = useRef<SendPlanOpening | undefined>(undefined);

  const open = useCallback(() => {
    openingRef.current = openSendPlanOverHome(
      {
        isUnlocked: () => store.getState().global.isUnlocked,
        subscribe: store.subscribe,
        readPlan: () => wallet.getQbitSendPlan(),
        shownFor: () => {
          const { accounts, settings } = store.getState();
          return { address: accounts.current.address, chainType: settings.chainType };
        },
        open: (screen) => {
          if (screen.screen === 'TxSuccessScreen') {
            navigation.navigate('TxSuccessScreen', screen.state);
          } else {
            navigation.navigate('QbitSendPlanScreen');
          }
        }
      },
      true
    );
  }, [store, wallet, navigation]);

  const stopWaiting = useCallback(() => {
    openingRef.current?.stopWaiting();
  }, []);

  return useMemo(() => ({ open, stopWaiting }), [open, stopWaiting]);
}
