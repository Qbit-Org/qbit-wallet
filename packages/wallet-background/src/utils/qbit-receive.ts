import { DEFAULT_QBIT_RESTORE_GAP_LIMIT, DEFAULT_QBIT_RESTORE_MAX_INDEXES } from './qbit-api'

export const QBIT_RECEIVE_GAP_LIMIT = DEFAULT_QBIT_RESTORE_GAP_LIMIT

export interface QbitReceiveAllocationAddress {
  index: number
  issued: boolean
  used: boolean
  exhausted: boolean
}

export interface QbitReceiveIntentPlan {
  index: number
  activatesIndex: boolean
}

export interface QbitReceiveGapPlan {
  highestUsedIndex: number
  /** Highest index a default restore reaches (`lastQbitRestoreIndex`). */
  lastDiscoverableIndex: number
  trailingUnusedCount: number
  remainingIntentCapacity: number
  nextIntent: QbitReceiveIntentPlan | null
}

/**
 * The highest index a default restore from the seed phrase scans
 * (`discoverQbitActiveIndexes`) when the indexes with activity are
 * `usedIndexes`. The scan starts at index 0 and stops after a full gap of
 * unused indexes, so a used index beyond such a gap is never reached and does
 * not extend it.
 */
export function lastQbitRestoreIndex(usedIndexes: Iterable<number>): number {
  let last = DEFAULT_QBIT_RESTORE_GAP_LIMIT - 1
  for (const index of [...usedIndexes].sort((left, right) => left - right)) {
    if (index > last) break
    last = index + DEFAULT_QBIT_RESTORE_GAP_LIMIT
  }
  return Math.min(last, DEFAULT_QBIT_RESTORE_MAX_INDEXES - 1)
}

/**
 * Pick the lowest never-issued, unused, non-exhausted index that a default
 * restore still reaches. Existing active indexes from
 * another network are reusable as derivation slots, but still count against
 * this network's gap once they are issued here. A reserved index, one that a
 * recovery migration pays, is never picked, whether or not it is active or
 * the ledger recorded it, and counts against the gap as issued.
 */
export function planQbitReceiveIntent(
  addresses: readonly QbitReceiveAllocationAddress[],
  reservedIndexes: ReadonlySet<number> = new Set()
): QbitReceiveGapPlan {
  const highestUsedIndex = addresses.reduce(
    (highest, address) => (address.used ? Math.max(highest, address.index) : highest),
    -1
  )
  const highestIssuedIndex = addresses.reduce(
    (highest, address) => (address.issued ? Math.max(highest, address.index) : highest),
    Math.max(-1, ...reservedIndexes)
  )
  const trailingUnusedCount = Math.max(0, highestIssuedIndex - highestUsedIndex)
  const lastDiscoverableIndex = lastQbitRestoreIndex(
    addresses.filter(address => address.used).map(address => address.index)
  )
  const remainingIntentCapacity = Math.max(
    0,
    lastDiscoverableIndex - Math.max(highestIssuedIndex, highestUsedIndex)
  )
  const sorted = [...addresses].sort((left, right) => left.index - right.index)
  const existing = sorted.find(
    address =>
      !address.issued &&
      !address.used &&
      !address.exhausted &&
      !reservedIndexes.has(address.index) &&
      address.index <= lastDiscoverableIndex
  )
  if (existing) {
    return {
      highestUsedIndex,
      lastDiscoverableIndex,
      trailingUnusedCount,
      remainingIntentCapacity,
      nextIntent: { index: existing.index, activatesIndex: false },
    }
  }

  const activeIndexes = new Set(sorted.map(address => address.index))
  let nextIndex = 0
  while (activeIndexes.has(nextIndex) || reservedIndexes.has(nextIndex)) nextIndex += 1
  return {
    highestUsedIndex,
    lastDiscoverableIndex,
    trailingUnusedCount,
    remainingIntentCapacity,
    nextIntent:
      nextIndex <= lastDiscoverableIndex ? { index: nextIndex, activatesIndex: true } : null,
  }
}
