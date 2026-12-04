export type QbitRestoreNetworkName = 'mainnet' | 'testnet4' | 'regtest'

/** Gap-limit address discovery outcome for a mnemonic restore. */
export interface QbitRestoreDiscoverySummary {
  /** Indexes (0-based derivation order) with balance or any chain history. */
  activeIndexes: number[]
  /** Highest active index, or -1 when the seed shows no activity at all. */
  highestActiveIndex: number
  /** How many indexes were derived and queried. */
  scannedCount: number
  /** True when the scan hit its index cap before observing a full trailing gap. */
  truncated: boolean
}

/**
 * The read a scanned account's floor came from: its enumerated history, or
 * its explorer address statistics when that history is too long to
 * enumerate. Both count the same on-chain spends.
 */
export type QbitRestoreFloorSource = 'history' | 'address-stats'

export interface QbitRestoreFloorSourceRecord {
  /** Derivation index of the scanned account. */
  index: number
  pubkey: string
  /** `address-stats` when any network's floor for the account came from statistics. */
  source: QbitRestoreFloorSource
}

/**
 * Outcome of the PQC signature-counter floor reconstruction pass, which scans
 * every wallet still waiting for its floors. In a restore report the
 * concurrent-use fields (`gapIndexesWithActivity`, `possibleConcurrentInstance`)
 * are the restored wallet's own; the counts and `floorSources` cover every
 * scanned wallet. A retry's summary (`runQbitRestoreFloorScan`) covers every
 * scanned wallet throughout.
 */
export interface QbitRestoreFloorScanSummary {
  network: QbitRestoreNetworkName
  keyringsScanned: number
  accountsScanned: number
  /** Sum of observed signatures across scanned accounts and networks sharing their HD path. */
  totalObservedSignatures: number
  /** How many accounts had their counter raised to a restored floor. */
  restoredFloorCount: number
  /** The read behind each scanned account's floor. */
  floorSources: QbitRestoreFloorSourceRecord[]
  /** Derivation indexes beyond the restored range that show unexpected activity. */
  gapIndexesWithActivity: number[]
  /** True when gap activity suggests another live instance of this seed. */
  possibleConcurrentInstance: boolean
}

/** A restored wallet, as the migration screen's route parameters name it. */
export interface QbitRestoredKeyringIdentity {
  index: number
  anchorPubkey: string
}

/**
 * Recovery report returned by the restore orchestration. When
 * `floorsCompleted` is false the wallet exists but signing stays locked until
 * a floor-scan retry succeeds.
 */
export type QbitRestoreReport = {
  network: QbitRestoreNetworkName
  accountsRestored: number
  discovery: QbitRestoreDiscoverySummary
  /**
   * The wallet this restore added: its anchor (first account's) pubkey, and
   * its index when the restore added it, as the migration screen takes them.
   * The background finds the wallet by the anchor; the index is used only
   * when no anchor is given. The UI must not read the current wallet
   * instead: another window can switch wallets during the floor scan.
   * Absent from a background older than 1.0.14.
   */
  restoredKeyring?: QbitRestoredKeyringIdentity
} & (
  | { floorsCompleted: true; floorScan: QbitRestoreFloorScanSummary }
  | { floorsCompleted: false; floorError: string }
)

/**
 * Outcome of a manual account derivation. The account is committed and
 * selected before a mnemonic-restored Qbit keyring's in-band floor scan runs;
 * `floorScanPending` is true when that scan did not lift the signing gate, in
 * which case the account exists but the keyring cannot sign until a deferred
 * scan (next unlock or chain switch) completes.
 */
export interface DeriveAccountResult {
  floorScanPending: boolean
  /** Why the in-band floor scan left the gate closed; diagnostic only. */
  floorScanError?: string
}
