// The check of the first-run setup this page has on screen, while there is one
// (useFirstRunSetup). Apart from the hook, so that what asks for the check
// loads nothing else.
let onScreen: (() => Promise<boolean>) | undefined;

/** Notes the check of the first-run setup now on screen. Returns the way to forget it. */
export function noteFirstRunSetup(check: () => Promise<boolean>): () => void {
  onScreen = check;
  return () => {
    if (onScreen === check) onScreen = undefined;
  };
}

/** Whether a first-run setup is on screen. */
export function firstRunSetupOnScreen(): boolean {
  return onScreen !== undefined;
}

/**
 * Whether the first-run setup on screen can go on, asked of the background;
 * one that cannot is leaving its screen, or has left it. True when none is on
 * screen. Rejects when the background keeps failing to answer; the setup still
 * leaves its screen should a later answer say that it is gone.
 */
export function checkFirstRunSetup(): Promise<boolean> {
  return onScreen ? onScreen() : Promise.resolve(true);
}

/** checkFirstRunSetup after a failure of the setup's own, which is to be shown unless the setup cannot go on. */
export function firstRunSetupStays(): Promise<boolean> {
  return checkFirstRunSetup().catch(() => true);
}
