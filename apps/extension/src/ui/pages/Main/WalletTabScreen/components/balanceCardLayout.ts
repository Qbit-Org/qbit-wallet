/**
 * The balance card's line heights, shared by each number's line and the
 * loader that stands in for it, so that nothing moves when a number arrives
 * or goes to a loader: each line is exactly this tall in every state.
 */

/** The total's line: 38 px mono digits (`QbitDisplay`'s `main` preset), and its loader. */
export const BALANCE_TOTAL_LINE_HEIGHT = 46;

/** Available's and Unavailable's lines: 12 px digits (`QbitDisplay`'s `sub` preset), and their loaders. */
export const BALANCE_SPLIT_LINE_HEIGHT = 16;

/** Out-of-date totals retain their established dimming on Quiet's paper surface. */
export const BALANCE_TOTAL_DIMMED_OPACITY = 0.6;

/** Smaller detail figures retain stronger contrast while marked out of date. */
export const BALANCE_SPLIT_DIMMED_OPACITY = 0.82;

/** Read by a screen reader, taking no room on screen. */
export const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0
} as const;
