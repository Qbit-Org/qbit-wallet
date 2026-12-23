import { QbitApiError, type EsploraAddressStats, type EsploraTx } from '@qbit-oss/api'
import { getWebsiteSafetyWarning } from '@qbit/phishing-detect'
import {
  P2MR_LEAF_VERSION_V1,
  PQC_SIGNATURE_BYTES,
  PSBT_IN_FINAL_SCRIPTWITNESS,
  QbitProtocolError,
  SIGHASH_ALL,
  SIGHASH_DEFAULT,
  SIGHASH_OUTPUT_MASK,
  SIGHASH_SINGLE,
  buildControlBlock,
  bytesToHex as qbitBytesToHex,
  createP2mrMessageProof,
  createP2mrPsbt,
  decodeP2mrAddress,
  decodePsbt as decodeQbitPsbt,
  extractP2mrTransaction,
  finalizeP2mrPsbt,
  hexToBytes as qbitHexToBytes,
  outputScriptToAddress,
  qbitDataSigPqcHash,
  qbitWalletMessageHash,
  p2mrLeafHash,
  p2mrScriptPubKey as qbitP2mrScriptPubKey,
  parsePsbt as parseQbitPsbt,
  psbtUnsignedTransaction,
  serializePsbt,
  signP2mrPsbt,
  singleKeyLeafScript,
  validateP2mrSigningPlans,
  type P2mrMessageProof,
  type P2mrSigningKey,
  type P2mrSpentOutput,
  type P2mrTransaction,
  type P2mrTransactionOutput,
  type Psbt as QbitPsbt,
} from '@qbit-oss/protocol'
import {
  PQC_WARNING_SIGNATURE_THRESHOLD,
  QBIT_SIGNATURE_BATCH_INTERRUPTED_CODE,
  P2MR_PARTIAL_SIGHASH_TYPES,
  QbitSigningAbortedError,
  p2mrSigningOptionsFor,
  type QbitSigningProgressListener,
} from '@qbit/keyring-service'
import type {
  QbitRecoveryMigrationPlanVault,
  QbitRecoveryMigrationVault,
  QbitRecoveryNetworkVaultState,
  QbitRecoveryVaultState,
} from '@qbit/keyring-service/qbit-hd-keyring'
import { DisplayedKeyring, Keyring, KeyringType, ToSignInput } from '@qbit/keyring-service/types'
import * as txHelpers from '@qbit/tx-helpers'
import { UnspentOutput, signMessageOfBIP322Simple } from '@qbit/tx-helpers'
import {
  addressToScriptPk,
  transactionCore,
  eccManager,
  getAddressType,
  isPayToAnchorScript,
  isValidAddress,
  publicKeyToAddress,
  scriptPkToAddress,
  toPsbtNetwork,
  toXOnly,
} from '@qbit/wallet-core'
import {
  Account,
  AccountSignMethod,
  AddressUserToSignInput,
  BUS_EVENTS,
  BUS_METHODS,
  type BiometricUnlockRecord,
  type BiometricUnlockStatus,
  type QbitAccountTotal,
  QbitBalance,
  CHAINS_MAP,
  ConnectedSite,
  DecodedPsbt,
  DeriveAccountResult,
  DummyTxType,
  ErrorCodes,
  type FeeSummary,
  LocalPsbtSummary,
  PsbtActionDetailType,
  PsbtActionInfo,
  PsbtActionType,
  QBIT_P2A_MAX_VALUE,
  QBIT_P2MR_DEFAULT_SIGNATURE_ITEM_BYTES,
  QBIT_P2MR_DUST,
  QBIT_P2MR_ZERO_DEPTH_CONTROL_BLOCK_BYTES,
  QbitFeeBumpDetails,
  QbitFeeBumpEligibility,
  QbitFeeBumpUnavailableReason,
  QbitExternalSigningLock,
  QbitExternalSigningLockPurpose,
  QbitProviderApprovalContext,
  QbitProviderSignPsbtOptions,
  QbitReceiveAddressState,
  QbitReceiveNetworkName,
  QbitReceiveState,
  QbitRecoveryDeferredSource,
  QbitRecoveryMigrationSigningData,
  QbitRecoveryRemovalReason,
  QbitRecoveryState,
  QbitRemoveKeyringOptions,
  QbitResetWalletOptions,
  QbitP2mrSigningKeyInput,
  QbitSignatureBudgetImpact,
  type QbitSigningOptions,
  type QbitSigningProgress,
  type QbitAddressBalanceOptions,
  type QbitBalanceReadProgress,
  type QbitKeptAddressBalance,
  QBIT_BALANCE_READ_PROGRESS,
  type QbitBroadcastFailure,
  type QbitConsolidationBatch,
  type QbitConsolidationBatchShape,
  type QbitConsolidationRequest,
  type QbitConsolidationStatus,
  type QbitBroadcastIdentity,
  type QbitBroadcastLookup,
  type QbitBroadcastResult,
  type QbitBroadcastStatusCheck,
  type QbitRestoreFloorSource,
  type QbitRestoreFloorSourceRecord,
  type QbitRestoredKeyringIdentity,
  type QbitSendPlanPrepareParams,
  type QbitSendPlanPrepareResult,
  type QbitSendPlanStartResult,
  type QbitSendPlanView,
  type QbitUtxoSnapshot,
  QbitSendBroadcastClaim,
  PublicKeyUserToSignInput,
  RiskType,
  SESSION_EVENTS,
  SignMessageType,
  SignPsbtOptions,
  SignedData,
  SignedMessage,
  ThemeMode,
  ToSignData,
  ToSignMessage,
  TxHistoryItem,
  UTXO,
  WalletError,
  WalletKeyring,
  type WalletColorKey,
  type WebsiteSafetyResult,
  assertQbitConsolidationBatchSize,
  assertQbitFeeRateWithinPolicy,
  bgI18n,
  createUnverifiedWebsiteResult,
  defaultWalletName,
  estimateQbitP2mrTransaction,
  getAccountCapabilities,
  getLockTimeInfo,
  getQbitHdPathForChainType,
  isAutoLockTimeId,
  isQbitAccountOutput,
  isQbitFeeRateWithinPolicy,
  isQbitStandardTxSize,
  isWalletColorKey,
  normalizeChainType,
  qbitBroadcastErrorMessage,
  qbitP2mrInputFee,
  qbitP2mrInputsDominateFee,
  qbitP2mrMaxStandardInputCount,
  qbitWitnessStackLength,
  resolveWalletColor,
  sanitizeQbitBroadcastDetail,
  selectQbitP2mrSendAllCoins,
  selectQbitP2mrSendCoins,
  sortQbitCoinsByValue,
  t,
  walletColorForSlot,
} from '@qbit/wallet-shared'
import { AddressType, ChainType, NetworkType } from '@qbit/wallet-types'
import { getLocalVersionNotice } from '../config/local-version-notices'
import { getLocalWalletConfig } from '../config/local-wallet-config'
import {
  biometricUnlockService,
  contactBookService,
  keyringService,
  permissionService,
  phishingDetectService,
  preferenceService,
  qbitSendGuardService,
  sessionService,
} from '../services'
import { getChainInfo } from '../shared/utils'
import { bgEventBus } from '../utils/eventBus'
import { decodeOpReturnScript } from '../utils/decode-op-return'
import { summarizeQbitPsbtSpend, walletOwnedLocks } from '../utils/qbit-psbt-spend-summary'
import { assertQbitP2mrSigningLeafRecord } from '../utils/qbit-p2mr-signing-leaf'
import {
  QBIT_FALLBACK_FEE_RATE,
  QBIT_MAX_FEE_RATE,
  psbtReviewOptions,
  qbitWalletOwnership,
  qbitWalletOwns,
  type DecodePsbtOptions,
  type LocalPsbtBatchReview,
  type PsbtOutputOwner,
  type QbitSelectableCoin,
  type QbitWalletOwnership,
} from '@qbit/wallet-shared'
import { psbtFromString } from '../utils/psbt-utils'
import {
  QBIT_BROADCAST_ABSENCE_PROBES,
  QBIT_BROADCAST_ABSENCE_PROBE_DELAY_MS,
  QBIT_BROADCAST_RESEND_DELAYS_MS,
  QBIT_BROADCAST_STATUS_CHECK_DEADLINE_MS,
  QBIT_LIFECYCLE_TX_READ_DEADLINE_MS,
  QbitBroadcastResponseMismatchError,
  classifyQbitBroadcastError,
  isQbitBroadcastResendable,
  isQbitTxSizeBroadcastRejection,
  qbitBroadcastDeadlineMs,
  qbitBroadcastMinPassMs,
  qbitBroadcastProbeDelay,
  qbitBroadcastResendWindowMs,
  type QbitBroadcastErrorClassification,
} from '../utils/qbit-broadcast'
import {
  assertQbitStatsFloorBelowWarningThreshold,
  checkQbitSpendInputs,
  classifyQbitProtectedAssetCoverage,
  continueQbitAddressOutputScan,
  createQbitAddressOutputScan,
  DEFAULT_QBIT_RESTORE_GAP_LIMIT,
  DEFAULT_QBIT_RESTORE_MAX_INDEXES,
  discoverQbitActiveIndexes,
  findActiveQbitAddressGroups,
  findQbitSpentOutpoints,
  getQbitAccountHistory,
  getQbitAddressUtxosClassifiedPastLimit,
  getQbitAddressSummaries,
  getQbitRawTransaction,
  getQbitRawTransactionHex,
  getQbitSpendableBalanceV2,
  getQbitTxSpenders,
  getQbitUtxoListLimit,
  isQbitChainType,
  isQbitCheckedSpend,
  isQbitCoinbaseMature,
  isQbitHistoryOverReadLimit,
  isQbitSnapshotUnstableError,
  normalizeQbitTxid,
  observeQbitPqcSignatureActivity,
  observeQbitPqcSpentOutpoints,
  probeQbitAccountHistoryRevision,
  qbitAddressHasUnconfirmedSpends,
  qbitAddressOutputCounts,
  QBIT_FEE_QUOTE_TTL_MS,
  qbitBalanceToWalletBalance,
  qbitFeeSummaryFromTiers,
  qbitStatsSnapshot,
  qbitStatsToAddressSummary,
  qbitUnavailableFeeSummary,
  QBIT_SPEND_CHECK_DEADLINE_MS,
  qbitSpendCheckDeadlineMs,
  QbitSpendInputCheckError,
  QbitUtxoHistoryTooLargeError,
  QbitWalletEsploraClient,
  QbitWalletMempoolClient,
  qbitReadOutput,
  qbitTxSpendersFromOutspends,
  readQbitAddressActivity,
  readQbitAddressUtxos,
  readQbitAddressUtxosRidingOut,
  type QbitAccountHistoryRevision,
  type QbitAddressOutputScan,
  type QbitClassifiedUtxos,
  type QbitReadOutput,
  type QbitHistoryOutputCandidate,
  type QbitPqcHistoryClient,
  type QbitPqcSignatureActivity,
  type QbitProtectedAssetCoverage,
  type QbitRestoreDiscovery,
  type QbitCheckedSpend,
  type QbitSpendInput,
  type QbitSpendInputProblem,
  type QbitWalletApiClient,
} from '../utils/qbit-api'
import {
  formatQbitFeeRateRoundedDown,
  isQbitFeeBumpCopyableOutput,
  qbitP2mrTransactionSignedBy,
  qbitRawP2mrTransaction,
  type QbitRawP2mrTransaction,
} from '../utils/qbit-fee-bump'
import {
  QBIT_EXPLORER_ATTEMPT_TIMEOUT_MS,
  QbitExplorerOperation,
} from '../utils/qbit-explorer-fetch'
import {
  QBIT_FEE_BUMP_ASSESSMENT_DEADLINE_MS,
  QBIT_FEE_BUMP_RECHECK_INTERVAL_MS,
  QbitExplorerSpendCheckFailedError,
  QbitExplorerSpendCheckTimeoutError,
  assertNoExplorerSpendConflict,
} from '../utils/qbit-fee-bump-recheck'
import { qbitReplacementFeeAllowed } from '../utils/qbit-replacement-fee'
import {
  assertQbitExplorerSpendCheck,
  qbitExplorerSpendCheckIsNeeded,
  type QbitExplorerSpendCheck,
} from '../utils/qbit-explorer-spend-check'
import {
  QBIT_RECEIVE_GAP_LIMIT,
  lastQbitRestoreIndex,
  planQbitReceiveIntent,
  type QbitReceiveGapPlan,
} from '../utils/qbit-receive'
import {
  QbitLatestAnswers,
  QbitReplaceableReads,
  type QbitReadVersionOrder,
} from '../utils/qbit-shared-reads'
import {
  QbitFundingTxReads,
  isQbitRideOutFailure,
  type QbitFundingFactsView,
} from '../utils/qbit-funding-tx-reads'
import { QbitBalanceReuse } from '../utils/qbit-balance-reuse'
import {
  QBIT_BALANCE_PROGRESS_ID,
  QbitBalanceProgressPublisher,
  QbitKeptBalances,
  type QbitKeptBalancePlace,
} from '../utils/qbit-balance-answers'
import {
  QbitAccountTotals,
  type QbitAccountTotalsClearKind,
  assertQbitAccountTotalAddress,
  assertQbitAccountTotalAddresses,
  qbitNoAccountTotal,
} from '../utils/qbit-account-totals'

import { paramsUtils } from '@qbit/base-utils'
import {
  ADDRESS_TYPES,
  AddressFlagType,
  BRAND_ALIAN_TYPE_TEXT,
  KEYRING_TYPES,
} from '@qbit/wallet-shared'
import { isPlainObject } from 'lodash'
import log from 'loglevel'
import approvalService from 'src/services/approval'
// Imported by module path rather than through '../services' so the capability
// stays independently mockable and existing service mocks are unaffected.
import regtestAccessService, {
  type RegtestAccessAckStore,
  type RegtestAccessAdapter,
} from '../services/regtestAccess'
import type { RegtestFetch } from '../utils/regtest-service-verification'
import type { RegtestAccessStatus } from '@qbit/wallet-shared'
import { ContactBookItem } from '../services/contactBook'
import {
  QBIT_PROVIDER_SIGNING,
  QBIT_WALLET_SEND_CLAIM_ORIGIN,
  QbitSendBroadcastClaimInactiveError,
  normalizeBroadcastClaim,
  type QbitNoOverlapOperation,
  type QbitExternalSigningLockIdentity,
  type QbitOutpoint,
  type QbitProviderSendRequest,
  type QbitSendClaimOwner,
  type QbitSendClaimVerdict,
  type QbitSendPlanHold,
  type QbitSendPlanReplacement,
} from '../services/qbitSendGuards'
// Imported by module path, as regtestAccess is, so services mocks that do
// not know the plan store or engine are unaffected.
import {
  QbitSendPlanEngine,
  qbitSendPlanRetrySpacing,
  qbitSendPlansMayHavePaidNote,
  qbitSendPlansNotEndedNote,
  qbitSendPlansNotEndedNotice,
  type QbitSendPlanEnding,
  type QbitSendPlanEngineHost,
  type QbitSendPlanKeyring,
  type QbitSendPlanSpenderRead,
  type QbitSendPlanTimers,
} from '../services/qbitSendPlanEngine'
import qbitSendPlanStore, {
  QbitSendPlanStoreError,
  type QbitSendPlanStore,
} from '../services/qbitSendPlanStore'
import BaseController from './base'
import phishingController from './phishing'
import { runsDuringWalletReset } from './ui-access'

/**
 * Exact finalized vsize of a single-key P2MR PSBT (every input spends the
 * same leaf), sized from its first leaf script. Only for PSBTs the wallet
 * built: a review sizes a PSBT with `qbitPsbtReviewVsize`.
 */
function qbitP2mrFinalizedVsize(summary: ReturnType<typeof decodeQbitPsbt>): number {
  const firstLeafScript = summary.inputs.find(input => input.leafScripts.length > 0)?.leafScripts[0]
  return estimateQbitP2mrTransaction({
    inputCount: summary.inputs.length,
    outputScriptLengths: summary.outputs.map(output => output.scriptPubKey.length),
    leafScriptLength: firstLeafScript?.script.length ?? 34,
    controlBlockLength: firstLeafScript?.controlBlock.length ?? 1,
  }).vsize
}

/**
 * Witness of a single-key spend through a zero-depth leaf, the smallest a
 * signed v1 `pk` or `multi_a` leaf finalizes to.
 */
const QBIT_P2MR_SINGLE_KEY_WITNESS_BYTES = qbitWitnessStackLength([
  QBIT_P2MR_DEFAULT_SIGNATURE_ITEM_BYTES,
  34,
  QBIT_P2MR_ZERO_DEPTH_CONTROL_BLOCK_BYTES,
])

/**
 * Finalized vsize a PSBT review rates its fee by. The website supplies every
 * leaf record and final witness of its PSBT, and a signature commits to
 * neither the control block it is revealed with nor the witness of another
 * input, so the transaction broadcast need not carry the witnesses the PSBT
 * lists (#59). Each input is therefore sized as a single-key spend through a
 * zero-depth leaf, or by its final witness when that is smaller, so the leaf
 * records and witnesses the PSBT lists cannot lower the rate shown. An input
 * that finally spends with a smaller witness than a single-key spend still
 * can, until a fee check that does not depend on this size is added (#59).
 */
function qbitPsbtReviewVsize(psbt: QbitPsbt, summary: ReturnType<typeof decodeQbitPsbt>): number {
  const singleKeyVsize = estimateQbitP2mrTransaction({
    inputCount: summary.inputs.length,
    outputScriptLengths: summary.outputs.map(output => output.scriptPubKey.length),
    leafScriptLength: 34,
    controlBlockLength: QBIT_P2MR_ZERO_DEPTH_CONTROL_BLOCK_BYTES,
  }).vsize
  return summary.inputs.reduce((vsize, input, inputIndex) => {
    if (!input.finalized) return vsize
    const finalWitness = psbt.inputs[inputIndex]!.find(
      entry => entry.key.length === 1 && entry.key[0] === PSBT_IN_FINAL_SCRIPTWITNESS
    )!.value
    return vsize + Math.min(0, finalWitness.length - QBIT_P2MR_SINGLE_KEY_WITNESS_BYTES)
  }, singleKeyVsize)
}

/**
 * A consolidation walk and the inputs of the batches built from it, which
 * stay out of later batches while a claim or recent spend holds them.
 */
type QbitConsolidationScanEntry = {
  scan: QbitAddressOutputScan
  handedOut: Map<string, QbitHistoryOutputCandidate>
  usedAt: number
  /** Operations in a row that failed on this scan. */
  failures: number
}

type CorruptedWalletKeyring = WalletKeyring & {
  isCorrupted: true
  corruptedReason: string
}

type QbitApiSurface = 'esplora' | 'mempool-qbit'

type QbitFeeQuoteCacheEntry = {
  fetchedAt: number
  summary: FeeSummary
}

/** What a PSBT review is relative to; see `readQbitPsbtReviewContext`. */
type QbitPsbtReviewContext = {
  chain: ChainType
  networkType: NetworkType
  account: Account
  wallet: QbitWalletOwnership
  feeSummary: FeeSummary | undefined
}

export interface WalletControllerOptions {
  now?: () => number
  /**
   * The timer the send plan engine advances plans with, and the wallet tries
   * again the settling of a wallet removal of unknown outcome with; the
   * global one by default.
   */
  qbitSendPlanTimers?: QbitSendPlanTimers
}

type QbitReceiveIntentLedger = {
  currentIndex: number | null
  issuedIndexes: number[]
  usedIndexes: number[]
}

/** What a Qbit HD keyring derives its accounts from, and the indexes it has accounts at. */
type QbitSeedKeyring = Keyring & {
  mnemonic?: string
  xpriv?: string
  passphrase?: string
  hdPath: string
  activeIndexes: number[]
}

type QbitSignatureCounter = NonNullable<Account['p2mr']>['signatureCounter']

const isQbitSignatureCounterExhausted = (counter: QbitSignatureCounter): boolean =>
  counter.state === 'exhausted' || counter.remaining <= 0 || counter.count >= counter.limit

const QBIT_RECEIVE_ACCOUNT_CHANGED = 'Qbit account changed while preparing the receive screen'

type QbitReceiveControllerContext = {
  network: QbitReceiveNetworkName
  keyring: WalletKeyring
  anchor: Account
  ledger: QbitReceiveIntentLedger
  addresses: QbitReceiveAddressState[]
  /** Derivation index of the selected account, whose address Receive shows. */
  selectedIndex: number
  /** The stored selection this context was read for. */
  selectedPubkey: string | undefined
  /** Indexes of this wallet that a recovery migration plan pays, derived or not. */
  sweepIndexes: Set<number>
  activityStatus: QbitReceiveState['activityStatus']
  floorsPending: boolean
  concurrentInstanceHint: boolean
}

type QbitHistoryScope = {
  chainType: ChainType
  scopeKey: string
  address: string
  addressFingerprint: string
}

type QbitHistorySnapshot = QbitHistoryScope & {
  id: string
  createdAt: number
  fullScanAt: number
  revision: QbitAccountHistoryRevision
  list: readonly TxHistoryItem[]
}

export type WalletKeyringWithStatus = WalletKeyring | CorruptedWalletKeyring

/** What a resetWallet call's arguments ask for; see `resetWalletRequest`. */
interface WalletResetRequest {
  acknowledgedRisks: Set<string> | undefined
  lastWalletKey: string | undefined
}

/**
 * Where a reset left the wallets' keys, which the wallet pages' calls it held
 * go by (see runForUiPort): erased ('gone'), erased or not ('unknown': their
 * erase began and could not be confirmed), or not erased ('kept').
 */
type WalletResetKeys = 'gone' | 'unknown' | 'kept'

export type AccountAsset = {
  name: string
  symbol: string
  amount: string
  value: string
}

export function canDeriveAddressFromPublicKey(
  pubkey: string,
  addressType: AddressType,
  networkType: NetworkType
) {
  if (addressType === AddressType.P2MR) {
    return /^[0-9a-fA-F]{64}$/.test(pubkey)
  }
  try {
    return Boolean(publicKeyToAddress(pubkey, addressType, networkType))
  } catch (e) {
    return false
  }
}

function chainTypeToQbitNetworkName(chainType: ChainType): 'mainnet' | 'testnet4' | 'regtest' {
  if (chainType === ChainType.QBIT_MAINNET) return 'mainnet'
  if (chainType === ChainType.QBIT_REGTEST) return 'regtest'
  return 'testnet4'
}

/** The Qbit networks; pinned against the lists of the send plans and their removal records. */
export const QBIT_CHAIN_TYPES = [
  ChainType.QBIT_MAINNET,
  ChainType.QBIT_TESTNET4,
  ChainType.QBIT_REGTEST,
] as const

function qbitChainTypesSharingHdPath(chainType: ChainType): readonly ChainType[] {
  const hdPath = getQbitHdPathForChainType(chainType)
  return QBIT_CHAIN_TYPES.filter(candidate => getQbitHdPathForChainType(candidate) === hdPath)
}

function inferQbitApiSurface(endpoint: string): QbitApiSurface {
  try {
    const pathname = new URL(endpoint).pathname.replace(/\/+$/, '')
    return pathname.endsWith('/api/v1') ? 'mempool-qbit' : 'esplora'
  } catch (e) {
    return endpoint.replace(/\/+$/, '').endsWith('/api/v1') ? 'mempool-qbit' : 'esplora'
  }
}

function cloneFeeSummary(summary: FeeSummary): FeeSummary {
  return {
    list: summary.list.map(item => ({ ...item })),
    ...(summary.quote ? { quote: { ...summary.quote } } : {}),
  }
}

function resolveHdPathForAddressType(
  addressType: AddressType,
  hdPath: string,
  chainType: ChainType
): string {
  return addressType === AddressType.P2MR ? getQbitHdPathForChainType(chainType) : hdPath
}

function assertCanCreateSigningRequest(account: Account | null | undefined) {
  if (!getAccountCapabilities(account).canCreateSigningRequest) {
    throw new Error(t('not_supported'))
  }
}

function assertCanCreateQbitP2mrSend(account: Account | null | undefined) {
  const signMethod = getAccountCapabilities(account).signMethod
  if (
    !account?.p2mr ||
    (signMethod !== AccountSignMethod.Local && signMethod !== AccountSignMethod.External)
  ) {
    throw new Error(t('not_supported'))
  }
}

function assertValidP2mrMessage(message: string) {
  if (!message || message.trim().length === 0 || message.length > 10000) {
    throw new Error('Invalid message length')
  }
}

const ORIGIN_DISCONNECTED = {
  code: 4900,
  message: 'The origin was disconnected from Qbit Wallet.',
} as const
const QBIT_P2MR_NON_RBF_SEQUENCE = 0xffffffff
const QBIT_P2MR_RBF_SEQUENCE = 0xfffffffd
/**
 * The longest an auto-lock that falls due during a local signing waits for
 * it, from the time it fell due. Signing a full 106-input transaction takes
 * minutes; past this the wallet locks, and the signing stops. The same
 * ten minutes cap how long a mnemonic screen keeps the wallet unlocked
 * (`useWalletKeepalive`).
 */
export const AUTO_LOCK_SIGNING_GRACE_MS = 10 * 60_000
/**
 * How long after the last local signing ends an auto-lock that fell due
 * during it still waits: time for the page to hand the signed transaction to
 * its broadcast and show the result. Never past AUTO_LOCK_SIGNING_GRACE_MS.
 */
export const AUTO_LOCK_SIGNING_HANDOFF_MS = 60_000
/**
 * The send plans' place among the owed minutes after a signing
 * (`WalletController.autoLockHoldPages`): the minute after a plan's hold on
 * the auto-lock ends past its deadline or less than a minute before it, or
 * after a plan completes. No UI port has it, and every plan shares it; see
 * `oweQbitSendPlansAutoLockMinute`.
 */
const QBIT_SEND_PLANS_AUTO_LOCK_OWNER = Symbol('qbit send plans')
/**
 * How many closed UI ports the controller remembers, so that a signing call
 * that arrives after its page closed (it waited on its page's earlier calls)
 * stops at once. Port ids are never reused, and such a wait is short.
 */
const CLOSED_UI_PORTS_KEPT = 256
/** A page's `QbitSigningOptions.progressId`. */
const QBIT_SIGNING_PROGRESS_ID = /^[A-Za-z0-9_-]{1,64}$/

/**
 * A local signing call under way, or the broadcast that follows one; see
 * `WalletController.beginLocalSigning`.
 */
/**
 * What a wallet holds on every Qbit network, as its send plans name it, and
 * the networks where its accounts could not be derived.
 */
interface QbitSendPlanAccountsRead {
  accounts: { chain: ChainType; address: string }[]
  underived: ChainType[]
}

interface LocalSigning {
  page: QbitSendClaimOwner | undefined
  /** Aborted when the page closes: the keyring then stops before its next input. */
  stop: AbortController
  /** `lockRequests` when the call started, to tell a lock during it. */
  locksBefore: number
  /**
   * Set for a send plan's signing, which belongs to no page and holds the
   * auto-lock all the same, for at most this long past the deadline instead
   * of AUTO_LOCK_SIGNING_GRACE_MS; see `holdAutoLockForQbitSendPlan`.
   */
  planGraceMs?: number
  /** Whether this plan signing's ceiling already moved the hold's end; see `holdAutoLockForSigning`. */
  planCeilingApplied?: boolean
}
const QBIT_RECENT_SPEND_PROBE_WAIT_MS = 2_000
const QBIT_HISTORY_SNAPSHOT_TTL_MS = 5 * 60_000
const QBIT_HISTORY_SNAPSHOT_LIMIT = 8
const QBIT_HISTORY_PERSISTED_CACHE_LIMIT = 20
// History is read and cached per account: that account's own public key on
// one network. Earlier builds kept one history for every account of the
// wallet under `qbit:<chain>:<first account's pubkey>`; this prefix never
// matches those keys, so their rows are never read as one account's.
// useHistoryScopeKey in @qbit/wallet-state builds the same key.
const qbitAccountHistoryScopeKey = (chainType: ChainType, pubkey: string): string =>
  `qbit-account:${chainType}:${pubkey.toLowerCase()}`
// The least a recovery migration's plan pays, in bits/vB: deliberately
// above qbit Core's 0.25 bits/vB relay floor (#182), for the reasons at
// resolveQbitRecoveryMigrationFeeRate.
const QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE = 1
const QBIT_RECOVERY_MIGRATION_PREFLIGHT_BATCH_SIZE = 64
// History pages one consolidation batch may read. An active miner's newest
// ~1,000 coinbase outputs are immature, so a first batch may have to read
// past them: 40 Esplora pages, 20 of the 50-row pages the production
// mempool-qbit serves. 64 leaves room for the 106 mature outputs after them.
const QBIT_CONSOLIDATION_PAGES_PER_BATCH = 64
// The deadline of one batch's Prepare, which covers the screen until it
// answers: every read it makes once it has the account's scan (pages,
// outspends, the tip). A page may take the whole large-read ceiling, sized
// for a 40 MB page at about 1 Mbit/s, so the deadline is that ceiling and a
// minute for the small reads around it: every Prepare can finish at least
// one such page. A batch it cuts short keeps what its walk read, and the
// next Prepare reads on from there.
export const QBIT_CONSOLIDATION_BATCH_DEADLINE_MS = QBIT_EXPLORER_ATTEMPT_TIMEOUT_MS + 60_000
// A consolidation scan stops reading once it holds this many candidates.
const QBIT_CONSOLIDATION_MAX_CANDIDATES = 10_000
// Rounds of outspends checks one batch makes while its choices keep turning out spent.
const QBIT_CONSOLIDATION_VERIFY_ROUNDS = 4
// A consolidation scan unused for this long starts over from the newest history.
const QBIT_CONSOLIDATION_SCAN_TTL_MS = 30 * 60_000
// Batches in a row that may fail on one scan before it starts over: a failure
// the explorer cannot tell from an outage (a bare 500) must not pin it.
const QBIT_CONSOLIDATION_SCAN_FAILURE_LIMIT = 2
// Built consolidation batches whose funding output counts signing remembers.
const QBIT_CONSOLIDATION_BATCH_RECORD_LIMIT = 32

/**
 * An explorer failure that a later attempt may not hit: a network error, a
 * timeout, rate limiting or a server error. Anything else (a rejected cursor,
 * a transaction gone after a reorg, a malformed answer) repeats on retry.
 */
function isQbitTransientApiError(error: unknown): boolean {
  return (
    error instanceof QbitApiError &&
    (error.kind === 'network' ||
      error.kind === 'timeout' ||
      error.kind === 'rate_limit' ||
      (error.kind === 'http' && error.status !== undefined && error.status >= 500))
  )
}

/**
 * How far an address's history had got when its statistics were read: its
 * transactions in all, then its confirmed ones. Payments only add to the
 * first and confirmations only to the second, so statistics that rank
 * higher are newer; an eviction or a lagging node's answer ranks lower or
 * the same. Undefined for statistics without counts to rank.
 */
type QbitHistoryProgress = readonly [all: number, confirmed: number]

function qbitHistoryProgress(stats: EsploraAddressStats): QbitHistoryProgress | undefined {
  const confirmed = stats?.chain_stats?.tx_count
  const pending = stats?.mempool_stats?.tx_count
  if (
    !Number.isSafeInteger(confirmed) ||
    !Number.isSafeInteger(pending) ||
    !Number.isSafeInteger(confirmed + pending) ||
    confirmed < 0 ||
    pending < 0
  ) {
    return undefined
  }
  return [confirmed + pending, confirmed]
}

function isLaterQbitHistoryProgress(
  candidate: QbitHistoryProgress,
  running: QbitHistoryProgress
): boolean {
  return candidate[0] > running[0] || (candidate[0] === running[0] && candidate[1] > running[1])
}

/**
 * The state of an address's history its statistics show: how far it had got
 * (`QbitHistoryProgress`), and the statistics as one value
 * (`qbitStatsSnapshot`), which any change moves, a replacement that leaves
 * the counts as they were included. Undefined for statistics without counts
 * to rank.
 */
type QbitHistoryState = { readonly progress: QbitHistoryProgress; readonly snapshot: string }

function qbitHistoryState(stats: EsploraAddressStats): QbitHistoryState | undefined {
  const progress = qbitHistoryProgress(stats)
  return progress && { progress, snapshot: qbitStatsSnapshot(stats) }
}

/**
 * The same state when the statistics read the same; later only when the
 * history has got further (`isLaterQbitHistoryProgress`), an order in which
 * of two different states at most one is later, so answers from two nodes
 * cannot keep replacing each other's read. Any other difference (counts
 * that are the same with other sums, as after a replacement, or lower, as
 * after an eviction or from a lagging node) is another state.
 */
function orderQbitHistoryStates(
  candidate: QbitHistoryState,
  running: QbitHistoryState
): QbitReadVersionOrder {
  if (candidate.snapshot === running.snapshot) return 'same'
  return isLaterQbitHistoryProgress(candidate.progress, running.progress) ? 'later' : 'other'
}

// Per-address stability retries for restore floor scans. Mempool churn is
// re-observed on the bounded 1/2/4/8 s back-off (which crosses electrs' 10 s
// response-cache window like the history loader). A tip advance during one
// address's window instead waits out the settle floor before the address is
// observed again from scratch: the explorer's tip route and its address index
// are updated independently, and 10 s covers an electrs 5 s block poll plus
// indexing so the retry does not read the address before the block is in it.
const QBIT_FLOOR_SCAN_STABILITY_RETRIES = {
  stabilityRetries: 4,
  retryBaseDelayMs: 1_000,
  tipAdvanceSettleMs: 10_000,
}

// Each network's share of a floor summed across Testnet4 and regtest, worded
// by the read its count came from.
const QBIT_SUMMED_FLOOR_SHARE_KEYS: Record<
  'testnet4' | 'regtest',
  Record<QbitRestoreFloorSource, string>
> = {
  testnet4: {
    'address-stats': 'qbit_restore_summed_floor_share_testnet4_stats',
    history: 'qbit_restore_summed_floor_share_testnet4_history',
  },
  regtest: {
    'address-stats': 'qbit_restore_summed_floor_share_regtest_stats',
    history: 'qbit_restore_summed_floor_share_regtest_history',
  },
}

// The refusal of that summed floor, by the restored network. The guidance
// points at the optional network unless the restored network's own share is
// strictly the larger one.
const QBIT_SUMMED_FLOOR_REFUSAL_KEYS = {
  testnet4: {
    optional: 'qbit_restore_summed_floor_testnet4',
    own: 'qbit_restore_summed_floor_testnet4_own_share_larger',
  },
  regtest: {
    optional: 'qbit_restore_summed_floor_regtest',
    own: 'qbit_restore_summed_floor_regtest_own_share_larger',
  },
} as const

/**
 * The refusal of a floor summed across Testnet4 and regtest, worded for the
 * user: both networks' counts with the read each came from, and what to do.
 * Undefined unless both networks answered, which every refused sum has: the
 * restored network's share alone stays below the threshold.
 */
function qbitSummedFloorRefusal(
  accountIndex: number | undefined,
  shares: readonly {
    name: 'mainnet' | 'testnet4' | 'regtest'
    required: boolean
    observation: QbitPqcSignatureActivity | undefined
  }[]
): string | undefined {
  const testnet4 = shares.find(share => share.name === 'testnet4')
  const regtest = shares.find(share => share.name === 'regtest')
  if (!testnet4?.observation || !regtest?.observation) return undefined
  const share = (name: 'testnet4' | 'regtest', observation: QbitPqcSignatureActivity) =>
    t(
      QBIT_SUMMED_FLOOR_SHARE_KEYS[name][
        observation.floorSource === 'address-stats' ? 'address-stats' : 'history'
      ],
      [observation.observedSignatures.toLocaleString()]
    )
  const [restored, own, optional] = testnet4.required
    ? (['testnet4', testnet4.observation, regtest.observation] as const)
    : (['regtest', regtest.observation, testnet4.observation] as const)
  const keys = QBIT_SUMMED_FLOOR_REFUSAL_KEYS[restored]
  return t(own.observedSignatures > optional.observedSignatures ? keys.own : keys.optional, [
    `${accountIndex}`,
    share('testnet4', testnet4.observation),
    share('regtest', regtest.observation),
    PQC_WARNING_SIGNATURE_THRESHOLD.toLocaleString(),
  ])
}

type QbitRecoveryMigrationPreparation = {
  state: QbitRecoveryState
  toSignDatas: ToSignData[]
  /**
   * The sources this pass read but could not plan. Absent when it returned
   * before reading them (plans still in flight, or already migrated).
   */
  deferredSources?: QbitRecoveryDeferredSource[]
}

type QbitFeeBumpPlan = {
  account: Account
  /** The original as its raw bytes and the account's signatures over them prove it. */
  original: P2mrTransaction
  spentOutputs: P2mrSpentOutput[]
  outputs: P2mrTransactionOutput[]
  details: QbitFeeBumpDetails
}

type QbitFeeBumpAssessment =
  | { eligible: true; plan: QbitFeeBumpPlan }
  | { eligible: false; reason: QbitFeeBumpUnavailableReason }

function isSafeSatoshiValue(value: unknown, minimum = 0): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum
}

function isHexByteString(value: unknown, expectedBytes?: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(value) &&
    (expectedBytes === undefined || value.length === expectedBytes * 2)
  )
}

function isPsbtHex(data: string): boolean {
  return /^70736274ff/i.test(data)
}

function qbitPsbtToHex(psbt: QbitPsbt): string {
  return qbitBytesToHex(serializePsbt(psbt))
}

function qbitPsbtFromHex(psbtHex: string): QbitPsbt {
  return parseQbitPsbt(qbitHexToBytes(psbtHex))
}

function qbitTxidToInternalBytes(txid: string): Uint8Array {
  const bytes = qbitHexToBytes(txid)
  if (bytes.length !== 32) {
    throw new Error(`Invalid qbit txid: ${txid}`)
  }
  return new Uint8Array(bytes).reverse()
}

function qbitInternalBytesToTxid(bytes: Uint8Array): string {
  if (bytes.length !== 32) {
    return qbitBytesToHex(bytes)
  }
  return qbitBytesToHex(new Uint8Array(bytes).reverse())
}

function qbitPsbtOutpoints(psbt: QbitPsbt): QbitOutpoint[] {
  return psbtUnsignedTransaction(psbt).inputs.map(input => ({
    txid: qbitInternalBytesToTxid(input.prevout.txid),
    vout: input.prevout.vout,
  }))
}

function qbitPsbtTxid(psbt: QbitPsbt): string {
  const unsignedTransaction = psbt.global.find(
    entry => entry.key.length === 1 && entry.key[0] === 0
  )?.value
  if (!unsignedTransaction) throw new Error('invalid prepared Qbit send PSBT')
  return Buffer.from(transactionCore.crypto.hash256(Buffer.from(unsignedTransaction)))
    .reverse()
    .toString('hex')
}

/**
 * Fix the network and expected txid of a P2MR transaction the wallet has just
 * built. Its inputs were selected on `chain` and exist nowhere else, and the
 * txid depends only on the inputs and outputs, so both are known here, before
 * approval or signing. The identity travels with the request: signing
 * validates against it instead of the network selected at signing time, and
 * the send flow binds the first broadcast and every retry to it.
 */
function qbitBroadcastIdentityOf(psbt: QbitPsbt, chain: ChainType): QbitBroadcastIdentity {
  return { chain, txid: qbitPsbtTxid(psbt) }
}

/** The SHA-256 of `psbt`'s serialization, in hex: one PSBT's bytes and no other's. */
function qbitPsbtKey(psbt: QbitPsbt): string {
  return Buffer.from(
    transactionCore.crypto.sha256(Buffer.from(qbitPsbtToHex(psbt), 'hex'))
  ).toString('hex')
}

/**
 * The most website PSBTs whose approval may be open at once
 * (`qbitWebsitePsbts`): more are refused, never pushed out.
 */
const QBIT_WEBSITE_PSBTS_KEPT = 64

/**
 * Every input `psbt` spends, as its signatures commit to them
 * (`checkQbitSpendInputs`). An input that names no output it spends, or a
 * value past what a number holds exactly, is handed on as no output can be
 * (a negative value, or one that is no safe integer), so the check refuses
 * it as a mismatch before any read.
 */
function qbitPsbtSpendInputs(psbt: QbitPsbt): QbitSpendInput[] {
  return decodeQbitPsbt(psbt).inputs.map(input => ({
    txid: qbitInternalBytesToTxid(input.prevout.txid),
    vout: input.prevout.vout,
    satoshis: input.witnessUtxo ? Number(input.witnessUtxo.value) : -1,
    scriptPk: input.witnessUtxo ? qbitBytesToHex(input.witnessUtxo.scriptPubKey) : '',
  }))
}

/** The inputs a builder selected, as a transaction spending them commits to them. */
function qbitSpendInputsOf(utxos: readonly UnspentOutput[]): QbitSpendInput[] {
  return utxos.map(utxo => ({
    txid: utxo.txid,
    vout: utxo.vout,
    satoshis: utxo.satoshis,
    scriptPk: utxo.scriptPk,
  }))
}

/** The message of each cause an input fails its check for (`QbitSpendInputProblem`). */
const QBIT_SPEND_CHECK_MESSAGE_KEYS: Record<QbitSpendInputProblem, string> = {
  mismatch: 'send_input_check_mismatch',
  not_spendable: 'send_input_check_not_spendable',
  not_found: 'send_input_check_not_found',
  unchecked: 'send_input_check_unchecked',
}

/**
 * A failed check as the user reads it: its message is its cause's, in the
 * user's language. The cause stays on it (`problem`) for the background code
 * that tells causes apart (a send plan pauses with it, see
 * `QbitSendPlanEngine`); a page never sees `problem`, since an error crosses
 * the UI port as `{ message, stack }` alone, and reads the message.
 */
function qbitSpendCheckFailure(
  error: QbitSpendInputCheckError
): Error & { problem: QbitSpendInputProblem } {
  return Object.assign(new Error(t(QBIT_SPEND_CHECK_MESSAGE_KEYS[error.problem])), {
    problem: error.problem,
    cause: error,
  })
}

/**
 * The cause a failed check of inputs gives, read off the check's own error,
 * which its failure carries as its `cause` (`qbitSpendCheckFailure`); for
 * any other error, whatever it carries, undefined: it is no verdict.
 */
function qbitSpendCheckProblemOf(error: unknown): QbitSpendInputProblem | undefined {
  const cause =
    error !== null && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined
  return cause instanceof QbitSpendInputCheckError ? cause.problem : undefined
}

/**
 * The inputs of a send's PSBT, made from `checked` alone: the inputs the
 * builder `selected`, in their order, each exactly as `checkQbitSpendInputs`
 * read and checked it, which alone makes a `QbitCheckedSpend`. An input the
 * selection took for unconfirmed change carries the ancestors the selection
 * counted against qbit Core's ancestor limits; the check's own walk must find
 * no more of them, nor any larger, and an input the selection took for
 * confirmed must be confirmed, or the build fails as a mismatch.
 */
function qbitCheckedP2mrInputs(
  checked: QbitCheckedSpend,
  selected: readonly QbitSelectableCoin[],
  spend: {
    sequence: number
    leafScript: Uint8Array
    controlBlock: Uint8Array
    merkleRoot: Uint8Array
  }
): Parameters<typeof createP2mrPsbt>[0]['inputs'] {
  if (!isQbitCheckedSpend(checked) || checked.inputs.length !== selected.length) {
    throw new Error('Qbit inputs must be checked before they are built')
  }
  return checked.inputs.map((input, index) => {
    const utxo = selected[index]
    if (
      !utxo ||
      input.txid !== utxo.txid.toLowerCase() ||
      input.vout !== utxo.vout ||
      input.satoshis !== utxo.satoshis
    ) {
      throw new Error('Qbit inputs must be checked before they are built')
    }
    const found = checked.unconfirmedAncestors.get(`${input.txid}:${input.vout}`)
    const counted = new Map(
      (utxo.unconfirmed ? (utxo.unconfirmedAncestors ?? []) : []).map(ancestor => [
        ancestor.txid.toLowerCase(),
        ancestor.vsize,
      ])
    )
    if (found?.some(({ txid, vsize }) => !(vsize <= (counted.get(txid) ?? -1)))) {
      throw qbitSpendCheckFailure(
        new QbitSpendInputCheckError(
          'mismatch',
          input.txid,
          input.vout,
          'more unconfirmed ancestors than its listing'
        )
      )
    }
    return {
      prevout: { txid: qbitTxidToInternalBytes(input.txid), vout: input.vout },
      sequence: spend.sequence,
      witnessUtxo: { value: BigInt(input.satoshis), scriptPubKey: qbitHexToBytes(input.scriptPk) },
      leafScript: spend.leafScript,
      controlBlock: spend.controlBlock,
      merkleRoot: spend.merkleRoot,
    }
  })
}

/**
 * What a signer hands back, a finalized PSBT or a raw transaction, parsed
 * into the bytes a broadcast sends and the txid and inputs they commit to.
 * Throws for anything that is not a broadcastable P2MR transaction.
 */
function qbitSignedTransaction(txData: string): {
  rawtx: string
  txid: string
  outpoints: QbitOutpoint[]
} {
  let rawtx = txData
  if (isPsbtHex(txData)) {
    const finalized = finalizeP2mrPsbt(qbitPsbtFromHex(txData))
    rawtx = qbitBytesToHex(extractP2mrTransaction(finalized))
  }
  const transaction = transactionCore.Transaction.fromHex(rawtx)
  const txid = transaction.getId()
  const outpoints = transaction.ins.map(input => ({
    txid: Buffer.from(input.hash).reverse().toString('hex'),
    vout: input.index,
  }))
  return { rawtx, txid, outpoints }
}

/**
 * The transaction a UI broadcast is bound to, known before its bytes are
 * parsed: the txid the caller expects (the identity fixed when the wallet
 * built the request), else the one its send claim names. Only a well-formed
 * txid is reported, and never the bytes' own, so a verdict cannot name a
 * transaction the caller did not approve.
 */
function qbitBoundBroadcastTxid(
  expectedTxid: string | null | undefined,
  claim: QbitSendBroadcastClaim | undefined
): string | undefined {
  for (const candidate of [expectedTxid, claim?.txid]) {
    const normalized = typeof candidate === 'string' ? candidate.trim().toLowerCase() : ''
    if (/^[0-9a-f]{64}$/.test(normalized)) return normalized
  }
  return undefined
}

function sameQbitOutpoints(
  left: readonly QbitOutpoint[],
  right: readonly QbitOutpoint[]
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (outpoint, index) =>
        outpoint.txid === right[index]?.txid && outpoint.vout === right[index]?.vout
    )
  )
}

function transactionPsbtOutpoints(psbt: transactionCore.Psbt): QbitOutpoint[] {
  return psbt.txInputs.map(input => ({
    txid: Buffer.from(input.hash).reverse().toString('hex'),
    vout: input.index,
  }))
}

function qbitSigningKeysFromSerializable(
  keys: readonly QbitP2mrSigningKeyInput[]
): P2mrSigningKey[] {
  return keys.map(key => {
    const signingKey: P2mrSigningKey = {
      inputIndex: key.inputIndex,
      pubkey: qbitHexToBytes(key.publicKey),
      leafHash: qbitHexToBytes(key.leafHash),
    }
    if (key.hashType !== undefined) {
      signingKey.hashType = key.hashType
    }
    return signingKey
  })
}

/**
 * Whether a provider PSBT is finalized after signing. The account signs only
 * its own inputs, so finalizing completes the transaction only when those
 * signatures leave every input finalizable: the plans are signed with a
 * placeholder and run through the same finalize and extract the signed PSBT
 * will, before approval and before any signature counter moves. Without
 * `autoFinalized` the PSBT is finalized exactly then, and otherwise comes
 * back signed but unfinalized for the other signers; an explicit `true` the
 * wallet cannot meet is refused, rather than failing after the signature.
 */
function qbitProviderPsbtAutoFinalized(
  psbt: QbitPsbt,
  keys: readonly P2mrSigningKey[],
  requested: boolean | undefined
): boolean {
  if (requested === false) return false
  try {
    const { psbt: signed } = signP2mrPsbt({
      psbt,
      keys,
      ...p2mrSigningOptionsFor(keys),
      sign: () => new Uint8Array(PQC_SIGNATURE_BYTES),
    })
    extractP2mrTransaction(finalizeP2mrPsbt(signed))
    return true
  } catch (error) {
    if (!(error instanceof QbitProtocolError)) throw error
    if (requested !== true) return false
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `autoFinalized needs a PSBT this wallet can finalize after signing: ${error.message}`
    )
  }
}

/**
 * Refuse, before approval and before any signature counter moves, a provider
 * PSBT whose outputs exceed its inputs by `shortfall` (a draft others fund
 * later) unless the account can sign it as one. Every input the account signs
 * must name 0x81 or 0x83: either signature commits to its own input only, so
 * the inputs that fund the rest can be added after it, and one under the
 * default type would commit to an unfunded transaction no input can complete.
 * Only a signer in this wallet signs one, since an external signer may finalize
 * or refuse it after its own key use; and such a draft cannot be finalized,
 * so `autoFinalized: true` is refused here, as its approval would end in a
 * failure after the signature was spent.
 */
function assertQbitProviderShortfallSigning(
  shortfall: bigint,
  keys: readonly QbitP2mrSigningKeyInput[],
  signMethod: AccountSignMethod,
  autoFinalized: boolean | undefined
): void {
  const unfunded = `its outputs exceed its inputs by ${shortfall} sats`
  const committed = keys.find(
    key => key.hashType === undefined || !P2MR_PARTIAL_SIGHASH_TYPES.has(key.hashType)
  )
  if (committed) {
    const type =
      committed.hashType === undefined
        ? 'the default sighash type'
        : `sighash type 0x${committed.hashType.toString(16)}`
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `PSBT cannot be signed: ${unfunded}, and input ${committed.inputIndex} is signed under ` +
        `${type}; every input this account signs in a PSBT short of funds must name 0x81 or 0x83`
    )
  }
  if (signMethod !== AccountSignMethod.Local) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `PSBT cannot be signed: ${unfunded}, and this account's signer is not in this wallet`
    )
  }
  if (autoFinalized === true) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `autoFinalized needs a PSBT this wallet can finalize after signing: ${unfunded}`
    )
  }
}

/**
 * Refuse a provider PSBT whose pay-to-anchor outputs carry more, together,
 * than `QBIT_P2A_MAX_VALUE`. Anyone can spend such an output, so the bound
 * limits what a website can move out of the wallet through one.
 */
function assertQbitProviderAnchorValue(outputs: readonly P2mrTransactionOutput[]): void {
  const anchorValue = outputs
    .filter(output => isPayToAnchorScript(output.scriptPubKey))
    .reduce((total, output) => total + output.value, 0n)
  if (anchorValue > BigInt(QBIT_P2A_MAX_VALUE)) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `PSBT pays ${anchorValue} sats to pay-to-anchor outputs, which anyone can spend; ` +
        `at most ${QBIT_P2A_MAX_VALUE} sats is allowed`
    )
  }
}

/**
 * The sighash type to sign a provider PSBT's input with: the type the PSBT
 * names for it, or `SIGHASH_DEFAULT` when it names none. A type outside
 * `P2MR_PARTIAL_SIGHASH_TYPES` (0x81 and 0x83) is refused, as is a
 * `SIGHASH_SINGLE` input with no output at its own index, which commits to
 * nothing.
 *
 * A partial type is also refused unless the input spends the account's own
 * output (`spendsAccountOutput`). A website can put the account's leaf in a
 * tree of its own, at an outpoint that need not exist, and the account can
 * sign such an input. The spend summary already gives its lock no credit
 * (`walletOwnedLocks`), but the approval would still list the output it
 * "locks in", a payment nothing stands behind, beside a signature that gives
 * the wallet's own input away.
 */
function qbitProviderPsbtHashType(
  sighashType: number | undefined,
  inputIndex: number,
  outputCount: number,
  spendsAccountOutput: boolean
): number {
  if (sighashType === undefined || sighashType === SIGHASH_DEFAULT) return SIGHASH_DEFAULT
  if (!P2MR_PARTIAL_SIGHASH_TYPES.has(sighashType)) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `input ${inputIndex} asks for sighash type 0x${sighashType.toString(16)}; ` +
        'this wallet signs only the default type, 0x81 and 0x83'
    )
  }
  if (!spendsAccountOutput) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `input ${inputIndex} asks for sighash type 0x${sighashType.toString(16)}, ` +
        "but does not spend this account's own output; " +
        'only the default type signs an input held under another script'
    )
  }
  if ((sighashType & SIGHASH_OUTPUT_MASK) === SIGHASH_SINGLE && inputIndex >= outputCount) {
    throw new WalletError(
      ErrorCodes.INVALID_PARAMS,
      `input ${inputIndex} is signed with SIGHASH_SINGLE, but the transaction has no output ${inputIndex}`
    )
  }
  return sighashType
}

/**
 * The outputs the account's `SIGHASH_SINGLE` signatures lock in, each with the
 * value of the input that signs it: the output at the signed input's own
 * index. The approval credits the wallet no more than that for an output, and
 * nothing for any other, which whoever holds the signatures can replace.
 */
function qbitLockedOutputs(
  signed: readonly { inputIndex: number; hashType: number; value: number }[]
): Map<number, number> {
  return new Map(
    signed
      .filter(input => (input.hashType & SIGHASH_OUTPUT_MASK) === SIGHASH_SINGLE)
      .map((input): [number, number] => [input.inputIndex, input.value])
  )
}

/**
 * What the approval shows when an input is signed with less than the whole
 * transaction: each such input and, for `SIGHASH_SINGLE`, the one output the
 * signature locks in, since that is what the signer is paid. The protocol
 * library requires an approval to surface any sighash type but the default.
 */
function qbitPartialSignatureDetails(
  keys: readonly QbitP2mrSigningKeyInput[],
  outputs: readonly P2mrTransactionOutput[],
  networkType: NetworkType
): NonNullable<PsbtActionInfo['details']> {
  const details: NonNullable<PsbtActionInfo['details']> = []
  for (const key of keys) {
    if (key.hashType === undefined) continue
    details.push({
      label: t('qbit_partial_signature_inputs'),
      value: `#${key.inputIndex}`,
      type: PsbtActionDetailType.TEXT,
      warning: true,
    })
    if ((key.hashType & SIGHASH_OUTPUT_MASK) !== SIGHASH_SINGLE) {
      // 0x81 locks every output, and the approval says so: it is what tells
      // it from 0x83, whose other outputs anyone holding the signature can change.
      details.push({
        label: t('qbit_partial_signature_all_outputs'),
        value: String(outputs.length),
        type: PsbtActionDetailType.TEXT,
        warning: true,
      })
      continue
    }
    const output = outputs[key.inputIndex]!
    // A script with no address, such as a data output, is shown as its bytes,
    // all of them: they are the one output the signature commits to.
    // Either is the website's, so its row is flagged `warning`, which also
    // keeps an address from counting as a recipient the wallet named.
    const scriptPubKeyHex = qbitBytesToHex(output.scriptPubKey)
    const address = scriptPkToAddress(scriptPubKeyHex, networkType)
    details.push(
      {
        label: t('qbit_partial_signature_locked_output'),
        value: `#${key.inputIndex}`,
        type: PsbtActionDetailType.TEXT,
        warning: true,
      },
      address === ''
        ? {
            label: t('to'),
            value: scriptPubKeyHex,
            type: PsbtActionDetailType.TEXT,
            warning: true,
            full: true,
          }
        : {
            label: t('to'),
            value: address,
            type: PsbtActionDetailType.ADDRESS,
            warning: true,
          },
      { label: t('amount'), value: Number(output.value), type: PsbtActionDetailType.SATOSHIS }
    )
  }
  return details
}

function isHexBytesText(value: string): boolean {
  return value.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(value)
}

function qbitMemoOutputs(memo?: string, memos?: string[]): P2mrTransactionOutput[] {
  const chunks = memo ? [memo] : memos || []
  if (chunks.length === 0) {
    return []
  }

  const data = chunks.map(chunk =>
    isHexBytesText(chunk) ? Buffer.from(chunk, 'hex') : Buffer.from(chunk)
  )
  const output = transactionCore.payments.embed({ data }).output
  if (!output) {
    throw new Error('Invalid qbit memo')
  }

  return [
    {
      value: 0n,
      scriptPubKey: output,
    },
  ]
}

/**
 * Log-safe error summary for regtest fallback paths: type and code only, so
 * addresses, transactions, key material or local-service bodies can never end
 * up in logs through an error message.
 */
function summarizeError(error: unknown): { name?: string; code?: number } {
  if (typeof error !== 'object' || error === null) {
    return {}
  }
  const { name, code } = error as { name?: unknown; code?: unknown }
  return {
    ...(typeof name === 'string' ? { name } : {}),
    ...(typeof code === 'number' ? { code } : {}),
  }
}

/**
 * How many addresses' latest output reads each API client keeps, the most
 * recently used first; switching through more over-limit accounts reads
 * the oldest one's outputs again.
 */
const QBIT_LATEST_UTXO_READS_PER_CLIENT = 4

/**
 * `data` as a consolidation request. The UI port carries a call's arguments
 * as JSON, so a request passed as `undefined` arrives as `null`; either is
 * an empty request. Anything else that is not an object is refused.
 */
function qbitConsolidationRequestOf(data: unknown): QbitConsolidationRequest {
  if (data === undefined || data === null) return {}
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new TypeError('Qbit consolidation request must be an object')
  }
  return data as QbitConsolidationRequest
}

/**
 * The batch size `request` asks for: `maxInputCount`, the account's most,
 * when `maxInputs` is omitted, or else `maxInputs` once it is a whole number
 * from 2 to that (`assertQbitConsolidationBatchSize`, a `RangeError`
 * otherwise). JSON drops a key whose value is `undefined`, but turns NaN and
 * ±Infinity into `null`, so `null` is refused like the value it may stand
 * for, never read as omitted.
 */
function qbitConsolidationBatchSize(
  request: QbitConsolidationRequest,
  maxInputCount: number
): number {
  const { maxInputs } = request
  if (maxInputs === undefined) return maxInputCount
  assertQbitConsolidationBatchSize(maxInputs, maxInputCount)
  return maxInputs
}

/**
 * Whether the recovery sweep may spend `utxo` from `account`: a positive
 * amount, and the account's own (`isQbitAccountOutput`).
 */
function isQbitRecoverySweepInput(account: Account, utxo: UnspentOutput): boolean {
  return (
    Number.isSafeInteger(utxo.satoshis) &&
    utxo.satoshis > 0 &&
    isQbitAccountOutput(utxo, account.p2mr?.scriptPubKey)
  )
}

/**
 * Whether `value` is a QbitRecoveryRemovalReason as a page hands one back: an
 * object with a known role, and the other fields absent or of their types.
 * JSON drops a field whose value is undefined, so absent is undefined here.
 */
function isQbitRecoveryRemovalReason(value: unknown): value is QbitRecoveryRemovalReason {
  if (!isPlainObject(value)) return false
  const { role, network, status, hasInflightPlans } = value as Record<string, unknown>
  return (
    (role === 'source' || role === 'destination' || role === 'unverified') &&
    (network === undefined || typeof network === 'string') &&
    (status === undefined || status === 'migrating' || status === 'migrated') &&
    (hasInflightPlans === undefined || typeof hasInflightPlans === 'boolean')
  )
}

/**
 * Whether a keyring of `type` derives its keys from its own phrase, as the
 * keyring service then reads a slot's public keys from the keyring in it
 * rather than from a page's copy (see readAllAddresses).
 */
function isPhraseWalletType(type: string): boolean {
  return type === KeyringType.HdKeyring || type === KeyringType.QbitHdKeyring
}

/**
 * The preferences a wallet reset keeps: the language and the theme. The
 * background's own message language (`i18nextLng`) and the page's copies are
 * not preferences and stay too, so all of them still agree after a reset.
 */
const WALLET_RESET_PREFERENCES_KEPT = ['locale', 'themeMode'] as const

/** The error a website's pending approval ends with when the wallet is reset. */
const WALLET_RESET_APPROVAL_REJECTION = 'Qbit Wallet was reset'

/** The error of a wallet page's call that waited out a reset which erased the wallet. */
const WALLET_RESET_CALL_REFUSED = 'Qbit Wallet was reset before this request ran, so it did not run'

/** The error of a call that began before a reset erased the wallets, refused before it wrote. */
const WALLET_RESET_DURING_CALL = 'Qbit Wallet was reset while this request ran, so it saved nothing'

/** The error of a wallet page's call whose page closed while it waited out a reset. */
const CLOSED_PAGE_CALL_REFUSED =
  'The page that asked for this closed before it ran, so it did not run'

/**
 * How many times a reset tries keyringService.resetAllData, and the pause
 * before each try after the first, times the number of tries made.
 */
const WALLET_RESET_KEYRING_ATTEMPTS = 3
const WALLET_RESET_KEYRING_RETRY_DELAY_MS = 100

export class WalletController extends BaseController {
  timer: any = null
  private readonly qbitApiClients = new Map<string, QbitWalletApiClient>()
  /**
   * The history walk behind each account's consolidation, by network and
   * address, and the queue that runs one batch selection per walk at a time.
   * In memory only, like the send guards: after a restart the walk starts
   * again from the top, which costs requests and nothing else, since each
   * batch is checked unspent and against the guards before it is built.
   */
  private readonly qbitConsolidationScans = new Map<string, QbitConsolidationScanEntry>()
  private readonly qbitConsolidationQueues = new Map<string, Promise<void>>()
  /**
   * The funding output counts of the consolidation batches built here, by
   * txid, so signing re-checks a batch's inputs even when the request it is
   * handed has lost its `qbitConsolidation` details.
   */
  private readonly qbitConsolidationBatches = new Map<string, number[]>()
  private readonly qbitFeeQuoteCache = new Map<string, QbitFeeQuoteCacheEntry>()
  private readonly qbitFeeQuoteRefreshes = new Map<string, Promise<FeeSummary>>()
  private readonly now: () => number
  /** See WalletControllerOptions.qbitSendPlanTimers. */
  private readonly qbitSendPlanTimers: QbitSendPlanTimers
  private readonly qbitHistorySnapshots = new Map<string, QbitHistorySnapshot>()
  private qbitHistorySnapshotSequence = 0
  private chainStateChangeTail: Promise<void> = Promise.resolve()

  constructor(options: WalletControllerOptions = {}) {
    super()
    this.now = options.now ?? Date.now
    this.qbitSendPlanTimers = options.qbitSendPlanTimers ?? {
      setTimeout: (callback, ms): unknown => setTimeout(callback, ms),
      clearTimeout: (handle): void => clearTimeout(handle as ReturnType<typeof setTimeout>),
    }
    this.qbitSendPlans = new QbitSendPlanEngine({
      host: this.qbitSendPlanHost(),
      store: (): QbitSendPlanStore => qbitSendPlanStore,
      guard: (): typeof qbitSendGuardService => qbitSendGuardService,
      keyring: (): QbitSendPlanKeyring => keyringService,
      now: this.now,
      ...(options.qbitSendPlanTimers ? { timers: options.qbitSendPlanTimers } : {}),
      log: (message, error): void =>
        log.warn(`[WalletController] ${message}`, summarizeError(error)),
    })
  }

  /** The send plans of every account (#188); see `QbitSendPlanEngine`. */
  private readonly qbitSendPlans: QbitSendPlanEngine

  private backgroundInited = false
  private backgroundStartupFailure: 'stored-settings-unreadable' | 'unknown' | undefined

  setBackgroundInited = async (value: boolean) => {
    this.backgroundInited = value
  }
  /**
   * Record why start-up stopped. Start-up runs once per worker start, so the
   * failure stands until the worker restarts.
   */
  setBackgroundStartupFailed = async (reason: 'stored-settings-unreadable' | 'unknown') => {
    this.backgroundStartupFailure = reason
  }
  /**
   * Whether start-up is still running, has finished, or has stopped and why,
   * so the UI can tell "not ready yet" from "will not be ready".
   */
  getBackgroundStartupStatus = async (): Promise<
    | { state: 'starting' }
    | { state: 'ready' }
    | { state: 'failed'; reason: 'stored-settings-unreadable' | 'unknown' }
  > => {
    if (this.backgroundInited) return { state: 'ready' }
    if (this.backgroundStartupFailure) {
      return { state: 'failed', reason: this.backgroundStartupFailure }
    }
    return { state: 'starting' }
  }

  async init(adapters?: any): Promise<void> {
    console.log('[WalletController] Initialized')
  }

  protected override onInitialize(): Promise<void> {
    return Promise.resolve()
  }

  protected override onCleanup(): Promise<void> {
    return Promise.resolve()
  }

  private getQbitApiEndpoint(chainType = this.getChainType()): {
    endpoint: string
    apiSurface: QbitApiSurface
  } {
    const chain = CHAINS_MAP[chainType]
    const endpoint = chain?.endpoints[0]
    if (!endpoint) {
      throw new Error(`No qbit API endpoint configured for ${chainType}`)
    }
    const apiSurface = chain.qbitApiSurface ?? inferQbitApiSurface(endpoint)
    return { endpoint, apiSurface }
  }

  private getQbitApiClient(chainType = this.getChainType()): QbitWalletApiClient {
    const { endpoint, apiSurface } = this.getQbitApiEndpoint(chainType)
    const key = this.getQbitFeeQuoteCacheKey(chainType, apiSurface, endpoint)
    let client = this.qbitApiClients.get(key)
    if (!client) {
      client =
        apiSurface === 'mempool-qbit'
          ? new QbitWalletMempoolClient({ baseUrl: endpoint })
          : new QbitWalletEsploraClient({ baseUrl: endpoint })
      this.qbitApiClients.set(key, client)
    }
    return client
  }

  private getQbitFeeQuoteCacheKey(
    chainType: ChainType,
    apiSurface: QbitApiSurface,
    endpoint: string
  ): string {
    return `${chainType}:${apiSurface}:${endpoint}`
  }

  /**
   * Drop the outputs a send must not select: the ones a claim or an
   * external signing lock holds, and the ones a recent broadcast spent,
   * which the explorer (or the UI's cached copy of its list) can keep
   * listing after the node took the spend. The spenders of those recent
   * spends that are due a probe are looked up first, so an input whose
   * spender has confirmed or is gone is not held back any longer than that.
   */
  private async excludeGuardedQbitUtxos(
    chain: ChainType,
    address: string,
    utxos: readonly UnspentOutput[]
  ): Promise<UnspentOutput[]> {
    await this.settleQbitRecentSpends(chain, address)
    const reserved = await qbitSendGuardService.getReservedOutpointKeys(
      chain,
      address
    )
    return utxos.filter(utxo => !reserved.has(`${utxo.txid.toLowerCase()}:${utxo.vout}`))
  }

  /**
   * Probe the lifecycle of each recent spender due a check and report what
   * was found. A probe that fails keeps the inputs reserved; the guard's
   * expiry is the only other way out. The caller waits at most
   * `qbitRecentSpendProbeWaitMs` for the probes: one still running then
   * settles later, and until it does its inputs stay reserved, which is
   * the safe side.
   *
   * With `guardWaitMs` (a balance read) the caller waits at most that long
   * for the guard to hand out the spenders: a broadcast can hold the
   * guard's queue for as long as the explorer takes to answer it. Those
   * spenders are probed once the guard hands them out, and settle later.
   */
  private async settleQbitRecentSpends(
    chain: ChainType,
    address: string,
    guardWaitMs?: number
  ): Promise<void> {
    const taken = qbitSendGuardService.takeRecentSpendersToProbe(chain, address)
    const probeAll = (probes: Awaited<typeof taken>): Promise<unknown> =>
      Promise.all(
        probes.map(async probe => {
          let lifecycle: { state: 'confirmed' | 'pending' | 'gone' }
          try {
            lifecycle = await this.qbitTxLifecycleStatusOn(chain, probe.txid)
          } catch {
            return
          }
          await qbitSendGuardService.settleRecentSpendProbe(chain, probe, lifecycle.state)
        })
      ).catch(() => undefined)
    const probes =
      guardWaitMs === undefined ? await taken : await this.qbitGuardReadWithin(taken, guardWaitMs)
    if (probes === undefined) {
      void taken.then(probeAll, () => undefined)
      return
    }
    if (probes.length === 0) return
    const settled = probeAll(probes)
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      settled,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, this.qbitRecentSpendProbeWaitMs)
      }),
    ])
    clearTimeout(timer)
  }

  /**
   * `read`, a send guard read just queued, or `undefined` when the guard
   * has not answered it within `waitMs`. A read queued behind a broadcast
   * is not waited for, and its late answer is dropped.
   */
  private async qbitGuardReadWithin<T>(read: Promise<T>, waitMs: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        read,
        new Promise<undefined>(resolve => {
          timer = setTimeout(() => resolve(undefined), waitMs)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  /** How long a UTXO read waits for recent-spend probes; see `settleQbitRecentSpends`. */
  qbitRecentSpendProbeWaitMs = QBIT_RECENT_SPEND_PROBE_WAIT_MS

  /**
   * How long a balance read waits for the send guard, each time it queues a
   * read there, before it reports the split as unknown; see
   * `getAddressBalanceV2`.
   */
  qbitBalanceGuardWaitMs = 1_000

  private runWithNoQbitInputConflict<T>(
    chain: ChainType,
    outpoints: readonly QbitOutpoint[],
    operation: QbitNoOverlapOperation<T>,
    txid?: string
  ): Promise<T> {
    if (txid === undefined) {
      return qbitSendGuardService.runWithNoOverlap(chain, outpoints, operation)
    }
    return qbitSendGuardService.runWithNoOverlap(chain, outpoints, operation, txid)
  }

  private validatedQbitSendBroadcastClaim(
    psbt: QbitPsbt,
    claim: QbitSendBroadcastClaim,
    providerContext: QbitProviderApprovalContext | undefined,
    signerAddress: string | undefined
  ): QbitSendBroadcastClaim {
    const chain = this.getChainType()
    const outpoints = qbitPsbtOutpoints(psbt)
    const txid = qbitPsbtTxid(psbt)
    if (
      !isQbitChainType(chain) ||
      !providerContext ||
      claim.chain !== chain ||
      providerContext.chain !== chain ||
      !claim.address ||
      claim.address !== signerAddress ||
      !claim.origin ||
      claim.origin !== providerContext.origin ||
      claim.txid !== txid ||
      !sameQbitOutpoints(claim.outpoints, outpoints)
    ) {
      throw new Error('invalid Qbit send broadcast claim')
    }
    return {
      chain,
      address: claim.address,
      origin: claim.origin,
      txid,
      outpoints,
    }
  }

  /**
   * The network and expected txid a P2MR signing request is bound to. A
   * request the wallet built carries the identity fixed at creation: its
   * inputs were selected on that network and exist nowhere else, so the
   * request is refused, before any one-time signature is consumed, when the
   * txid no longer matches the PSBT or the wallet has since switched to
   * another network. A request without one (the recovery migration path binds
   * its network through its reviewed plan instead) is bound to the active
   * network, as before. The UI keeps the result next to the signed bytes so
   * a broadcast whose answer is lost can still be probed and retried on that
   * network without signing again.
   */
  private validatedQbitBroadcastIdentity(
    psbt: QbitPsbt,
    requested: QbitBroadcastIdentity | undefined
  ): QbitBroadcastIdentity {
    const chain = this.getChainType()
    const txid = qbitPsbtTxid(psbt)
    if (!requested) return { chain, txid }
    if (!isQbitChainType(requested.chain) || requested.txid !== txid) {
      throw new Error('invalid Qbit broadcast identity')
    }
    if (requested.chain !== chain) {
      throw new Error('Qbit network changed since the transaction was created')
    }
    return { chain: requested.chain, txid }
  }

  /**
   * The account a P2MR request the wallet built belongs to is the one whose
   * key its signing entries name: every builder stamps them with the P2MR
   * public key of the account it selected inputs for, and the address a
   * claim is filed under derives from that key. The selected account is one
   * background-wide value that another window can change at any time. Local
   * signing is bound to it by the keyring, which refuses an entry that does
   * not name the selected account's key before any signature is spent; an
   * externally signed send is bound to it here, since nothing else on that
   * path reads the key, and a claim filed under another account's address
   * would escape the reservation filter of the account the inputs belong
   * to. Selecting the building account again accepts the same request.
   */
  private assertQbitSigningKeysOfAccount(
    account: Account,
    keys: readonly QbitP2mrSigningKeyInput[]
  ): void {
    const pubkey = (account.p2mr?.pubkey ?? account.pubkey).toLowerCase()
    if (
      keys.some(key => typeof key.publicKey !== 'string' || key.publicKey.toLowerCase() !== pubkey)
    ) {
      throw new Error('Qbit account changed since the transaction was created')
    }
  }

  /**
   * The reservation behind a send the wallet built for its own confirm
   * screen. A provider send arrives with the claim minted at approval; a
   * wallet-owned send carried none, yet its signed bytes are retained for
   * retry in exactly the same way after an ambiguous broadcast, so its
   * inputs stayed visible to every other send flow until the network showed
   * them spent, and a second transaction could be signed over them while
   * the first was still retryable. The claim is minted here from the PSBT
   * and the validated identity and registered atomically with the overlap
   * check at signing; the broadcast consumes it, as does a lookup that
   * proves acceptance, and the recovery screen releases it only when
   * the user abandons a proven not_sent verdict. It carries an origin no
   * dapp session can present, so the provider surfaces that release claims
   * by session origin cannot touch it. A provider signing request hands its
   * bytes back to the dapp, which broadcasts claim-less through pushTx, and
   * a recovery migration broadcasts through its own plan, so neither gets
   * one.
   */
  private walletQbitSendBroadcastClaim(
    psbt: QbitPsbt,
    identity: QbitBroadcastIdentity,
    toSignData: ToSignData,
    address: string
  ): QbitSendBroadcastClaim | undefined {
    if (toSignData.providerContext || toSignData.qbitRecoveryMigration) return
    if (!isQbitChainType(identity.chain)) return
    return {
      chain: identity.chain as QbitSendBroadcastClaim['chain'],
      address,
      origin: QBIT_WALLET_SEND_CLAIM_ORIGIN,
      txid: identity.txid,
      outpoints: qbitPsbtOutpoints(psbt),
      // A fee bump spends its original's inputs on purpose; the guard lets
      // only the claim naming that original take them over, and refuses it
      // while a later payment spends the original. The page keeps the claim
      // with the bytes, so a retry after a restart is checked the same way.
      replaces: toSignData.feeBump ? toSignData.feeBump.originalTxid : null,
      ...(toSignData.feeBump
        ? { replacedOutputCount: toSignData.feeBump.originalOutputCount }
        : {}),
    }
  }

  /**
   * Reserve the inputs of a send the wallet built but does not sign itself.
   * An external (readonly) or cold-wallet account signs outside the wallet
   * and hands back bytes the UI cannot parse, so signPsbtV2 never runs for
   * it and the claim minted there for a locally signed send did not exist:
   * after an ambiguous broadcast the inputs stayed visible to every other
   * send flow while the exact signed bytes remained retryable. The signer
   * flow calls this with the returned bytes before they reach the confirm
   * screen. The request is validated as local signing validates it (a P2MR
   * send the wallet built for the selected account, whose creation identity
   * still holds on the active network), the bytes must be the transaction
   * that identity names, and the claim is registered atomically with the
   * overlap check; from there the send is retained, broadcast, proven, and
   * released exactly like a locally signed one. Bytes for another
   * transaction register nothing.
   *
   * The window between building the request and pasting or scanning the
   * signature stays unreserved: nothing in the wallet observes the signer
   * screen being abandoned or the popup closing, and a lock that outlived
   * its request would refuse every later send over those inputs until the
   * background restarts. During that window another window can select a
   * different account, which the keyring would catch for a local signer and
   * nothing here would: the returned bytes still pass the txid check, and
   * the claim would be filed under the address now selected, where the
   * building account's reservation filter never looks. The request's signing
   * keys therefore have to name the selected account. A provider request is
   * not accepted here: the background locks its inputs at approval and
   * promotes that lock itself.
   */
  reserveExternallySignedQbitSend = async (
    toSignData: ToSignData,
    signedTxData: string
  ): Promise<SignedData> => {
    // Before the first await: the port this reservation is handed back to.
    const uiPort = this.callingUiPort
    const account = preferenceService.getCurrentAccount()
    const signMethod = getAccountCapabilities(account).signMethod
    if (
      !account ||
      (signMethod !== AccountSignMethod.External && signMethod !== AccountSignMethod.ColdWallet)
    ) {
      throw new Error('invalid externally signed Qbit send')
    }
    if (
      !toSignData?.qbitP2mrSigningKeys?.length ||
      toSignData.providerContext ||
      toSignData.qbitRecoveryMigration ||
      toSignData.qbitSendBroadcastClaim ||
      toSignData.qbitExternalSigningLock ||
      typeof signedTxData !== 'string'
    ) {
      throw new Error('invalid externally signed Qbit send')
    }
    this.assertQbitSigningKeysOfAccount(account, toSignData.qbitP2mrSigningKeys)

    const psbt = qbitPsbtFromHex(toSignData.psbtHex)
    const identity = this.validatedQbitBroadcastIdentity(psbt, toSignData.qbitBroadcastIdentity)
    if (qbitSignedTransaction(signedTxData).txid.toLowerCase() !== identity.txid) {
      throw new Error('signed transaction does not match the approved transaction')
    }
    const claim = this.walletQbitSendBroadcastClaim(psbt, identity, toSignData, account.address)
    if (!claim) throw new Error('invalid externally signed Qbit send')
    return qbitSendGuardService.runWithBroadcastClaim(
      claim,
      async () => ({
        psbtHex: signedTxData,
        qbitBroadcastIdentity: identity,
        qbitSendBroadcastClaim: {
          ...claim,
          outpoints: claim.outpoints.map(outpoint => ({ ...outpoint })),
        },
      }),
      uiPort
    )
  }

  createQbitSendBroadcastClaim = (
    psbtHex: string,
    providerContext: QbitProviderApprovalContext
  ): QbitSendBroadcastClaim => {
    const psbt = qbitPsbtFromHex(psbtHex)
    const account = preferenceService.getCurrentAccount()
    const claim: QbitSendBroadcastClaim = {
      chain: this.getChainType() as QbitSendBroadcastClaim['chain'],
      address: account?.address || '',
      origin: providerContext.origin,
      txid: qbitPsbtTxid(psbt),
      outpoints: qbitPsbtOutpoints(psbt),
    }
    const minted = this.validatedQbitSendBroadcastClaim(
      psbt,
      claim,
      providerContext,
      account?.address
    )
    // The bytes this claim was minted from, background-side: the provider
    // request it opens records them, and only they skip the check when
    // signed (`qbitProviderSigningOf`).
    this.qbitMintedClaimBytes.set(minted, qbitPsbtKey(psbt))
    return minted
  }

  /**
   * By the claim object `createQbitSendBroadcastClaim` returned, the key of
   * the bytes it minted it from (`qbitPsbtKey`). Held weakly: a claim whose
   * request never opens leaves nothing behind.
   */
  private readonly qbitMintedClaimBytes = new WeakMap<QbitSendBroadcastClaim, string>()

  /**
   * By open provider send request, the claim its approval carries and the
   * key of the bytes the background built and checked for it: recorded when
   * the request opens (`openQbitProviderSendRequest`) from a claim the
   * background minted, removed when it settles or by a reset. A local
   * signing skips the check of its inputs as a provider send only for these
   * bytes under this claim (`qbitProviderSigningOf`).
   */
  private readonly qbitProviderSendBytes = new Map<
    QbitProviderSendRequest,
    { key: string; chain: string; address: string; origin: string; txid: string }
  >()

  acquireExternalQbitSigningLock = async (
    toSignDatas: readonly ToSignData[],
    purpose: QbitExternalSigningLockPurpose
  ): Promise<QbitExternalSigningLock | undefined> => {
    const account = preferenceService.getCurrentAccount()
    if (getAccountCapabilities(account).signMethod !== AccountSignMethod.External) return
    if (!account || toSignDatas.length === 0) {
      throw new Error('invalid external Qbit signing request')
    }

    const chain = this.getChainType()
    if (!isQbitChainType(chain)) throw new Error('invalid external Qbit signing request')
    const contexts = toSignDatas.map(toSignData => toSignData.providerContext)
    const origin = contexts[0]?.origin
    if (
      !origin ||
      contexts.some(context => context?.chain !== chain || context.origin !== origin)
    ) {
      throw new Error('invalid external Qbit signing request')
    }

    let entries: QbitExternalSigningLockIdentity['entries']
    if (purpose === 'send') {
      const toSignData = toSignDatas[0]
      if (toSignDatas.length !== 1 || !toSignData?.qbitSendBroadcastClaim) {
        throw new Error('invalid external Qbit send signing request')
      }
      const psbt = qbitPsbtFromHex(toSignData.psbtHex)
      const claim = this.validatedQbitSendBroadcastClaim(
        psbt,
        toSignData.qbitSendBroadcastClaim,
        toSignData.providerContext,
        account.address
      )
      entries = [{ txid: claim.txid, outpoints: claim.outpoints }]
    } else {
      if (
        toSignDatas.some(
          toSignData => toSignData.qbitSendBroadcastClaim || !toSignData.qbitP2mrSigningKeys?.length
        )
      ) {
        throw new Error('invalid external Qbit signing request')
      }
      entries = toSignDatas.map(toSignData => {
        const psbt = qbitPsbtFromHex(toSignData.psbtHex)
        return { txid: qbitPsbtTxid(psbt), outpoints: qbitPsbtOutpoints(psbt) }
      })
    }

    return qbitSendGuardService.acquireExternalSigningLock({
      purpose,
      chain,
      address: account.address,
      origin,
      entries,
    })
  }

  promoteExternalQbitSendBroadcastClaim = async ({
    psbtHex,
    claim,
    lock,
    providerContext,
  }: {
    psbtHex: string
    claim: QbitSendBroadcastClaim
    lock: QbitExternalSigningLock
    providerContext: QbitProviderApprovalContext | undefined
  }): Promise<void> => {
    const account = preferenceService.getCurrentAccount()
    if (!account || getAccountCapabilities(account).signMethod !== AccountSignMethod.External) {
      throw new Error('invalid external Qbit signing request')
    }
    const validatedClaim = this.validatedQbitSendBroadcastClaim(
      qbitPsbtFromHex(psbtHex),
      claim,
      providerContext,
      account.address
    )
    await qbitSendGuardService.promoteExternalSigningLockToBroadcastClaim(
      lock,
      validatedClaim
    )
  }

  releaseQbitSendBroadcastClaim = (claim: QbitSendBroadcastClaim): Promise<boolean> =>
    qbitSendGuardService.releaseBroadcastClaim(claim)

  /**
   * Open the provider sendQbit request whose approval carries `claim`,
   * before the approval is shown. Signing that approval registers the claim
   * under this request, and only while it is open; see
   * `settleQbitProviderSendRequest`. A claim the background minted
   * (`createQbitSendBroadcastClaim`) records the bytes it was minted from
   * under the request, for as long as the request is open; any other claim
   * opens the request and records nothing, so its signing is checked.
   */
  openQbitProviderSendRequest = async (
    claim: QbitSendBroadcastClaim
  ): Promise<QbitProviderSendRequest> => {
    const request = await qbitSendGuardService.openProviderSendRequest(claim)
    const key = this.qbitMintedClaimBytes.get(claim)
    if (key !== undefined) {
      this.qbitProviderSendBytes.set(request, {
        key,
        chain: claim.chain,
        address: claim.address,
        origin: claim.origin,
        txid: claim.txid,
      })
    }
    return request
  }

  /**
   * Close a provider sendQbit request, successful or not, and decide the
   * claim its approval registered, if it is still held. No page holds a
   * provider send's bytes to retry or abandon them, and the request can fail
   * after signing without any answer from its approval (the user rejected
   * it, or its window closed), so a claim left held would reserve the
   * inputs until the background restarts. `spent` when the request
   * succeeded or its broadcast's outcome is unknown: the claim goes, but its
   * inputs stay reserved as recently spent by its transaction until a
   * lifecycle probe finds it confirmed or gone. Otherwise the claim is
   * released. Only this request's claim is touched.
   */
  settleQbitProviderSendRequest = (
    request: QbitProviderSendRequest,
    spent: boolean
  ): Promise<void> => {
    // Its bytes skip no check from here on, whatever the guard decides.
    this.qbitProviderSendBytes.delete(request)
    return qbitSendGuardService.settleProviderSendRequest(request, spent)
  }

  /**
   * The UI port the call now executing arrived on, for that call's
   * synchronous prefix only: `runForUiPort` sets it around the call and
   * restores it as soon as the call returns its promise. A method that
   * mints or broadcasts a wallet-owned send claim reads it as its first
   * statement, before any await, so the claim can be tied to the page that
   * holds its signed bytes. Undefined for calls that do not come through a
   * UI port (tests, internal callers), which then own nothing.
   */
  private callingUiPort: QbitSendClaimOwner | undefined
  private onboardingPort: QbitSendClaimOwner | undefined
  private revokedOnboardingPorts = new Set<QbitSendClaimOwner>()

  private assertOnboardingPort = (port: QbitSendClaimOwner, method: string): void => {
    if (![
      'generatePreMnemonic', 'createTmpKeyringWithMnemonics', 'createKeyringWithMnemonics',
      'restoreQbitKeyringWithFloors', 'saveBiometricUnlockRecord',
    ].includes(method)) return
    if (this.revokedOnboardingPorts.has(port) ||
        (this.onboardingPort !== undefined && !keyringService.hasVault() && this.onboardingPort !== port)) {
      throw new WalletError(ErrorCodes.WALLET_PAGE_OUT_OF_DATE)
    }
  }

  /**
   * The request of the wallet page whose call is now executing, when it was
   * judged on arrival (runForUiPort): one that named the wallet the page
   * shows, and a resetWallet whether it named one or not. Its method and the
   * wallet's id it named (undefined for a resetWallet that named none), for
   * the call's synchronous prefix only, as `callingUiPort`. Undefined for any
   * other request that named none, and for calls that come through no page.
   * A job the call queues is judged by it again when the job starts
   * (judgedWhenItStarts).
   */
  private callingPageRequest: { method: string; walletId: string | undefined } | undefined

  /**
   * Run one wallet page's call on behalf of the port it arrived on: the
   * messaging layer's dispatch of every controller call from a popup, tab,
   * side panel or notification page, naming the controller `method` it
   * calls. See `callingUiPort`.
   *
   * A page's call that comes in while a reset, or the completion of one,
   * clears wallet data (walletResetUnderWay) waits for it, so that nothing it
   * clears is written again under it.
   * It was made against the wallets as they were, so it runs only if the
   * reset erased nothing: once the keys are gone it is refused without
   * running, and while whether they are gone is unknown it is refused with
   * WALLET_RESET_OUTCOME_UNKNOWN (a password change would write the vault
   * memory still holds back to storage). Nor does it run once its page closed
   * while it waited: nothing would receive what it returns, and what it would
   * leave for that page, a send claim say, was released as the page closed
   * and would then stay. Only the methods in UI_METHODS_RUN_DURING_RESET are
   * let through, and the reset waits for no call this holds. A signing
   * already under way for a page continues through signBatchEntryForUiPort.
   *
   * Before all of that, a request that names the wallet its page shows
   * (`shownWalletId`, the id getWalletId gave the page) is judged against the
   * wallet set up now (assertPageShowsWalletSetUp): a page that missed a reset
   * is refused, whatever it asks, rather than held. A request without it is
   * not judged this way, resetWallet's aside: a page that shows no wallet
   * sends its calls without an id, and its reset must not erase a wallet set
   * up in another window, so a resetWallet is judged whether it names a
   * wallet or not.
   */
  runForUiPort = <T>(
    uiPort: QbitSendClaimOwner,
    call: () => T,
    method: string,
    shownWalletId?: unknown
  ): T | Promise<Awaited<T>> => {
    this.assertOnboardingPort(uiPort, method)
    const judged =
      shownWalletId !== undefined || method === ('resetWallet' satisfies keyof WalletController)
    if (judged) this.assertPageShowsWalletSetUp(shownWalletId, method)
    const reset = this.walletResetUnderWay
    if (reset && !runsDuringWalletReset(method)) {
      return reset.then(keys => {
        if (keys === 'gone') throw new Error(WALLET_RESET_CALL_REFUSED)
        if (keys === 'unknown') throw new WalletError(ErrorCodes.WALLET_RESET_OUTCOME_UNKNOWN)
        if (this.closedUiPorts.has(uiPort)) throw new Error(CLOSED_PAGE_CALL_REFUSED)
        return this.runForUiPort(uiPort, call, method, shownWalletId)
      }) as Promise<Awaited<T>>
    }
    return this.withCallingUiPort(
      uiPort,
      call,
      judged
        ? { method, walletId: typeof shownWalletId === 'string' ? shownWalletId : undefined }
        : undefined
    )
  }

  /**
   * Refuse a wallet page's request that names a wallet other than the one
   * set up now, with WALLET_PAGE_OUT_OF_DATE: the request does not run,
   * whatever it asks. The wallet set up now is the one getWalletId would
   * answer without making an id: its saved id while a wallet is booted
   * (getSavedWalletId; an id still being saved for the first time has not
   * been handed to any page), none while nothing is booted. So a page whose
   * wallet a reset erased, which it missed, is told so when nothing or
   * another wallet is set up; during a reset of unknown outcome the wallet
   * is still loaded, with its id, and its pages are not out of date. A value
   * that is not a non-empty string is refused as malformed; left out
   * (undefined), it names no wallet, which only a resetWallet is judged by
   * (runForUiPort): such a request shows none, so while a wallet is booted
   * it is out of date, whether that wallet's id was saved yet or not.
   *
   * Not judged, and let go on as before this judgement existed, while the
   * background starts and has not loaded the keyring or the preferences yet:
   * which wallet is set up is not known then. Nothing of an erased wallet
   * can land meanwhile: the stores a page's data goes to (the preferences,
   * the contacts, the grants) load later still, so a write to them fails,
   * and the keyring takes no change without the password of the wallet it
   * holds. From their load on, every request that names a wallet is judged.
   * Nor is a resetWallet judged here while nothing is booted, whatever wallet
   * it names, if any: it erases no keys then, and only finishes a reset that
   * left the clearing pending, or does nothing, so the page of the wallet
   * that reset erased may still ask for it, as resetWallet's doc says. Its
   * queued job is judged again where it runs, as a boot queued ahead may
   * have set up a wallet by then (judgedWhenItStarts).
   */
  private assertPageShowsWalletSetUp = (shownWalletId: unknown, method: string): void => {
    if (
      shownWalletId !== undefined &&
      (typeof shownWalletId !== 'string' || shownWalletId.length === 0)
    ) {
      throw new Error('Invalid wallet request wallet id')
    }
    if (!keyringService.store || !preferenceService.isInitialized()) return
    const booted = keyringService.isBooted()
    if (!booted && method === ('resetWallet' satisfies keyof WalletController)) return
    const setUp = booted ? preferenceService.getSavedWalletId() : undefined
    if (shownWalletId === undefined || shownWalletId !== setUp) {
      throw new WalletError(ErrorCodes.WALLET_PAGE_OUT_OF_DATE)
    }
  }

  /**
   * Run `call` with `uiPort` as the calling port, and `pageRequest` as its
   * page's request, for its synchronous prefix; see `callingUiPort` and
   * `callingPageRequest`.
   */
  private withCallingUiPort = <T>(
    uiPort: QbitSendClaimOwner,
    call: () => T,
    pageRequest?: { method: string; walletId: string | undefined }
  ): T => {
    const previous = this.callingUiPort
    const previousRequest = this.callingPageRequest
    this.callingUiPort = uiPort
    this.callingPageRequest = pageRequest
    try {
      return call()
    } finally {
      this.callingUiPort = previous
      this.callingPageRequest = previousRequest
    }
  }

  /**
   * `job`, judged again when it starts if the page's call now executing
   * queued it after being judged on arrival (callingPageRequest): a job
   * waits behind others, a reset or a boot among them, and the wallet the
   * request was judged against on arrival may be gone by its turn, or one
   * may have been set up where there was none. So, as on arrival, the wallet
   * it names must still be the one set up, or the job is refused with
   * WALLET_PAGE_OUT_OF_DATE and changes nothing (assertPageShowsWalletSetUp,
   * resetWallet's rules included: a resetWallet that named no wallet is
   * refused once a wallet is booted). Every queue a page's call can wait on
   * in this controller goes through this when the job is queued
   * (enqueueChainStateChange, enqueueWalletLabelChange), so a queued method
   * added later is covered. A request that named no wallet, resetWallet
   * aside, and a job the background queues for itself, are not judged.
   */
  private judgedWhenItStarts = <T>(job: () => Promise<T>): (() => Promise<T>) => {
    const page = this.callingPageRequest
    const port = this.callingUiPort
    if (!page && !port) return job
    return () => {
      if (port && this.revokedOnboardingPorts.has(port)) {
        throw new WalletError(ErrorCodes.WALLET_PAGE_OUT_OF_DATE)
      }
      if (page) this.assertPageShowsWalletSetUp(page.walletId, page.method)
      return job()
    }
  }

  /**
   * A UI port disconnected: the popup, tab or side panel closed, or the
   * page navigated away. Any wallet-owned send claim that port was holding
   * lost its signed bytes with the page, so the guard releases the ones no
   * broadcast is still deciding. A claim the guard consumed (its broadcast
   * was accepted, whether or not the answer reached the page) is already
   * gone, and one whose last broadcast was inconclusive keeps its inputs
   * reserved as recently spent until a lifecycle probe settles it.
   */
  onUiPortDisconnected = (uiPort: QbitSendClaimOwner): Promise<void> => {
    this.abandonQbitUtxoSnapshotsOf(uiPort)
    const released = qbitSendGuardService.releaseClaimsOwnedBy(uiPort)
    try {
      this.stopLocalSigningsOf(uiPort)
    } catch (error) {
      log.error(
        "[WalletController] Stopping a closed page's signings failed",
        summarizeError(error)
      )
    }
    if (this.onboardingPort !== uiPort || keyringService.hasVault()) return released
    this.revokedOnboardingPorts.add(uiPort)
    // Disconnect must not wait on the chain queue: its current operation may
    // itself be waiting for this page to release a signing or approval.
    void this.enqueueChainStateChange(async () => {
      if (this.onboardingPort !== uiPort) return
      await this.walletAdditionsSettled()
      if (this.onboardingPort !== uiPort || keyringService.hasVault()) return
      this.revokedOnboardingPorts.add(uiPort)
      await keyringService.discardPendingBoot()
      this.onboardingPort = undefined
    })
    .catch(error => log.error('[WalletController] Discarding unfinished setup failed', summarizeError(error)))
    return released
  }

  /**
   * The calling page dropped the signed bytes behind a wallet-owned send
   * claim without a proven verdict (the recovery screen was left on an
   * unknown outcome) while its UI port stays open. The guard decides the
   * claim as it would on that port's disconnect, so it does not hold the
   * inputs until the page closes: an inconclusive one keeps them reserved
   * as recently spent until a lifecycle probe settles its transaction, and
   * one whose bytes never reached the network is released. Only the port
   * that owns the claim can abandon it.
   */
  abandonQbitSendBroadcastClaim = (claim: QbitSendBroadcastClaim): Promise<void> =>
    qbitSendGuardService.abandonBroadcastClaim(claim, this.callingUiPort)

  releaseExternalQbitSigningLock = (lock: QbitExternalSigningLock): Promise<boolean> =>
    qbitSendGuardService.releaseExternalSigningLock(lock)

  completeExternalQbitSigningLock = async (lock: QbitExternalSigningLock): Promise<void> => {
    const account = preferenceService.getCurrentAccount()
    if (
      !account ||
      getAccountCapabilities(account).signMethod !== AccountSignMethod.External ||
      account.address !== lock.address ||
      !(await qbitSendGuardService.releaseExternalSigningLock(lock))
    ) {
      throw new Error('external Qbit signing lock is not active')
    }
  }

  /* wallet */
  /**
   * Set the password of a new wallet, on the chain-state queue: after a reset
   * queued before it, never inside one. A reset that erased the keys but still
   * owes the clearing of the rest of the wallet data is finished first, so the
   * new wallet inherits none of it; when that fails again, boot is refused with
   * WALLET_RESET_INCOMPLETE and sets no password. It first waits for the
   * pages' wallet additions under way, so none resumes into the new vault.
   * While a reset's outcome is unknown it is refused with
   * WALLET_RESET_OUTCOME_UNKNOWN (walletResetOutcomeUnknown).
   */
  boot = (password: string): Promise<void> => {
    const port = this.callingUiPort
    return this.enqueueChainStateChange(async () => {
      if (port && this.closedUiPorts.has(port)) throw new Error(CLOSED_PAGE_CALL_REFUSED)
      // Finish any incomplete reset before starting a temporary setup session.
      this.assertWalletResetOutcomeKnown()
      // A page's wallet addition still under way, as a stale page can submit
      // while nothing is booted, would resume inside the keyring once the new
      // password is set and save its wallet in the new vault: it ends first,
      // refused for want of a password. Additions never wait for this queue
      // (trackWalletAddition), and on a first run none is under way.
      await this.walletAdditionsSettled()
      // Announced to nobody: the page asking is the first-run screen.
      await this.performFinishPendingWalletReset({ announce: false })
      await this.walletAdditionsSettled()
      if (keyringService.hasVault()) throw new Error(t('wallet_already_initialized'))
      if (this.onboardingPort && this.onboardingPort !== port) {
        this.revokedOnboardingPorts.add(this.onboardingPort)
      }
      this.onboardingPort = port
      if (port) this.revokedOnboardingPorts.delete(port)
      // If encryption fails, the new page must not inherit the previous
      // page's pending password or Touch ID record.
      await keyringService.discardPendingBoot()
      await keyringService.boot(password)
      if (port && this.closedUiPorts.has(port)) {
        await keyringService.discardPendingBoot()
        throw new Error(CLOSED_PAGE_CALL_REFUSED)
      }
    })
  }
  isBooted = async () => keyringService.isBooted()

  /**
   * What became of the first-run setup that the calling page began with boot:
   * - 'active': its password still stands, for this page to finish with;
   * - 'saved': a wallet is in the vault, this page's or another's;
   * - 'gone': no wallet is saved, and this page has nothing to finish. The
   *   port it began on dropped (onUiPortDisconnected), another page chose a
   *   password since, the wallet locked, or the background started again.
   * It answers once the discard a dropped port queued and the additions under
   * way have ended: a wallet the page had sent before its port dropped may
   * still be being saved, and only then is it known whether it was.
   */
  getOnboardingState = async (): Promise<'active' | 'saved' | 'gone'> => {
    const port = this.callingUiPort
    await this.chainStateChangeTail
    await this.walletAdditionsSettled()
    if (keyringService.hasVault()) return 'saved'
    return port !== undefined && port === this.onboardingPort && this.isUnlocked()
      ? 'active'
      : 'gone'
  }

  /**
   * The identity of the wallet set up in this browser, by which a page that
   * missed a reset can tell, when it connects again, that the background now
   * holds another wallet. Null while nothing is booted: no wallet, or a
   * reset whose keys are gone, pending or not. Otherwise an opaque random
   * value kept with the preferences (createWalletId), made the first time it
   * is asked for and saved before it is returned, and derived from nothing:
   * no key, address or password. It stays the same through lock and unlock,
   * a password change, wallets and accounts added, removed or switched,
   * network changes and restarts, and changes exactly when the wallets are
   * erased: the reset's preference reset drops it, and the next wallet gets
   * another. During a reset of unknown outcome the wallet is still loaded,
   * and so is its id. Readable while locked; calls at once on a wallet with
   * no id yet make one and all answer it. No id is answered before it is on
   * disk: a call made while one is being saved waits for that save, and
   * fails with it if it fails (readWalletId), so an id whose save failed is
   * never handed out and later replaced. A call that a reset overtook, which
   * began erasing the wallets after it was asked, makes and saves none, and
   * answers null (walletResetSince).
   */
  getWalletId = async (): Promise<string | null> => {
    if (!keyringService.isBooted()) return null
    const generation = this.walletResetGeneration
    const saved = await preferenceService.readWalletId()
    if (saved !== undefined) return saved
    const id = await preferenceService.createWalletId(
      () => !this.walletResetSince(generation) && keyringService.isBooted()
    )
    return id ?? null
  }

  /** The pending approval's data and the id a window passes back to settle it. */
  getApproval = async () => {
    return approvalService.getApproval()
  }
  /** Settle the approval only while `id` is still the pending one's id (#311). */
  resolveApproval = approvalService.resolveApproval
  rejectApproval = approvalService.rejectApproval

  /**
   * Settles rpcFlow's unlock request ({ lock: true }) once the keyring is
   * unlocked, and nothing else. The check and the resolve run without an
   * await in between, so an unlock can never approve a Connect or SwitchChain
   * request that replaced the unlock request (#267). Returns whether it
   * resolved.
   */
  resolveUnlockApproval = async (): Promise<boolean> => {
    if (!keyringService.memStore.getState().isUnlocked) return false
    const approval = approvalService.getApproval()
    if (!approval || !('lock' in approval.data) || approval.data.lock !== true) return false
    return approvalService.resolveApproval(approval.id)
  }

  hasVault = () => keyringService.hasVault()
  verifyPassword = (password: string) => keyringService.verifyPassword(password)
  /**
   * A password change saves the vault again from what is stored, without the
   * live keyrings, so the lock a reset makes does not stop it. Only wallet
   * pages ask for one, and runForUiPort holds a page's call while a reset
   * runs; one already under way when a reset begins holds the keyring's
   * unlock mutex, which the reset's lock waits for. While a reset's outcome
   * is unknown it is refused with WALLET_RESET_OUTCOME_UNKNOWN
   * (walletResetOutcomeUnknown).
   */
  changePassword = async (password: string, newPassword: string): Promise<void> => {
    this.assertWalletResetOutcomeKnown()
    return keyringService.changePassword(password, newPassword)
  }

  /**
   * Set while a run clears wallet data, resetWallet's or the completion of a
   * reset (performFinishPendingWalletReset, wherever it was started), and
   * settled when it ends with where it left the wallets' keys: gone (a reset
   * erased them, or a completion found them gone), unknown, or kept. A wallet
   * page's call waits for it (runForUiPort). Calls under way when a reset
   * begins are not held: a password change holds the keyring's unlock mutex,
   * which the reset's lock waits for; an enrollment checks the password again
   * after its write and clears its record once it no longer verifies
   * (BiometricUnlockService.saveRecord); reads of addresses by type and
   * additions of a wallet are waited for (addressReadsUnderWay,
   * walletAdditionsUnderWay); and what a read writes once a reset has
   * erased the wallets is dropped (walletResetSince).
   */
  private walletResetUnderWay: Promise<WalletResetKeys> | undefined

  /**
   * Moves each time a reset begins to erase the keys, and each time a reset
   * whose keys were gone already finishes clearing the wallet data: what was
   * read or approved before it is out of date. A website request checks it
   * before it acts on an approval (rpcFlow's assertRequestContext). It moves
   * before the erase is known to have happened, so a request approved across
   * an erase whose outcome is unknown is refused too.
   */
  walletResetGeneration = 0

  /**
   * Set once a reset ends as of unknown outcome (WALLET_RESET_OUTCOME_UNKNOWN):
   * storage may hold no keys while memory still holds the wallet. Kept in
   * memory only, until the background starts again or, before that, the keys
   * are known to be gone (performFinishPendingWalletReset ran). Until then
   * nothing may write the keyring's stored state from what memory holds, so
   * that start decides from storage alone (finishPendingWalletReset): keys
   * gone, it finishes the reset and tells everyone; keys there, the wallet is
   * intact, and the mark is forgotten. Its erase apart, the keyring writes its
   * stored state only under a password, which the reset's lock took away and
   * only an unlock or a boot sets again, or in a password change, which works
   * while locked: those three are refused meanwhile, and another reset too,
   * since its refusal for the lock would point to an unlock that is refused
   * (assertWalletResetOutcomeKnown).
   */
  private walletResetOutcomeUnknown = false

  /**
   * Whether a wallet reset halted the send plans (haltQbitSendPlansForReset):
   * from the moment a reset goes ahead to erase, or a completion of one
   * begins, until every step of the clearing succeeded, the erasing of the
   * stored plans included. Once the keys begin to be erased only such a
   * clearing lets them go on: after a partial one they stay halted, nothing
   * of a plan running, until the completion the pending mark guarantees
   * clears the rest.
   */
  private qbitSendPlansHaltedForReset = false

  /** The reads of addresses by type under way; see getAllAddresses. */
  private addressReadsUnderWay = new Set<Promise<unknown>>()

  /** The additions of a wallet under way; see trackWalletAddition. */
  private walletAdditionsUnderWay = new Set<Promise<unknown>>()

  initAlianNames = async () => {
    preferenceService.changeInitAlianNameStatus()
  }

  isReady = () => {
    return true
  }

  private enqueueChainStateChange = <T>(operation: () => Promise<T>): Promise<T> => {
    const queuedOperation = this.chainStateChangeTail.then(this.judgedWhenItStarts(operation))
    this.chainStateChangeTail = queuedOperation.then(
      () => undefined,
      () => undefined
    )
    return queuedOperation
  }

  /**
   * Unlock with the password, after any chain state change already queued. A
   * lock that comes in from the call on wins, even while the unlock waits its
   * turn (behind a restore floor scan, say), when the keyring service's own
   * pending-lock check no longer sees it: the unlock then ends locked and
   * rejects with WALLET_LOCKED_DURING_UNLOCK. After a reset whose outcome is
   * unknown it is refused with WALLET_RESET_OUTCOME_UNKNOWN, a biometric
   * unlock too, which ends here once its page has unwrapped the password
   * (walletResetOutcomeUnknown).
   */
  unlock = (password: string): Promise<void> => {
    const locksAtCall = this.lockRequests
    return this.enqueueChainStateChange(() => this.performUnlock(password, locksAtCall))
  }

  private performUnlock = async (password: string, locksAtCall: number): Promise<void> => {
    // An unlock loads the vault memory holds, which the next save writes
    // back to storage, and may upgrade its encryption there at once.
    this.assertWalletResetOutcomeKnown()
    const assertNotLockedSinceCall = () => {
      if (this.lockRequests !== locksAtCall) {
        throw new WalletError(ErrorCodes.WALLET_LOCKED_DURING_UNLOCK)
      }
    }
    assertNotLockedSinceCall()
    const alianNameInited = preferenceService.getInitAlianNameStatus()
    const alianNames = contactBookService.listAlias()
    // The account stored as current before any wallet is loaded: the one the
    // wallet locked with, which connected sites were last told.
    const accountAtLock = preferenceService.getCurrentAccount()
    let deferredAccountChange: Account | undefined
    try {
      await keyringService.submitPassword(password, {
        beforeUnlock: async () => {
          // Thrown here, the keyring service drops what it loaded and stays locked.
          assertNotLockedSinceCall()
          const hdPathChanged = await keyringService.syncQbitHdPath(
            getQbitHdPathForChainType(this.getChainType())
          )

          const keyring = await this.getCurrentKeyring()
          const currentAccount = preferenceService.getCurrentAccount()
          const preferredAccountIndex = currentAccount?.index ?? 0
          const selectedAccountIndex = keyring?.accounts[preferredAccountIndex]
            ? preferredAccountIndex
            : 0
          const selectedAccount = keyring?.accounts[selectedAccountIndex]
          const qbitAccountChanged =
            keyring?.type === KeyringType.QbitHdKeyring &&
            selectedAccount !== undefined &&
            (selectedAccount.pubkey !== currentAccount?.pubkey ||
              selectedAccount.address !== currentAccount?.address)
          // getCurrentKeyring, here or in a site's read while the wallets
          // loaded, stores the first usable wallet's first account in place
          // of a wallet it cannot read, such as one whose removal a lock
          // interrupted, its slot now empty; and it announces nothing.
          const accountReplaced =
            currentAccount?.pubkey !== accountAtLock?.pubkey ||
            currentAccount?.address !== accountAtLock?.address

          if (
            keyring &&
            selectedAccount &&
            (hdPathChanged || qbitAccountChanged || accountReplaced)
          ) {
            await this.selectKeyring(keyring, selectedAccountIndex, {
              broadcastAccountChange: false,
            })
            deferredAccountChange = selectedAccount
          }
        },
      })
      // A lock during the unlock's last step leaves the keyring locked, as the
      // keyring service publishes no unlock while a lock is pending; so does a
      // lock the keyring service makes on its own.
      assertNotLockedSinceCall()
      if (!this.isUnlocked()) {
        throw new WalletError(ErrorCodes.WALLET_LOCKED_DURING_UNLOCK)
      }
    } catch (error) {
      // An account the unlock switched to is saved already, but its sites
      // learn of it only from an unlocked wallet: the next unlock tells them.
      if (deferredAccountChange) this.accountChangeUnannounced = true
      throw error
    }
    sessionService.broadcastEvent(SESSION_EVENTS.unlock)
    const accountChange =
      deferredAccountChange ??
      (this.accountChangeUnannounced ? (preferenceService.getCurrentAccount() ?? undefined) : undefined)
    this.accountChangeUnannounced = false
    if (accountChange) {
      this.publishAccountChange(accountChange)
    }
    if (!alianNameInited && alianNames.length === 0) {
      this.initAlianNames()
    }

    this._resetTimeout()
    this.kickPendingQbitRestoreFloorScan()
    // A send plan a lock paused in this session goes on.
    this.qbitSendPlans.onUnlock()
    // A wallet removal of unknown outcome is settled now that the vault can
    // be written (settleQbitSendPlanRemovalsOfUnknownOutcome).
    void this.settleQbitSendPlanRemovalsOfUnknownOutcome()
  }

  /**
   * Crash recovery: if a restore was interrupted before its floor scan
   * finished, the affected keyring is still sign-locked. Retry the scan in the
   * background after unlock; the gate lifts only when a scan completes.
   */
  private kickPendingQbitRestoreFloorScan = (): void => {
    void this.enqueueChainStateChange(async () => {
      try {
        if (!(await this.getQbitRestoreFloorsPending())) return
        const summary = await this.performQbitRestoreFloorScan()
        if (summary.possibleConcurrentInstance) {
          // The hazard is latched on the keyring (pqcConcurrentInstanceHint)
          // by the scan itself; surface it in logs too since no report UI is
          // open on this path. F3 renders the persisted hint.
          log.warn(
            'deferred qbit restore floor scan detected activity beyond known indexes',
            summary.gapIndexesWithActivity
          )
        }
      } catch (error) {
        log.warn('deferred qbit restore floor scan failed; signing stays locked', error)
      }
    })
  }

  isUnlocked = () => {
    return keyringService.memStore.getState().isUnlocked
  }

  /** Locks requested through lockWallet; see `unlock`. */
  private lockRequests = 0
  /**
   * lockWallet calls waiting for the keyring service: each told the send
   * plans of its lock itself, before it waited (see `listenForKeyringLocks`).
   */
  private qbitSendPlanLocksTold = 0
  /** Whether this controller listens to the keyring service's `lock` event. */
  private keyringLocksHeard = false
  /** An unlock that a lock ended switched the account without announcing it. */
  private accountChangeUnannounced = false

  lockWallet = async () => {
    await this.lockKeyring()
    this.announceLock()
  }

  /**
   * lockWallet without telling anyone: a reset locks the wallet it is about to
   * erase, and announces the lock only if it erases nothing. Like lockWallet,
   * it marks the wallet locked before its first await.
   */
  private lockKeyring = async (): Promise<void> => {
    this.lockRequests += 1
    // The lock ends the session the auto-lock was counting down, so its timer
    // cannot lock a later unlock (the automatic biometric prompt, say) or
    // report an auto-lock for a wallet already locked.
    clearTimeout(this.timer)
    this.timer = null
    this.autoLockDueAt = undefined
    this.clearAutoLockHold()
    // A locked wallet keeps no account's outputs in memory, nor what it read
    // of their funding transactions, not even while the lock waits or if it
    // fails. setLocked marks the wallet locked at once, before it waits, so
    // nothing is kept after these clears: not from a read asked for before
    // them, however late it starts, even after a new unlock, nor while
    // locked (`qbitAccountUtxosOn`, `qbitFundingTxReads`).
    this.qbitLatestUtxoReads.clear()
    this.qbitFundingTxReads.clear()
    this.qbitBalanceReuse.clear()
    this.qbitKeptBalances.clear()
    this.forgetQbitAccountTotals()
    // A send plan stops signing before its next signature, and its drafts
    // go: told before the keyring's lock, which may wait for its mutex, and
    // not again by that lock's event (see `listenForKeyringLocks`).
    this.qbitSendPlans.onLock()
    this.qbitSendPlanLocksTold += 1
    try {
      await keyringService.setLocked()
    } finally {
      this.qbitSendPlanLocksTold -= 1
    }
  }

  /**
   * Tell the pages and the wallet's own UI that the wallet locked. Locking
   * keeps every grant, so it must not look like a revocation: no
   * accountsChanged [] here. Pages never see the keyring service's internal
   * lock event.
   */
  private announceLock = () => {
    sessionService.broadcastEvent(SESSION_EVENTS.lock)
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.LOCKED,
      params: {},
    })
  }

  setPopupOpen = (isOpen: boolean) => {
    preferenceService.setPopupOpen(isOpen)
  }

  getAddressBalance = (address: string): Promise<QbitBalance> =>
    this.getAddressBalanceSince(address, this.walletResetGeneration)

  /**
   * getAddressBalance for `address` as chosen from what was read at
   * `generation`, walletResetGeneration then: the balance is kept only while
   * no reset has erased the wallets since (walletResetSince). A caller that
   * picks the address after an await, as a site's getBalance picks the
   * current account, passes the generation it read before that. Not for the
   * UI port.
   */
  getAddressBalanceSince = async (address: string, generation: number): Promise<QbitBalance> => {
    const data = qbitBalanceToWalletBalance(
      await this.getQbitApiClient().getAddressBalance(address)
    )
    if (!this.walletResetSince(generation)) preferenceService.updateAddressBalance(address, data)
    return data
  }

  getAddressBalanceV2 = async (address: string, options?: QbitAddressBalanceOptions) => {
    // Before the first await: the page that asked, which alone is told how
    // the read goes (`options.progressId`).
    const uiPort = this.callingUiPort
    const chainType = this.getChainType()
    // Its total feeds the account switcher's (`qbitAccountTotals`), ranked
    // and dated by when this read began.
    const totalsSince = this.qbitAccountTotals.begin()
    const currentAccount = preferenceService.getCurrentAccount()
    const p2mrScriptPubKey =
      currentAccount?.address === address ? currentAccount.p2mr?.scriptPubKey : undefined
    // Available is what a send may select, so the outputs the send screen
    // holds back (a claim, an external signing lock or a recent broadcast
    // reserves them; see `excludeGuardedQbitUtxos`) are unavailable here
    // too. The spenders due a probe are looked up while the outputs are
    // listed, and the reservations are read once both are done. The probes
    // never reject.
    //
    // A broadcast holds the guard's queue until the explorer answers it,
    // which can take a minute, so each wait for the guard lasts at most
    // `qbitBalanceGuardWaitMs`. Past that, without the reservations, the
    // split is unknown.
    //
    // Past the explorer's limit the outputs come from the latest output read
    // for this address on this network (see `getQbitUtxoSnapshot`), and only
    // while the statistics still read as they did for it.
    //
    // The read has one deadline (`QBIT_BALANCE_READ_DEADLINE_MS`), and its
    // reads of funding transactions go through `qbitFundingTxReads`, so an
    // address with thousands of outputs is read across polls, each one
    // starting where the last stopped, and a confirmed output once read is
    // not read again; one a coinbase maturity deep is not read at all. Its
    // answer is only totals, so after one wrong `is_coinbase` answer it can
    // count a reward younger than 1,000 blocks as Available until a read of
    // outputs or a clear replaces the kept fact; no send can select it.
    //
    // A large account's complete answer is kept for reuse
    // (`qbitBalanceReuse`): this read takes its place among those clears now,
    // before any await, so that one made since leaves it keeping and reusing
    // nothing.
    const reuse = this.qbitBalanceReuse.begin()
    // Its complete answer is kept for a page opened later to show at once
    // (`qbitKeptBalances`), unless a clear comes first.
    const kept = this.qbitKeptBalances.begin()
    const progress = this.qbitBalanceProgress(uiPort, options, address, chainType, kept)
    let reservedUnknown = false
    const probed = this.settleQbitRecentSpends(chainType, address, this.qbitBalanceGuardWaitMs)
    const client = this.getQbitApiClient(chainType)
    // Looked up as the statistics are compared, so a read that completes
    // while this balance read runs counts already. None counts while the
    // wallet reads locked: a lock the keyring service makes on its own, or a
    // reset, forgets the kept reads only once it is done.
    const readOutputs = (stats: string) => {
      if (!this.isUnlocked()) return undefined
      const latest = this.qbitLatestUtxoReads.latest(client, address)
      if (latest?.stats !== stats) return undefined
      return {
        outputs: latest.utxos,
        ...(latest.matureAt !== undefined ? { matureAt: latest.matureAt } : {}),
        ...(latest.matureFrom !== undefined ? { matureFrom: latest.matureFrom } : {}),
      }
    }
    let data: Awaited<ReturnType<typeof getQbitSpendableBalanceV2>>
    try {
      data = await getQbitSpendableBalanceV2(
        client,
        address,
        p2mrScriptPubKey,
        async () => {
          await probed
          const reserved = await this.qbitGuardReadWithin(
            qbitSendGuardService.getReservedOutpointKeys(chainType, address),
            this.qbitBalanceGuardWaitMs
          )
          // The poll's last read decides: a reuse given up after reading them
          // reads them again after the listing.
          reservedUnknown = reserved === undefined
          return reserved ?? new Set<string>()
        },
        readOutputs,
        {
          fundingTxReads: this.qbitFundingTxReads,
          reuse,
          ...(progress ? { observer: progress.observer } : {}),
        }
      )
    } finally {
      progress?.close()
    }
    this.qbitAccountTotals.measured(client, address, data.totalBalance, totalsSince)
    if (reservedUnknown) {
      // Shown as `--`, as past the explorer's UTXO limit: the total is
      // measured, and nothing counts as available until a read has the
      // reservations again. An address past the limit keeps
      // `utxoLimitExceeded`, as its total comes from the statistics, and one
      // whose outputs were not read in full keeps `utxoReadIncomplete`, and
      // `utxoReadFailed` when that read failed.
      return {
        availableBalance: null,
        unavailableBalance: Math.max(0, data.totalBalance),
        totalBalance: data.totalBalance,
        immatureBalance: null,
        pendingBalance: null,
        ...(data.utxoLimitExceeded ? { utxoLimitExceeded: true } : {}),
        ...(data.utxoReadIncomplete ? { utxoReadIncomplete: true } : {}),
        ...(data.utxoReadFailed ? { utxoReadFailed: true } : {}),
        chainType,
      }
    }
    const answer = { ...data, chainType }
    this.qbitKeptBalances.keep(kept, chainType, address, answer)
    return answer
  }

  /**
   * The last complete balance answer kept for `address` on the active network
   * (`qbitKeptBalances`), with when its read began, for a newly opened page
   * to show, dimmed, while its own first read runs; `null` when none is kept,
   * and always while the wallet reads locked. Reads nothing from the
   * explorer.
   */
  getKeptAddressBalance = async (address: string): Promise<QbitKeptAddressBalance | null> => {
    if (typeof address !== 'string' || address === '') return null
    if (!this.isUnlocked()) return null
    return this.qbitKeptBalances.peek(this.getChainType(), address) ?? null
  }

  /**
   * What tells the page that asked for a balance read how it goes
   * (`QBIT_BALANCE_READ_PROGRESS`): only that page, through the UI port the
   * call arrived on, and only while the wallet reads unlocked, nothing was
   * cleared since the read began (`kept`), the network is still `chainType`
   * and `address` is still the selected account's. None without a calling
   * port or a usable `progressId`.
   */
  private qbitBalanceProgress = (
    uiPort: QbitSendClaimOwner | undefined,
    options: QbitAddressBalanceOptions | undefined,
    address: string,
    chainType: ChainType,
    kept: QbitKeptBalancePlace
  ): QbitBalanceProgressPublisher | undefined => {
    const progressId: unknown = options?.progressId
    if (
      uiPort === undefined ||
      typeof progressId !== 'string' ||
      !QBIT_BALANCE_PROGRESS_ID.test(progressId)
    ) {
      return undefined
    }
    return new QbitBalanceProgressPublisher({
      progressId,
      address,
      chainType,
      mayPublish: (): boolean =>
        this.qbitKeptBalances.current(kept) &&
        this.getChainType() === chainType &&
        preferenceService.getCurrentAccount()?.address === address,
      send: (params: QbitBalanceReadProgress): void => {
        bgEventBus.emit(BUS_EVENTS.toUIPort, {
          port: uiPort,
          method: QBIT_BALANCE_READ_PROGRESS,
          params,
        })
      },
    })
  }

  /**
   * What is kept of each address's total, for the account switcher: one
   * answer per entry, in order, duplicates included, `fresh` as of now.
   * Reads nothing from the explorer and starts nothing. An address that is
   * no account of a listed wallet, or any address while the wallet reads
   * locked, answers with no total, and so does every address when the
   * answer cannot be made. Rejects only for anything but an array of at most
   * `QBIT_ACCOUNT_TOTALS_MAX_ADDRESSES` non-empty strings.
   */
  getQbitAccountTotals = async (addresses: string[]): Promise<QbitAccountTotal[]> => {
    assertQbitAccountTotalAddresses(addresses)
    const chainType = this.getChainType()
    if (addresses.length === 0) return []
    try {
      const own = await this.qbitOwnAccountAddresses(chainType)
      const client = own ? this.getQbitApiClient(chainType) : undefined
      return addresses.map(address =>
        client && own?.has(address)
          ? this.qbitAccountTotals.peek(client, address, chainType)
          : qbitNoAccountTotal(address, chainType)
      )
    } catch (error) {
      log.warn('[WalletController] Qbit account totals not answered', summarizeError(error))
      return addresses.map(address => qbitNoAccountTotal(address, chainType))
    }
  }

  /**
   * The address's total, for the account switcher: the kept one while it is
   * fresh, otherwise one read of its statistics on the network active when
   * the call began (see `qbitAccountTotals`). An address that is no account
   * of a listed wallet, or any address while the wallet reads locked,
   * answers with no total and is not read. Rejects only for an address that
   * is not a non-empty string; a failed read resolves with `error: true`.
   *
   * A call that a clear overtakes answers with no total, except after a
   * wallet's removal or the regtest access turned off while on another
   * network (`forgetQbitAccountTotals('may-read-again')`): the wallets that
   * stay are the same wallets, on the same network, and a switcher left
   * open would show `--` for every one of them, so the call reads once
   * more, under a new place, if the wallet still reads unlocked, the
   * network is still the one it began on and the address is still an own
   * account's.
   */
  readQbitAccountTotal = async (address: string): Promise<QbitAccountTotal> => {
    assertQbitAccountTotalAddress(address)
    const chainType = this.getChainType()
    let since = this.qbitAccountTotals.begin()
    try {
      for (let attempt = 0; ; attempt += 1) {
        const own = await this.qbitOwnAccountAddresses(chainType)
        if (!own?.has(address)) return qbitNoAccountTotal(address, chainType)
        const total = await this.qbitAccountTotals.read(
          this.getQbitApiClient(chainType),
          address,
          chainType,
          since
        )
        if (attempt > 0 || !this.qbitAccountTotals.mayReadAgain(since)) return total
        since = this.qbitAccountTotals.begin()
      }
    } catch (error) {
      log.warn('[WalletController] Qbit account total not read', summarizeError(error))
      return { ...qbitNoAccountTotal(address, chainType), error: true }
    }
  }

  /**
   * The addresses of every account of the wallets listed now (`getKeyrings`),
   * as shown on `chainType`, that are addresses of that Qbit network, as a
   * send checks its recipient: a developer-mode read-only wallet, a watched
   * address or a cold wallet shows Bitcoin-style addresses (`bc1…`, `tb1…`),
   * which the Qbit explorer is never asked about. `undefined` while the
   * wallet reads locked, or once the network is no longer `chainType`.
   */
  private qbitOwnAccountAddresses = async (
    chainType: ChainType
  ): Promise<ReadonlySet<string> | undefined> => {
    if (!this.isUnlocked()) return undefined
    const forgotten = this.qbitOwnAddressesForgotten
    const displayed = await this.readShownKeyrings()
    if (!this.isUnlocked() || this.getChainType() !== chainType) return undefined
    const derived = this.qbitOwnAddressesDerived
    if (derived?.displayed === displayed && derived.chainType === chainType) {
      return derived.addresses
    }
    const networkType = CHAINS_MAP[chainType]?.networkType
    const addresses = new Set<string>()
    if (networkType !== undefined) {
      for (const keyring of this.walletKeyringsOf(displayed)) {
        for (const { address } of keyring.accounts) {
          if (
            isValidAddress(address, networkType) &&
            getAddressType(address, networkType) === AddressType.P2MR
          ) {
            addresses.add(address)
          }
        }
      }
    }
    // Not kept from a list read before the totals were forgotten.
    if (forgotten === this.qbitOwnAddressesForgotten) {
      this.qbitOwnAddressesDerived = { displayed, chainType, addresses }
    }
    return addresses
  }

  /**
   * What `qbitOwnAccountAddresses` last derived, and from which list and
   * network: the keyring service hands back the same list object until the
   * keyrings change (a wallet or an account added or removed, an address
   * type or HD path changed, a lock or an unlock) or its display network
   * does, and a wallet's addresses depend on nothing else, so an unchanged
   * list on an unchanged network has the same addresses and costs no
   * derivation. Holds no key material, and is forgotten with the totals
   * (`forgetQbitAccountTotals`), so nothing of a wallet locked away, reset
   * or removed stays here.
   */
  private qbitOwnAddressesDerived:
    | { displayed: DisplayedKeyring[]; chainType: ChainType; addresses: ReadonlySet<string> }
    | undefined = undefined

  /** Counts `forgetQbitAccountTotals`: a derivation begun before one keeps nothing. */
  private qbitOwnAddressesForgotten = 0

  /** The keyring service's list read under way for `readShownKeyrings`. */
  private qbitShownRead: Promise<DisplayedKeyring[]> | undefined = undefined

  /** The read that follows it, shared by every call that came while it was under way. */
  private qbitShownNextRead: Promise<DisplayedKeyring[]> | undefined = undefined

  /**
   * The wallets as the keyring service lists them, from a read begun no
   * earlier than this call: the service shares no build of the list under
   * way, so a burst of calls on a list it must build again would each build
   * every wallet. The first starts a read; every call that comes while it
   * is under way, begun before them and so perhaps from before a change,
   * waits for it and then shares one read that starts once it settled.
   * After a build the service keeps its list, so that read costs nothing
   * unless the keyrings changed meanwhile, and then it is one build for all.
   */
  private readShownKeyrings = (): Promise<DisplayedKeyring[]> => {
    if (this.qbitShownNextRead) return this.qbitShownNextRead
    const underWay = this.qbitShownRead
    if (!underWay) return this.startShownRead()
    const settled = (): void => undefined
    const next = underWay.then(settled, settled).then(() => {
      if (this.qbitShownNextRead === next) this.qbitShownNextRead = undefined
      return this.startShownRead()
    })
    this.qbitShownNextRead = next
    return next
  }

  private startShownRead = (): Promise<DisplayedKeyring[]> => {
    const read = keyringService.getAllDisplayedKeyrings()
    this.qbitShownRead = read
    const settled = (): void => {
      if (this.qbitShownRead === read) this.qbitShownRead = undefined
    }
    read.then(settled, settled)
    return read
  }

  /**
   * Forget the account totals (`qbitAccountTotals.clear`) and what the
   * own-address check keeps of the wallets: wherever `qbitFundingTxReads` is
   * cleared. `'may-read-again'` only where the wallets that stay are the
   * same wallets, on the same network (a wallet's removal, and the regtest
   * access turned off while on another network, `dropRegtestApiClients`):
   * a call it overtakes reads once more (see `readQbitAccountTotal`).
   */
  private forgetQbitAccountTotals = (kind?: QbitAccountTotalsClearKind): void => {
    this.qbitAccountTotals.clear(kind)
    this.qbitOwnAddressesDerived = undefined
    this.qbitOwnAddressesForgotten += 1
  }

  getMultiAddressSummaries = async (addresses: string) => {
    return getQbitAddressSummaries(this.getQbitApiClient(), addresses)
  }

  findActiveAddressGroups = (
    groups: { type: number; address_arr: string[]; pubkey_arr: string[] }[]
  ) => {
    return findActiveQbitAddressGroups(this.getQbitApiClient(), groups)
  }

  getAddressCacheBalance = (address: string | undefined): QbitBalance => {
    const defaultBalance: QbitBalance = {
      confirm_amount: '0',
      pending_amount: '0',
      amount: '0',
    }
    if (!address) return defaultBalance
    return preferenceService.getAddressBalance(address) || defaultBalance
  }

  private getQbitHistoryScope = async (requestedAddress: string): Promise<QbitHistoryScope> => {
    const chainType = this.getChainType()
    const network = chainTypeToQbitNetworkName(chainType)
    const keyring = await this.getCurrentKeyring()
    if (
      this.getChainType() !== chainType ||
      !keyring ||
      keyring.type !== KeyringType.QbitHdKeyring
    ) {
      throw new Error('Qbit history account changed while resolving its addresses')
    }

    // History covers one account: its own address, the one its balance
    // reads. The wallet's other accounts are counterparties like any other.
    const requested = requestedAddress?.toLowerCase()
    const matches = requested
      ? keyring.accounts.filter(
          account => account.p2mr?.addresses[network]?.toLowerCase() === requested
        )
      : []
    if (matches.length > 1) {
      throw new Error(`Qbit history account contains duplicate address ${requestedAddress}`)
    }
    const account = matches[0]
    const address = account?.p2mr?.addresses[network]
    if (!account || !address) {
      throw new Error('Requested Qbit history address is outside the selected wallet')
    }
    if (!isHexByteString(account.pubkey, 32)) {
      throw new Error('Qbit history account is missing its stable public identity')
    }
    // A request from a page that has not caught up with an account switch
    // fails here, before it reads the explorer for an account not shown.
    if (preferenceService.getCurrentAccount()?.address?.toLowerCase() !== address.toLowerCase()) {
      throw new Error('Requested Qbit history address is not the selected account')
    }

    return {
      chainType,
      scopeKey: qbitAccountHistoryScopeKey(chainType, account.pubkey),
      address,
      addressFingerprint: address.toLowerCase(),
    }
  }

  private assertQbitHistoryScopeStillActive = async (expected: QbitHistoryScope): Promise<void> => {
    const currentAddress = preferenceService.getCurrentAccount()?.address
    if (!currentAddress) {
      throw new Error('Qbit history account changed while loading')
    }
    const current = await this.getQbitHistoryScope(currentAddress)
    if (
      current.chainType !== expected.chainType ||
      current.scopeKey !== expected.scopeKey ||
      current.addressFingerprint !== expected.addressFingerprint
    ) {
      throw new Error('Qbit history account or network changed while loading')
    }
  }

  private pruneQbitHistorySnapshots = (now = Date.now()): void => {
    for (const [id, snapshot] of this.qbitHistorySnapshots) {
      if (now - snapshot.createdAt > QBIT_HISTORY_SNAPSHOT_TTL_MS) {
        this.qbitHistorySnapshots.delete(id)
      }
    }
    while (this.qbitHistorySnapshots.size > QBIT_HISTORY_SNAPSHOT_LIMIT) {
      const oldestId = this.qbitHistorySnapshots.keys().next().value
      if (typeof oldestId !== 'string') break
      this.qbitHistorySnapshots.delete(oldestId)
    }
  }

  getAddressHistory = async (params: {
    address: string
    start: number
    limit: number
    snapshotId?: string
    refreshSnapshotId?: string
  }) => {
    const generation = this.walletResetGeneration
    if (
      !Number.isSafeInteger(params.start) ||
      params.start < 0 ||
      !Number.isSafeInteger(params.limit) ||
      params.limit < 0
    ) {
      throw new Error('Invalid Qbit history page')
    }
    // Later pages must read from one pinned immutable snapshot; paging
    // without one would full-scan the account per chunk and return rows
    // that need not match the session's page-one data.
    if (params.start !== 0 && !params.snapshotId) {
      throw new Error('Qbit history pages beyond the first require a pinned snapshot')
    }
    const scope = await this.getQbitHistoryScope(params.address)
    this.pruneQbitHistorySnapshots()

    let snapshot: QbitHistorySnapshot | undefined
    if (params.snapshotId) {
      const cached = this.qbitHistorySnapshots.get(params.snapshotId)
      if (
        !cached ||
        cached.scopeKey !== scope.scopeKey ||
        cached.chainType !== scope.chainType ||
        cached.addressFingerprint !== scope.addressFingerprint
      ) {
        throw new Error('Qbit history snapshot is stale or belongs to another account')
      }
      snapshot = cached
    } else {
      let reusable: QbitHistorySnapshot | undefined
      if (params.start === 0 && params.refreshSnapshotId) {
        const cached = this.qbitHistorySnapshots.get(params.refreshSnapshotId)
        if (
          cached &&
          cached.scopeKey === scope.scopeKey &&
          cached.chainType === scope.chainType &&
          cached.addressFingerprint === scope.addressFingerprint &&
          Date.now() - cached.fullScanAt < QBIT_HISTORY_SNAPSHOT_TTL_MS
        ) {
          reusable = cached
        }
      }

      if (reusable) {
        // An invalid or unstable lightweight probe fails closed to the
        // existing complete, stability-checked account scan below.
        const revision = await probeQbitAccountHistoryRevision(
          this.getQbitApiClient(scope.chainType),
          [scope.address]
        ).catch(() => undefined)
        // A switch during the probe ends the read now, whether or not the
        // probe succeeded, not after a full scan of an account that is no
        // longer selected.
        await this.assertQbitHistoryScopeStillActive(scope)
        if (revision) {
          // A reorg can drop the refreshed tip below a cached confirmed
          // height. Reusing the cached list would clamp the reverted
          // transaction to one confirmation, so fall through to a full scan.
          const tipCoversCachedHeights = reusable.list.every(
            item => item.height <= 0 || item.height <= revision.tipHeight
          )
          if (
            revision.activityFingerprint === reusable.revision.activityFingerprint &&
            tipCoversCachedHeights &&
            Date.now() - reusable.fullScanAt < QBIT_HISTORY_SNAPSHOT_TTL_MS
          ) {
            const id = `qbit-history-${++this.qbitHistorySnapshotSequence}`
            snapshot = {
              ...scope,
              id,
              createdAt: Date.now(),
              fullScanAt: reusable.fullScanAt,
              revision,
              list: reusable.list.map(item => {
                const confirmations =
                  item.height > 0 ? Math.max(1, revision.tipHeight - item.height + 1) : 0
                return confirmations === item.confirmations ? item : { ...item, confirmations }
              }),
            }
          }
        }
      }

      if (!snapshot) {
        const data = await getQbitAccountHistory(
          this.getQbitApiClient(scope.chainType),
          [scope.address],
          { start: 0, limit: Number.MAX_SAFE_INTEGER },
          // Bounded scans at 0/1/3/7/15s cross electrs' 10s response-cache window.
          { stabilityRetries: 4, retryBaseDelayMs: 1_000 }
        )
        await this.assertQbitHistoryScopeStillActive(scope)
        const id = `qbit-history-${++this.qbitHistorySnapshotSequence}`
        const createdAt = Date.now()
        snapshot = {
          ...scope,
          id,
          createdAt,
          fullScanAt: createdAt,
          revision: data.revision,
          list: data.detail,
        }
      }

      // Read for wallets a reset has erased since: kept nowhere.
      this.assertNoWalletResetSince(generation)
      this.qbitHistorySnapshots.set(snapshot.id, snapshot)
      this.pruneQbitHistorySnapshots(snapshot.createdAt)
      preferenceService.updateAddressHistory(
        scope.scopeKey,
        snapshot.list.slice(0, QBIT_HISTORY_PERSISTED_CACHE_LIMIT)
      )
    }

    if (!snapshot) {
      throw new Error('Qbit history snapshot was not created')
    }
    return {
      start: params.start,
      total: snapshot.list.length,
      detail: snapshot.list.slice(params.start, params.start + params.limit),
      snapshotId: snapshot.id,
      scopeKey: snapshot.scopeKey,
    }
  }

  getAddressCacheHistory = async (address: string | undefined): Promise<TxHistoryItem[]> => {
    if (!address) return []
    const scope = await this.getQbitHistoryScope(address)
    return preferenceService.getAddressHistory(scope.scopeKey)
  }

  getQbitRawTransactionHex = async (txid: string): Promise<string> => {
    const chainType = this.getChainType()
    const hex = await getQbitRawTransactionHex(this.getQbitApiClient(chainType), txid)
    if (this.getChainType() !== chainType) {
      throw new Error('Qbit network changed while loading raw transaction data')
    }
    return hex
  }

  /**
   * Probe a transaction's live status for history lifecycle checks. Returns
   * 'gone' when the node no longer knows the tx (evicted/replaced), so callers
   * can distinguish replaced from confirmed-beyond-the-page.
   */
  getQbitTxLifecycleStatus = async (
    txid: string
  ): Promise<{ state: 'confirmed' | 'pending' | 'gone' }> => {
    return this.qbitTxLifecycleStatusOn(this.getChainType(), txid)
  }

  /**
   * The same lookup bound to an explicit network. Both requests go through a
   * client resolved from the captured chain, never from whatever network the
   * wallet is on by the time the second request runs, so a switch mid-lookup
   * cannot answer for another chain. Both run under `operation`'s deadline,
   * when the lookup is part of one (a broadcast, a status check).
   */
  private async qbitTxLifecycleStatusOn(
    chain: ChainType,
    txid: string,
    operation: QbitExplorerOperation = new QbitExplorerOperation()
  ): Promise<{ state: 'confirmed' | 'pending' | 'gone' }> {
    try {
      const client = this.getQbitApiClient(chain)
      const status = await client.getTxStatus(txid, operation.read())
      if (status.confirmed) return { state: 'confirmed' }

      // electrs-qbit can retain an evicted transaction's unconfirmed status
      // after RBF even though its full transaction lookup is already gone.
      // Require both live endpoints to agree before reporting pending. Only
      // its existence counts, so the whole transaction, a large-body read,
      // gets a short budget: past it the lookup fails, which is unknown.
      await client.getTx(txid, operation.read(QBIT_LIFECYCLE_TX_READ_DEADLINE_MS))
      return { state: 'pending' }
    } catch (error) {
      if (error instanceof QbitApiError && error.kind === 'not_found' && error.status === 404) {
        return { state: 'gone' }
      }
      throw error
    }
  }

  getExternalLinkAck = () => {
    preferenceService.getExternalLinkAck()
  }

  setExternalLinkAck = ack => {
    preferenceService.setExternalLinkAck(ack)
  }

  getLocale = () => {
    return preferenceService.getLocale()
  }

  setLocale = async (locale: string) => {
    preferenceService.setLocale(locale)
    await bgI18n.changeLanguage(locale)
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.LOCALE_CHANGED,
      params: locale,
    })
  }

  /* keyrings */

  resetAllData = async () => {
    // A reset wallet keeps no account's outputs, nor what it read of their
    // funding transactions, not even while the reset writes or when it
    // fails. The keyring service marks the wallet locked only after its
    // writes, so a read that completes during them is kept until the second
    // clears; nothing is kept after those, nor while locked.
    this.qbitLatestUtxoReads.clear()
    this.qbitFundingTxReads.clear()
    this.qbitBalanceReuse.clear()
    this.qbitKeptBalances.clear()
    // No website PSBT, nor any provider send, skips the check of its inputs
    // past a reset, which also ends every open provider request in the guard.
    this.forgetQbitWebsitePsbts()
    this.qbitProviderSendBytes.clear()
    this.forgetQbitAccountTotals()
    // The send plans stop before anything else is reset, and stay stopped
    // until the reset is over: nothing of a plan is signed, broadcast,
    // written or held meanwhile, so no payment leaves for a wallet being
    // wiped, and the guard and the store are reset with nothing of a plan
    // under way to hold or write again after them.
    await this.qbitSendPlans.halt()
    try {
      try {
        await keyringService.resetAllData()
      } catch (error) {
        // It stores the erased vault before it changes memory: whether the
        // keys are gone is what storage holds, as for a restart
        // (QbitSendPlanEngine.keyringResetFailed).
        this.qbitSendPlans.keyringResetFailed()
        throw error
      } finally {
        this.qbitLatestUtxoReads.clear()
        this.qbitFundingTxReads.clear()
        this.qbitBalanceReuse.clear()
        this.qbitKeptBalances.clear()
        this.forgetQbitAccountTotals()
      }
      // The keys are gone, and a stored signed payment needs none to go out:
      // from here no stored plan goes on again, whichever step fails next
      // (QbitSendPlanEngine.keysErased). The plans and what they hold are
      // erased first.
      this.qbitSendPlans.keysErased()
      await qbitSendGuardService.resetAllData()
      try {
        await qbitSendPlanStore.resetAllData()
      } catch (error) {
        // A worker whose plan store never loaded stored no plan to erase.
        if (!(error instanceof QbitSendPlanStoreError && error.code === 'not_initialized')) {
          throw error
        }
      }
      await preferenceService.resetAllData()
    } finally {
      // The plans go on from what is stored: none after the reset, and those
      // a failed keyring reset left, as after a restart. Once the keys are
      // gone, only over a store known to hold no plan.
      await this.qbitSendPlans.resume()
    }
    await permissionService.resetAllData()
    await contactBookService.resetAllData()

    this._resetTimeout()
  }

  /**
   * The reset a wallet page asks for, to start again from the first-run
   * screen. It erases every wallet and key, the password, the biometric
   * unlock, every site's grant, the wallets' and accounts' names and colors,
   * the current wallet, the contacts, the send records, the send plans, the
   * phishing bypasses, the local regtest consent and the pending approval, and
   * returns every other preference to its default; the language and the theme
   * stay. The send plans are halted as it goes ahead to erase, before the
   * lock: a plan's work under way ends first, and nothing of a plan is
   * broadcast from then on; they go on only once the clearing is complete,
   * none being left, or after a reset that erased nothing.
   *
   * Nothing is erased unless `password` is the wallet's, checked here, in the
   * background, while the wallet is unlocked, and unless the recovery risks of
   * every wallet were acknowledged in `options` as removeKeyring's are
   * (QBIT_RECOVERY_REMOVAL_ACK_REQUIRED with the reasons in `data.reasons`
   * otherwise). A reset a page offers as the removal of the last usable
   * wallet names that wallet in `options.lastWalletKey`, and goes ahead only
   * while removing it would still leave no usable wallet, as judged on the
   * wallets as they are now (WALLET_RESET_NOT_LAST_WALLET otherwise): the
   * page's list may be out of date. The whole reset is one change on the
   * chain-state queue, so no unlock, removal, derivation or boot runs inside
   * it, and what it checks is read there.
   *
   * The keys go first, and their erase is tried again a few times. Should it
   * keep failing, or memory still hold the wallet after it, whether storage
   * holds the keys is unknown: it rejects with WALLET_RESET_OUTCOME_UNKNOWN,
   * the wallet left locked (and that lock announced) and the reset pending,
   * which the next start of the background finishes if storage holds no keys;
   * until then the wallet cannot be unlocked, booted, given a new password or
   * reset again: each is refused with WALLET_RESET_OUTCOME_UNKNOWN
   * (walletResetOutcomeUnknown). Should a step after the keys fail, it
   * rejects with WALLET_RESET_INCOMPLETE, and the reset stays pending until
   * the next resetWallet, the next start of the background or the next boot
   * finishes it (see finishPendingWalletReset). Any other rejection erased
   * nothing; an attempt that locked the wallet then announces the lock, and
   * one that recorded the reset as pending takes back the mark it set. Once
   * the keys are erased, failure or not, each site that was connected is
   * told it lost its accounts and was disconnected, and every wallet page is
   * told once, with BUS_METHODS.WALLET_RESET. A reset with nothing booted and
   * nothing pending resolves and does nothing.
   *
   * A wallet page's request is judged by the wallet it names, on arrival and
   * again where the reset runs (runForUiPort, assertPageShowsWalletSetUp):
   * while a wallet is booted it must name that one, and one that names none,
   * as a page that shows no wallet sends it, is refused with
   * WALLET_PAGE_OUT_OF_DATE, erasing, locking, halting and announcing
   * nothing; so too while an earlier reset still holds the wallet in memory,
   * under way or of unknown outcome, where it is refused on arrival. While
   * nothing is booted it goes ahead, whatever it names.
   */
  resetWallet = async (
    password: string,
    options?: QbitResetWalletOptions | null
  ): Promise<void> => {
    // Arguments that cross the UI port as JSON, refused before the reset is
    // queued: none of this reads the wallet. A page's request, whether it
    // named the wallet it shows or none, is judged again when the job
    // starts, where the reset runs (judgedWhenItStarts): a wallet a boot
    // queued ahead set up since is not the page's, and is left alone.
    const request = this.resetWalletRequest(password, options)
    return this.enqueueChainStateChange(() => this.performResetWallet(password, request))
  }

  /**
   * Finish a reset that erased the keys and still owes the clearing of the
   * rest of the wallet data, on the chain-state queue. The background calls it
   * when it starts; boot and resetWallet do the same themselves. It never
   * erases a wallet: it clears anything only while nothing is booted and no
   * vault is kept, and a reset is recorded as pending. Resolves with whether it
   * finished one; rejects with WALLET_RESET_INCOMPLETE when it still cannot.
   * Not for the UI port.
   *
   * The reset it finishes may never have told anyone, its outcome unknown or
   * the worker gone before it could: so each site that still holds a grant is
   * told it lost its accounts and was disconnected, and every wallet page that
   * stayed open is told once, with BUS_METHODS.WALLET_RESET.
   *
   * As the background starts, memory is what storage holds: a mark found
   * beside a booted wallet or a kept vault is known to be stale, left by a
   * reset whose erase never reached storage, and is forgotten, erasing
   * nothing. Should that write fail, the mark stays and is ignored, as
   * before. Only this start does so: boot and a reset judge memory, which
   * after a reset of unknown outcome is not what storage holds.
   */
  finishPendingWalletReset = (): Promise<boolean> =>
    this.enqueueChainStateChange(async () => {
      if (keyringService.isBooted() || keyringService.hasVault()) {
        // Never after a reset of unknown outcome in this run of the
        // background, when memory is not what storage holds.
        if (!this.walletResetOutcomeUnknown && preferenceService.getWalletResetPending()) {
          await this.forgetWalletResetMark('A stale pending reset mark could not be forgotten')
        }
        return false
      }
      return this.performFinishPendingWalletReset({ announce: true })
    })

  /**
   * What a reset's arguments ask for: the risk lines its `options`
   * acknowledge, as removeKeyring makes them from the same fields
   * (qbitRecoveryRemovalRiskKeys), undefined when it acknowledges none; and
   * the wallet whose removal it stands for, undefined when it was asked for
   * as such. A `password` that is not a non-empty string is refused as a
   * wrong one. `options` may be left out, which the UI port delivers as null,
   * or be a plain object: its acknowledgement counts only when
   * `acknowledgedQbitRecoveryRisks` is true, its reasons must be
   * QbitRecoveryRemovalReasons, and `lastWalletKey`, when it is not left out
   * (or null), must be a non-empty string. Anything else is refused.
   */
  private resetWalletRequest = (password: unknown, options: unknown): WalletResetRequest => {
    if (typeof password !== 'string' || password.length === 0) {
      throw new Error(t('password_error'))
    }
    if (options === undefined || options === null) {
      return { acknowledgedRisks: undefined, lastWalletKey: undefined }
    }
    if (!isPlainObject(options)) {
      throw new Error('Wallet reset options must be an object')
    }
    const {
      acknowledgedQbitRecoveryRisks: acknowledged,
      acknowledgedQbitRecoveryReasons: reasons,
      lastWalletKey,
    } = options as Record<string, unknown>
    if (acknowledged !== undefined && acknowledged !== null && typeof acknowledged !== 'boolean') {
      throw new Error('Wallet reset acknowledgement must be true or false')
    }
    if (
      reasons !== undefined &&
      reasons !== null &&
      (!Array.isArray(reasons) || !reasons.every(isQbitRecoveryRemovalReason))
    ) {
      throw new Error('Wallet reset acknowledged reasons must be recovery removal reasons')
    }
    if (
      lastWalletKey !== undefined &&
      lastWalletKey !== null &&
      (typeof lastWalletKey !== 'string' || lastWalletKey.length === 0)
    ) {
      throw new Error('Wallet reset last wallet key must be a non-empty string')
    }
    return {
      acknowledgedRisks:
        acknowledged === true
          ? this.qbitRecoveryRemovalRiskKeys((reasons ?? []) as QbitRecoveryRemovalReason[])
          : undefined,
      lastWalletKey: typeof lastWalletKey === 'string' ? lastWalletKey : undefined,
    }
  }

  private performResetWallet = async (
    password: string,
    request: WalletResetRequest
  ): Promise<void> => {
    if (!keyringService.isBooted() && !keyringService.hasVault()) {
      // No wallet is left to erase: finish a reset that erased the keys
      // already, which needs no password, or do nothing at all. A last
      // wallet named in the request is gone with the others, and ignored.
      // The reset that erased the keys told everyone, the page asking too.
      await this.performFinishPendingWalletReset({ announce: false })
      return
    }
    await this.holdingPageCalls(outcome => this.eraseWallet(password, request, outcome))
  }

  /**
   * Run `clear`, a run that clears wallet data (a reset, or the completion of
   * one), holding wallet pages' calls until it ends (walletResetUnderWay):
   * they then go by `outcome.keys`, where `clear` left the wallets' keys.
   * Every such run is one change on the chain-state queue, so no two of
   * these overlap; and none waits for a call it holds.
   */
  private holdingPageCalls = async (
    clear: (outcome: { keys: WalletResetKeys }) => Promise<void>
  ): Promise<void> => {
    const outcome: { keys: WalletResetKeys } = { keys: 'kept' }
    let settle!: (keys: WalletResetKeys) => void
    this.walletResetUnderWay = new Promise<WalletResetKeys>(resolve => {
      settle = resolve
    })
    try {
      await clear(outcome)
    } finally {
      this.walletResetUnderWay = undefined
      settle(outcome.keys)
    }
  }

  /**
   * The reset of a wallet that still exists: see resetWallet. Sets
   * `outcome.keys` to 'unknown' as the keys begin to be erased, and to 'gone'
   * once they are known to be.
   */
  private eraseWallet = async (
    password: string,
    { acknowledgedRisks, lastWalletKey }: WalletResetRequest,
    outcome: { keys: WalletResetKeys }
  ): Promise<void> => {
    // While an earlier reset's outcome is unknown, every unlock is refused,
    // so this one is refused for that, not for the lock: only a start of the
    // background settles it.
    this.assertWalletResetOutcomeKnown()
    // A mark found set here was left by an earlier reset that erased nothing
    // and could not take its mark back; or by one of unknown outcome, whose
    // erase may have reached storage, should its wallet have been unlocked
    // from memory since, which the check above and the refusal of every
    // unlock rule out in this run of the background. Should this reset erase
    // nothing, it leaves that mark as it is; once it erases the keys, it
    // clears the mark with the preferences. A completion acts on the mark
    // only while memory holds no wallet, and the start of the background
    // forgets it beside an intact one (finishPendingWalletReset).
    if (!this.isUnlocked()) {
      throw new Error(t('you_need_to_unlock_wallet_first'))
    }
    if (!(await keyringService.verifyPassword(password))) {
      throw new Error(t('password_error'))
    }
    // Wallet additions do not run on the chain-state queue, so one another
    // window began before this reset may still be adding its wallet. Inside
    // the keyring it appends the wallet to whatever live list it finds when
    // it resumes, and saves it under that list's password: past a reset and
    // the next boot, the erased wallet would land in the next one. So every
    // reset first waits for those under way, and none can begin while it
    // runs (runForUiPort holds a page's call, and only pages add wallets off
    // the queue). A wallet added meanwhile is erased with the others.
    await this.walletAdditionsSettled()
    // Offered as the removal of the last usable wallet: judged before any
    // risk is asked about, on the wallets as they are, additions included.
    let slotsJudged: ReadonlySet<number> | undefined
    if (lastWalletKey !== undefined) {
      slotsJudged = await this.assertResetRemovesLastWallet(lastWalletKey)
    }
    // The risks of every wallet together, read from the live wallets, which a
    // lock while they are read would take away.
    const reasons = await this.collectQbitRecoveryResetReasons()
    if (!this.isUnlocked()) {
      throw new Error(t('you_need_to_unlock_wallet_first'))
    }
    this.assertQbitRecoveryRisksAcknowledged(reasons, acknowledgedRisks)
    if (slotsJudged) this.assertNoWalletAddedSince(slotsJudged)

    // Read right before it is set: only a mark this reset set is its own.
    const markedBefore = preferenceService.getWalletResetPending()
    // On disk before anything is erased, and nothing is erased if it fails.
    await preferenceService.setWalletResetPending()
    // Until the keys begin to be erased, a failure erased nothing, and the
    // mark is taken back if this reset set it.
    let erasing = false
    let origins = new Set<string>()
    let plansHaltedHere = false
    try {
      // The send plans stop first, before the lock and the erase: a plan's
      // transactions signed ahead of their broadcast, such as a payment
      // waiting for its merges, need no key to go out, so a plan left
      // running could send one during the reset, or after it from what is
      // stored. The halt waits for the plan work under way, a broadcast in
      // flight included, none of which waits for the chain-state queue this
      // reset runs on; from then on nothing of a plan is signed, broadcast,
      // written or held (clearWalletData erases the stored plans).
      plansHaltedHere = await this.haltQbitSendPlansForReset()
      // The last wait before the lock: the premise is judged again, and
      // nothing is awaited from here until the lock has taken the password
      // away, so no wallet can be added and saved before the keys are erased.
      if (slotsJudged) this.assertNoWalletAddedSince(slotsJudged)
      origins = new Set(this.connectedOrigins())

      // From here no vault write can start (the lock takes the password
      // away), the ones under way end before the keys are erased, and no
      // signing is waited for: each stops before its next input.
      for (const signing of this.localSignings) signing.stop.abort()
      await this.lockKeyring()
      await this.settleVaultWrites()
      // A read of addresses by type saves the keyring's public key cache once
      // more: one already under way ends before the cache is erased with the
      // keys. A read asked for from now on waits for the reset.
      await Promise.allSettled([...this.addressReadsUnderWay])
      erasing = true
      outcome.keys = 'unknown'
      this.walletResetGeneration += 1
      await this.eraseKeys()
      if (keyringService.isBooted() || keyringService.hasVault()) {
        throw new Error('The wallet was not erased')
      }
      outcome.keys = 'gone'
    } catch (error) {
      // The wallet stays locked: other pages and sites learn of the lock this
      // attempt made as of any other.
      if (!this.isUnlocked()) this.announceLock()
      if (!erasing) {
        // The mark was not set before this reset, and every erase of the keys
        // records it first, so storage holds the keys exactly as memory does.
        if (!markedBefore) {
          await this.forgetWalletResetMark(
            'A reset that erased nothing could not take back its pending mark'
          )
        }
        // Nothing was erased: the plans go on as they were.
        if (plansHaltedHere) await this.resumeQbitSendPlansAfterReset()
        throw error
      }
      // The keys were being erased: storage may still hold the wallet or not,
      // whatever memory holds. The pending mark stays, and nothing writes the
      // keyring's stored state from memory until the background starts again
      // (walletResetOutcomeUnknown), which then finishes the reset if storage
      // holds no keys, and tells everyone, or finds the wallet intact and
      // forgets the mark.
      this.walletResetOutcomeUnknown = true
      log.error(
        '[WalletController] A reset could not tell whether the keys were erased',
        summarizeError(error)
      )
      throw new WalletError(ErrorCodes.WALLET_RESET_OUTCOME_UNKNOWN)
    }

    try {
      await this.clearWalletData(origins)
    } finally {
      // The lock above was never announced: the wallet is gone instead.
      this.announceWalletReset(origins)
    }
  }

  /**
   * Whether a reset erased the wallets after `generation` was read from
   * walletResetGeneration. What a call that began before it read or made
   * belongs to the erased wallets, and must not reach a store the reset
   * cleared: the balance and history caches, the current wallet and
   * account.
   */
  private walletResetSince = (generation: number): boolean =>
    this.walletResetGeneration !== generation

  /** Refuse, before it writes, a call a reset overtook (walletResetSince). */
  private assertNoWalletResetSince = (generation: number): void => {
    if (this.walletResetSince(generation)) throw new Error(WALLET_RESET_DURING_CALL)
  }

  /** Refuse with WALLET_RESET_OUTCOME_UNKNOWN while walletResetOutcomeUnknown is set. */
  private assertWalletResetOutcomeKnown = (): void => {
    if (this.walletResetOutcomeUnknown) {
      throw new WalletError(ErrorCodes.WALLET_RESET_OUTCOME_UNKNOWN)
    }
  }

  /**
   * Forget the pending mark beside a wallet that storage still holds, best
   * effort: a failed write is logged as `failure` and leaves the mark, which
   * erases nothing, as a completion runs only while memory holds no wallet,
   * and the next start of the background, where memory is what storage
   * holds, finds the wallet and forgets the mark (finishPendingWalletReset).
   */
  private forgetWalletResetMark = async (failure: string): Promise<void> => {
    try {
      await preferenceService.clearWalletResetPending()
    } catch (error) {
      log.warn(`[WalletController] ${failure}`, summarizeError(error))
    }
  }

  /**
   * keyringService.resetAllData, tried again a few times when it fails. It
   * writes the erased store, then the public key cache, and updates memory
   * only after both writes, so a failure can leave storage erased and memory
   * not; every try writes the same, so trying again is safe.
   */
  private eraseKeys = async (): Promise<void> => {
    for (let attempt = 1; ; attempt++) {
      try {
        await keyringService.resetAllData()
        return
      } catch (error) {
        if (attempt >= WALLET_RESET_KEYRING_ATTEMPTS) throw error
        log.warn('[WalletController] Erasing the keys failed; trying again', summarizeError(error))
        await new Promise(resolve =>
          setTimeout(resolve, WALLET_RESET_KEYRING_RETRY_DELAY_MS * attempt)
        )
      }
    }
  }

  /**
   * Tell each of `origins` that it lost its accounts and was disconnected, and
   * every wallet page, once, that the wallets are gone.
   */
  private announceWalletReset = (origins: Iterable<string>): void => {
    for (const origin of origins) this.announceRevocation(origin)
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.WALLET_RESET,
      params: {},
    })
  }

  /**
   * A reset offered as the removal of the wallet keyed `lastWalletKey`, which
   * the page took for the last usable one, goes ahead only while it still is:
   * on the wallets read afresh, that wallet is in use and no other wallet can
   * stay, the very condition a removal refuses on (walletThatCanStay).
   * Otherwise it refuses with WALLET_RESET_NOT_LAST_WALLET, having changed
   * nothing. Resolves with the slots in use as read.
   */
  private assertResetRemovesLastWallet = async (
    lastWalletKey: string
  ): Promise<ReadonlySet<number>> => {
    const currentKeyrings = await this.readKeyringsAfresh()
    // A lock while the wallets were read empties every slot: that is a lock,
    // and no other wallet.
    if (!this.isUnlocked()) {
      throw new Error(t('you_need_to_unlock_wallet_first'))
    }
    const target = currentKeyrings.find(candidate => candidate.key === lastWalletKey)
    if (
      !target ||
      !this.isKeyringSlotInUse(target.index, target.type) ||
      currentKeyrings.some(this.walletThatCanStay(target))
    ) {
      throw new WalletError(ErrorCodes.WALLET_RESET_NOT_LAST_WALLET)
    }
    return new Set(
      currentKeyrings
        .filter(candidate => this.isKeyringSlotInUse(candidate.index, candidate.type))
        .map(candidate => candidate.index)
    )
  }

  /**
   * Refuse with WALLET_RESET_NOT_LAST_WALLET when a wallet was added, or is
   * being added, since the premise of a last-wallet reset was judged on the
   * slots `slotsJudged` (see assertResetRemovesLastWallet). Synchronous, so a
   * caller can check it with nothing awaited before the lock.
   */
  private assertNoWalletAddedSince = (slotsJudged: ReadonlySet<number>): void => {
    if (
      this.walletAdditionsUnderWay.size > 0 ||
      keyringService.keyrings.some(
        (_, index) => this.isKeyringSlotInUse(index) && !slotsJudged.has(index)
      )
    ) {
      throw new WalletError(ErrorCodes.WALLET_RESET_NOT_LAST_WALLET)
    }
  }

  /** Settles once no wallet addition is under way (walletAdditionsUnderWay). */
  private walletAdditionsSettled = async (): Promise<void> => {
    while (this.walletAdditionsUnderWay.size > 0) {
      await Promise.allSettled([...this.walletAdditionsUnderWay])
    }
  }

  /**
   * Run `add`, the addition of a wallet by a page, as one under way, which
   * every reset waits out before it erases (see eraseWallet), and boot before
   * it sets the new password. Only for additions that do not run on the
   * chain-state queue: one that does never runs inside a reset, and one
   * queued behind a reset or a boot would wait for it while it waited for
   * that one.
   */
  private trackWalletAddition = <T>(add: () => Promise<T>): Promise<T> => {
    const adding = add()
    this.walletAdditionsUnderWay.add(adding)
    const settled = (): void => {
      this.walletAdditionsUnderWay.delete(adding)
    }
    adding.then(settled, settled)
    return adding
  }

  /**
   * See finishPendingWalletReset. With `announce`, the sites whose grants it
   * clears are told, and every wallet page, once, also when a step fails.
   * While it clears, wallet pages' calls are held as during a reset, and
   * refused once it ends, the keys being gone (holdingPageCalls): wherever it
   * was started, at the background's start, in boot or in a resetWallet, so
   * that nothing a page writes then outlives it. The call that started it is
   * not held: boot's own call from the first-run page is under way already,
   * and runs on once the completion ends.
   */
  private performFinishPendingWalletReset = async ({
    announce,
  }: {
    announce: boolean
  }): Promise<boolean> => {
    if (keyringService.isBooted() || keyringService.hasVault()) return false
    if (!preferenceService.getWalletResetPending()) return false
    // Nothing is booted and no vault is kept: the keys are known to be gone.
    this.walletResetOutcomeUnknown = false
    await this.holdingPageCalls(async outcome => {
      outcome.keys = 'gone'
      this.walletResetGeneration += 1
      // The erased wallets' plans do nothing meanwhile: at the background's
      // start the store gave them back before this runs, and the engine
      // advances nothing until start-up is over (startQbitSendPlanEngine).
      await this.haltQbitSendPlansForReset()
      const origins = new Set<string>()
      try {
        await this.clearWalletData(origins, { finishKeyringErase: true })
      } finally {
        if (announce) this.announceWalletReset(origins)
      }
    })
    return true
  }

  /**
   * The keyring's own erase, made again when a reset is finished after the
   * keys were gone. keyringService.resetAllData writes the erased store, then
   * an empty public key cache: a reset whose write of the cache kept failing
   * left that cache, kept by slot, for the next wallet in the slot to be
   * shown. It cannot erase a wallet: it runs only while nothing is booted and
   * no vault is kept, checked right before the call with nothing awaited in
   * between, so there are no keys and no password for it to erase, and it
   * writes nothing but an erased store and an empty cache.
   */
  private finishKeyringErase = (): Promise<void> => {
    if (keyringService.isBooted() || keyringService.hasVault()) {
      return Promise.reject(new Error('A wallet is kept again, so its keys were left alone'))
    }
    return keyringService.resetAllData()
  }

  /**
   * Resolves once no vault write is under way, with the wallet locked: a write
   * that reaches the keyring's persistence queue from the lock on finds no
   * password and fails, and so does the one queued here, once every write
   * queued before it has ended. Throws if it saved the vault, which only a
   * wallet unlocked again meanwhile could do; nothing is erased then.
   */
  private settleVaultWrites = async (): Promise<void> => {
    let saved = false
    try {
      saved = await keyringService.persistAllKeyrings([])
    } catch {
      // Refused for want of a password, as the lock means it to be.
    }
    if (saved) {
      throw new Error('The wallet was unlocked while it was being reset; nothing was erased')
    }
  }

  /**
   * The steps of a reset after the keys, each safe to run again, run even
   * when one before it failed: with `finishKeyringErase`, for a reset finished
   * after the keys were gone, the keyring's own erase (finishKeyringErase);
   * the biometric unlock (the keyring's reset hook
   * clears it too, but swallows a failure), the sites' grants (`origins`
   * gains those it takes away), the contacts, the send records, the send
   * plans, the phishing bypasses, the regtest consent, the pending approval
   * and what the
   * controller keeps of the wallets. The preferences go last, in one write
   * that keeps the language and the theme, and only once every other step
   * succeeded: they hold the pending mark, which a failure leaves for the next
   * attempt. Rejects with WALLET_RESET_INCOMPLETE when a step failed.
   */
  private clearWalletData = async (
    origins: Set<string>,
    { finishKeyringErase = false }: { finishKeyringErase?: boolean } = {}
  ): Promise<void> => {
    let failed = false
    const step = async (name: string, clear: () => Promise<unknown> | void): Promise<void> => {
      try {
        await clear()
      } catch (error) {
        failed = true
        log.error(`[WalletController] Reset could not clear ${name}`, summarizeError(error))
      }
    }
    if (finishKeyringErase) {
      await step("the keyring's public key cache", () => this.finishKeyringErase())
    }
    await step('the biometric unlock', () => biometricUnlockService.clearRecord())
    await step('the connected sites', () => {
      for (const origin of this.connectedOrigins()) origins.add(origin)
      return permissionService.resetAllData()
    })
    await step('the contacts', () => contactBookService.resetAllData())
    // Queued behind a signing under way, which stops before its next input.
    await step('the send records', () => qbitSendGuardService.resetAllData())
    // Every stored send plan, readable or not; the plans are halted.
    await step('the send plans', () => this.eraseQbitSendPlans())
    await step('the phishing bypasses', async () => {
      await phishingController.clearSessionBypasses()
      await phishingDetectService.clearWhitelist()
    })
    await step('the local regtest access', async () => {
      await regtestAccessService.clearAcknowledgement()
      this.dropRegtestApiClients()
    })
    await step('the pending approval', () => this.rejectApprovalForReset())
    this.dropWalletCaches()
    if (!failed) {
      await step('the preferences', () =>
        preferenceService.resetAllData({ keep: WALLET_RESET_PREFERENCES_KEPT })
      )
    }
    if (failed) {
      throw new WalletError(ErrorCodes.WALLET_RESET_INCOMPLETE)
    }
    // The wallet removals' records went with the preferences, the wallets
    // and their plans with them: the plans hold back only what the
    // preferences still store, which is none (records this version cannot
    // read included), and no removal of this run is left to settle.
    this.qbitSendPlanRemovalsUnsettled.clear()
    this.qbitSendPlanRemovalsUnknown.clear()
    this.stopQbitSendPlanRemovalSettleRetry()
    this.restoreQbitSendPlanRemovals()
    // Only now, with no plan stored, do the plans go on; after a partial
    // clearing they stay halted (qbitSendPlansHaltedForReset).
    await this.resumeQbitSendPlansAfterReset()
    this.applySidePanelPreference(preferenceService.getOpenInSidePanel())
  }

  /**
   * Halt the send plans for a reset (QbitSendPlanEngine.halt), unless a reset
   * left them halted already (qbitSendPlansHaltedForReset). Resolves, with
   * whether this call halted them, once no plan work is under way.
   */
  private haltQbitSendPlansForReset = async (): Promise<boolean> => {
    if (this.qbitSendPlansHaltedForReset) return false
    this.qbitSendPlansHaltedForReset = true
    await this.qbitSendPlans.halt()
    return true
  }

  /**
   * Let the send plans a reset halted go on from what is stored: once every
   * step of the clearing succeeded, or when the reset that halted them erased
   * nothing.
   */
  private resumeQbitSendPlansAfterReset = async (): Promise<void> => {
    if (!this.qbitSendPlansHaltedForReset) return
    this.qbitSendPlansHaltedForReset = false
    try {
      await this.qbitSendPlans.resume()
    } catch (error) {
      log.warn(
        '[WalletController] The send plans did not go on after a reset',
        summarizeError(error)
      )
    }
  }

  /** Erase every stored send plan. A worker whose plan store never loaded stored none. */
  private eraseQbitSendPlans = async (): Promise<void> => {
    try {
      await qbitSendPlanStore.resetAllData()
    } catch (error) {
      if (!(error instanceof QbitSendPlanStoreError && error.code === 'not_initialized')) {
        throw error
      }
    }
  }

  /** The origins that hold a grant now. */
  private connectedOrigins = (): string[] => {
    try {
      return permissionService.getConnectedSites().map(site => site.origin)
    } catch (error) {
      log.warn('[WalletController] Failed to read the connected sites', summarizeError(error))
      return []
    }
  }

  /**
   * Reject the approval pending now, closing its window: no wallet is left to
   * answer it. Settled before its window closes, it counts as rejected when
   * only the window would not close.
   */
  private rejectApprovalForReset = async (): Promise<void> => {
    const pending = approvalService.getApproval()
    if (!pending) return
    try {
      await approvalService.rejectApproval(pending.id, WALLET_RESET_APPROVAL_REJECTION)
    } catch (error) {
      if (approvalService.getApproval()?.id === pending.id) throw error
      log.warn(
        '[WalletController] The approval window did not close after the reset',
        summarizeError(error)
      )
    }
  }

  /**
   * Forget what the controller keeps of the wallets a reset erased: their
   * outputs and what was read of their funding transactions (the lock already
   * dropped both, and nothing is kept while locked; a completion run reaches
   * here without that lock), histories and consolidation walks, the snapshot
   * reads pages wait for, the account derivations asked for, the local
   * signings (stopped) and the auto-lock, which nothing arms until a wallet is
   * unlocked again; and every website PSBT admitted and provider send
   * recorded to skip the check of its inputs, whether or not an approval
   * the reset rejected let it go first. No removal can be under way: removals
   * run on the chain-state queue too.
   */
  private dropWalletCaches = (): void => {
    this.qbitLatestUtxoReads.clear()
    this.qbitFundingTxReads.clear()
    this.qbitBalanceReuse.clear()
    this.qbitKeptBalances.clear()
    this.forgetQbitWebsitePsbts()
    this.qbitProviderSendBytes.clear()
    this.forgetQbitAccountTotals()
    this.qbitHistorySnapshots.clear()
    this.qbitConsolidationScans.clear()
    this.qbitConsolidationQueues.clear()
    this.qbitConsolidationBatches.clear()
    for (const waiters of this.qbitUtxoSnapshotWaiters.values()) {
      for (const waiter of waiters.values()) waiter.abort(new Error('Qbit output read abandoned'))
    }
    this.qbitUtxoSnapshotWaiters.clear()
    this.pendingAccountDerivations.clear()
    for (const signing of this.localSignings) signing.stop.abort()
    this.localSignings.clear()
    this.accountChangeUnannounced = false
    clearTimeout(this.timer)
    this.timer = null
    this.autoLockDueAt = undefined
    this.clearAutoLockHold()
  }

  getPrivateKey = async (password: string, { pubkey, type }: { pubkey: string; type: string }) => {
    const isValidPassword = await this.verifyPassword(password)
    if (!isValidPassword) {
      throw new Error(t('password_error'))
    }
    if (type !== KeyringType.HdKeyring && type !== KeyringType.SimpleKeyring) {
      throw new Error(t('not_supported'))
    }
    const keyring = await keyringService.getKeyringForAccount(pubkey, type)
    if (!keyring) return null
    const privateKey = await keyring.exportAccount(pubkey)
    const networkType = this.getNetworkType()
    const network = toPsbtNetwork(networkType)
    const hex = privateKey
    const wif = eccManager.eccPair
      .fromPrivateKey(Buffer.from(privateKey, 'hex'), { network })
      .toWIF()
    return {
      hex,
      wif,
    }
  }

  /**
   * The recovery phrase of `keyring`, as a page passed it in, once `password`
   * verifies. A page holds the wallets it read when it opened, and since then
   * another window may have removed this one, leaving an empty keyring in its
   * slot, or the slot may hold another wallet. So answer only for a wallet
   * with a phrase that is still in use and is the wallet the page listed in
   * its slot (walletInUse), and refuse anything else. A corrupted wallet
   * still holds its slot, so its phrase can still be backed up before it is
   * removed.
   */
  getMnemonics = async (password: string, keyring: WalletKeyring) => {
    const isValidPassword = await this.verifyPassword(password)
    if (!isValidPassword) {
      throw new Error(t('password_error'))
    }
    this.assertWalletInUse(keyring)
    if (keyring.type !== KeyringType.HdKeyring && keyring.type !== KeyringType.QbitHdKeyring) {
      throw new Error(t('not_supported'))
    }
    const originKeyring = await this.walletInUse(keyring)
    const serialized = await originKeyring.serialize()
    // A removal, a lock or a reset can empty the slot while the keyring is read.
    this.assertSlotHolds(keyring.index, originKeyring)
    if (typeof serialized?.mnemonic !== 'string' || !serialized.mnemonic) {
      throw new Error(t('not_supported'))
    }
    return {
      mnemonic: serialized.mnemonic,
      hdPath: serialized.hdPath,
      passphrase: serialized.passphrase,
    }
  }

  /**
   * The P2MR descriptors of `keyring`, as a page passed it in, or of the
   * current wallet when it passes none, once `password` verifies. They hold
   * the wallet's private keys, and the export screen asks for them right
   * after the phrase with the same copy of the wallet, so they follow
   * getMnemonics' rule: answer only for a Qbit HD wallet on P2MR that is
   * still in use and is the wallet the page listed in its slot (walletInUse),
   * never for another wallet that took the slot since. A corrupted wallet
   * still gets them: they come from its master key, not its accounts.
   */
  exportP2mrDescriptors = async (
    password: string,
    keyring?: WalletKeyring,
    network?: 'mainnet' | 'testnet4' | 'signet' | 'regtest'
  ) => {
    const isValidPassword = await this.verifyPassword(password)
    if (!isValidPassword) {
      throw new Error(t('password_error'))
    }

    // Over the UI port a wallet the page leaves out arrives as null.
    const walletKeyring = keyring ?? (await this.getCurrentKeyring())
    if (walletKeyring === null) {
      throw new Error(t('not_supported'))
    }
    this.assertWalletInUse(walletKeyring)
    if (
      walletKeyring.type !== KeyringType.QbitHdKeyring ||
      walletKeyring.addressType !== AddressType.P2MR
    ) {
      throw new Error(t('not_supported'))
    }

    const originKeyring = await this.walletInUse(walletKeyring)
    if (!originKeyring.exportP2mrDescriptors) {
      throw new Error(t('not_supported'))
    }

    const descriptors = await originKeyring.exportP2mrDescriptors(
      network || chainTypeToQbitNetworkName(this.getChainType())
    )
    // A removal, a lock or a reset can empty the slot while the keyring is read.
    this.assertSlotHolds(walletKeyring.index, originKeyring)
    return descriptors
  }

  generatePreMnemonic = async (strength?: 128 | 256) => {
    return await keyringService.generatePreMnemonic(strength)
  }
  /** Tracked as a wallet addition under way (see trackWalletAddition). */
  createKeyringWithMnemonics = (
    ...args: Parameters<WalletController['performCreateKeyringWithMnemonics']>
  ): Promise<void> =>
    this.trackWalletAddition(() => this.performCreateKeyringWithMnemonics(...args))

  private performCreateKeyringWithMnemonics = async (
    mnemonic: string,
    hdPath: string,
    passphrase: string,
    addressType: AddressType,
    accountCount: number,
    accountIndexDerivation = false,
    options?: { pqcFloorsPending?: boolean }
  ): Promise<void> => {
    hdPath = resolveHdPathForAddressType(addressType, hdPath, this.getChainType())
    const originKeyring = await keyringService.createKeyringWithMnemonics(
      mnemonic,
      hdPath,
      passphrase,
      addressType,
      accountCount,
      accountIndexDerivation,
      options
    )
    keyringService.removePreMnemonics()
    await this.completeWalletAddition(originKeyring, addressType)
  }

  /**
   * The rest of a page's wallet addition once the keyring holds the wallet:
   * its name and color, its selection and the safety notice. No reset can
   * overtake it: every reset waits for the additions under way
   * (trackWalletAddition) before it erases.
   */
  private completeWalletAddition = async (
    originKeyring: Keyring,
    addressType: AddressType,
    alianName?: string
  ): Promise<void> => {
    const keyringIndex = this.addedKeyringIndex(originKeyring)
    this.assignNewKeyringIdentity(keyringIndex, alianName)
    const displayedKeyring = await keyringService.displayForKeyring(
      originKeyring,
      addressType,
      keyringIndex
    )
    const keyring = this.displayedKeyringToWalletKeyring(displayedKeyring, keyringIndex)
    await this.selectKeyring(keyring)
  }

  createTmpKeyringWithMnemonics = async (
    mnemonic: string,
    hdPath: string,
    passphrase: string,
    addressType: AddressType,
    accountCount = 1,
    accountIndexDerivation = false
  ) => {
    hdPath = resolveHdPathForAddressType(addressType, hdPath, this.getChainType())
    const activeIndexes: number[] = []
    for (let i = 0; i < accountCount; i++) {
      activeIndexes.push(i)
    }
    const originKeyring = keyringService.createTmpKeyring(
      addressType === AddressType.P2MR ? KeyringType.QbitHdKeyring : KeyringType.HdKeyring,
      {
        mnemonic,
        activeIndexes,
        hdPath,
        passphrase,
        accountIndexDerivation,
      }
    )
    const displayedKeyring = await keyringService.displayForKeyring(originKeyring, addressType, -1)
    return this.displayedKeyringToWalletKeyring(displayedKeyring, -1, false)
  }

  createTmpKeyringWithMnemonics2 = async (
    mnemonic: string,
    passphrase: string,
    hdPaths: string[],
    addressTypes: AddressType[]
  ) => {
    const keyrings: WalletKeyring[] = []
    const activeIndexes: number[] = [0]
    let originKeyring
    let originKeyringType: string | undefined
    for (let i = 0; i < hdPaths.length; i++) {
      const addressType = addressTypes[i]!
      const hdPath = resolveHdPathForAddressType(addressType, hdPaths[i]!, this.getChainType())
      const keyringType =
        addressType === AddressType.P2MR ? KeyringType.QbitHdKeyring : KeyringType.HdKeyring
      if (!originKeyring || originKeyringType !== keyringType) {
        originKeyring = await keyringService.createTmpKeyring(keyringType, {
          mnemonic,
          activeIndexes,
          hdPath,
          passphrase,
        })
        originKeyringType = keyringType
      } else {
        originKeyring.changeHdPath(hdPath)
      }
      const displayedKeyring = await keyringService.displayForKeyring(
        originKeyring,
        addressType,
        -1
      )
      const keyring = this.displayedKeyringToWalletKeyring(displayedKeyring, -1, false)
      keyrings.push(keyring)
    }
    return keyrings
  }

  private observeQbitAccountActivityForNetwork = (
    client: QbitPqcHistoryClient,
    qbitNetwork: 'mainnet' | 'testnet4' | 'regtest'
  ) => {
    return async (account: {
      index?: number
      addresses?: Record<string, string>
      scriptPubKey?: string
    }): Promise<QbitPqcSignatureActivity> => {
      const address = account.addresses?.[qbitNetwork]
      if (!address || !account.scriptPubKey) {
        throw new Error(`qbit account is missing a ${qbitNetwork} address or script`)
      }
      const activity = await observeQbitPqcSignatureActivity(
        client,
        address,
        account.scriptPubKey,
        QBIT_FLOOR_SCAN_STABILITY_RETRIES
      )
      if (activity.floorSource === 'address-stats') {
        log.warn(
          `qbit restore floor for account ${account.index} on ${qbitNetwork} read from address statistics: its history is too long to enumerate`
        )
      }
      return activity
    }
  }

  private observeQbitAccountActivityForNetworks = (
    networks: readonly {
      client: QbitPqcHistoryClient
      name: 'mainnet' | 'testnet4' | 'regtest'
      required: boolean
    }[]
  ) => {
    const observers = networks.map(({ client, name, required }) => ({
      name,
      required,
      observe: this.observeQbitAccountActivityForNetwork(client, name),
      unavailable: false,
    }))
    return async (account: {
      index?: number
      addresses?: Record<string, string>
      scriptPubKey?: string
    }): Promise<QbitPqcSignatureActivity> => {
      const observations = await Promise.all(
        observers.map(async observer => {
          if (observer.unavailable) return undefined
          try {
            return await observer.observe(account)
          } catch (error) {
            if (observer.required) throw error
            observer.unavailable = true
            log.warn(
              `optional ${observer.name} qbit restore history is unavailable; continuing with the active network`,
              error
            )
            return undefined
          }
        })
      )
      const activity = observations.filter(
        (observation): observation is QbitPqcSignatureActivity => observation !== undefined
      )
      const observedSignatures = activity.reduce(
        (total, observation) => total + observation.observedSignatures,
        0
      )
      if (!Number.isSafeInteger(observedSignatures)) {
        throw new Error('qbit signature activity exceeds the safe counter range')
      }
      const floorSource = activity.some(observation => observation.floorSource === 'address-stats')
        ? 'address-stats'
        : 'history'
      // The sum is the floor the keyring applies, so statistics floors that
      // each stay below the warning threshold must not reach it together.
      if (floorSource === 'address-stats') {
        try {
          assertQbitStatsFloorBelowWarningThreshold(
            observedSignatures,
            `qbit account ${account.index} floors summed across networks`
          )
        } catch (error) {
          // The required network's own floor stays below the threshold: a
          // statistics floor is refused per address, and a history floor
          // counts the inputs of at most the read's 6,400 transactions, in
          // pages that each fit the 64 MiB response cap. So an optional
          // network's share took the sum there. That share stays in the sum
          // while its network answers, since leaving it out would
          // under-advance the shared counter; the refusal shows both shares
          // so the user can tell which one to act on.
          const shares = observers.map(({ name, required }, index) => ({
            name,
            required,
            observation: observations[index],
          }))
          const refusal = qbitSummedFloorRefusal(account.index, shares)
          if (refusal === undefined) throw error
          const counts = shares
            .map(({ name, observation }) => {
              return `${name} ${observation?.observedSignatures} (${observation?.floorSource})`
            })
            .join(' and ')
          log.warn(
            `qbit restore floor for account ${account.index} summed across ${counts} reaches the warning threshold; signing stays locked`,
            error
          )
          throw new Error(refusal)
        }
      }
      return {
        // Testnet4 and regtest share a derivation path and therefore a PQC
        // counter. Summing is conservative if the same spend appears on both
        // chains: over-advancing a counter is safe, while under-advancing is not.
        observedSignatures,
        hasActivity: activity.some(observation => observation.hasActivity),
        floorSource,
      }
    }
  }

  /**
   * Reconstruct PQC signature-counter floors for every Qbit keyring still
   * gated by a pending restore. Clears the signing gate on success; on failure
   * the gate stays closed and the caller may retry.
   */
  runQbitRestoreFloorScan = (options?: { lookahead?: number }) =>
    this.enqueueChainStateChange(() => this.performQbitRestoreFloorScan(options))

  /**
   * Same-HD-path Qbit networks whose histories may inform a restore floor
   * scan. The scan sends every derived address and script to each listed
   * endpoint, so the local regtest sibling joins only when the loopback
   * capability (browser permission, acknowledgement and verified service
   * identity) is available right now — the same gate every entry into regtest
   * passes. Without it, a Testnet4 restore would hand wallet identifiers to
   * whatever is listening on the loopback port and let that service influence
   * the observed floor. Regtest as the *active* chain already passed the gate
   * on entry and stays the required observer.
   */
  private resolveQbitRestoreFloorScanChainTypes = async (
    chainType: ChainType
  ): Promise<readonly ChainType[]> => {
    const candidates = qbitChainTypesSharingHdPath(chainType)
    if (
      chainType === ChainType.QBIT_REGTEST ||
      !candidates.includes(ChainType.QBIT_REGTEST) ||
      !regtestAccessService.isSupported()
    ) {
      return candidates
    }
    let available = false
    try {
      available = (await regtestAccessService.refresh({ verify: true })).state === 'available'
    } catch (error) {
      log.warn(
        '[WalletController] Regtest capability check failed; omitting regtest history from the floor scan',
        summarizeError(error)
      )
    }
    return available
      ? candidates
      : candidates.filter(candidate => candidate !== ChainType.QBIT_REGTEST)
  }

  /**
   * Scans every keyring still waiting for its floors. `ownScanOf`, a
   * wallet's anchor pubkey, makes the summary's concurrent-use fields that
   * wallet's alone (a restore reports on the wallet it added, not on other
   * wallets still pending); the counts and floor sources stay those of every
   * scanned keyring. By anchor, not by object: a lock and unlock during the
   * restore replaces the keyring objects.
   */
  private performQbitRestoreFloorScan = async (
    options?: { lookahead?: number },
    ownScanOf?: string
  ) => {
    const chainType = this.getChainType()
    const qbitNetwork = chainTypeToQbitNetworkName(chainType)
    const networks = (await this.resolveQbitRestoreFloorScanChainTypes(chainType)).map(
      candidate => ({
        client: this.getQbitApiClient(candidate) as unknown as QbitPqcHistoryClient,
        name: chainTypeToQbitNetworkName(candidate),
        // The active chain is authoritative for completing this restore.
        // Same-path sibling histories improve the floor when reachable, but a
        // local development endpoint must not permanently gate a production
        // Testnet4 restore.
        required: candidate === chainType,
      })
    )
    const observe = this.observeQbitAccountActivityForNetworks(networks)

    const pendingKeyrings = keyringService.keyrings.filter(
      keyring => keyring.type === KeyringType.QbitHdKeyring && keyring.pqcFloorsPending === true
    )
    const scans: {
      floors: { observedCounter: number; counterProvenance: string }[]
      floorSources: QbitRestoreFloorSourceRecord[]
      gapIndexesWithActivity: number[]
      possibleConcurrentInstance: boolean
    }[] = []
    const scannedAnchors: string[] = []
    const failures: unknown[] = []
    for (const keyring of pendingKeyrings) {
      const [firstAccount] = await keyring.getAccounts()
      if (!firstAccount) continue
      try {
        scans.push(
          await keyringService.restorePqcSignatureCounterFloors(
            firstAccount,
            observe,
            options?.lookahead === undefined ? undefined : { lookahead: options.lookahead }
          )
        )
        scannedAnchors.push(firstAccount.toLowerCase())
      } catch (error) {
        // Isolate per-keyring failures so one unreachable history cannot keep
        // every other pending keyring sign-locked; the failed keyring's gate
        // stays closed and the aggregate error below preserves retry semantics.
        failures.push(error)
      }
    }
    if (failures.length > 0) {
      const first = failures[0]
      throw first instanceof Error
        ? first
        : new Error(`qbit restore floor scan failed for ${failures.length} keyring(s)`)
    }

    const floors = scans.flatMap(scan => scan.floors)
    const ownAnchor = ownScanOf?.toLowerCase()
    const concurrencyScans =
      ownAnchor !== undefined
        ? scans.filter((_scan, index) => scannedAnchors[index] === ownAnchor)
        : scans
    return {
      network: qbitNetwork,
      keyringsScanned: scans.length,
      accountsScanned: floors.length,
      totalObservedSignatures: floors.reduce((sum, floor) => sum + floor.observedCounter, 0),
      restoredFloorCount: floors.filter(floor => floor.counterProvenance === 'restored-floor')
        .length,
      floorSources: scans.flatMap(scan => scan.floorSources),
      gapIndexesWithActivity: [
        ...new Set(concurrencyScans.flatMap(scan => scan.gapIndexesWithActivity)),
      ],
      possibleConcurrentInstance: concurrencyScans.some(scan => scan.possibleConcurrentInstance),
    }
  }

  /** True while any Qbit keyring refuses to sign pending restore floor reconstruction. */
  getQbitRestoreFloorsPending = async (): Promise<boolean> => {
    return keyringService.keyrings.some(
      keyring => keyring.type === KeyringType.QbitHdKeyring && keyring.pqcFloorsPending === true
    )
  }

  /**
   * True when any floor scan has ever observed activity beyond a Qbit
   * keyring's known indexes — the persisted two-live-wallets hazard hint,
   * latched even when the scan completed on a deferred (unlock/chain-switch)
   * path with no restore report open.
   */
  getQbitConcurrentInstanceHint = async (
    restored?: QbitRestoredKeyringIdentity
  ): Promise<boolean> => {
    if (restored) {
      // That wallet's own hint: another wallet's says nothing about this
      // phrase. A wallet no longer listed has none.
      let index: number
      try {
        index = await this.resolveQbitRecoverySourceIndex(restored.index, restored.anchorPubkey)
      } catch {
        return false
      }
      const keyring = keyringService.keyrings[index]
      return (
        keyring?.type === KeyringType.QbitHdKeyring && keyring.pqcConcurrentInstanceHint === true
      )
    }
    return keyringService.keyrings.some(
      keyring =>
        keyring.type === KeyringType.QbitHdKeyring && keyring.pqcConcurrentInstanceHint === true
    )
  }

  // The migration screen captures its source wallet when the user navigates
  // to it and keeps calling in with that numeric index for as long as it
  // stays mounted, while keyring removal compacts indexes underneath it. Map
  // the anchor identity captured at navigation back to a current index when
  // an operation starts instead of trusting the captured slot; callers that
  // pass no identity keep the index-only behavior.
  private resolveQbitRecoverySourceIndex = async (
    sourceKeyringIndex: number,
    sourceAnchorPubkey?: string
  ): Promise<number> => {
    if (!sourceAnchorPubkey) return sourceKeyringIndex
    const match = (await this.getKeyrings()).find(
      keyring =>
        keyring.type === KeyringType.QbitHdKeyring &&
        keyring.accounts[0]?.pubkey?.toLowerCase() === sourceAnchorPubkey.toLowerCase()
    )
    if (!match) {
      throw new Error('Qbit recovery keyring is unavailable')
    }
    return match.index
  }

  private getQbitKeyringByIndex = async (keyringIndex: number): Promise<WalletKeyring> => {
    const keyring = (await this.getKeyrings()).find(candidate => candidate.index === keyringIndex)
    if (
      !keyring ||
      keyring.type !== KeyringType.QbitHdKeyring ||
      keyring.addressType !== AddressType.P2MR ||
      !keyring.accounts[0]?.p2mr
    ) {
      throw new Error('Qbit recovery keyring is unavailable')
    }
    return keyring
  }

  getQbitRecoveryState = async (
    keyringIndex?: number,
    anchorPubkey?: string
  ): Promise<QbitRecoveryState> => {
    const keyring =
      keyringIndex === undefined
        ? await this.getCurrentKeyring()
        : await this.getQbitKeyringByIndex(
            await this.resolveQbitRecoverySourceIndex(keyringIndex, anchorPubkey)
          )
    const anchor = keyring?.accounts[0]
    if (!keyring || keyring.type !== KeyringType.QbitHdKeyring || !anchor?.p2mr) {
      return {
        status: 'clean',
        acknowledgement: 'accepted',
        counterConfidence: 'local',
        knownOnChainSignatures: 0,
      }
    }
    return keyringService.getQbitRecoveryState(
      anchor.address,
      chainTypeToQbitNetworkName(this.getChainType())
    )
  }

  confirmQbitRestoredFloorSigning = (challengeId: string): Promise<void> =>
    keyringService.confirmQbitRestoredFloorSigning(challengeId)

  releaseQbitRestoredFloorSigningChallenges = (challengeIds: readonly string[]): void =>
    keyringService.releaseQbitRestoredFloorSigningChallenges(challengeIds)

  createQbitRecoveryMigrationWallet = (data: {
    sourceKeyringIndex: number
    sourceAnchorPubkey?: string
    mnemonic: string
    hdPath: string
    passphrase: string
  }): Promise<QbitRecoveryState> =>
    this.enqueueChainStateChange(() => this.performCreateQbitRecoveryMigrationWallet(data))

  private performCreateQbitRecoveryMigrationWallet = async ({
    sourceKeyringIndex: requestedSourceIndex,
    sourceAnchorPubkey,
    mnemonic,
    hdPath,
    passphrase,
  }: {
    sourceKeyringIndex: number
    sourceAnchorPubkey?: string
    mnemonic: string
    hdPath: string
    passphrase: string
  }): Promise<QbitRecoveryState> => {
    const sourceKeyringIndex = await this.resolveQbitRecoverySourceIndex(
      requestedSourceIndex,
      sourceAnchorPubkey
    )
    const source = await this.getQbitKeyringByIndex(sourceKeyringIndex)
    const sourceAccountIndex = Math.max(
      0,
      source.accounts.findIndex(
        account => account.address === preferenceService.getCurrentAccount()?.address
      )
    )
    // The caller only reaches this path after the user backed up and
    // confirmed this mnemonic, so it must become the destination wallet.
    // Reusing a prior network's destination instead would silently discard
    // a seed the user now believes holds the migrated funds; that reuse is
    // its own explicit flow (beginQbitRecoveryMigrationToExistingDestination).
    const destination = await keyringService.createQbitMigrationKeyring({
      sourceAddress: source.accounts[0]!.address,
      mnemonic,
      hdPath: resolveHdPathForAddressType(AddressType.P2MR, hdPath, this.getChainType()),
      passphrase,
      network: chainTypeToQbitNetworkName(this.getChainType()),
    })
    keyringService.removePreMnemonics()
    this.assignNewKeyringIdentity(destination.destinationKeyringIndex)

    // Creating the destination must not silently move the active account away
    // from the recovered source before its migration review is complete.
    const refreshedSource = await this.getQbitKeyringByIndex(sourceKeyringIndex)
    await this.selectKeyring(refreshedSource, sourceAccountIndex)
    return this.getQbitRecoveryState(sourceKeyringIndex)
  }

  beginQbitRecoveryMigrationToExistingDestination = (data: {
    sourceKeyringIndex: number
    sourceAnchorPubkey?: string
  }): Promise<QbitRecoveryState> =>
    this.enqueueChainStateChange(() =>
      this.performBeginQbitRecoveryMigrationToExistingDestination(data)
    )

  private performBeginQbitRecoveryMigrationToExistingDestination = async ({
    sourceKeyringIndex: requestedSourceIndex,
    sourceAnchorPubkey,
  }: {
    sourceKeyringIndex: number
    sourceAnchorPubkey?: string
  }): Promise<QbitRecoveryState> => {
    const sourceKeyringIndex = await this.resolveQbitRecoverySourceIndex(
      requestedSourceIndex,
      sourceAnchorPubkey
    )
    const source = await this.getQbitKeyringByIndex(sourceKeyringIndex)
    const existingDestination = await this.resolveExistingQbitRecoveryDestination(source)
    if (!existingDestination) {
      // The recorded destination no longer resolves (e.g. deleted); the
      // caller falls back to the fresh-wallet path. The code distinguishes
      // this deliberate signal from transient begin failures, which must not
      // route the UI into the fresh-seed flow.
      throw new WalletError(
        ErrorCodes.QBIT_RECOVERY_DESTINATION_UNAVAILABLE,
        'Qbit recovery migration destination is unavailable'
      )
    }
    await keyringService.beginQbitRecoveryMigrationToExistingDestination({
      sourceAddress: source.accounts[0]!.address,
      network: chainTypeToQbitNetworkName(this.getChainType()),
      destinationPubkey: existingDestination.anchor.pubkey,
      destinationAddress: existingDestination.anchor.address,
    })
    return this.getQbitRecoveryState(sourceKeyringIndex)
  }

  /**
   * Locate the destination wallet a prior network's migration recorded, by
   * anchor identity rather than stored index (re-deriving under the recorded
   * network's coin type when the active chain differs). Returns undefined
   * when no other network recorded a destination, or the recorded wallet no
   * longer exists or is not a healthy non-restored Qbit wallet — the caller
   * then falls back to creating a fresh destination.
   */
  private resolveExistingQbitRecoveryDestination = async (
    source: WalletKeyring
  ): Promise<{ keyring: WalletKeyring; anchor: Account } | undefined> => {
    const sourceAnchor = source.accounts[0]
    if (!sourceAnchor) return undefined
    const state = await keyringService.getQbitRecoveryVaultState(sourceAnchor.address)
    if (!state?.networks) return undefined
    const activeNetwork = chainTypeToQbitNetworkName(this.getChainType())
    const currentKeyrings = await this.getKeyrings()
    for (const network of Object.keys(state.networks) as (keyof typeof state.networks)[]) {
      const migration = network === activeNetwork ? undefined : state.networks[network]?.migration
      if (!migration) continue
      let destinationIndex: number | undefined
      try {
        destinationIndex = await this.resolveQbitMigrationDestinationIndex(
          migration,
          currentKeyrings
        )
      } catch {
        continue
      }
      if (destinationIndex === undefined || destinationIndex === source.index) continue
      const destination = currentKeyrings.find(candidate => candidate.index === destinationIndex)
      const destinationAnchor = destination?.accounts[0]
      const raw = keyringService.keyrings[destinationIndex]
      if (
        !destination ||
        destination.type !== KeyringType.QbitHdKeyring ||
        !destinationAnchor?.p2mr ||
        !raw ||
        raw.pqcRestoredFromMnemonic === true ||
        raw.pqcFloorsPending === true ||
        raw.getQbitRecoveryState?.() !== undefined
      ) {
        continue
      }
      return { keyring: destination, anchor: destinationAnchor }
    }
    return undefined
  }

  private assertQbitRecoveryMigrationPlanIntent = (
    account: Account,
    plan: QbitRecoveryMigrationPlanVault
  ) => {
    if (!account.p2mr) {
      throw new Error('Qbit recovery migration account is unavailable')
    }
    const psbt = qbitPsbtFromHex(plan.psbtHex)
    const decoded = decodeQbitPsbt(psbt)
    const expectedSourceScript = account.p2mr.scriptPubKey.toLowerCase()
    const expectedDestinationScript = qbitBytesToHex(
      addressToScriptPk(plan.destinationAddress, this.getNetworkType())
    )
    const fee = Number(decoded.fee)
    const valid =
      decoded.inputs.length > 0 &&
      decoded.inputs.every(
        input =>
          input.sequence === QBIT_P2MR_RBF_SEQUENCE &&
          input.witnessUtxo !== undefined &&
          qbitBytesToHex(input.witnessUtxo.scriptPubKey) === expectedSourceScript
      ) &&
      decoded.outputs.length === 1 &&
      qbitBytesToHex(decoded.outputs[0]!.scriptPubKey) === expectedDestinationScript &&
      Number(decoded.outputs[0]!.value) === plan.amount &&
      Number.isSafeInteger(fee) &&
      fee === plan.fee
    if (!valid) {
      throw new Error('Qbit recovery migration transaction does not match the reviewed intent')
    }
    return { psbt, decoded }
  }

  /**
   * Trust derivation, not the vault record: the plan's pay-to address must be
   * the destination keyring's own account at the plan's destination index
   * (version-1 consolidated plans implicitly paid the anchor, index 0), derived
   * for the migration's network right now.
   */
  private assertQbitRecoveryMigrationPlanDestination = async (
    migration: QbitRecoveryMigrationVault,
    plan: QbitRecoveryMigrationPlanVault,
    destinationKeyringIndex: number
  ): Promise<void> => {
    const destinationIndex = plan.destinationIndex ?? 0
    const destinationRaw = keyringService.keyrings[destinationKeyringIndex]
    const derived = await destinationRaw?.getQbitReceiveAccount?.(destinationIndex)
    const expectedPubkey = (plan.destinationPubkey ?? migration.destinationPubkey).toLowerCase()
    if (
      !derived ||
      derived.pubkey?.toLowerCase() !== expectedPubkey ||
      derived.addresses?.[migration.network] !== plan.destinationAddress
    ) {
      throw new Error('Qbit recovery migration destination does not match its derivation')
    }
  }

  /** Derivation index of a displayed P2MR account, from its recorded path. */
  private qbitP2mrDerivationIndex(account: Account): number {
    const segment = account.p2mr?.path?.split('/').pop()
    const index =
      segment !== undefined && /^\d+$/.test(segment) ? Number.parseInt(segment, 10) : NaN
    if (!Number.isInteger(index) || index < 0) {
      throw new Error('Qbit recovery migration account is unavailable')
    }
    return index
  }

  private qbitRecoveryMigrationToSignData = async (
    sourceKeyring: WalletKeyring,
    state: QbitRecoveryNetworkVaultState,
    plan: QbitRecoveryMigrationPlanVault,
    destinationKeyringIndex: number
  ): Promise<ToSignData> => {
    const migration = state.migration
    const account = sourceKeyring.accounts.find(
      candidate =>
        candidate.address === plan.sourceAddress &&
        candidate.pubkey.toLowerCase() === plan.sourcePubkey.toLowerCase()
    )
    if (!migration || !account?.p2mr) {
      throw new Error('Qbit recovery migration account is unavailable')
    }
    await this.assertQbitRecoveryMigrationPlanDestination(migration, plan, destinationKeyringIndex)
    const { psbt, decoded } = this.assertQbitRecoveryMigrationPlanIntent(account, plan)
    const inputCount = decoded.inputs.length
    const leafHash = qbitBytesToHex(
      p2mrLeafHash(P2MR_LEAF_VERSION_V1, qbitHexToBytes(account.p2mr.leafScript))
    )
    const qbitP2mrSigningKeys = Array.from({ length: inputCount }, (_value, inputIndex) => ({
      inputIndex,
      publicKey: account.pubkey,
      leafHash,
    }))
    const signatureBudget = await keyringService.preflightP2mrPsbtSigning(
      account.address,
      {
        psbt,
        keys: qbitSigningKeysFromSerializable(qbitP2mrSigningKeys),
      },
      // The migration screen re-preflights every prepared plan on each poll;
      // scoping reuse to the plan keeps polling from minting challenges to
      // capacity while still giving unrelated requests their own challenge.
      { reuseScope: `qbit-recovery-migration:${plan.id}` }
    )
    const qbitRecoveryMigration: QbitRecoveryMigrationSigningData = {
      sourceKeyringIndex: sourceKeyring.index,
      destinationKeyringIndex,
      network: migration.network,
      planId: plan.id,
      sourceAddress: plan.sourceAddress,
      destinationAddress: plan.destinationAddress,
      ...(plan.destinationIndex !== undefined
        ? { destinationIndex: plan.destinationIndex }
        : {}),
    }
    return {
      psbtHex: plan.psbtHex,
      toSignInputs: qbitP2mrSigningKeys.map(key => ({
        index: key.inputIndex,
        publicKey: key.publicKey,
      })),
      qbitP2mrSigningKeys,
      signatureBudget,
      autoFinalized: true,
      estimatedFee: plan.fee,
      qbitRecoveryMigration,
      action: {
        name: t('qbit_recovery_migration_action'),
        description: t('qbit_recovery_migration_consequence'),
        details: [
          {
            label: t('to'),
            value: plan.destinationAddress,
            type: PsbtActionDetailType.ADDRESS,
          },
          {
            label: t('amount'),
            value: plan.amount,
            type: PsbtActionDetailType.SATOSHIS,
          },
          {
            label: t('network_fee'),
            value: plan.fee,
            type: PsbtActionDetailType.SATOSHIS,
          },
        ],
        type: PsbtActionType.CUSTOM,
      },
    }
  }

  private loadQbitRecoveryMigration = async (sourceKeyringIndex: number) => {
    const sourceKeyring = await this.getQbitKeyringByIndex(sourceKeyringIndex)
    const anchor = sourceKeyring.accounts[0]!
    const network = chainTypeToQbitNetworkName(this.getChainType())
    const vaultState = (await keyringService.getQbitRecoveryVaultState(
      anchor.address
    )) as QbitRecoveryVaultState
    const state = vaultState?.networks?.[network] as QbitRecoveryNetworkVaultState
    if (!state?.migration || (state.status !== 'migrating' && state.status !== 'migrated')) {
      throw new Error('Qbit recovery migration is unavailable')
    }
    // The record's key is authoritative, but the inner network field must
    // agree before any plan built for another chain can be touched.
    if (state.migration.network !== network) {
      throw new Error('Qbit recovery migration is unavailable')
    }
    const publicState = await keyringService.getQbitRecoveryState(anchor.address, network)
    const destinationKeyringIndex = publicState.migration?.destinationKeyringIndex
    if (destinationKeyringIndex === undefined) {
      throw new Error('Fresh Qbit migration wallet is unavailable')
    }
    const destination = await this.getQbitKeyringByIndex(destinationKeyringIndex)
    if (
      !destination.accounts.some(
        account =>
          account.address === state.migration!.destinationAddress &&
          account.pubkey.toLowerCase() === state.migration!.destinationPubkey.toLowerCase()
      )
    ) {
      throw new Error('Fresh Qbit migration wallet is unavailable')
    }
    return { sourceKeyring, anchor, network, state, destination, destinationKeyringIndex }
  }

  // Kept as an instance seam so migration safety logic stays testable against
  // simulated protected coverage; production coverage always comes from the
  // chain-verified classifier, never from an unsupported asset endpoint.
  private getQbitProtectedAssetCoverage = async (
    outpoints: readonly QbitOutpoint[]
  ): Promise<QbitProtectedAssetCoverage> =>
    classifyQbitProtectedAssetCoverage(this.getQbitApiClient(this.getChainType()), outpoints)

  private toQbitRecoveryUnspentOutputs(account: Account, utxos: readonly UTXO[]): UnspentOutput[] {
    return utxos.map(utxo => ({
      txid: utxo.txid,
      vout: utxo.vout,
      satoshis: utxo.satoshis,
      scriptPk: utxo.scriptPk,
      addressType: utxo.addressType,
      pubkey: account.pubkey,
    }))
  }

  /**
   * Inputs for one source account's sweep plans, in batches that each fit one
   * standard transaction. The inputs fill the fewest batches that hold them,
   * spread so the batches are even in value as well as in size. Inputs worth
   * no more than the fee they add are left out. A batch too small to pay a
   * dust output is dropped and its inputs fill any room left in the others,
   * or form full batches of their own; whatever cannot pay a dust output
   * stays in the source for a later pass.
   */
  private selectQbitRecoverySweepBatches(
    account: Account,
    utxos: readonly UnspentOutput[],
    destinationAddress: string,
    feeRate: number
  ): UnspentOutput[][] {
    if (!account.p2mr || utxos.length === 0) return []
    if (!utxos.every(utxo => isQbitRecoverySweepInput(account, utxo))) {
      throw new Error('Qbit recovery migration UTXO data is invalid')
    }

    const shape = {
      outputScriptLengths: [addressToScriptPk(destinationAddress, this.getNetworkType()).length],
      leafScriptLength: qbitHexToBytes(account.p2mr.leafScript).length,
      controlBlockLength: buildControlBlock(P2MR_LEAF_VERSION_V1, []).length,
      feeRate,
    }
    const inputFee = qbitP2mrInputFee(shape)
    const worthSweeping = sortQbitCoinsByValue(utxos).filter(utxo => utxo.satoshis > inputFee)
    const maxInputCount = qbitP2mrMaxStandardInputCount(shape)
    if (worthSweeping.length === 0 || maxInputCount === 0) return []
    const batchCount = Math.ceil(worthSweeping.length / maxInputCount)
    const batches = Array.from({ length: batchCount }, () => ({
      utxos: [] as UnspentOutput[],
      net: 0,
    }))
    // Each input, largest first, joins the batch with room whose value so far
    // is lowest, so a run of small outputs is spread over batches that can pay
    // a dust output instead of being grouped into one that cannot.
    for (const utxo of worthSweeping) {
      const target = batches
        .filter(batch => batch.utxos.length < maxInputCount)
        .reduce((lowest, batch) => (batch.net < lowest.net ? batch : lowest))
      target.utxos.push(utxo)
      target.net += utxo.satoshis - inputFee
    }
    const paysDust = (batch: readonly UnspentOutput[]) => {
      const totalInput = batch.reduce((sum, utxo) => sum + utxo.satoshis, 0)
      if (!Number.isSafeInteger(totalInput)) {
        throw new Error('Qbit recovery migration balance is invalid')
      }
      const { fee } = estimateQbitP2mrTransaction({ ...shape, inputCount: batch.length })
      return totalInput - fee >= QBIT_P2MR_DUST
    }
    const kept = batches.map(batch => batch.utxos).filter(paysDust)
    // Each input adds more than its fee, so a dropped batch's inputs still
    // raise the output of any kept batch with room. Those that do not fit
    // are grouped largest first into full batches; these shrink in value, so
    // once one cannot pay a dust output none after it can.
    const spare = sortQbitCoinsByValue(
      batches
        .map(batch => batch.utxos)
        .filter(batch => !kept.includes(batch))
        .flat()
    )
    let next = 0
    for (; next < spare.length; next += 1) {
      const target = kept.find(batch => batch.length < maxInputCount)
      if (!target) break
      target.push(spare[next]!)
    }
    for (; next < spare.length; next += maxInputCount) {
      const batch = spare.slice(next, next + maxInputCount)
      if (!paysDust(batch)) break
      kept.push(batch)
    }
    return kept
  }

  /**
   * A recovery source's classified outputs, or why they are unknown: the
   * explorer will not list them, and their history is too long to read them
   * from, or, with `deferIncompleteHistory`, could not be read in full
   * through the read's own retries. Such a source is never planned or counted
   * as swept, so its funds keep the migration open. A history too long is
   * planned once the explorer lists the source again, which takes its
   * operator raising the limit, since consolidating does not end the refusal
   * (#169); one not read in full is read again by the next pass. Any other
   * failure still fails the pass.
   */
  private readQbitRecoverySourceUtxos = async (
    client: QbitWalletApiClient,
    address: string,
    {
      deferIncompleteHistory,
      facts,
    }: {
      deferIncompleteHistory: boolean
      /** The pass's place among the clears (`beginQbitOutputsRead`), taken when it was asked for. */
      facts?: QbitFundingFactsView
    }
  ): Promise<QbitClassifiedUtxos | QbitRecoveryDeferredSource> => {
    try {
      return await getQbitAddressUtxosClassifiedPastLimit(client, address, {
        fundingTxReads: this.qbitFundingTxReads,
        ...(facts ? { facts } : {}),
      })
    } catch (error) {
      if (error instanceof QbitUtxoHistoryTooLargeError) {
        return { address, reason: 'history_too_large', maxTransactions: error.maxTransactions }
      }
      // Only the history read, past the listing limit, fails this way.
      if (deferIncompleteHistory && isQbitSnapshotUnstableError(error)) {
        return { address, reason: 'history_incomplete' }
      }
      throw error
    }
  }

  /**
   * Whether a plan's transaction fits the standard weight once signed. Every
   * plan input is a single-key P2MR spend from its source account, so the
   * exact size follows from the input and output counts.
   */
  private qbitRecoveryPlanIsStandardSize(plan: QbitRecoveryMigrationPlanVault): boolean {
    let decoded: ReturnType<typeof decodeQbitPsbt>
    try {
      decoded = decodeQbitPsbt(qbitPsbtFromHex(plan.psbtHex))
    } catch {
      // Malformed plans are refused by the intent check before any signing.
      return true
    }
    if (decoded.inputs.length === 0 || decoded.outputs.length === 0) return true
    return isQbitStandardTxSize(qbitP2mrFinalizedVsize(decoded))
  }

  private qbitRecoveryUtxosNeedMigration(
    account: Account,
    utxos: readonly UnspentOutput[],
    destinationAddress: string
  ): boolean {
    if (utxos.length === 0) return false
    if (!account.p2mr) return true
    // A read-only check: an output the sweep would refuse needs attention,
    // as an unreadable source does. Only the sweep itself refuses.
    if (!utxos.every(utxo => isQbitRecoverySweepInput(account, utxo))) return true
    return (
      this.selectQbitRecoverySweepBatches(
        account,
        utxos,
        destinationAddress,
        QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE
      ).length > 0
    )
  }

  private assertQbitRecoveryAddressDiscoveryComplete(state: QbitRecoveryNetworkVaultState): void {
    if (!state.addressDiscoveryComplete) {
      throw new Error('Qbit recovery address discovery is incomplete')
    }
  }

  /**
   * Resume a truncated restore discovery for a migrating source. A rescan
   * that ends on a complete trailing gap persists discovery completeness so
   * migration can archive; newly discovered activity instead activates those
   * accounts so later passes can sweep them before completion is reconsidered.
   */
  private resumeQbitRecoveryAddressDiscovery = async (
    sourceKeyringIndex: number
  ): Promise<{ discoveredNewAccounts: boolean }> => {
    const chainType = this.getChainType()
    const network = chainTypeToQbitNetworkName(chainType)
    const rawKeyring = keyringService.keyrings[sourceKeyringIndex]
    if (!rawKeyring?.getQbitReceiveAccount) {
      throw new Error('Qbit recovery address discovery is incomplete')
    }
    const sourceKeyring = await this.getQbitKeyringByIndex(sourceKeyringIndex)
    const anchor = sourceKeyring.accounts[0]!
    const deriveAddresses = async (count: number): Promise<string[]> => {
      const addresses: string[] = []
      for (let index = 0; index < count; index += 1) {
        const account = await rawKeyring.getQbitReceiveAccount!(index)
        const address = account?.addresses?.[network]
        if (!address) {
          throw new Error(`derived qbit account is missing a ${network} address`)
        }
        addresses.push(address)
      }
      return addresses
    }

    const discovery = await discoverQbitActiveIndexes(
      this.getQbitApiClient(chainType),
      deriveAddresses,
      {
        maxIndexes: Math.max(
          DEFAULT_QBIT_RESTORE_MAX_INDEXES,
          sourceKeyring.accounts.length + DEFAULT_QBIT_RESTORE_GAP_LIMIT
        ),
      }
    )

    const discoveredNewAccounts = discovery.highestActiveIndex + 1 > sourceKeyring.accounts.length
    if (discoveredNewAccounts) {
      // Newly discovered accounts may carry spent history, and activation
      // seeds them with a zero counter floor. Sign-lock the source before
      // activating them so nothing can sign from that default until the
      // rescan below reconstructs and persists their real floors.
      await keyringService.rearmQbitRestoreFloorsForKeyring(anchor.address)
      while ((await rawKeyring.getAccounts()).length < discovery.highestActiveIndex + 1) {
        await keyringService.addNewAccount(rawKeyring)
      }
    }
    if (discovery.activeIndexes.length > 0) {
      await keyringService.recordQbitReceiveActivity(
        anchor.pubkey,
        network,
        discovery.activeIndexes
      )
    }
    if (!discovery.truncated) {
      await keyringService.completeQbitRecoveryAddressDiscovery(anchor.address, network)
    }
    if (discoveredNewAccounts) {
      await this.performQbitRestoreFloorScan()
    }
    return { discoveredNewAccounts }
  }

  // Sweep plans are signed once and afterwards only rebroadcast
  // byte-for-byte, and the migrating-wallet signing gate blocks the ordinary
  // fee-bump flow; a plan priced at the relay floor could therefore stay
  // unmineable indefinitely whenever the clearing rate is higher. New plans
  // take the live normal estimate, but never less than
  // QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE (1 bit/vB), deliberately above
  // the 0.25 bits/vB relay floor: a live quote below 1 bit/vB says only that
  // the mempool is quiet now. Without an estimate a plan takes that 1 bit/vB,
  // which is also the rate the wallet sends at without one.
  private resolveQbitRecoveryMigrationFeeRate = async (): Promise<number> => {
    try {
      const feeSummary = await this.getFeeSummary()
      const normalFeeRate = feeSummary.list[1]?.feeRate
      if (isQbitFeeRateWithinPolicy(normalFeeRate)) {
        return Math.max(normalFeeRate, QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE)
      }
    } catch {
      // Without an estimate the plan takes the migration's own rate below.
    }
    return QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE
  }

  prepareQbitRecoveryMigration = async (
    sourceKeyringIndex: number,
    feeRate?: number,
    sourceAnchorPubkey?: string
  ): Promise<QbitRecoveryMigrationPreparation> =>
    this.enqueueChainStateChange(() =>
      this.performPrepareQbitRecoveryMigration(sourceKeyringIndex, feeRate, sourceAnchorPubkey)
    )

  private performPrepareQbitRecoveryMigration = async (
    requestedSourceIndex: number,
    feeRate?: number,
    sourceAnchorPubkey?: string
  ): Promise<QbitRecoveryMigrationPreparation> => {
    // The pass's place among the clears of what was read of funding
    // transactions, taken before its first await: a lock or a keyring
    // removal during it leaves its later reads of sources keeping nothing.
    const facts = this.beginQbitOutputsRead()
    const sourceKeyringIndex = await this.resolveQbitRecoverySourceIndex(
      requestedSourceIndex,
      sourceAnchorPubkey
    )
    const { sourceKeyring, anchor, network, state, destination, destinationKeyringIndex } =
      await this.loadQbitRecoveryMigration(sourceKeyringIndex)
    if (state.status === 'migrated') {
      return { state: await this.getQbitRecoveryState(sourceKeyringIndex), toSignDatas: [] }
    }

    // A plan prepared before sweeps were split into standard-size batches can
    // exceed the standard weight, which no node relays and the keyring will
    // not sign. Unsigned, it has spent nothing. It is never offered for
    // signing; once every other plan is done its inputs are planned again
    // below in batches, and it leaves the vault in the same write that stores
    // them, so a pass that fails first keeps it and the destination account
    // its source reserved.
    const oversizedPlans = state.migration!.plans.filter(
      plan => plan.status === 'prepared' && !this.qbitRecoveryPlanIsStandardSize(plan)
    )
    const oversizedPlanIds = new Set(oversizedPlans.map(plan => plan.id))
    const incompletePlans = state.migration!.plans.filter(
      plan => plan.status !== 'confirmed' && !oversizedPlanIds.has(plan.id)
    )
    if (incompletePlans.length > 0) {
      const prepared = incompletePlans
        .filter(plan => plan.status === 'prepared')
        .slice(0, QBIT_RECOVERY_MIGRATION_PREFLIGHT_BATCH_SIZE)
      return {
        state: await this.getQbitRecoveryState(sourceKeyringIndex),
        toSignDatas: await this.openQbitRecoveryMigrationSignatureBatches(
          await Promise.all(
            prepared.map(plan =>
              this.qbitRecoveryMigrationToSignData(
                sourceKeyring,
                state,
                plan,
                destinationKeyringIndex
              )
            )
          )
        ),
      }
    }
    const keptPlans = state.migration!.plans.filter(plan => !oversizedPlanIds.has(plan.id))

    const resolvedFeeRate = feeRate ?? (await this.resolveQbitRecoveryMigrationFeeRate())
    if (!resolvedFeeRate || !Number.isFinite(resolvedFeeRate) || resolvedFeeRate <= 0) {
      throw new Error('Unable to determine a valid fee rate.')
    }
    // A rate the caller gives is held to the migration's own floor too. The
    // wallet's fee policy, which every plan's send-all checks, now goes down
    // to the 0.25 bits/vB relay floor and so no longer refuses it.
    if (
      resolvedFeeRate < QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE ||
      resolvedFeeRate > QBIT_MAX_FEE_RATE
    ) {
      throw new RangeError(
        `feeRate must be between ${QBIT_RECOVERY_MIGRATION_RELAY_FEE_RATE} and ${QBIT_MAX_FEE_RATE} bits/vB`
      )
    }

    const destinationRawKeyring = keyringService.keyrings[destinationKeyringIndex]
    if (!destinationRawKeyring?.getQbitReceiveAccount) {
      throw new Error('Fresh Qbit migration wallet is unavailable')
    }

    const newPlans: QbitRecoveryMigrationPlanVault[] = []
    const allocatedPlanIds = new Set(state.migration!.plans.map(plan => plan.id))
    // Per-account sweep: each funded source account pays its own destination
    // account, never a shared address a common destination would use to
    // publicly link every source account. Destination indexes are allocated
    // contiguously rather than copied from the source: only funded accounts
    // produce plans, so source history can carry funds at an index (say 50)
    // far beyond the last *funded* predecessor, and a standard gap-limit
    // restore of the fresh seed would stop scanning before reaching a copy of
    // that index. Each plan records the source→destination mapping. A source
    // account that already has a persisted plan keeps its destination account
    // (reopened migrations must not scatter one source across destinations)
    // while a restore reaches it, and indexes the destination's receive ledger
    // already handed out or already carrying on-chain activity are not paid a
    // fresh sweep — a sweep landing on a shared receive address would defeat
    // single-use hygiene from the other side.
    const receiveLedger = destinationRawKeyring.getQbitReceiveState?.(network)
    const ledgerKnownIndexes = new Set<number>([
      ...(receiveLedger?.issuedIndexes ?? []),
      ...(receiveLedger?.usedIndexes ?? []),
    ])
    const occupiedDestinationIndexes = new Set<number>(ledgerKnownIndexes)
    const pairedDestinationIndexes = new Map<string, number>()
    // Indexes a restore scan can anchor on: observed on-chain activity plus
    // every planned sweep — a migration only completes once each plan
    // confirms, so planned indexes will carry activity. Issued-but-unfunded
    // receive intents deliberately stay out: they leave no on-chain trace for
    // a scan of the bare seed to extend past.
    const fundedDestinationIndexes = new Set<number>(receiveLedger?.usedIndexes ?? [])
    // Neither of these extends the reach. An index a dropped oversized plan had
    // reserved is paid from no other source, but its own may not pay it. An
    // unconfirmed payment can still drop out.
    const reservedDestinationIndexes = new Set<number>()
    const unconfirmedDestinationIndexes = new Set<number>()
    for (const plan of keptPlans) {
      // Version-1 consolidated plans without a recorded index paid the anchor,
      // so their source is already publicly linked to destination index 0.
      occupiedDestinationIndexes.add(plan.destinationIndex ?? 0)
      fundedDestinationIndexes.add(plan.destinationIndex ?? 0)
      pairedDestinationIndexes.set(plan.sourcePubkey, plan.destinationIndex ?? 0)
    }
    // A source whose oversized plan is being dropped keeps the destination
    // account that plan reserved, so its batches do not burn a fresh index.
    // The gap fallback never hands it to another source, and it counts as
    // funded once those batches are planned.
    for (const plan of oversizedPlans) {
      if (pairedDestinationIndexes.has(plan.sourcePubkey)) continue
      occupiedDestinationIndexes.add(plan.destinationIndex ?? 0)
      reservedDestinationIndexes.add(plan.destinationIndex ?? 0)
      pairedDestinationIndexes.set(plan.sourcePubkey, plan.destinationIndex ?? 0)
    }
    const nextDestinationIndex = (): number => {
      let candidate = 0
      while (occupiedDestinationIndexes.has(candidate)) candidate += 1
      const lastRestorable = lastQbitRestoreIndex(fundedDestinationIndexes)
      if (candidate <= lastRestorable) return candidate
      // A full gap of issued but unfunded indexes lies below the candidate, so
      // a restore of the fresh seed would stop before a sweep there. Fund the
      // oldest such index instead: reusing a handed-out receive address costs
      // single-use hygiene once, an undiscoverable sweep forfeits the funds
      // in every later restore. The lowest unfunded index always sits within
      // the restore's reach (everything below it is funded), and once it is
      // funded the following allocations anchor on it and proceed
      // contiguously. Prefer not to pay the address currently presented on
      // screen.
      const unpaid = [...occupiedDestinationIndexes]
        .filter(
          index => !fundedDestinationIndexes.has(index) && !reservedDestinationIndexes.has(index)
        )
        .sort((left, right) => left - right)
      // With none within reach, as once all 100 indexes a restore scans are
      // funded, the sweep goes past them, to the lowest unpaid index, issued
      // or not, the nearest one to where Add Account looks after a restore.
      const reachable = unpaid.filter(index => index <= lastRestorable)
      const choices =
        reachable.length > 0
          ? reachable
          : [...unpaid, candidate].sort((left, right) => left - right)
      // An index with an unconfirmed payment comes last, as a second one links
      // the two, but still before any past the reach: if the payments within
      // it dropped out, a restore would stop there.
      const unused = choices.filter(index => !unconfirmedDestinationIndexes.has(index))
      return unused.find(index => index !== receiveLedger?.currentIndex) ?? unused[0] ?? choices[0]!
    }
    const readDestinationActivity = async (): Promise<void> => {
      const client = this.getQbitApiClient(this.getChainType())
      const activities = await Promise.all(
        destination.accounts.map(async ({ p2mr }) => ({
          index: p2mr!.hkdf.index,
          activity: await readQbitAddressActivity(client, p2mr!.addresses[network]),
        }))
      )
      for (const { index, activity } of activities) {
        if (activity === 'none') continue
        occupiedDestinationIndexes.add(index)
        if (activity === 'confirmed') fundedDestinationIndexes.add(index)
        else unconfirmedDestinationIndexes.add(index)
      }
    }
    let destinationActivity: Promise<void> | undefined
    const destinationIndexFor = async (sourcePubkey: string): Promise<number> => {
      const paired = pairedDestinationIndexes.get(sourcePubkey)
      // A plan made before the restore's reach was checked can have paired the
      // source with an index past it. Paying a second destination links the
      // two; paying that one again would hide the funds from every restore of
      // the fresh seed. The pairing stays when no lower index is left, or none
      // that a restore scans.
      const keepsPaired = (): boolean =>
        paired !== undefined &&
        (paired <= lastQbitRestoreIndex(fundedDestinationIndexes) ||
          nextDestinationIndex() >= Math.min(paired, DEFAULT_QBIT_RESTORE_MAX_INDEXES))
      if (keepsPaired()) return paired!
      // The ledger learns of a payment only when Receive is opened on the
      // destination, so an index paid since would be taken for unpaid.
      destinationActivity ??= readDestinationActivity()
      await destinationActivity
      return keepsPaired() ? paired! : nextDestinationIndex()
    }
    let hasDeferredFunds = false
    const deferredSources: QbitRecoveryDeferredSource[] = []
    for (const account of sourceKeyring.accounts) {
      if (!account.p2mr) continue
      const sourceIndex = this.qbitP2mrDerivationIndex(account)
      const sourcePubkey = account.pubkey.toLowerCase()
      // The sweep's inputs are classified on this network; the builder
      // below refuses them if the wallet has moved to another one since.
      const utxoChain = this.getChainType()
      const classifiedUtxos = await this.readQbitRecoverySourceUtxos(
        this.getQbitApiClient(utxoChain),
        account.address,
        { deferIncompleteHistory: true, facts }
      )
      if ('reason' in classifiedUtxos) {
        // Its outputs are unknown, so none of them is planned and the
        // migration stays open. The other sources are planned as usual.
        hasDeferredFunds = true
        deferredSources.push(classifiedUtxos)
        continue
      }
      // Immature coinbase rewards cannot enter a sweep plan yet, but they are
      // still source funds: keep the migration open until they mature.
      hasDeferredFunds ||= classifiedUtxos.immature.length > 0
      // An unconfirmed parent can be evicted or replaced, which would strand
      // the immutable signed sweep spending it as permanently `gone` with no
      // conflicting spend for recovery to detect. Only confirmed outputs
      // enter durable plans; pending ones keep the migration open instead.
      hasDeferredFunds ||= classifiedUtxos.unconfirmedSpendable.length > 0
      const rawUtxos = classifiedUtxos.spendable
      const protectedAssetCoverage = await this.getQbitProtectedAssetCoverage(rawUtxos)
      if (protectedAssetCoverage.assetCount > 0) {
        // The code is the UI contract; the message is a log-only fallback.
        throw new WalletError(
          ErrorCodes.QBIT_RECOVERY_PROTECTED_ASSETS,
          'Protected assets must be moved separately before archiving this wallet'
        )
      }
      const confirmedUtxos = classifiedUtxos.confirmedSpendable
      if (confirmedUtxos.length === 0) continue
      const utxos = this.toQbitRecoveryUnspentOutputs(account, confirmedUtxos)
      const availableUtxos = await this.excludeGuardedQbitUtxos(
        utxoChain,
        account.address,
        utxos
      )
      // One plan per batch: an account holding more outputs than one standard
      // transaction can spend is swept by several plans to the same destination.
      // Every destination's script is as long as the anchor's, so the batches
      // are known before the source needs a destination of its own.
      const batches = this.selectQbitRecoverySweepBatches(
        account,
        availableUtxos,
        state.migration!.destinationAddress,
        resolvedFeeRate
      )
      if (batches.length === 0) {
        hasDeferredFunds ||= this.qbitRecoveryUtxosNeedMigration(
          account,
          utxos,
          state.migration!.destinationAddress
        )
        continue
      }
      let destinationIndex: number
      try {
        destinationIndex = await destinationIndexFor(sourcePubkey)
      } catch (error) {
        // Its choice would be a guess, so the source waits for a later pass.
        // The ones that need no choice are planned as usual.
        log.warn('[WalletController] Qbit migration could not read the new wallet', error)
        hasDeferredFunds = true
        deferredSources.push({ address: account.address, reason: 'destination_unread' })
        continue
      }
      const destinationAccount = await destinationRawKeyring.getQbitReceiveAccount(destinationIndex)
      const destinationAddress = destinationAccount?.addresses?.[network]
      const destinationPubkey = destinationAccount?.pubkey?.toLowerCase()
      if (typeof destinationAddress !== 'string' || typeof destinationPubkey !== 'string') {
        throw new Error('Fresh Qbit migration wallet has no destination account')
      }
      for (const selectedUtxos of batches) {
        const toSignData = await this.createSendAllQbitPsbtForAccount(
          {
            to: destinationAddress,
            feeRate: resolvedFeeRate,
            qbitUtxos: selectedUtxos,
            qbitUtxoChain: utxoChain,
            qbitUtxoAddress: account.address,
            enableRBF: true,
          },
          account,
          {
            preflight: false,
            reservationsAlreadyFiltered: true,
          }
        )
        const fee = toSignData.estimatedFee
        if (!Number.isSafeInteger(fee) || !fee || fee <= 0) {
          throw new Error('Qbit recovery migration fee is unavailable')
        }
        const preparedPsbt = decodeQbitPsbt(qbitPsbtFromHex(toSignData.psbtHex))
        const amount =
          preparedPsbt.outputs.length === 1 ? Number(preparedPsbt.outputs[0]!.value) : NaN
        if (!Number.isSafeInteger(amount) || amount <= 0) {
          throw new Error('Qbit recovery migration amount is unavailable')
        }
        const planIdPrefix = `${sourcePubkey}:`
        let nextPlanSequence = 0n
        for (const existingPlan of [...state.migration!.plans, ...newPlans]) {
          if (
            existingPlan.sourcePubkey !== sourcePubkey ||
            !existingPlan.id.startsWith(planIdPrefix)
          ) {
            continue
          }
          const suffix = existingPlan.id.slice(planIdPrefix.length)
          if (!/^\d+$/.test(suffix)) continue
          const candidate = BigInt(suffix) + 1n
          if (candidate > nextPlanSequence) nextPlanSequence = candidate
        }
        let planId = `${planIdPrefix}${nextPlanSequence}`
        while (allocatedPlanIds.has(planId)) {
          nextPlanSequence += 1n
          planId = `${planIdPrefix}${nextPlanSequence}`
        }
        if (planId.length > 200) {
          throw new Error('Qbit recovery migration plan identifier is unavailable')
        }
        allocatedPlanIds.add(planId)
        occupiedDestinationIndexes.add(destinationIndex)
        fundedDestinationIndexes.add(destinationIndex)
        pairedDestinationIndexes.set(sourcePubkey, destinationIndex)
        newPlans.push({
          id: planId,
          sourcePubkey,
          sourceAddress: account.address,
          destinationAddress,
          amount,
          fee,
          psbtHex: toSignData.psbtHex,
          status: 'prepared',
          sourceIndex,
          destinationIndex,
          destinationPubkey,
        })
      }
    }

    if (newPlans.length === 0) {
      const client = this.getQbitApiClient(this.getChainType())
      const hasPendingSpenders = (
        await Promise.all(
          sourceKeyring.accounts.map(account =>
            qbitAddressHasUnconfirmedSpends(client, account.address)
          )
        )
      ).some(Boolean)
      if (hasDeferredFunds || hasPendingSpenders) {
        return {
          state: await this.getQbitRecoveryState(sourceKeyringIndex),
          toSignDatas: [],
          deferredSources,
        }
      }
      let completionState = state
      if (!completionState.addressDiscoveryComplete) {
        const { discoveredNewAccounts } =
          await this.resumeQbitRecoveryAddressDiscovery(sourceKeyringIndex)
        if (discoveredNewAccounts) {
          return {
            state: await this.getQbitRecoveryState(sourceKeyringIndex),
            toSignDatas: [],
            deferredSources,
          }
        }
        completionState = (await keyringService.getQbitRecoveryVaultState(anchor.address))
          ?.networks?.[network] as QbitRecoveryNetworkVaultState
      }
      this.assertQbitRecoveryAddressDiscoveryComplete(completionState)
      if (oversizedPlanIds.size > 0) {
        // Nothing is left to sweep, so no batch replaces them.
        await keyringService.replaceQbitRecoveryMigrationPlans(anchor.address, network, keptPlans)
      }
      // The scans above verified completion on-chain (no sweepable UTXOs, no
      // protected assets, no pending spenders), which is what allows archiving
      // past a plan record that lost a malformed entry.
      const completed = await keyringService.markQbitRecoveryMigrated(anchor.address, network, {
        allowIncompletePlanRecord: true,
      })
      await this.activateQbitMigrationDestination(completed)
      return { state: completed, toSignDatas: [], deferredSources }
    }

    // Activate destination accounts up to the highest allocated destination
    // index so the recorded mapping is visible in the destination wallet.
    // Batched plans of one source share its destination index.
    const newDestinationIndexes = [...new Set(newPlans.map(plan => plan.destinationIndex!))]
    const highestDestinationIndex = Math.max(...newDestinationIndexes)
    while ((await destinationRawKeyring.getAccounts()).length <= highestDestinationIndex) {
      await keyringService.addNewAccount(destinationRawKeyring)
    }
    const destinationAnchor = await destinationRawKeyring.getQbitReceiveAccount(0)
    if (typeof destinationAnchor?.pubkey !== 'string') {
      throw new Error('Fresh Qbit migration wallet is unavailable')
    }

    // The destination receive-ledger reservations and the plans that pay them
    // commit as one vault write: reserving first would durably burn the
    // indexes if the conflict check or plan persistence threw, and enough
    // burned indexes would walk later allocations past the window a standard
    // gap-limit restore of the fresh seed scans. The receive flow still never
    // hands out an address a sweep is about to pay — the combined mutation
    // holds the receive-intent lock and re-checks the ledger before
    // committing.
    const planOutpoints = newPlans.flatMap(plan => qbitPsbtOutpoints(qbitPsbtFromHex(plan.psbtHex)))
    // An oversized plan whose source yielded no batch this pass (its outputs
    // guarded by a recent spend, say) stays, so the source keeps its
    // destination account until its batches are planned.
    const replannedSources = new Set(newPlans.map(plan => plan.sourcePubkey))
    const remainingPlans = state.migration!.plans.filter(
      plan => !oversizedPlanIds.has(plan.id) || !replannedSources.has(plan.sourcePubkey)
    )
    const nextState = await this.runWithNoQbitInputConflict(
      this.getChainType(),
      planOutpoints,
      () =>
        keyringService.replaceQbitRecoveryMigrationPlansWithDestinationReservations(
          anchor.address,
          network,
          [...remainingPlans, ...newPlans],
          {
            anchor: destinationAnchor.pubkey,
            // Indexes the destination ledger tracked when allocation started
            // are deliberate reuses (paired re-sweeps, gap-bound fallbacks);
            // everything else must still be fresh at commit time.
            reserveIndexes: newDestinationIndexes.filter(
              index => !ledgerKnownIndexes.has(index)
            ),
            reuseIndexes: newDestinationIndexes.filter(index => ledgerKnownIndexes.has(index)),
          }
        )
    )
    const persistedState = (await keyringService.getQbitRecoveryVaultState(anchor.address))
      ?.networks?.[network] as QbitRecoveryNetworkVaultState
    return {
      state: nextState,
      toSignDatas: await this.openQbitRecoveryMigrationSignatureBatches(
        await Promise.all(
          newPlans
            .slice(0, QBIT_RECOVERY_MIGRATION_PREFLIGHT_BATCH_SIZE)
            .map(plan =>
              this.qbitRecoveryMigrationToSignData(
                sourceKeyring,
                persistedState,
                plan,
                destinationKeyringIndex
              )
            )
        )
      ),
      deferredSources,
    }
  }

  /**
   * Open one signature batch for each source key's plans among those a
   * review shows, and mark each plan with it. The review's sign button signs
   * them one after another, each with the budget it was prepared with
   * before any signed, so each plan after the first from a key finds the
   * signatures of the plans before it spent, which only their batch
   * accepts. A key with one plan needs none. A plan signed elsewhere in
   * between is still refused. The review prepares its plans again each time
   * it is shown, which reopens the same batch while nothing signed; see
   * keyringService.openQbitRecoveryMigrationSigningBatch for when it closes.
   */
  private openQbitRecoveryMigrationSignatureBatches = async (
    toSignDatas: ToSignData[]
  ): Promise<ToSignData[]> => {
    const plansBySource = new Map<string, ToSignData[]>()
    for (const toSignData of toSignDatas) {
      const sourceAddress = toSignData.qbitRecoveryMigration!.sourceAddress
      plansBySource.set(sourceAddress, [...(plansBySource.get(sourceAddress) ?? []), toSignData])
    }
    const createdBatchIds: string[] = []
    try {
      for (const [sourceAddress, plans] of plansBySource) {
        if (plans.length < 2) continue
        const batch = await keyringService.openQbitRecoveryMigrationSigningBatch(
          sourceAddress,
          plans.map(plan => ({
            psbt: qbitPsbtFromHex(plan.psbtHex),
            keys: qbitSigningKeysFromSerializable(plan.qbitP2mrSigningKeys!),
            approvedBudget: plan.signatureBudget!,
          }))
        )
        if (batch.created) createdBatchIds.push(batch.id)
        plans.forEach((plan, index) => {
          plan.qbitSignatureBatch = { id: batch.id, index, budget: { ...batch.budget } }
        })
      }
    } catch (error) {
      // The review this preparation would have shown is not shown, so no
      // batch it opened stays open. One it reopened is still another
      // review's, which may be signing from it.
      keyringService.releaseP2mrPsbtSigningBatches(createdBatchIds)
      throw error
    }
    return toSignDatas
  }

  private validateQbitRecoveryMigrationSigning = async (
    binding: QbitRecoveryMigrationSigningData,
    toSignData: ToSignData
  ): Promise<{
    account: Account
    anchorAddress: string
    network: QbitReceiveNetworkName
    plan: QbitRecoveryMigrationPlanVault
  }> => {
    const { sourceKeyring, anchor, network, state, destinationKeyringIndex } =
      await this.loadQbitRecoveryMigration(binding.sourceKeyringIndex)
    if (state.status !== 'migrating') {
      throw new Error('Qbit recovery migration is not active')
    }
    const migration = state.migration!
    const plan = migration.plans.find(candidate => candidate.id === binding.planId)
    const account = sourceKeyring.accounts.find(
      candidate => candidate.address === binding.sourceAddress
    )
    if (
      !plan ||
      plan.status !== 'prepared' ||
      !account?.p2mr ||
      binding.destinationKeyringIndex !== destinationKeyringIndex ||
      binding.network !== migration.network ||
      binding.sourceAddress !== plan.sourceAddress ||
      binding.destinationAddress !== plan.destinationAddress ||
      binding.destinationIndex !== plan.destinationIndex ||
      toSignData.psbtHex.toLowerCase() !== plan.psbtHex
    ) {
      throw new Error('Qbit recovery migration signing data changed after review')
    }
    await this.assertQbitRecoveryMigrationPlanDestination(migration, plan, destinationKeyringIndex)
    const { decoded } = this.assertQbitRecoveryMigrationPlanIntent(account, plan)
    const expectedLeafHash = qbitBytesToHex(
      p2mrLeafHash(P2MR_LEAF_VERSION_V1, qbitHexToBytes(account.p2mr.leafScript))
    )
    const signingKeys = toSignData.qbitP2mrSigningKeys || []
    const signingInputs = toSignData.toSignInputs || []
    if (
      signingKeys.length !== decoded.inputs.length ||
      signingInputs.length !== decoded.inputs.length ||
      signingKeys.some(
        (key, index) =>
          key.inputIndex !== index ||
          key.publicKey.toLowerCase() !== plan.sourcePubkey ||
          key.leafHash.toLowerCase() !== expectedLeafHash ||
          key.hashType !== undefined
      ) ||
      signingInputs.some(
        (input, index) =>
          input.index !== index || input.publicKey?.toLowerCase() !== plan.sourcePubkey
      )
    ) {
      throw new Error('Qbit recovery migration signing plan is incomplete')
    }
    return { account, anchorAddress: anchor.address, network, plan }
  }

  private activateQbitMigrationDestination = async (state: QbitRecoveryState): Promise<void> => {
    if (state.status !== 'migrated' || !state.migration) return
    const migration = state.migration
    const destination = await this.getQbitKeyringByIndex(migration.destinationKeyringIndex)
    // Per-account sweeps pay each funded source its own destination account,
    // so the index-0 anchor may have received nothing. Land on the
    // lowest-index destination account a sweep actually paid; the anchor
    // remains for version-1 consolidated plans and sweep-less archives.
    const activationAddress =
      migration.plans
        .filter(plan => plan.destinationIndex !== undefined)
        .sort((a, b) => a.destinationIndex! - b.destinationIndex!)[0]?.destinationAddress ??
      migration.destinationAddress
    const accountIndex = destination.accounts.findIndex(
      account => account.address === activationAddress
    )
    if (accountIndex < 0) throw new Error('Fresh Qbit migration destination is unavailable')
    await this.selectKeyring(destination, accountIndex)
  }

  advanceQbitRecoveryMigration = async (
    sourceKeyringIndex: number,
    sourceAnchorPubkey?: string
  ): Promise<QbitRecoveryState> =>
    this.enqueueChainStateChange(() =>
      this.performAdvanceQbitRecoveryMigration(sourceKeyringIndex, sourceAnchorPubkey)
    )

  private performAdvanceQbitRecoveryMigration = async (
    requestedSourceIndex: number,
    sourceAnchorPubkey?: string
  ): Promise<QbitRecoveryState> => {
    // As for `performPrepareQbitRecoveryMigration`.
    const facts = this.beginQbitOutputsRead()
    const sourceKeyringIndex = await this.resolveQbitRecoverySourceIndex(
      requestedSourceIndex,
      sourceAnchorPubkey
    )
    let { sourceKeyring, anchor, network, state } =
      await this.loadQbitRecoveryMigration(sourceKeyringIndex)
    if (state.status === 'migrated') {
      const reorged: string[] = []
      for (const plan of state.migration!.plans) {
        if (!plan.txid) continue
        const lifecycle = await this.getQbitTxLifecycleStatus(plan.txid)
        if (lifecycle.state !== 'confirmed') reorged.push(plan.id)
      }
      const newlyReceived = await Promise.all(
        (await this.getQbitKeyringByIndex(sourceKeyringIndex)).accounts.map(async account => {
          const client = this.getQbitApiClient(this.getChainType())
          // Outputs too many to read may be new funds: the migration reopens,
          // and its preparation reports the source. A read that only did not
          // settle is no such evidence, so it fails the check, and nothing
          // reopens.
          const classifiedUtxos = await this.readQbitRecoverySourceUtxos(client, account.address, {
            deferIncompleteHistory: false,
            facts,
          })
          if ('reason' in classifiedUtxos) {
            return { account, unreadable: true as const }
          }
          const rawUtxos = classifiedUtxos.spendable
          return {
            account,
            protectedAssetCount: (await this.getQbitProtectedAssetCoverage(rawUtxos)).assetCount,
            hasUnconfirmedSpends: await qbitAddressHasUnconfirmedSpends(client, account.address),
            hasImmatureFunds: classifiedUtxos.immature.length > 0,
            utxos: this.toQbitRecoveryUnspentOutputs(account, rawUtxos),
          }
        })
      )
      const needsMigration = newlyReceived.some(
        received =>
          'unreadable' in received ||
          received.protectedAssetCount > 0 ||
          received.hasUnconfirmedSpends ||
          received.hasImmatureFunds ||
          this.qbitRecoveryUtxosNeedMigration(
            received.account,
            received.utxos,
            state.migration!.destinationAddress
          )
      )
      if (reorged.length === 0 && !needsMigration) {
        const completed = await this.getQbitRecoveryState(sourceKeyringIndex)
        await this.activateQbitMigrationDestination(completed)
        return completed
      }
      await keyringService.reopenQbitRecoveryMigration(anchor.address, network, reorged)
      ;({ sourceKeyring, anchor, network, state } =
        await this.loadQbitRecoveryMigration(sourceKeyringIndex))
    }

    const plansToReplan = new Set<string>()
    for (const plan of state.migration!.plans) {
      if (plan.status === 'prepared') continue
      if (!plan.txid || !plan.signedPsbtHex) {
        throw new Error('Signed Qbit recovery migration data is incomplete')
      }
      let lifecycle = await this.getQbitTxLifecycleStatus(plan.txid)
      let planStatus = plan.status
      if (planStatus === 'confirmed' && lifecycle.state !== 'confirmed') {
        await keyringService.updateQbitRecoveryMigrationPlan(anchor.address, network, plan.id, {
          status: 'broadcast',
          signedPsbtHex: plan.signedPsbtHex,
          txid: plan.txid,
        })
        // Fall through with the downgraded status so a transaction that was
        // reorged out entirely is rebroadcast in this same pass.
        planStatus = 'broadcast'
      }
      if ((planStatus === 'signed' || planStatus === 'broadcast') && lifecycle.state === 'gone') {
        try {
          const broadcastTxid = await this.pushTx(plan.signedPsbtHex)
          if (
            typeof broadcastTxid === 'string' &&
            broadcastTxid.toLowerCase() !== plan.txid.toLowerCase()
          ) {
            throw new Error('Qbit recovery migration broadcast returned a different transaction')
          }
        } catch (error) {
          lifecycle = await this.getQbitTxLifecycleStatus(plan.txid)
          if (lifecycle.state === 'gone') {
            // A plan over the standard weight (signed before sweeps were
            // split into batches) can never relay, whatever this attempt's
            // error was: the node refuses it as `tx-size`, or the explorer
            // refuses the request body first. A plan is only ever rebroadcast
            // byte-for-byte, so every later attempt would fail too: retire it
            // and let the next prepare plan its inputs again in batches.
            if (
              isQbitTxSizeBroadcastRejection(error) ||
              !this.qbitRecoveryPlanIsStandardSize(plan)
            ) {
              plansToReplan.add(plan.id)
              continue
            }
            const account = sourceKeyring.accounts.find(
              candidate =>
                candidate.address === plan.sourceAddress &&
                candidate.pubkey.toLowerCase() === plan.sourcePubkey.toLowerCase()
            )
            if (!account?.p2mr) {
              throw new Error('Qbit recovery migration account is unavailable')
            }
            const { psbt } = this.assertQbitRecoveryMigrationPlanIntent(account, plan)
            const spentOutpoints = await observeQbitPqcSpentOutpoints(
              this.getQbitApiClient(this.getChainType()),
              plan.sourceAddress,
              account.p2mr.scriptPubKey
            )
            const planOutpoints = qbitPsbtOutpoints(psbt)
            const hasConflictingSpend = planOutpoints.some(input => {
              const spendingTxid = spentOutpoints.get(`${input.txid.toLowerCase()}:${input.vout}`)
              return spendingTxid !== undefined && spendingTxid !== plan.txid!.toLowerCase()
            })
            // A funding parent reorged out and replaced leaves no spender
            // evidence for its outputs, yet the sweep spending them can never
            // confirm; without this check the permanently failing rebroadcast
            // would pin the incomplete plan forever and block re-planning. An
            // input whose funding transaction no longer exists retires the
            // plan like a conflicting spend does — whatever the source holds
            // now is re-planned by the next prepare, and funds that resurface
            // after archival reopen the migration through the migrated-state
            // rescan.
            let hasVanishedInput = false
            if (!hasConflictingSpend) {
              for (const input of planOutpoints) {
                if (spentOutpoints.has(`${input.txid.toLowerCase()}:${input.vout}`)) continue
                if ((await this.getQbitTxLifecycleStatus(input.txid)).state === 'gone') {
                  hasVanishedInput = true
                  break
                }
              }
            }
            if (!hasConflictingSpend && !hasVanishedInput) throw error
            plansToReplan.add(plan.id)
            continue
          }
        }
        lifecycle = await this.getQbitTxLifecycleStatus(plan.txid)
      }
      if (planStatus === 'signed' && lifecycle.state !== 'gone') {
        await keyringService.updateQbitRecoveryMigrationPlan(anchor.address, network, plan.id, {
          status: 'broadcast',
          signedPsbtHex: plan.signedPsbtHex,
          txid: plan.txid,
        })
        if (lifecycle.state === 'confirmed') {
          await keyringService.updateQbitRecoveryMigrationPlan(anchor.address, network, plan.id, {
            status: 'confirmed',
            signedPsbtHex: plan.signedPsbtHex,
            txid: plan.txid,
          })
        }
      } else if (planStatus === 'broadcast' && lifecycle.state === 'confirmed') {
        await keyringService.updateQbitRecoveryMigrationPlan(anchor.address, network, plan.id, {
          status: 'confirmed',
          signedPsbtHex: plan.signedPsbtHex,
          txid: plan.txid,
        })
      }
    }

    state = (await keyringService.getQbitRecoveryVaultState(anchor.address))?.networks?.[
      network
    ] as QbitRecoveryNetworkVaultState
    if (plansToReplan.size > 0) {
      if (!state.migration) {
        throw new Error('Qbit recovery migration is unavailable')
      }
      await keyringService.replaceQbitRecoveryMigrationPlans(
        anchor.address,
        network,
        state.migration.plans.filter(plan => !plansToReplan.has(plan.id))
      )
      return this.getQbitRecoveryState(sourceKeyringIndex)
    }
    if (state.migration?.plans.every(plan => plan.status === 'confirmed')) {
      const remaining = await Promise.all(
        (await this.getQbitKeyringByIndex(sourceKeyringIndex)).accounts.map(async account => {
          const client = this.getQbitApiClient(this.getChainType())
          const classifiedUtxos = await this.readQbitRecoverySourceUtxos(client, account.address, {
            deferIncompleteHistory: true,
            facts,
          })
          // A source whose outputs it cannot read is not swept yet;
          // preparation reports it.
          if ('reason' in classifiedUtxos) {
            return { account, unreadable: true as const }
          }
          const rawUtxos = classifiedUtxos.spendable
          return {
            account,
            protectedAssetCount: (await this.getQbitProtectedAssetCoverage(rawUtxos)).assetCount,
            // An in-flight spender (e.g. a reviewed protected-asset move that
            // is not tracked as a migration plan) hides its inputs from the
            // UTXO scan, so archiving must wait until it confirms or is
            // evicted and returns those inputs to the scan.
            hasUnconfirmedSpends: await qbitAddressHasUnconfirmedSpends(client, account.address),
            // Immature coinbase rewards are excluded from the sweepable set,
            // yet archiving with them present would strand source funds.
            hasImmatureFunds: classifiedUtxos.immature.length > 0,
            utxos: this.toQbitRecoveryUnspentOutputs(account, rawUtxos),
          }
        })
      )
      if (
        remaining.every(
          left =>
            !('unreadable' in left) &&
            left.protectedAssetCount === 0 &&
            !left.hasUnconfirmedSpends &&
            !left.hasImmatureFunds &&
            !this.qbitRecoveryUtxosNeedMigration(
              left.account,
              left.utxos,
              state.migration!.destinationAddress
            )
        )
      ) {
        if (!state.addressDiscoveryComplete) {
          const { discoveredNewAccounts } =
            await this.resumeQbitRecoveryAddressDiscovery(sourceKeyringIndex)
          if (discoveredNewAccounts) {
            return this.getQbitRecoveryState(sourceKeyringIndex)
          }
          state = (await keyringService.getQbitRecoveryVaultState(anchor.address))?.networks?.[
            network
          ] as QbitRecoveryNetworkVaultState
          if (!state?.migration) {
            throw new Error('Qbit recovery migration is unavailable')
          }
        }
        this.assertQbitRecoveryAddressDiscoveryComplete(state)
        // The remaining-funds scan just verified completion on-chain, which is
        // what allows archiving past a plan record that lost a malformed entry.
        const completed = await keyringService.markQbitRecoveryMigrated(anchor.address, network, {
          allowIncompletePlanRecord: true,
        })
        await this.activateQbitMigrationDestination(completed)
        return completed
      }
    }
    return this.getQbitRecoveryState(sourceKeyringIndex)
  }

  private enqueueQbitReceiveOperation = <T>(operation: () => Promise<T>): Promise<T> => {
    let result: T
    return this.enqueueChainStateChange(async () => {
      result = await operation()
    }).then(() => result!)
  }

  /** The derivation indexes of a Qbit wallet's accounts that have activity, read live. */
  private readQbitUsedIndexes = async (
    accounts: Account[],
    network: QbitReceiveNetworkName
  ): Promise<number[]> => {
    const [activeGroup] = await this.findActiveAddressGroups([
      {
        type: AddressType.P2MR,
        address_arr: accounts.map(account => account.p2mr?.addresses[network] || ''),
        pubkey_arr: accounts.map(account => account.pubkey),
      },
    ])
    const activeAddresses = new Set(activeGroup?.address_arr || [])
    return accounts
      .filter(account => {
        const address = account.p2mr?.addresses[network]
        return Boolean(address && activeAddresses.has(address))
      })
      .map(account => account.p2mr!.hkdf.index)
  }

  /**
   * The indexes of a Qbit wallet that recovery migrations pay. Every plan
   * records the address it pays. A migration into this wallet, recognized by
   * its anchor, also records each plan's index (version-1 plans paid the
   * anchor, index 0). That covers an index this keyring has not derived, or
   * whose reservation its ledger lacks, as after the destination wallet is
   * removed and its seed imported again.
   */
  private qbitSweepIndexes = (
    accounts: readonly Account[],
    network: QbitReceiveNetworkName
  ): Set<number> => {
    const anchor = accounts[0]!
    const anchorPubkey = anchor.pubkey.toLowerCase()
    const anchorAddress = anchor.p2mr!.addresses[network]
    const sweepIndexes = new Set<number>()
    for (const other of keyringService.keyrings) {
      const migration: QbitRecoveryMigrationVault | undefined =
        other.getQbitRecoveryState?.()?.networks?.[network]?.migration
      if (!migration) continue
      const intoThisWallet =
        migration.destinationPubkey?.toLowerCase() === anchorPubkey &&
        migration.destinationAddress === anchorAddress
      for (const plan of migration.plans ?? []) {
        if (intoThisWallet) sweepIndexes.add(plan.destinationIndex ?? 0)
        const paid = accounts.find(
          account => account.p2mr?.addresses[network] === plan.destinationAddress
        )
        if (paid) sweepIndexes.add(paid.p2mr!.hkdf.index)
      }
    }
    return sweepIndexes
  }

  private loadQbitReceiveContext = async (
    refreshActivity: boolean,
    previousActivityStatus: QbitReceiveState['activityStatus'] = 'cached'
  ): Promise<QbitReceiveControllerContext> => {
    const chainType = this.getChainType()
    const network = chainTypeToQbitNetworkName(chainType)
    const keyring = await this.getCurrentKeyring()
    if (!keyring || keyring.type !== KeyringType.QbitHdKeyring) {
      throw new Error(t('not_supported'))
    }
    // Read the selection after getCurrentKeyring, which can repair it, and
    // before the activity check, so the check at the end of this read sees a
    // change made while it waited.
    const selectedPubkey = preferenceService.getCurrentAccount()?.pubkey
    const anchor = keyring.accounts[0]
    if (!anchor?.p2mr) {
      throw new Error('P2MR receive metadata is unavailable')
    }
    // Match the selection the way getCurrentAccount does: by public key,
    // falling back to the first account.
    const selected = keyring.accounts.find(account => account.pubkey === selectedPubkey) ?? anchor

    let ledger = (await keyringService.getQbitReceiveState(
      anchor.pubkey,
      network
    )) as QbitReceiveIntentLedger
    let activityStatus = previousActivityStatus
    if (refreshActivity) {
      let observedUsedIndexes: number[] | undefined
      try {
        observedUsedIndexes = await this.readQbitUsedIndexes(keyring.accounts, network)
        activityStatus = 'live'
      } catch (error) {
        log.warn('[WalletController] Qbit receive activity refresh failed; using vault cache', error)
      }

      if (this.getChainType() !== chainType) {
        throw new Error('Qbit network changed while preparing the receive screen')
      }
      if (observedUsedIndexes) {
        const newlyObserved = observedUsedIndexes.filter(
          index => !ledger.usedIndexes.includes(index)
        )
        if (newlyObserved.length > 0) {
          await keyringService.recordQbitReceiveActivity(anchor.pubkey, network, newlyObserved)
          ledger = (await keyringService.getQbitReceiveState(
            anchor.pubkey,
            network
          )) as QbitReceiveIntentLedger
        }
      }
    }

    const addresses = keyring.accounts.map(account => {
      if (!account.p2mr) {
        throw new Error('P2MR receive metadata is unavailable')
      }
      const counter = account.p2mr.signatureCounter
      const exhausted = isQbitSignatureCounterExhausted(counter)
      return {
        index: account.p2mr.hkdf.index,
        address: account.p2mr.addresses[network],
        used: ledger.usedIndexes.includes(account.p2mr.hkdf.index),
        signatureCounter: {
          ...counter,
          state: exhausted ? ('exhausted' as const) : counter.state,
          remaining: exhausted ? 0 : counter.remaining,
        },
      }
    })
    const rawKeyring = keyringService.keyrings[keyring.index]
    const sweepIndexes = this.qbitSweepIndexes(keyring.accounts, network)
    // changeKeyring does not wait for the receive queue, so another popup can
    // select another account or wallet while this read waits. Refuse to answer
    // or act for the earlier selection.
    if (preferenceService.getCurrentAccount()?.pubkey !== selectedPubkey) {
      throw new Error(QBIT_RECEIVE_ACCOUNT_CHANGED)
    }

    return {
      network,
      keyring,
      anchor,
      ledger,
      addresses,
      selectedIndex: selected.p2mr!.hkdf.index,
      selectedPubkey,
      sweepIndexes,
      activityStatus,
      floorsPending: rawKeyring?.pqcFloorsPending === true,
      concurrentInstanceHint: rawKeyring?.pqcConcurrentInstanceHint === true,
    }
  }

  /**
   * The gap plan Receive and New Address share. It never picks an index a
   * recovery migration pays.
   */
  private planQbitReceiveGap = (context: QbitReceiveControllerContext): QbitReceiveGapPlan => {
    const issuedIndexes = new Set(context.ledger.issuedIndexes)
    return planQbitReceiveIntent(
      context.addresses.map(address => ({
        index: address.index,
        issued: issuedIndexes.has(address.index),
        used: address.used,
        exhausted: address.signatureCounter.state === 'exhausted',
      })),
      context.sweepIndexes
    )
  }

  /**
   * Receive state with the address at `shownIndex` as current: the selected
   * account's unless a caller passes another index. A used address stays
   * current and is marked used. An exhausted address cannot authorize
   * spending what it receives, and an unused one past the reach of a restore,
   * issued or not, would not be found by it, so neither is current, nor is
   * the latter listed. A recovery migration records the addresses it pays as issued; until the sweep's
   * activity shows, such an address is reserved for it and is not listed at
   * all.
   */
  private buildQbitReceiveState = (
    context: QbitReceiveControllerContext,
    shownIndex = context.selectedIndex
  ): QbitReceiveState => {
    const issuedIndexes = new Set(context.ledger.issuedIndexes)
    const gapPlan = this.planQbitReceiveGap(context)
    const shown = context.addresses.find(address => address.index === shownIndex)
    const shouldHideAddresses = context.floorsPending || context.activityStatus !== 'live'
    const reservedForSweep = (address: QbitReceiveAddressState) =>
      !address.used && context.sweepIndexes.has(address.index)
    const restorable = (address: QbitReceiveAddressState) =>
      address.used || address.index <= gapPlan.lastDiscoverableIndex
    const offerable =
      shown !== undefined &&
      shown.signatureCounter.state !== 'exhausted' &&
      !reservedForSweep(shown) &&
      restorable(shown)
    const current = !shouldHideAddresses && offerable ? shown : null
    const previous = shouldHideAddresses
      ? []
      : context.addresses
          .filter(
            address =>
              (issuedIndexes.has(address.index) || address.used) &&
              address.index !== current?.index &&
              !reservedForSweep(address) &&
              restorable(address)
          )
          .sort((left, right) => right.index - left.index)

    return {
      network: context.network,
      current,
      previous,
      gap: {
        limit: QBIT_RECEIVE_GAP_LIMIT,
        highestUsedIndex: gapPlan.highestUsedIndex,
        trailingUnusedCount: gapPlan.trailingUnusedCount,
        remainingIntentCapacity: gapPlan.remainingIntentCapacity,
        canCreate:
          !context.floorsPending && context.activityStatus === 'live' && gapPlan.nextIntent !== null,
      },
      activityStatus: context.activityStatus,
      floorsPending: context.floorsPending,
      concurrentInstanceHint: context.concurrentInstanceHint,
    }
  }

  private adoptQbitReceiveAccount = async (
    context: QbitReceiveControllerContext,
    index: number
  ): Promise<void> => {
    const accountPosition = context.keyring.accounts.findIndex(
      account => account.p2mr?.hkdf.index === index
    )
    if (accountPosition < 0) {
      throw new Error(`P2MR receive account ${index} is unavailable`)
    }
    const account = context.keyring.accounts[accountPosition]!
    const selected = preferenceService.getCurrentAccount()
    if (selected?.key === account.key && selected.address === account.address) return
    await this.selectKeyring(context.keyring, accountPosition)
    // Save the switch now rather than after the store's debounced save, so a
    // browser quit straight after New Address keeps the new account selected.
    // This is not selectKeyring's persistPreference: a failed save there
    // skips the account-change broadcast and fails New Address although the
    // switch happened. A failed save here stays queued for the debounced save.
    try {
      await preferenceService.persist()
    } catch (error) {
      log.warn('[WalletController] Failed to save the receive account selection', error)
    }
  }

  /**
   * Read the receive context again after a ledger write, with a live activity
   * check or from the vault cache. Refuse a read made for another selection:
   * this operation's index and account switch belong to the earlier one.
   */
  private reloadQbitReceiveContext = async (
    context: QbitReceiveControllerContext,
    refreshActivity: boolean
  ): Promise<QbitReceiveControllerContext> => {
    const reloaded = refreshActivity
      ? await this.loadQbitReceiveContext(true, 'cached')
      : await this.loadQbitReceiveContext(false, context.activityStatus)
    if (reloaded.selectedPubkey !== context.selectedPubkey) {
      throw new Error(QBIT_RECEIVE_ACCOUNT_CHANGED)
    }
    return reloaded
  }

  private createNextQbitReceiveIntent = async (
    context: QbitReceiveControllerContext
  ): Promise<QbitReceiveState> => {
    if (context.floorsPending) {
      throw new Error('Counter reconstruction must complete before creating a receive address')
    }
    if (context.activityStatus !== 'live') {
      throw new Error('Live activity must be checked before creating a receive address')
    }
    const gapPlan = this.planQbitReceiveGap(context)
    if (!gapPlan.nextIntent) {
      throw new Error(
        `Receive address gap limit (${QBIT_RECEIVE_GAP_LIMIT}) reached; wait for activity before creating another address`
      )
    }

    await keyringService.setQbitReceiveIntent(
      context.anchor.pubkey,
      context.network,
      gapPlan.nextIntent.index
    )
    // A mnemonic-restored keyring seeds a newly activated index with a zero
    // counter floor and restored-floor provenance even though the address may
    // carry spent history beyond the original restore gap. Sign-lock the
    // keyring and reconstruct floors before the address is exposed, mirroring
    // manual account derivation; the re-arm has to follow the intent call
    // because setQbitReceiveIntent refuses while floors are pending.
    if (
      gapPlan.nextIntent.activatesIndex &&
      keyringService.keyrings[context.keyring.index]?.pqcRestoredFromMnemonic === true
    ) {
      await keyringService.rearmQbitRestoreFloorsForKeyring(context.anchor.address)
      await this.performQbitRestoreFloorScan()
    }
    // A newly activated index was not part of the live activity check above
    // (it ran before setQbitReceiveIntent derived the account), and another
    // copy of the seed may already have used that address. Re-run the check
    // so its history lands in usedIndexes before the address is exposed;
    // starting from 'cached' keeps a failed refresh from presenting the new
    // address as live-verified.
    const refreshed = await this.reloadQbitReceiveContext(
      context,
      gapPlan.nextIntent.activatesIndex
    )
    const issued = this.buildQbitReceiveState(refreshed, gapPlan.nextIntent.index)
    // The recheck can invalidate the index this intent just issued — another
    // copy of the seed already used it, or the refresh failed and the address
    // is no longer live-verified. Only switch the wallet onto the new address
    // while it is still safe to show; otherwise stay on the selected account.
    if (issued.current?.used) {
      throw new Error('The new receive address already has activity; press New Address again')
    }
    if (issued.current?.index !== gapPlan.nextIntent.index) {
      return this.buildQbitReceiveState(refreshed)
    }
    await this.adoptQbitReceiveAccount(refreshed, gapPlan.nextIntent.index)
    return issued
  }

  getQbitReceiveState = (): Promise<QbitReceiveState> =>
    this.enqueueQbitReceiveOperation(async () =>
      this.buildQbitReceiveState(await this.loadQbitReceiveContext(true))
    )

  /**
   * Receive state for the selected account's own address. Never changes the
   * selected account and never issues another address; only
   * createQbitReceiveIntent (New Address) does. An unused address becomes the
   * ledger's current intent before it is shown, which records it as issued
   * the first time, so the gap plan counts it and a recovery migration
   * prefers not to pay it.
   */
  ensureQbitReceiveIntent = (): Promise<QbitReceiveState> =>
    this.enqueueQbitReceiveOperation(async () => {
      const context = await this.loadQbitReceiveContext(true)
      const state = this.buildQbitReceiveState(context)
      const current = state.current
      if (!current || current.used || context.ledger.currentIndex === current.index) {
        return state
      }
      await keyringService.setQbitReceiveIntent(
        context.anchor.pubkey,
        context.network,
        current.index
      )
      return this.buildQbitReceiveState(await this.reloadQbitReceiveContext(context, false))
    })

  createQbitReceiveIntent = (): Promise<QbitReceiveState> =>
    this.enqueueQbitReceiveOperation(async () =>
      this.createNextQbitReceiveIntent(await this.loadQbitReceiveContext(true))
    )

  /**
   * Mnemonic restore for Qbit wallets: gap-limit address discovery on a
   * throwaway keyring (nothing persists if it fails), then a single persisted
   * keyring covering every discovered index with signing gated, then on-chain
   * signature-counter floor reconstruction which lifts the gate. Returns a
   * recovery report for the restore UI; `floorsCompleted: false` means the
   * wallet exists but stays sign-locked until a retry succeeds.
   */
  restoreQbitKeyringWithFloors = (
    mnemonic: string,
    hdPath: string,
    passphrase: string,
    addressType: AddressType,
    options?: { gapLimit?: number; maxIndexes?: number } | null
  ) =>
    this.enqueueChainStateChange(() =>
      this.performRestoreQbitKeyringWithFloors(mnemonic, hdPath, passphrase, addressType, options)
    )

  private performRestoreQbitKeyringWithFloors = async (
    mnemonic: string,
    hdPath: string,
    passphrase: string,
    addressType: AddressType,
    options?: { gapLimit?: number; maxIndexes?: number } | null
  ) => {
    if (addressType !== AddressType.P2MR) {
      throw new Error(t('not_supported'))
    }
    const chainType = this.getChainType()
    const qbitNetwork = chainTypeToQbitNetworkName(chainType)
    const resolvedHdPath = resolveHdPathForAddressType(addressType, hdPath, chainType)
    const client = this.getQbitApiClient(chainType)

    const tmpKeyring = keyringService.createTmpKeyring(KeyringType.QbitHdKeyring, {
      mnemonic,
      activeIndexes: [],
      hdPath: resolvedHdPath,
      passphrase,
    }) as Keyring & {
      activeAccounts(indexes: number[]): void
      getQbitAccounts(): Promise<{ addresses?: Record<string, string> }[]>
    }
    const deriveAddresses = async (count: number): Promise<string[]> => {
      tmpKeyring.activeAccounts(Array.from({ length: count }, (_value, index) => index))
      const accounts = await tmpKeyring.getQbitAccounts()
      return accounts.map(account => {
        const address = account.addresses?.[qbitNetwork]
        if (!address) {
          throw new Error(`derived qbit account is missing a ${qbitNetwork} address`)
        }
        return address
      })
    }

    const discovery: QbitRestoreDiscovery = await discoverQbitActiveIndexes(
      client,
      deriveAddresses,
      options ?? undefined
    )
    const accountCount = Math.max(discovery.highestActiveIndex + 1, 1)

    const originKeyring = await keyringService.addDiscoveredQbitKeyring(
      tmpKeyring,
      accountCount,
      !discovery.truncated,
      qbitNetwork
    )
    keyringService.removePreMnemonics()
    const keyringIndex = this.addedKeyringIndex(originKeyring)
    this.assignNewKeyringIdentity(keyringIndex)
    const displayedKeyring = await keyringService.displayForKeyring(
      originKeyring,
      addressType,
      keyringIndex
    )
    const walletKeyring = this.displayedKeyringToWalletKeyring(displayedKeyring, keyringIndex)
    await this.selectKeyring(walletKeyring)
    // The report names this wallet: the selection can change in another
    // window while the floor scan below runs.
    const restoredAnchorPubkey = walletKeyring.accounts[0]?.pubkey
    const restoredKeyring = restoredAnchorPubkey
      ? { restoredKeyring: { index: keyringIndex, anchorPubkey: restoredAnchorPubkey } }
      : {}

    if (discovery.activeIndexes.length > 0) {
      // The keyring this restore added, not the last slot: another wallet
      // may have been added while the restored one was displayed and selected.
      const [anchorPubkey] = (await originKeyring.getAccounts()) || []
      if (!anchorPubkey) {
        throw new Error('restored qbit keyring is missing its anchor account')
      }
      await keyringService.recordQbitReceiveActivity(
        anchorPubkey,
        qbitNetwork,
        discovery.activeIndexes
      )
    }

    try {
      // Its own concurrent-use fields, by the anchor the scan reads too. With
      // no anchor (no account), none: never another wallet's.
      const [originAnchor] = (await originKeyring.getAccounts()) || []
      const floorScan = await this.performQbitRestoreFloorScan(undefined, originAnchor ?? '')
      if (await this.getQbitRestoreFloorsPending()) {
        // The scan resolved without lifting the gate (e.g. nothing was
        // scannable); report the restore as incomplete so the UI keeps the
        // retry affordance instead of a false success.
        log.warn('qbit restore floor scan resolved with the signing gate still closed')
        return {
          network: qbitNetwork,
          accountsRestored: accountCount,
          discovery,
          ...restoredKeyring,
          floorsCompleted: false as const,
          floorError: 'restore floor scan did not lift the signing gate',
        }
      }
      return {
        network: qbitNetwork,
        accountsRestored: accountCount,
        discovery,
        ...restoredKeyring,
        floorsCompleted: true as const,
        floorScan,
      }
    } catch (error) {
      log.warn('qbit restore floor scan failed; signing stays locked', error)
      return {
        network: qbitNetwork,
        accountsRestored: accountCount,
        discovery,
        ...restoredKeyring,
        floorsCompleted: false as const,
        floorError: error instanceof Error ? error.message : String(error),
      }
    }
  }

  // Queued with migration and other chain-state work: a migration start that
  // observed only seed-only-restored state must not interleave with this
  // removal and lose its source or destination mid-creation, so the recovery
  // check below re-reads recovery state immediately before deleting.
  removeKeyring = (keyring: WalletKeyring, options?: QbitRemoveKeyringOptions) =>
    this.enqueueChainStateChange(() => this.performRemoveKeyring(keyring, options))

  // The migration record captures the destination identity under the hd path
  // of the network the migration was created on. When another coin type is
  // active, every keyring's displayed accounts are re-derived under a
  // different path, so the recorded pubkey/address can only be recognized by
  // re-deriving each candidate's anchor account under the stored network's
  // path. Returns undefined only when every candidate was checked and none
  // matched; throws when a candidate cannot be verified, because a missed
  // match could mistake the destination wallet for an unrelated one — the
  // caller surfaces that uncertainty for user confirmation.
  private resolveQbitMigrationDestinationIndex = async (
    migration: QbitRecoveryMigrationVault,
    currentKeyrings: WalletKeyring[]
  ): Promise<number | undefined> => {
    const matchesDestination = (
      pubkey: string | undefined,
      addresses: Record<string, string> | undefined
    ) =>
      pubkey?.toLowerCase() === migration.destinationPubkey.toLowerCase() &&
      Object.values(addresses ?? {}).includes(migration.destinationAddress)

    const displayedMatch = currentKeyrings.find(
      other =>
        other.type === KeyringType.QbitHdKeyring &&
        other.accounts.some(account =>
          matchesDestination(account.pubkey, account.p2mr?.addresses)
        )
    )
    if (displayedMatch) return displayedMatch.index

    const storedHdPath = getQbitHdPathForChainType(
      migration.network === 'mainnet' ? ChainType.QBIT_MAINNET : ChainType.QBIT_TESTNET4
    )
    for (const other of currentKeyrings) {
      if (other.type !== KeyringType.QbitHdKeyring) continue
      const raw = keyringService.keyrings[other.index] as
        | (Keyring & { mnemonic?: string; xpriv?: string; passphrase?: string; hdPath?: string })
        | undefined
      // A keyring already on the stored path was covered by the displayed
      // lookup above: its anchor account is always active.
      if (!raw || raw.type !== KeyringType.QbitHdKeyring || raw.hdPath === storedHdPath) continue
      try {
        const tmpKeyring = keyringService.createTmpKeyring(KeyringType.QbitHdKeyring, {
          ...(raw.mnemonic
            ? { mnemonic: raw.mnemonic, passphrase: raw.passphrase }
            : { xpriv: raw.xpriv }),
          activeIndexes: [0],
          hdPath: storedHdPath,
        }) as Keyring & {
          getQbitAccounts(): Promise<{ pubkey?: string; addresses?: Record<string, string> }[]>
        }
        const [anchor] = await tmpKeyring.getQbitAccounts()
        if (matchesDestination(anchor?.pubkey, anchor?.addresses)) {
          return other.index
        }
      } catch (error) {
        log.warn(
          '[WalletController] Failed to verify a wallet against the recorded migration destination',
          error
        )
        throw new Error('Qbit migration destination could not be verified')
      }
    }
    return undefined
  }

  // A queued chain-state operation captures its WalletKeyring argument before
  // earlier queued work runs, so by then the captured slot may be empty (a
  // removal issued from another extension window leaves an empty keyring in
  // it) or, after a reset or a failed addition, hold an unrelated wallet.
  // Match the captured wallet back to a current keyring by its anchor account
  // identity; the captured index only breaks ties between wallets sharing an
  // anchor.
  private resolveQueuedWalletKeyring = (
    currentKeyrings: WalletKeyring[],
    captured: WalletKeyring
  ): WalletKeyring => {
    const anchor = captured.accounts[0]
    const matches = currentKeyrings.filter(candidate => {
      const candidateAnchor = candidate.accounts[0]
      if (candidate.type !== captured.type || !candidateAnchor || !anchor) return false
      return anchor.pubkey
        ? candidateAnchor.pubkey === anchor.pubkey
        : candidateAnchor.address === anchor.address
    })
    const resolved =
      matches.find(candidate => candidate.index === captured.index) ??
      (matches.length === 1 ? matches[0] : undefined)
    if (!resolved) {
      throw new Error('The selected wallet is no longer available')
    }
    return resolved
  }

  // A wallet argument from a page crosses the UI port as JSON: a missing one
  // arrives as null, and a malformed one may have no list of accounts.
  private isWalletArgument = (value: unknown): value is WalletKeyringWithStatus =>
    value !== null && typeof value === 'object' && Array.isArray((value as WalletKeyring).accounts)

  // The wallet a queued removal is for: the one in the slot the page listed
  // it in. A removal leaves an empty keyring in the slot and an addition takes
  // a new one, so slots are never reused: the same wallet found in another
  // slot was added again since (its phrase restored once more) and is not the
  // wallet the page named, and a wallet a stale read still lists in a slot
  // that is empty now is gone. A corrupted wallet is listed without accounts,
  // so there is no anchor to match it by: the wallet still listed in the
  // captured slot, under the same key and type and still without accounts, is
  // taken for it. A wallet that lists accounts now never is.
  private resolveQueuedRemovalTarget = (
    currentKeyrings: WalletKeyring[],
    captured: WalletKeyring
  ): WalletKeyring => {
    if (!this.isWalletArgument(captured)) {
      throw new Error('Unknown wallet')
    }
    const resolved = captured.accounts[0]
      ? this.resolveQueuedWalletKeyring(currentKeyrings, captured)
      : currentKeyrings.find(
          candidate =>
            candidate.index === captured.index &&
            candidate.key === captured.key &&
            candidate.type === captured.type &&
            !candidate.accounts[0]
        )
    if (
      !resolved ||
      resolved.index !== captured.index ||
      !this.isKeyringSlotInUse(resolved.index, resolved.type)
    ) {
      throw new Error('The selected wallet is no longer available')
    }
    return resolved
  }

  // The recovery record of a Qbit HD wallet, looked up by its first account.
  // A corrupted wallet lists no account yet can still be part of a migration,
  // so its record is read from the slot it was just listed in.
  private qbitRecoveryVaultStateOf = async (
    keyring: WalletKeyring
  ): Promise<QbitRecoveryVaultState | undefined> => {
    const anchor = keyring.accounts[0]
    if (anchor) {
      return anchor.p2mr ? keyringService.getQbitRecoveryVaultState(anchor.address) : undefined
    }
    const raw = keyringService.keyrings[keyring.index]
    return raw?.type === KeyringType.QbitHdKeyring ? raw.getQbitRecoveryState?.() : undefined
  }

  // Reports every way removing `target` would touch an active recovery
  // migration; an empty result means the removal is recovery-safe. These
  // reasons feed the UI's risk-confirmation step — a confirmed removal
  // proceeds over all of them, so this never permanently blocks a wallet.
  private collectQbitRecoveryRemovalReasons = async (
    target: WalletKeyring,
    currentKeyrings: WalletKeyring[]
  ): Promise<QbitRecoveryRemovalReason[]> => {
    const reasons: QbitRecoveryRemovalReason[] = []
    for (const candidate of currentKeyrings) {
      if (candidate.type !== KeyringType.QbitHdKeyring) continue
      const recovery = await this.qbitRecoveryVaultStateOf(candidate)
      if (!recovery) continue
      // Every network's lifecycle covers its own source and destination: a
      // wallet archived on one network may still be mid-migration on another.
      for (const [networkName, record] of Object.entries(recovery.networks ?? {})) {
        if (!record || (record.status !== 'migrating' && record.status !== 'migrated')) {
          continue
        }
        const status = record.status
        const migration = record.migration
        const describe = (role: QbitRecoveryRemovalReason['role']): QbitRecoveryRemovalReason => ({
          role,
          network: (migration?.network ?? networkName) as QbitReceiveNetworkName,
          status,
          ...(migration?.plans.some(
            plan => plan.status === 'signed' || plan.status === 'broadcast'
          )
            ? { hasInflightPlans: true }
            : {}),
        })
        if (candidate.index === target.index) {
          reasons.push(describe('source'))
          // A migration never sweeps a wallet to itself, so this record's
          // destination check cannot also match the target.
          continue
        }
        if (!migration) continue
        // The vault keeps the slot the destination had when the migration
        // started. A removal leaves its slot empty rather than move the
        // wallets after it, but the destination may itself have been removed
        // and its phrase restored into a new slot since, so resolve the
        // destination by its recorded keys and fall back to the persisted
        // index only when no keyring matches (that index only ever flags a
        // removal, never clears one, because a resolved identity match takes
        // precedence).
        try {
          const destinationKeyringIndex =
            (await this.resolveQbitMigrationDestinationIndex(migration, currentKeyrings)) ??
            migration.destinationKeyringIndex
          if (destinationKeyringIndex === target.index) {
            reasons.push(describe('destination'))
          }
        } catch {
          // With the destination unresolvable, the target itself may be the
          // destination: surface that uncertainty for confirmation instead of
          // failing the removal closed.
          reasons.push(describe('unverified'))
        }
      }
    }
    return reasons
  }

  /**
   * The accounts whose send plans removing `target` ends, as the plans name
   * them (network and address): those that belong to it alone. A plan
   * belongs to a wallet that signs for its account itself, as a plan's
   * account must (`AccountSignMethod.Local`): a watch-only, readonly or cold
   * wallet holds no plan, whatever address it lists, so removing one ends
   * none. And an account that another wallet of `keyrings` still holds and
   * signs for keeps its plans. A wallet that stays holds one of the removed
   * wallet's accounts only when it holds one of its keys: on the active
   * network's path a key it lists, and on the other a key derived from the
   * same phrase, which lists the same key on the active path too. So only a
   * wallet listing one of the removed wallet's keys has its accounts read,
   * as `qbitSendPlanAccountsHeldBy` reads them: a removal costs a temporary
   * keyring on the other derivation path for the removed wallet, and one
   * more for each such wallet. `underived` names the networks where either's
   * accounts could not be derived: there the removal cannot tell which
   * plans are the removed wallet's alone (see `performRemoveKeyring`).
   */
  private qbitSendPlanAccountsOf = async (
    target: WalletKeyring,
    keyrings: readonly WalletKeyringWithStatus[]
  ): Promise<QbitSendPlanAccountsRead> => {
    if (!this.signsQbitSendPlans(target)) return { accounts: [], underived: [] }
    const own = await this.qbitSendPlanAccountsHeldBy(target)
    if (own.accounts.length === 0) return own
    const underived = new Set(own.underived)
    const keys = new Set(target.accounts.map(account => account.pubkey).filter(key => key !== ''))
    const kept = new Set<string>()
    for (const other of keyrings) {
      if (
        other.index === target.index ||
        !this.isUsableKeyring(other) ||
        !this.signsQbitSendPlans(other) ||
        !this.isKeyringSlotInUse(other.index, other.type) ||
        !other.accounts.some(account => keys.has(account.pubkey))
      ) {
        continue
      }
      const held = await this.qbitSendPlanAccountsHeldBy(other)
      for (const { chain, address } of held.accounts) kept.add(`${chain}:${address}`)
      for (const chain of held.underived) underived.add(chain)
    }
    return {
      accounts: own.accounts.filter(({ chain, address }) => !kept.has(`${chain}:${address}`)),
      underived: [...underived],
    }
  }

  /** Whether `wallet` signs for its accounts itself, as a send plan's account must. */
  private signsQbitSendPlans = (wallet: Pick<WalletKeyring, 'type'>): boolean =>
    getAccountCapabilities({ type: wallet.type }).signMethod === AccountSignMethod.Local

  /**
   * Every account `target` holds on each Qbit network, as its send plans
   * name it (network and address). On the networks sharing the active
   * network's derivation path these are its listed accounts' keys, at each
   * network's address; on the others the wallet's keys differ, and are
   * derived from its keyring, which is still there, whatever is stored for
   * them: a plan's work on such a network may have stored nothing yet (a
   * start awaiting its first write, a prepare, a draft), and the removal
   * ends and waits for the work of the accounts named here only. That costs
   * a temporary keyring on the other path, deriving one key per active
   * account. Never throws: the networks whose accounts cannot be derived
   * are logged and named in `underived`.
   */
  private qbitSendPlanAccountsHeldBy = async (
    target: WalletKeyring
  ): Promise<QbitSendPlanAccountsRead> => {
    const accounts: { chain: ChainType; address: string }[] = []
    const underived: ChainType[] = []
    const add = (chain: ChainType, address: string | undefined): void => {
      if (address) accounts.push({ chain, address })
    }
    const active = this.getChainType()
    const activePath = getQbitHdPathForChainType(active)
    const others: ChainType[] = []
    for (const chain of QBIT_CHAIN_TYPES) {
      if (getQbitHdPathForChainType(chain) !== activePath) {
        others.push(chain)
        continue
      }
      for (const account of target.accounts) {
        add(chain, account.p2mr?.addresses?.[chainTypeToQbitNetworkName(chain)])
        if (chain === active) add(chain, account.address)
      }
    }
    const raw = keyringService.keyrings[target.index] as
      | (Keyring & {
          mnemonic?: string
          xpriv?: string
          passphrase?: string
          activeIndexes?: number[]
        })
      | undefined
    if (others.length === 0 || raw?.type !== KeyringType.QbitHdKeyring)
      return { accounts, underived }
    for (const hdPath of new Set(others.map(chain => getQbitHdPathForChainType(chain)))) {
      try {
        const tmpKeyring = keyringService.createTmpKeyring(KeyringType.QbitHdKeyring, {
          ...(raw.mnemonic
            ? { mnemonic: raw.mnemonic, passphrase: raw.passphrase }
            : { xpriv: raw.xpriv }),
          activeIndexes: [...(raw.activeIndexes ?? [])],
          hdPath,
        }) as Keyring & {
          getQbitAccounts(): Promise<{ addresses?: Record<string, string> }[]>
        }
        const derived = await tmpKeyring.getQbitAccounts()
        for (const chain of others) {
          if (getQbitHdPathForChainType(chain) !== hdPath) continue
          for (const account of derived) {
            add(chain, account.addresses?.[chainTypeToQbitNetworkName(chain)])
          }
        }
      } catch (error) {
        log.warn('[WalletController] Could not derive a wallet’s send plan accounts', error)
        for (const chain of others) {
          if (getQbitHdPathForChainType(chain) === hdPath) underived.push(chain)
        }
      }
    }
    return { accounts, underived }
  }

  // The risk lines the confirmation popover renders, at its granularity: one
  // line per source status or non-source role, plus one shared in-flight
  // line. The acknowledgement covers exactly these lines, so a confirmed
  // retry compares fresh reasons against them rather than the raw tuples —
  // a network-only change the user cannot see must not re-prompt.
  private qbitRecoveryRemovalRiskKeys = (
    reasons: readonly QbitRecoveryRemovalReason[]
  ): Set<string> => {
    const keys = new Set<string>()
    for (const reason of reasons) {
      keys.add(reason.role === 'source' ? `source:${reason.status ?? 'migrating'}` : reason.role)
      if (reason.hasInflightPlans) keys.add('inflight')
    }
    return keys
  }

  /**
   * Refuse, with QBIT_RECOVERY_REMOVAL_ACK_REQUIRED and the fresh `reasons` in
   * its data, unless each of their risk lines is among `acknowledgedKeys`,
   * the lines the user confirmed (undefined when none was), or there is none.
   * A removal and a reset judge their acknowledgement here.
   */
  private assertQbitRecoveryRisksAcknowledged = (
    reasons: QbitRecoveryRemovalReason[],
    acknowledgedKeys: ReadonlySet<string> | undefined
  ): void => {
    const blocked =
      acknowledgedKeys === undefined
        ? reasons.length > 0
        : [...this.qbitRecoveryRemovalRiskKeys(reasons)].some(key => !acknowledgedKeys.has(key))
    if (blocked) {
      const error = new WalletError(
        ErrorCodes.QBIT_RECOVERY_REMOVAL_ACK_REQUIRED,
        t('qbit_recovery_wallets_retained')
      ) as WalletError & { data?: { reasons: QbitRecoveryRemovalReason[] } }
      error.data = { reasons }
      throw error
    }
  }

  /**
   * What a reset, which removes every wallet, would touch of the recovery
   * migrations: the reasons a removal of each wallet in use would give, read
   * from the live wallets, each reason once.
   */
  private collectQbitRecoveryResetReasons = async (): Promise<QbitRecoveryRemovalReason[]> => {
    const currentKeyrings = await this.readKeyringsAfresh()
    const reasons = new Map<string, QbitRecoveryRemovalReason>()
    for (const target of currentKeyrings) {
      for (const reason of await this.collectQbitRecoveryRemovalReasons(target, currentKeyrings)) {
        const key = JSON.stringify([
          reason.role,
          reason.network ?? null,
          reason.status ?? null,
          reason.hasInflightPlans === true,
        ])
        if (!reasons.has(key)) reasons.set(key, reason)
      }
    }
    return [...reasons.values()]
  }

  /**
   * Whether a listed wallet can be the one current once `target` is gone:
   * another wallet, usable, and still in its slot. A lock can land while the
   * wallets are read, and empties every slot, so a wallet counts only while
   * its slot holds it. A usable wallet lists an account: one that lists none
   * is listed as corrupted, cannot be opened, and does not count. A removal
   * is refused when no listed wallet can stay; a reset offered as the removal
   * of the last wallet goes ahead only then (assertResetRemovesLastWallet).
   */
  private walletThatCanStay =
    (target: WalletKeyring) =>
    (candidate: WalletKeyringWithStatus): boolean =>
      candidate.index !== target.index &&
      this.isUsableKeyring(candidate) &&
      this.isKeyringSlotInUse(candidate.index, candidate.type)

  private performRemoveKeyring = async (
    keyring: WalletKeyring,
    options?: QbitRemoveKeyringOptions
  ) => {
    // The keyring in the slot the page listed the wallet in, taken as the
    // wallets are read just below, with nothing awaited in between: when they
    // list the wallet in that slot, this is its keyring, and the slot is
    // emptied only while it still holds it (see beforeRemove).
    const listedKeyring = this.isWalletArgument(keyring)
      ? keyringService.keyrings[keyring.index]
      : undefined
    // The wallets the removal judges, counts and picks from are read afresh,
    // as they are when it runs.
    const currentKeyrings = await this.readKeyringsAfresh()
    const target = this.resolveQueuedRemovalTarget(currentKeyrings, keyring)
    // Whether a listed wallet can be current once the target is gone.
    const canStay = this.walletThatCanStay(target)
    // A usable wallet always stays: a corrupted one cannot be opened, so it
    // does not count, and with none usable nothing is removed. Checked here,
    // in the queue, so two windows removing the last two cannot both pass,
    // and before the recovery check, so no risk is confirmed for nothing;
    // and again right before the slot is emptied (see below).
    if (!currentKeyrings.some(canStay)) {
      throw new Error(t('removing_the_last_wallet_is_not_allowed'))
    }
    // An acknowledgement covers the risk lines the user actually saw for this
    // wallet. Recovery state can change while the confirmation is open —
    // another window can reopen an archived source or broadcast a plan — so
    // the confirmed retry re-runs the check and proceeds only when every
    // fresh risk was part of the acknowledged set; anything new re-prompts
    // with the current reasons instead of silently deleting over them.
    // Confirmed removals therefore never hard block: at worst the user
    // re-confirms the updated warning.
    const reasons = await this.collectQbitRecoveryRemovalReasons(target, currentKeyrings)
    const acknowledgedKeys = options?.acknowledgedQbitRecoveryRisks
      ? this.qbitRecoveryRemovalRiskKeys(options.acknowledgedQbitRecoveryReasons ?? [])
      : undefined
    this.assertQbitRecoveryRisksAcknowledged(reasons, acknowledgedKeys)
    // From here until the removal has settled which wallet is current, a read
    // that cannot use the wallet stored as current waits for it (see
    // removalUnderWay): a site reading its account while the removal is
    // saved finds the target's slot empty, and is answered once the removal
    // has selected and announced the wallet current after it, or has failed
    // and put the target back.
    // The accounts the wallet holds on every Qbit network and alone signs
    // for, read while its keyring is still there: their send plans end once
    // it is removed. Where they could not be derived, the removal cannot
    // tell which plans are the wallet's alone, and ends none from a guess:
    // it goes on only while nothing of a plan is on those networks, under
    // any account, and the engine lets none begin there until it is over;
    // otherwise it is refused, nothing removed and nothing ended, for the
    // user to try again (`holdNetworksIfIdle`, checked and held in one step
    // after the last read here).
    const { accounts: sendPlanAccounts, underived } = await this.qbitSendPlanAccountsOf(
      target,
      currentKeyrings
    )
    let releaseNetworks: (() => void) | undefined
    if (underived.length > 0) {
      releaseNetworks = this.qbitSendPlans.holdNetworksIfIdle(underived)
      if (!releaseNetworks) {
        throw new Error(
          'The wallet cannot be removed now: the accounts of its send plans could not be derived. Try again.'
        )
      }
    }
    // On disk before the removal changes anything, and nothing is removed if
    // it fails: the wallet, by its slot and type, and the accounts whose
    // plans end. Until it is forgotten, which needs nothing of them left, or
    // the wallet found there still, those accounts are held back, after a
    // restart too (QbitSendPlanEngine.endPlansOf).
    let removal: string | undefined
    try {
      removal = await this.recordQbitSendPlanRemoval(target, sendPlanAccounts)
    } catch (error) {
      releaseNetworks?.()
      throw error
    }
    let settle!: () => void
    this.removalUnderWay = new Promise<void>(resolve => {
      settle = resolve
    })
    // Whether beforeRemove passed: from there the slot is emptied and the
    // vault written, and a failure may have reached storage or not.
    let slotEmptying = false
    let removed = false
    try {
      await keyringService.removeKeyring(target.index, {
        // Checked where no wallet can be added or removed before the slot is
        // emptied. The wallets read above list a wallet another window is
        // adding as soon as it is in the keyrings, before it is saved, and a
        // failed save takes it out again and gives its slot back, which the
        // next wallet added takes. So the slot must still hold the wallet
        // resolved above, or the removal would empty it of another wallet and
        // forget that wallet's name and color; and a usable wallet must stay.
        beforeRemove: async () => {
          if (!listedKeyring || keyringService.keyrings[target.index] !== listedKeyring) {
            throw new Error('The selected wallet is no longer available')
          }
          if (!(await this.readKeyringsAfresh()).some(canStay)) {
            throw new Error(t('removing_the_last_wallet_is_not_allowed'))
          }
          slotEmptying = true
        },
      })
      removed = true
      // The removed wallet's slot stays empty for good, so nothing reads its
      // name or color again: forget both, so the stored names are those of the
      // wallets in use and no later wallet can ever pick them up.
      preferenceService.removeKeyringAlianName(target.key)
      preferenceService.removeKeyringColor(target.key)
      // Nor are the removed accounts' outputs kept, nor what was read of
      // their funding transactions; the others are read again. Until the
      // removal has settled which wallet is current, the removed one may
      // still be stored as current, and a read asked for meanwhile reads its
      // outputs: what that read keeps lasts only until both are cleared again
      // as the removal ends (below), and a read asked for before then keeps
      // nothing after it, however late it ends. (A website PSBT admitted for
      // an approval still open stays admitted, as across a lock: its
      // approval's settling ends it, and a reset; bytes prepared for an
      // account only the removed wallet held are refused by the keyring
      // anyway.)
      this.qbitLatestUtxoReads.clear()
      this.qbitFundingTxReads.clear()
      this.qbitBalanceReuse.clear()
      this.qbitKeptBalances.clear()
      // The wallets that stay are read again for a switcher left open.
      this.forgetQbitAccountTotals('may-read-again')
      // Nor do their send plans go on: each ends as a cancel ends it, and
      // nothing more is signed or broadcast for an account no wallet that
      // stays signs for.
      // One whose payment may already be in the network cannot be un-sent;
      // its record and holds go all the same.
      let ending: QbitSendPlanEnding
      let settledWith: readonly { chain: ChainType; address: string }[] = []
      try {
        ending = await this.qbitSendPlans.endPlansOf(sendPlanAccounts, removal)
      } finally {
        // The engine knows the wallet is gone (judgeQbitSendPlanRemoval).
        if (removal !== undefined) this.qbitSendPlanRemovalsUnsettled.delete(removal)
        // An earlier removal of this wallet whose outcome is unknown is
        // settled with this one (settleQbitSendPlanRemovalsOfSlot).
        settledWith = await this.settleQbitSendPlanRemovalsOfSlot(target.index)
        // An earlier removal of unknown outcome is settled next, the slots
        // as storage now holds them (settleQbitSendPlanRemovalsOfUnknownOutcome).
        void this.settleQbitSendPlanRemovalsOfUnknownOutcome()
      }
      const { mayHaveBeenSent } = ending
      // What is left of this removal's accounts, and of those of an earlier
      // removal of the wallet settled with it, read once both have ended:
      // the user removed the wallet once, and hears of what is left once.
      const notEnded =
        settledWith.length === 0
          ? ending.notEnded
          : this.qbitSendPlans.notEndedOf([...sendPlanAccounts, ...settledWith])
      if (mayHaveBeenSent.length > 0) {
        log.warn(`[WalletController] ${qbitSendPlansMayHavePaidNote(mayHaveBeenSent.length)}`)
      }
      // What a write storage refused left stored, the removal still stands:
      // a confirmed removal never hard blocks, and the wallet is gone. The
      // engine holds it back, nothing of it signed, broadcast or advanced,
      // and tries again at every tick; the removal's record holds it back
      // after a restart too (`endPlansOf`). Every page is told, once.
      if (notEnded) {
        log.warn(`[WalletController] ${qbitSendPlansNotEndedNote(notEnded)}`)
        this.announceQbitSendPlansNotEnded(notEnded)
      }
      return await this.keepOrSelectCurrentAfterRemoval(target, canStay)
    } finally {
      // A removal that failed settles its record (best effort, never throws).
      if (!removed && removal !== undefined) {
        await this.settleFailedQbitSendPlanRemoval(removal, slotEmptying, target, sendPlanAccounts)
      }
      // The removed wallet is no longer current, or the removal failed, when
      // the keyring may be gone all the same: the keyring service can fail
      // after it saved the emptied slot. Either way the reads made while the
      // removed wallet could be current are forgotten, as a reset forgets
      // those made while it writes; a removal the keyring service refused
      // before removing anything costs only a clear it did not need.
      this.qbitLatestUtxoReads.clear()
      this.qbitFundingTxReads.clear()
      // Until the removal has settled which wallet is current, the removed
      // one may still be stored as current, and a balance poll of it keeps
      // its answer: forgotten again as the removal ends, or fails, whether
      // or not the keyring went (the keyring service can fail after it
      // saved the emptied slot).
      this.qbitBalanceReuse.clear()
      this.qbitKeptBalances.clear()
      releaseNetworks?.()
      this.removalUnderWay = undefined
      settle()
    }
  }

  /**
   * Settles once the removal under way has settled which wallet is current
   * after it, or has failed. Meanwhile a read that cannot use the wallet
   * stored as current (the one removed, once its slot is empty) waits for it
   * and reads again, and a read that began meanwhile and ends later reads
   * again (see getCurrentKeyring): no read answers with, or stores, a wallet
   * in place of one the removal is about to replace or to put back. Stored,
   * that wallet would be current without connected sites or pages being
   * told, and the removal would keep it; answered, a site would hold an
   * account that is not current. Only a switch, which announces itself,
   * changes the selection while a removal runs. Nothing the removal runs
   * reads the current wallet, so it never waits for itself.
   */
  private removalUnderWay: Promise<void> | undefined

  /**
   * The wallet current once `target` is removed, which removeKeyring returns.
   *
   * The wallet stored as current stays when it is another wallet and its slot
   * still holds it, usable, whatever the wallets read list: nothing is
   * selected, so nothing is announced to connected sites. The selection is
   * read with the target gone, so a switch another window made meanwhile is
   * the one that stays; no read changes it while the removal runs, so a
   * wallet stored as current was current when the removal began, or a switch
   * announced it. Otherwise (the target was current, or the wallet
   * stored as current cannot stay: its slot is empty, it is corrupted, or no
   * wallet has that slot) the last usable wallet becomes current with its
   * first account, so the removed wallet's account never stays selected while
   * a usable wallet remains. With none left, as after a lock, nothing is
   * selected and nothing is returned.
   */
  private keepOrSelectCurrentAfterRemoval = async (
    target: WalletKeyring,
    canStay: (candidate: WalletKeyringWithStatus) => boolean
  ): Promise<WalletKeyringWithStatus | undefined> => {
    for (let read = 1; read <= 3; read++) {
      const keyrings = await this.readKeyringsAfresh()
      // From here to the return, or to the selection, nothing waits: the
      // selection and the slots checked are the background's as it returns,
      // and the wallet returned is as it is now.
      const currentIndex = preferenceService.getCurrentKeyringIndex()
      if (currentIndex !== target.index && this.isKeyringSlotInUse(currentIndex)) {
        const current = keyrings.find(candidate => candidate.index === currentIndex)
        if (!current || !this.isKeyringSlotInUse(current.index, current.type)) {
          // Another window added this wallet, and made it current, while the
          // wallets were read: read them again.
          continue
        }
        if (this.isUsableKeyring(current)) {
          return current
        }
      }
      const nextKeyring = keyrings.filter(canStay).pop()
      if (nextKeyring) {
        await this.selectKeyring(nextKeyring)
      }
      return nextKeyring
    }
    // Other windows kept adding wallets while they were read: the one they
    // made current stays, and the page reads the selection itself.
    return undefined
  }

  // Account derivations in flight, keyed by keyring identity. The chain-state
  // queue serializes derivations but does not deduplicate them, and the UI's
  // in-flight lock only spans one screen mount: navigating away and back,
  // reopening the popup, or a second window can each dispatch another derive
  // while a restored wallet's floor scan is still running, and every queued
  // request would add one more account. Reject duplicates instead.
  private pendingAccountDerivations = new Set<string>()

  private accountDerivationKey = (keyring: WalletKeyring): string => {
    // Same identity resolveQueuedWalletKeyring matches by, not the slot: the
    // derivation runs on the wallet that identity resolves to, so a page's
    // copy from before the wallet was removed and its phrase restored into a
    // new slot shares one in-flight derivation with the restored wallet.
    const anchor = keyring.accounts[0]
    return `${keyring.type}:${anchor?.pubkey || anchor?.address || keyring.key}`
  }

  deriveNewAccountFromMnemonic = async (keyring: WalletKeyring, alianName?: string) => {
    if (keyring.type !== KeyringType.HdKeyring && keyring.type !== KeyringType.QbitHdKeyring) {
      throw new Error(t('not_supported'))
    }
    const derivationKey = this.accountDerivationKey(keyring)
    if (this.pendingAccountDerivations.has(derivationKey)) {
      throw new Error(t('account_creation_already_in_progress'))
    }
    this.pendingAccountDerivations.add(derivationKey)
    try {
      // Queue the whole derivation: a concurrently queued floor scan must not
      // observe the re-armed sign-lock below and clear it before the new
      // account exists, or the account would keep its zero floor yet become
      // signable.
      return await this.enqueueChainStateChange(() =>
        this.performDeriveNewAccountFromMnemonic(keyring, alianName)
      )
    } finally {
      this.pendingAccountDerivations.delete(derivationKey)
    }
  }

  /**
   * Refuse Add Account on a Qbit wallet when the account it would add lies past
   * the last index a restore from the seed phrase reaches on the active
   * network: a restore would not find funds sent to it, and Receive would not
   * show its address. One of the next addresses having activity allows it all
   * the same: a restore that stopped at a gap, or at its last index, left
   * those funds behind, and adding accounts is how the user gets to them.
   * Runs inside the queued derivation, so no network switch or other
   * derivation comes between this check and the new account.
   */
  private assertNextQbitAccountRestorable = async (
    keyring: WalletKeyring,
    raw: QbitSeedKeyring
  ): Promise<void> => {
    // The index the keyring's addAccounts activates: the lowest inactive one.
    let nextIndex = 0
    while (raw.activeIndexes.includes(nextIndex)) nextIndex += 1
    // Within reach even of a wallet with no activity at all.
    if (nextIndex <= lastQbitRestoreIndex([])) return

    const network = chainTypeToQbitNetworkName(this.getChainType())
    const ledger = (await keyringService.getQbitReceiveState(
      keyring.accounts[0]!.pubkey,
      network
    )) as QbitReceiveIntentLedger
    if (nextIndex <= lastQbitRestoreIndex(ledger.usedIndexes)) return

    let lastIndex = DEFAULT_QBIT_RESTORE_MAX_INDEXES - 1
    // Past a gap, a payment within reach moves the reach on, and the next look
    // with it. Nothing moves it past the last index a restore scans, so from
    // there the look goes as far again as a restore does.
    const lookahead =
      nextIndex <= lastIndex ? DEFAULT_QBIT_RESTORE_GAP_LIMIT : DEFAULT_QBIT_RESTORE_MAX_INDEXES
    try {
      if (nextIndex <= lastIndex) {
        // Recorded activity counts too: an explorer that lags can omit it.
        lastIndex = lastQbitRestoreIndex([
          ...ledger.usedIndexes,
          ...(await this.readQbitUsedIndexes(keyring.accounts, network)),
        ])
        if (nextIndex <= lastIndex) return
      }
      for (let ahead = 0; ahead < lookahead; ahead += DEFAULT_QBIT_RESTORE_GAP_LIMIT) {
        // A lock detaches the keyring, and the next unlock waits for this look.
        if (!keyringService.keyrings.includes(raw)) throw new Error('The wallet was locked')
        if (await this.hasQbitActivityFrom(raw, nextIndex + ahead, network)) return
      }
    } catch (error) {
      log.warn('[WalletController] Add Account could not read account activity', error)
      throw new Error(t('add_account_activity_check_failed'))
    }
    // Neither text below suits a wallet whose funds go to a new one: what it
    // receives can only be moved on by the migration.
    const recoveryStatus = raw.effectiveQbitRecoveryStatus?.(network)
    if (recoveryStatus === 'migrating' || recoveryStatus === 'migrated') {
      throw new Error(t('add_account_funds_moved', [`${lookahead}`]))
    }
    if (nextIndex >= DEFAULT_QBIT_RESTORE_MAX_INDEXES) {
      throw new Error(
        t('add_account_limit_reached', [`${DEFAULT_QBIT_RESTORE_MAX_INDEXES}`, `${lookahead}`])
      )
    }
    // Receiving at any index of the gap that ends the reach extends it, the
    // furthest at the last one. Each has an account, as every index below the
    // next one does, and none is used, or the reach would go past the gap.
    // Name the last one whose address Receive offers (buildQbitReceiveState).
    const sweepIndexes = this.qbitSweepIndexes(keyring.accounts, network)
    const receiver =
      raw.pqcFloorsPending === true
        ? undefined
        : keyring.accounts
            .filter(({ p2mr }) => {
              if (!p2mr || isQbitSignatureCounterExhausted(p2mr.signatureCounter)) return false
              const { index } = p2mr.hkdf
              return (
                index <= lastIndex &&
                index > lastIndex - DEFAULT_QBIT_RESTORE_GAP_LIMIT &&
                !sweepIndexes.has(index)
              )
            })
            .sort((left, right) => right.p2mr!.hkdf.index - left.p2mr!.hkdf.index)[0]
    throw new Error(
      receiver
        ? t('add_account_receive_first', [receiver.alianName ?? ''])
        : t('add_account_receive_unavailable')
    )
  }

  /**
   * Whether a Qbit wallet's address at `firstIndex`, or at one of the indexes
   * after it up to a restore's gap, has activity, read live. They are derived
   * on a temporary keyring: the wallet's own would keep them, and resolve
   * addresses it has no account for.
   */
  private hasQbitActivityFrom = async (
    raw: QbitSeedKeyring,
    firstIndex: number,
    network: QbitReceiveNetworkName
  ): Promise<boolean> => {
    const tmpKeyring = keyringService.createTmpKeyring(KeyringType.QbitHdKeyring, {
      ...(raw.mnemonic
        ? { mnemonic: raw.mnemonic, passphrase: raw.passphrase }
        : { xpriv: raw.xpriv }),
      activeIndexes: Array.from(
        { length: DEFAULT_QBIT_RESTORE_GAP_LIMIT },
        (_value, offset) => firstIndex + offset
      ),
      hdPath: raw.hdPath,
    }) as Keyring & {
      getQbitAccounts(): Promise<{ pubkey: string; addresses: Record<string, string> }[]>
    }
    const accounts = await tmpKeyring.getQbitAccounts()
    const [activeGroup] = await this.findActiveAddressGroups([
      {
        type: AddressType.P2MR,
        address_arr: accounts.map(account => account.addresses[network]!),
        pubkey_arr: accounts.map(account => account.pubkey),
      },
    ])
    return Boolean(activeGroup?.address_arr.length)
  }

  private performDeriveNewAccountFromMnemonic = async (
    keyring: WalletKeyring,
    alianName?: string
  ): Promise<DeriveAccountResult> => {
    const resolved = this.resolveQueuedWalletKeyring(await this.getKeyrings(), keyring)
    const _keyring = keyringService.keyrings[resolved.index]!
    // Before the re-arm below, which locks signing until a floor scan
    // completes: a refused Add Account changes nothing.
    if (resolved.type === KeyringType.QbitHdKeyring) {
      await this.assertNextQbitAccountRestorable(resolved, _keyring as QbitSeedKeyring)
    }
    // A mnemonic-restored Qbit keyring seeds a manually derived account with a
    // zero counter floor even though its address may carry spent history.
    // Sign-lock the keyring before activation so the new account cannot sign
    // until the floor scan below reconstructs and persists its real floor.
    const rearmRestoredFloors =
      resolved.type === KeyringType.QbitHdKeyring && _keyring.pqcRestoredFromMnemonic === true
    try {
      if (rearmRestoredFloors) {
        await keyringService.rearmQbitRestoreFloorsForKeyring(resolved.accounts[0]!.address)
      }
      await keyringService.addNewAccount(_keyring)
    } catch (error) {
      // No account was added, but signing is locked by now. Only a completed
      // floor scan unlocks it, so try one here, not at the next unlock.
      if (rearmRestoredFloors) {
        try {
          await this.performQbitRestoreFloorScan()
        } catch (scanError) {
          log.warn('qbit floor scan failed after a failed derive; signing stays locked', scanError)
        }
      }
      throw error
    }

    const displayedKeyring = await keyringService.displayForKeyring(
      _keyring,
      resolved.addressType,
      resolved.index
    )
    const newKeyring = this.displayedKeyringToWalletKeyring(displayedKeyring, resolved.index)
    const newAccountIndex = newKeyring.accounts.length - 1
    const newAccount = newKeyring.accounts[newAccountIndex]

    // Name the account this call derived before selecting it, so the
    // selection and its announcement carry the name, and a switch made
    // elsewhere meanwhile cannot send the name to another account.
    if (typeof alianName === 'string' && alianName && newAccount) {
      preferenceService.setAccountAlianName(newAccount.key, alianName)
      newAccount.alianName = alianName
    }

    await this.selectKeyring(newKeyring, newAccountIndex)

    if (!rearmRestoredFloors) {
      return { floorScanPending: false }
    }
    // The account is committed and selected above, so from here on a failed
    // scan must not reject the derive: the caller would report a failure for
    // an account that exists and cannot retry without deriving a duplicate.
    // Only a completed scan clears pqcFloorsPending, so the keyring stays
    // sign-locked and the deferred scan on the next unlock or chain switch
    // lifts it; report the pending gate so the UI can say exactly that.
    let floorScanError: string | undefined
    try {
      await this.performQbitRestoreFloorScan()
    } catch (error) {
      log.warn('qbit floor scan failed after deriving an account; signing stays locked', error)
      floorScanError = error instanceof Error ? error.message : String(error)
    }
    if (_keyring.pqcFloorsPending !== true) {
      return { floorScanPending: false }
    }
    return {
      floorScanPending: true,
      floorScanError: floorScanError ?? 'restore floor scan did not lift the signing gate',
    }
  }

  private publishAccountChange = (account: Account): void => {
    sessionService.broadcastEvent(
      SESSION_EVENTS.accountsChanged,
      [account.address],
      undefined,
      this.getChainType()
    )

    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.ACCOUNTS_CHANGED,
      params: account,
    })
  }

  private refreshDisplayedQbitAccountAfterSigning = async (
    signedAddress: string
  ): Promise<void> => {
    try {
      const account = await this.getCurrentAccount()
      if (!account || account.address !== signedAddress) return

      bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
        method: BUS_METHODS.ACCOUNTS_CHANGED,
        params: account,
      })
    } catch (error) {
      // Signing and counter persistence have already succeeded. A display
      // refresh failure must not turn that safe result into a retryable sign.
      log.warn('failed to refresh displayed qbit signature counter after signing', error)
    }
  }

  changeKeyring = async (
    keyring: WalletKeyringWithStatus,
    accountIndex = 0,
    options: { persistPreference?: boolean; broadcastAccountChange?: boolean } = {}
  ) => {
    if (!this.isWalletArgument(keyring)) {
      throw new Error('Unknown wallet')
    }
    if (!this.isUsableKeyring(keyring)) {
      throw new Error('Keyring is corrupted')
    }
    // From a page, an index the port cannot carry (undefined, NaN) arrives as null.
    if (!Number.isSafeInteger(accountIndex) || accountIndex < 0) {
      throw new Error('Invalid account index')
    }
    // The wallet passed in is a page's copy, read when it opened. Another
    // window may have removed the wallet since, so select only from the
    // wallet as it is now: an empty slot never becomes current, and an
    // account that is gone or outdated is never stored or announced to
    // connected sites. Slots are never reused, so the same wallet in another
    // slot was added again since (its phrase restored once more) and is not
    // the wallet the page named.
    const current = this.resolveQueuedWalletKeyring(await this.getKeyrings(), keyring)
    if (current.index !== keyring.index) {
      throw new Error('The selected wallet is no longer available')
    }
    const listed = keyring.accounts[accountIndex]
    const account = current.accounts[accountIndex]
    if (
      !listed ||
      !account ||
      (listed.pubkey ? listed.pubkey !== account.pubkey : listed.address !== account.address)
    ) {
      throw new Error('The selected account is no longer available')
    }
    // Reading the wallets can wait on a derivation, while a removal or a lock
    // empties the slot.
    if (!this.isKeyringSlotInUse(current.index, current.type)) {
      throw new Error('The selected wallet is no longer available')
    }

    await this.selectKeyring(current, accountIndex, options)
  }

  /**
   * Select account `accountIndex` of `keyring`: the background's own
   * switches, which pass a wallet they have just built or read, most of them
   * right after saving a wallet or an account. The wallet is not read again:
   * a lock that came in since, or a read that started before the save and
   * cached the wallets as they were, must not turn a saved wallet or account
   * into a failure, which the user would retry into a duplicate. When its
   * slot no longer holds the wallet (a lock emptied the slots), nothing is
   * selected or announced, and the call still succeeds; the preferences are
   * saved when asked even then. Pages select through changeKeyring.
   */
  private selectKeyring = async (
    keyring: WalletKeyringWithStatus,
    accountIndex = 0,
    options: { persistPreference?: boolean; broadcastAccountChange?: boolean } = {}
  ): Promise<void> => {
    if (!this.isUsableKeyring(keyring)) {
      throw new Error('Keyring is corrupted')
    }
    const account = keyring.accounts[accountIndex]
    if (!account) {
      throw new Error('The selected account is no longer available')
    }
    const selected = this.isKeyringSlotInUse(keyring.index, keyring.type)
    if (selected) {
      preferenceService.setCurrentKeyringIndex(keyring.index)
      preferenceService.setCurrentAccount(account)
    }
    if (options.persistPreference) {
      await preferenceService.persist()
    }
    if (selected && options.broadcastAccountChange !== false) {
      this.publishAccountChange(account)
    }
  }

  getAllAddresses = async (keyring: WalletKeyring, index: number) => {
    // The keyring service caches these public keys by slot, and saves its
    // cache again on each read; a reset empties it, and the first wallet
    // after a reset takes slot 0 again. Only wallet pages ask for a read, and
    // runForUiPort holds a page's call while a reset runs; a reset waits for
    // the reads under way when it erases the keys; and a page's copy of a
    // wallet that is no longer the one in its slot, as a page that missed a
    // reset still holds, is refused before anything is read (readAllAddresses).
    // So no read saves the erased wallet's keys back for that slot.
    const read = this.readAllAddresses(keyring, index)
    this.addressReadsUnderWay.add(read)
    try {
      return await read
    } finally {
      this.addressReadsUnderWay.delete(read)
    }
  }

  private readAllAddresses = async (keyring: WalletKeyring, index: number): Promise<string[]> => {
    // The keyring service caches what it reads under the slot the page names.
    // For a phrase wallet it derives the keys from the wallet in that slot,
    // so the page's copy brings only the slot and the account index: it is
    // read by slot once a phrase wallet of the copy's type holds that slot,
    // even a copy read before the wallet's accounts were derived again in
    // another window. For any other wallet it takes the public key from the
    // page's own copy: such a copy is read only while it still names the
    // wallet in its slot, as a rename judges it (walletInUse), with nothing
    // awaited between that check and the read.
    const live = this.isWalletArgument(keyring) ? keyringService.keyrings[keyring.index] : undefined
    if (live && isPhraseWalletType(live.type) && keyring.type === live.type) {
      this.assertWalletInUse(keyring)
    } else {
      this.assertSlotHolds(keyring.index, await this.walletInUse(keyring))
    }
    const networkType = this.getNetworkType()
    const pubkeys = await keyringService.getAllPubkeysByDerivedIndex(keyring, index)
    const addresses = pubkeys.map(v => {
      if (v.type === AddressType.P2MR) {
        const p2mr = keyring.accounts[index]?.p2mr
        const qbitNetwork = chainTypeToQbitNetworkName(this.getChainType())
        return p2mr?.addresses[qbitNetwork] || keyring.accounts[index]?.address || ''
      }
      return publicKeyToAddress(v.pubkey, v.type, networkType)
    })
    return addresses
  }

  // Queued with removals and other chain-state work, so the wallet it checks
  // is the wallet it changes: a removal that reached the keyring service
  // first would empty that wallet's slot before the change is saved, and the
  // change would be saved on the empty slot and reported as made, while the
  // wallet current then kept its address type.
  changeAddressType = (addressType: AddressType): Promise<void> =>
    this.enqueueChainStateChange(() => this.performChangeAddressType(addressType))

  private performChangeAddressType = async (addressType: AddressType): Promise<void> => {
    const currentAccount = await this.getCurrentAccount()
    const currentKeyring = await this.getCurrentKeyring()
    if (!currentKeyring || !getAccountCapabilities(currentKeyring).canChangeAddressType) {
      throw new Error(t('not_supported'))
    }
    try {
      await keyringService.changeAddressType(currentKeyring.index, addressType)
    } catch (error) {
      // A change the keyring service cannot roll back locks the wallet on
      // its own, without `lockWallet`: it keeps no account's outputs then
      // either, nor their funding transactions, and the pages and the UI
      // are told it locked. The send plans heard of it from the keyring's
      // lock event (`listenForKeyringLocks`).
      if (!this.isUnlocked()) {
        this.qbitLatestUtxoReads.clear()
        this.qbitFundingTxReads.clear()
        this.qbitBalanceReuse.clear()
        this.qbitKeptBalances.clear()
        this.forgetQbitAccountTotals()
        this.announceLock()
      }
      throw error
    }
    // The change is saved, so nothing from here on fails the call. Another
    // window may have switched to another wallet while it was saved, and
    // announced it, or a lock may have come in: then the switch, or the
    // lock, stays, and nothing is selected or announced.
    const keyring = await this.getCurrentKeyring()
    if (keyring?.index !== currentKeyring.index) {
      return
    }
    // The wallet changed is still current: select its account current now,
    // with its address of the new type, and announce it. That is the account
    // at the place of the one stored as current, which a page may have
    // switched to meanwhile, whether it was read before the change derived
    // the accounts again or after: an account's key names its slot and its
    // place, and the accounts are derived again at the same places. Were
    // that place gone, the first account would stand in.
    const stored = preferenceService.getCurrentAccount()
    const storedPlace = keyring.accounts.findIndex(account => account.key === stored?.key)
    const place = storedPlace === -1 ? (currentAccount?.index ?? 0) : storedPlace
    await this.selectKeyring(keyring, keyring.accounts[place] ? place : 0)
  }

  formatOptionsToSignInputs = async (_psbt: string | transactionCore.Psbt, options?: SignPsbtOptions) => {
    const account = await this.getCurrentAccount()
    if (!account) throw null
    assertCanCreateSigningRequest(account)

    let toSignInputs: ToSignInput[] = []
    if (options && options.toSignInputs) {
      // We expect userToSignInputs objects to be similar to ToSignInput interface,
      // but we allow address to be specified in addition to publicKey for convenience.
      toSignInputs = options.toSignInputs.map(input => {
        const index = Number(input.index)
        if (isNaN(index)) throw new Error('invalid index in toSignInput')

        if (
          !(input as AddressUserToSignInput).address &&
          !(input as PublicKeyUserToSignInput).publicKey
        ) {
          throw new Error('no address or public key in toSignInput')
        }

        if (
          (input as AddressUserToSignInput).address &&
          (input as AddressUserToSignInput).address != account.address
        ) {
          throw new Error('invalid address in toSignInput')
        }

        if (
          (input as PublicKeyUserToSignInput).publicKey &&
          (input as PublicKeyUserToSignInput).publicKey != account.pubkey
        ) {
          throw new Error('invalid public key in toSignInput')
        }

        const sighashTypes = input.sighashTypes?.map(Number)
        if (sighashTypes?.some(isNaN)) throw new Error('invalid sighash type in toSignInput')

        let tapLeafHashToSign: string | Buffer | undefined
        if (input.tapLeafHashToSign) {
          if (typeof input.tapLeafHashToSign !== 'string') {
            tapLeafHashToSign = Buffer.from(input.tapLeafHashToSign, 'hex')
          } else if ((input.tapLeafHashToSign as any) instanceof Uint8Array) {
            tapLeafHashToSign = Buffer.from(input.tapLeafHashToSign)
          } else {
            tapLeafHashToSign = input.tapLeafHashToSign
          }

          tapLeafHashToSign = tapLeafHashToSign!.toString('hex')
        }
        return {
          index,
          publicKey: account.pubkey,
          sighashTypes,
          useTweakedSigner: input.useTweakedSigner,
          disableTweakSigner: input.disableTweakSigner,
          tapLeafHashToSign,
        } as any
      })
    } else {
      const networkType = this.getNetworkType()
      const psbtNetwork = toPsbtNetwork(networkType)

      const psbt =
        typeof _psbt === 'string'
          ? transactionCore.Psbt.fromHex(_psbt as string, { network: psbtNetwork })
          : (_psbt as transactionCore.Psbt)
      psbt.data.inputs.forEach((v, index) => {
        let script: any = null
        let value = 0
        if (v.witnessUtxo) {
          script = v.witnessUtxo.script
          value = v.witnessUtxo.value
        } else if (v.nonWitnessUtxo) {
          const tx = transactionCore.Transaction.fromBuffer(v.nonWitnessUtxo)
          const output = tx.outs[psbt.txInputs[index]!.index]!
          script = output.script
          value = output.value
        }
        const isSigned =
          v.finalScriptSig || v.finalScriptWitness || v.tapKeySig || v.partialSig || v.tapScriptSig
        if (script && !isSigned) {
          const address = scriptPkToAddress(script, networkType)
          if (account.address === address) {
            toSignInputs.push({
              index,
              publicKey: account.pubkey,
              sighashTypes: v.sighashType ? [v.sighashType] : undefined,
            })
          }
        }
      })

      if (toSignInputs.length === 0) {
        psbt.data.inputs.forEach((input, index) => {
          // if no toSignInputs, sign all inputs
          toSignInputs.push({
            index: index,
            publicKey: account.pubkey,
          })
        })
      }
    }

    return toSignInputs
  }

  formatPsbt = async (psbt: transactionCore.Psbt, toSignInputs: ToSignInput[], autoFinalized?: boolean) => {
    const account = await this.getCurrentAccount()
    if (!account) throw new Error('no current account')
    assertCanCreateSigningRequest(account)

    const keyring = await this.getCurrentKeyring()
    if (!keyring) throw new Error('no current keyring')
    const networkType = this.getNetworkType()
    const psbtNetwork = toPsbtNetwork(networkType)

    if (!toSignInputs) {
      // When the caller omits an input list, derive all signable inputs.
      toSignInputs = await this.formatOptionsToSignInputs(psbt)
    }

    let willBeSignedInputCount = 0
    psbt.data.inputs.forEach((input, index) => {
      const isSigned =
        input.finalScriptSig ||
        input.finalScriptWitness ||
        input.tapKeySig ||
        input.partialSig ||
        input.tapScriptSig
      if (isSigned) {
        willBeSignedInputCount++
        return
      }

      const isToBeSigned = toSignInputs.some(v => v.index === index)
      if (!isToBeSigned) {
        return
      }
      willBeSignedInputCount++

      let isP2TR = false
      const witnessScript = input.witnessUtxo?.script
      if (witnessScript) {
        try {
          transactionCore.payments.p2tr({ output: witnessScript, network: psbtNetwork })
          isP2TR = true
        } catch (e) {
          // skip
        }
      }

      if (isP2TR) {
        // fix p2tr input data
        let isKeyPathP2TR = false

        try {
          const originXPubkey = toXOnly(Buffer.from(account.pubkey, 'hex')).toString('hex')
          const tapInternalKey = toXOnly(Buffer.from(account.pubkey, 'hex'))
          const { output } = transactionCore.payments.p2tr({
            internalPubkey: tapInternalKey,
            network: psbtNetwork,
          })
          if (input.witnessUtxo?.script.toString('hex') == output?.toString('hex')) {
            isKeyPathP2TR = true
          }
          if (isKeyPathP2TR) {
            input.tapInternalKey = tapInternalKey
          } else {
            // only keypath p2tr can have tapInternalKey
            delete input.tapInternalKey
          }

          if (isKeyPathP2TR) {
            // keypath p2tr should be signed with origin signer
          } else {
            const isToBeSigned: any = toSignInputs.find(v => v.index === index)
            if (
              isToBeSigned.useTweakedSigner == undefined &&
              isToBeSigned.disableTweakSigner == undefined
            ) {
              if (input.tapLeafScript && input.tapLeafScript.length > 0) {
                const script = input.tapLeafScript[0]!.script.toString('hex')
                if (script.includes(originXPubkey)) {
                  // if tapLeafScript contains origin pubkey, use origin signer
                  isToBeSigned.useTweakedSigner = false
                } else {
                  // if tapLeafScript not contains origin pubkey, use tweaked signer
                  isToBeSigned.useTweakedSigner = true
                }
              } else {
                // if no tapLeafScript, use origin signer
                isToBeSigned.useTweakedSigner = false
              }
            }
          }
        } catch (e) {
          // skip
        }
      }
    })

    if (autoFinalized !== false && willBeSignedInputCount === psbt.inputCount) {
      autoFinalized = true
    } else {
      autoFinalized = false
    }

    return {
      psbt,
      toSignInputs,
      autoFinalized,
    }
  }

  _signPsbt = async (psbt: transactionCore.Psbt, toSignInputs: ToSignInput[], autoFinalized: boolean) => {
    const account = await this.getCurrentAccount()
    if (!account) throw new Error('no current account')
    if (getAccountCapabilities(account).signMethod !== AccountSignMethod.Local) {
      throw new Error(t('not_supported'))
    }

    const keyring = await this.getCurrentKeyring()
    if (!keyring) throw new Error('no current keyring')
    const _keyring = keyringService.keyrings[keyring.index]!

    toSignInputs.forEach(v => {
      if (v.tapLeafHashToSign) {
        v.tapLeafHashToSign = Buffer.from(v.tapLeafHashToSign as string, 'hex')
      }
    })
    psbt = await keyringService.signTransaction(_keyring, psbt, toSignInputs as any)

    if (autoFinalized) {
      try {
        toSignInputs.forEach(v => {
          // psbt.validateSignaturesOfInput(v.index, validator);
          psbt.finalizeInput(v.index)
        })
      } catch (e) {
        // ignore
      }
    }
    return psbt
  }

  // abstract wallet function
  signPsbt = async (psbt: transactionCore.Psbt, opts?: SignPsbtOptions): Promise<transactionCore.Psbt> => {
    const res = await this.formatPsbt(psbt, opts?.toSignInputs as any, opts?.autoFinalized as any)
    const signedPsbt = await this._signPsbt(res.psbt, res.toSignInputs, res.autoFinalized)
    return signedPsbt
  }

  /**
   * Report each input of a local signing to the page that asked for it, and
   * to no other page: the messaging layer delivers `toUIPort` events only on
   * the UI port named in them, the one the signing call arrived on. Without a
   * calling port or a usable `progressId` nothing is reported, and the
   * signing runs as usual.
   */
  private qbitSigningProgressReporter = (
    uiPort: QbitSendClaimOwner | undefined,
    progressId: unknown
  ): QbitSigningProgressListener | undefined => {
    if (
      uiPort === undefined ||
      typeof progressId !== 'string' ||
      !QBIT_SIGNING_PROGRESS_ID.test(progressId)
    ) {
      return undefined
    }
    return (signed, total, cached) => {
      const progress: QbitSigningProgress = { progressId, signed, total, cached }
      bgEventBus.emit(BUS_EVENTS.toUIPort, {
        port: uiPort,
        method: BUS_METHODS.QBIT_SIGNING_PROGRESS,
        params: progress,
      })
    }
  }

  // local sign function
  signPsbtV2 = async (
    toSignData: ToSignData,
    options?: QbitSigningOptions
  ): Promise<SignedData> => {
    // Before the first await: the port the signed bytes are handed back to.
    const uiPort = this.callingUiPort
    if (toSignData.qbitP2mrSigningKeys?.length) {
      // From here on, through the checks, the reads and the wait in the send
      // guard's queue, the signing holds an auto-lock that falls due, and
      // stops if its page closes (see `beginLocalSigning`).
      const signing = this.beginLocalSigning(uiPort)
      let signed = false
      try {
        const result = await this.signQbitP2mrLocally(
          toSignData,
          options,
          uiPort,
          signing.stop.signal
        )
        signed = true
        return result
      } catch (error) {
        throw this.signingErrorAfterLocks(error, signing.locksBefore)
      } finally {
        this.endLocalSigning(signing, signed)
      }
    }

    if (toSignData.qbitSendBroadcastClaim) {
      throw new Error('invalid Qbit send broadcast claim')
    }

    const psbt = psbtFromString(toSignData.psbtHex)
    const sign = async () => {
      await this._signPsbt(psbt, toSignData.toSignInputs, toSignData.autoFinalized!)
      return {
        psbtHex: psbt.toHex(),
      }
    }
    return this.runWithNoQbitInputConflict(
      this.getChainType(),
      transactionPsbtOutpoints(psbt),
      sign
    )
  }

  /**
   * Whether a local signing of the exact bytes `psbt` is provider signing,
   * the one kind of signing whose inputs are not checked when it is signed,
   * decided here and nowhere else (`signQbitP2mrLocally`). Every input of
   * every transaction the wallet builds or signs is read and checked
   * against its funding transaction (`checkQbitSpendInputs`), save for these
   * declared exceptions, which are all there are:
   * - A website's PSBT: only the exact bytes of an entry a website's request
   *   admitted, while its approval is open (`admitQbitWebsitePsbts`), signed
   *   with that website's provider context. Its inputs can be anyone's (a
   *   swap's counterparty's among them), and the approval shows what it
   *   spends.
   * - A provider send: only the exact bytes the wallet built, and checked as
   *   it built them (`createSendQbitPsbt`), for an open provider sendQbit
   *   request, signed under the claim the background minted from those
   *   bytes (`createQbitSendBroadcastClaim`) while that request is open
   *   (`openQbitProviderSendRequest`). Other bytes under that claim (another
   *   spent amount or script keeps the txid), a claim the background did not
   *   mint, or one whose request has settled, are checked. The bytes are
   *   recorded background-side, never taken from the claim, which crosses
   *   the page.
   * - A send plan's input that spends an output of one of the plan's own
   *   steps: checked against that step as the plan's record holds it, which
   *   `checkQbitSendPlanStepPsbt` binds to the bytes the plan stored for it,
   *   and never read, as it may not be in the network yet (see
   *   `QbitSendPlanEngine.signStep`).
   * - An account whose signer is elsewhere (an external or cold-wallet
   *   signer): its inputs are checked when the wallet builds the
   *   transaction, the only check, as its counter unit is taken on that
   *   signer.
   * A fee bump is no exception: its inputs, exactly those of the
   * transaction it replaces, are checked when its eligibility is assessed,
   * which every build of one does (`assessQbitFeeBump`), and again when the
   * wallet signs it, as any other; an External signer's bump, signed
   * elsewhere, is checked at eligibility and at build only.
   * Either kind of provider signing is decided here for the exact bytes
   * signed, and must still hold as the keyring is called: `stands` tests it
   * again then, for the bytes as they are then (the website's admission of
   * them for that origin, or their record under that claim for an open
   * request), and a signing for which it no longer holds is refused there
   * (see `signQbitP2mrLocally`).
   * An exception is decided for the exact bytes, and a sighash type the
   * bytes do not name is not part of them: the type an input is signed
   * under is chosen as for every other signing, not by this decision.
   * A claim that is present (`null`, `false`, `0` and `''` included) but not
   * a well-formed claim refuses the signing before anything is read; a
   * well-formed one is validated against these bytes. Returns the claim the
   * signing runs under, if any, whether it skips the check, and `stands`.
   */
  private qbitProviderSigningOf(
    toSignData: ToSignData,
    psbt: QbitPsbt,
    address: string
  ): {
    claim: QbitSendBroadcastClaim | undefined
    skipsCheck: boolean
    stands: () => boolean
  } {
    const given: unknown = toSignData.qbitSendBroadcastClaim
    if (given !== undefined) {
      const wellFormed = normalizeBroadcastClaim(given)
      if (!wellFormed || wellFormed.origin === QBIT_WALLET_SEND_CLAIM_ORIGIN) {
        throw new Error('invalid Qbit send broadcast claim')
      }
      const claim = this.validatedQbitSendBroadcastClaim(
        psbt,
        wellFormed,
        toSignData.providerContext,
        address
      )
      // These bytes, as they are now, are those the wallet built for an open
      // provider request under this claim.
      const stands = (): boolean => {
        const key = qbitPsbtKey(psbt)
        return [...this.qbitProviderSendBytes.values()].some(
          sent =>
            sent.key === key &&
            sent.chain === claim.chain &&
            sent.address === claim.address &&
            sent.origin === claim.origin &&
            sent.txid === claim.txid
        )
      }
      return { claim, skipsCheck: stands(), stands }
    }
    const origin = toSignData.providerContext?.origin
    // These bytes, as they are now, are admitted for this website while an
    // approval of them is open.
    const stands = (): boolean => {
      const admitted = this.qbitWebsitePsbts.get(qbitPsbtKey(psbt))
      return (
        typeof origin === 'string' &&
        admitted !== undefined &&
        [...admitted.values()].includes(origin)
      )
    }
    return { claim: undefined, skipsCheck: stands(), stands }
  }

  /** The local P2MR signing of `signPsbtV2`, stopped before its next input by `signal`. */
  private signQbitP2mrLocally = async (
    toSignData: ToSignData,
    options: QbitSigningOptions | undefined,
    uiPort: QbitSendClaimOwner | undefined,
    signal: AbortSignal
  ): Promise<SignedData> => {
    // A call whose page already closed does none of its checks or reads.
    if (signal.aborted) throw new QbitSigningAbortedError()
    // Before the first await: a lock from here on stops the signing.
    const locksBefore = this.lockRequests
    const unlockedBefore = !this.readsLocked()
    const migrationContext = toSignData.qbitRecoveryMigration
      ? await this.validateQbitRecoveryMigrationSigning(
          toSignData.qbitRecoveryMigration,
          toSignData
        )
      : undefined
    const account = migrationContext?.account || preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    if (getAccountCapabilities(account).signMethod !== AccountSignMethod.Local) {
      throw new Error(t('not_supported'))
    }

    const psbt = qbitPsbtFromHex(toSignData.psbtHex)
    const qbitBroadcastIdentity = this.validatedQbitBroadcastIdentity(
      psbt,
      toSignData.qbitBroadcastIdentity
    )
    const chain = qbitBroadcastIdentity.chain
    // Whether this is provider signing, the one signing whose inputs are not
    // checked here, decided once, for these exact bytes; see
    // `qbitProviderSigningOf` for every exception there is. A claim that is
    // not a well-formed claim refuses the signing here, before anything is
    // read, the consolidation's reads below included.
    const provider = this.qbitProviderSigningOf(toSignData, psbt, account.address)
    const consolidationOutputCounts =
      this.qbitConsolidationBatches.get(qbitBroadcastIdentity.txid) ??
      toSignData.qbitConsolidation?.fundingOutputCounts
    // A PSBT whose outputs exceed its inputs is a draft for others to fund,
    // which no send, plan, recovery or consolidation of the wallet's builds.
    // Only a website's signs one: its exact bytes, admitted for its open
    // approval, which prepared it to come back unfinalized. Anything else
    // handed back with such bytes is refused before any read or key use.
    if (
      decodeQbitPsbt(psbt, { allowOutputsAboveInputs: true }).shortfall !== undefined &&
      (provider.claim !== undefined ||
        !provider.skipsCheck ||
        migrationContext !== undefined ||
        consolidationOutputCounts !== undefined ||
        toSignData.autoFinalized !== false)
    ) {
      throw new Error('This transaction spends more than its inputs and cannot be signed here')
    }
    if (consolidationOutputCounts) {
      await this.assertQbitConsolidationInputsUnspent(chain, psbt, consolidationOutputCounts)
    }
    // Its page closed during those reads: it does not join the send guard's queue.
    if (signal.aborted) throw new QbitSigningAbortedError()
    if (!provider.skipsCheck) {
      // Every input is read and checked against its funding transaction
      // here, immediately before the first signature, whatever the page or a
      // build before said of it (`checkQbitSpendInputs`): a send, a send of
      // everything, a consolidation batch, a fee bump, a recovery sweep, and
      // anything a page hands back as one of them. Whatever the lock state:
      // the memory store can read locked while the keyrings are live (an
      // unlock loads them before it marks the wallet unlocked, and a lock
      // marks it locked before it waits for the keyring's mutex to drop
      // them), so a signing asked while the wallet reads locked is checked as
      // any other, and reaches the keyring only checked. One asked while a
      // lock still waits for that mutex is checked (before the check existed
      // it was signed unchecked), and whether the keyrings are live is
      // decided when the keyring is called, after the send guard's queue, not
      // when the check ends: if the lock drops them before that call, the
      // keyring refuses it, unless the wallet is unlocked again first, when it
      // is signed, checked. One asked once the keyrings are dropped is refused
      // by the keyring, as it was before, but now after the check's reads; if
      // the wallet is unlocked meanwhile, it is signed, checked. One whose
      // check fails is refused with the check's cause, where the keyring's own
      // error came before.
      // The keyring takes the first signature counter unit of this signing
      // in `signP2mrPsbtWithCounter` below, only after the check has
      // returned.
      await this.checkQbitSpendOn(chain, account.address, qbitPsbtSpendInputs(psbt), {
        signal,
      }).catch((error: unknown) => {
        // Its page closed while the check read: it stops as any signing does.
        if (signal.aborted) throw new QbitSigningAbortedError()
        throw error
      })
      // What allowed this signing before the check's reads must hold still:
      // its page waits, no lock came, the network and the account are those
      // it was built for, and a migration's plan still signs. The send
      // guard's claim or overlap check is taken below, after this.
      const migrationAgain = toSignData.qbitRecoveryMigration
        ? await this.validateQbitRecoveryMigrationSigning(
            toSignData.qbitRecoveryMigration,
            toSignData
          )
        : undefined
      if (signal.aborted) throw new QbitSigningAbortedError()
      // A lock asked for since the call began, or one that came over a
      // wallet that read unlocked then, refuses it. One begun while the
      // wallet read locked goes on, checked, to the keyring, which signs it
      // if its keyrings are live by then and refuses it otherwise (see above).
      if (this.lockRequests !== locksBefore || (unlockedBefore && this.readsLocked())) {
        throw new WalletError(ErrorCodes.WALLET_LOCKED_DURING_SIGNING)
      }
      if (this.getChainType() !== chain) {
        throw new Error('Qbit network changed since the transaction was created')
      }
      // Another account selected meanwhile; with none selected, the
      // keyring refuses an account it no longer holds.
      const accountNow = migrationAgain?.account ?? preferenceService.getCurrentAccount()
      if (accountNow && accountNow.address !== account.address) {
        throw new Error('Qbit account changed since the transaction was created')
      }
    }
    const onProgress = this.qbitSigningProgressReporter(uiPort, options?.progressId)
    const sign = async (): Promise<SignedData> => {
      // Its page closed while it waited in the send guard's queue.
      if (signal.aborted) throw new QbitSigningAbortedError()
      // A signing that skipped the check did so only for what held when it
      // was decided, before the consolidation's reads and the wait in the
      // send guard's queue: it must hold still, here, as the keyring is
      // called, or the signing is refused. It stops holding only once its
      // approval or provider request has settled, when nothing waits for
      // this signature any more; and a check run here would read the
      // explorer inside the guard's queue, which every other send waits on.
      if (provider.skipsCheck && !provider.stands()) {
        throw new Error(
          provider.claim
            ? 'Qbit provider send request is no longer pending'
            : 'Qbit website signing request is no longer pending'
        )
      }
      const signed = await keyringService
        .signP2mrPsbtWithCounter(
          account.address,
          {
            psbt,
            keys: qbitSigningKeysFromSerializable(toSignData.qbitP2mrSigningKeys!),
          },
          toSignData.signatureBudget,
          toSignData.qbitSignatureBatch && {
            id: toSignData.qbitSignatureBatch.id,
            index: toSignData.qbitSignatureBatch.index,
          },
          { onProgress, signal }
        )
        .catch(error => {
          // A migration plan's batch closes when its review ends or is
          // replaced, or on a lock, before any of the plan is signed; the
          // screen then prepares the remaining plans again.
          if (migrationContext && error?.code === QBIT_SIGNATURE_BATCH_INTERRUPTED_CODE) {
            throw new WalletError(ErrorCodes.QBIT_RECOVERY_REVIEW_INTERRUPTED)
          }
          throw error
        })
      await this.refreshDisplayedQbitAccountAfterSigning(account.address)
      const signedPsbt =
        toSignData.autoFinalized === false ? signed.psbt : finalizeP2mrPsbt(signed.psbt)
      const signedPsbtHex = qbitPsbtToHex(signedPsbt)
      if (migrationContext) {
        const finalized = finalizeP2mrPsbt(signedPsbt)
        const rawTransaction = extractP2mrTransaction(finalized)
        const txid = transactionCore.Transaction.fromBuffer(Buffer.from(rawTransaction)).getId()
        await keyringService.updateQbitRecoveryMigrationPlan(
          migrationContext.anchorAddress,
          migrationContext.network,
          migrationContext.plan.id,
          {
            status: 'signed',
            signedPsbtHex,
            txid,
          }
        )
      }
      return {
        psbtHex: signedPsbtHex,
        qbitBroadcastIdentity,
      }
    }
    const signWithClaim = (claim: QbitSendBroadcastClaim) => async (): Promise<SignedData> => ({
      ...(await sign()),
      qbitSendBroadcastClaim: {
        ...claim,
        outpoints: claim.outpoints.map(outpoint => ({ ...outpoint })),
      },
    })
    // A provider claim belongs to the provider request that approved it,
    // which releases it when the request fails or is rejected, whatever
    // becomes of the approval window; once that request has settled the
    // claim is refused before a signature is spent. Only a claim the
    // wallet mints for its own send is owned by the UI port that receives
    // the signed bytes.
    if (provider.claim) {
      return qbitSendGuardService.runWithProviderBroadcastClaim(
        provider.claim,
        signWithClaim(provider.claim)
      )
    }
    const claim = this.walletQbitSendBroadcastClaim(
      psbt,
      qbitBroadcastIdentity,
      toSignData,
      account.address
    )
    if (claim) {
      return qbitSendGuardService.runWithBroadcastClaim(claim, signWithClaim(claim), uiPort)
    }
    // A dapp's signing request hands it bytes it may broadcast at any time:
    // the guard records the signing with its inputs in the same step as its
    // overlap check, so no send plan takes them in between.
    const operation = toSignData.providerContext
      ? Object.assign(async () => sign(), { [QBIT_PROVIDER_SIGNING]: true as const })
      : sign
    return this.runWithNoQbitInputConflict(
      chain,
      qbitPsbtOutpoints(psbt),
      operation,
      qbitPsbtTxid(psbt)
    )
  }

  signMessage = async (params: ToSignMessage): Promise<SignedMessage> => {
    if (!params.text || params.text.length > 10000) {
      throw new Error('Invalid message length')
    }

    if (params.type === SignMessageType.P2MR) {
      return {
        proof: await this.signP2mrMessage(
          params.text,
          params.p2mrAccountAddress,
          params.signatureBudget
        ),
      }
    }

    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    assertCanCreateSigningRequest(account)

    if (getAccountCapabilities(account).signMethod !== AccountSignMethod.Local) {
      throw new Error('Readonly wallet cannot sign messages')
    }

    const networkType = this.getNetworkType()
    if (params.type === SignMessageType.BIP322_SIMPLE) {
      const signature = await signMessageOfBIP322Simple({
        message: params.text,
        address: account.address,
        networkType,
        wallet: this as any,
      })
      return {
        signature,
      }
    } else {
      const signature = await keyringService.signMessage(account.pubkey, account.type, params.text)
      return {
        signature,
      }
    }
  }

  preflightP2mrMessageSigning = async (messages: readonly string[]) => {
    const account = await this.getCurrentAccount()
    if (!account) throw new Error('no current account')
    if (!getAccountCapabilities(account).canSignP2mrMessage || !account.p2mr) {
      throw new Error(t('not_supported'))
    }

    const datasigHashes = messages.map(message => {
      assertValidP2mrMessage(message)
      return qbitDataSigPqcHash(qbitWalletMessageHash(message))
    })
    const signatureBudget = await keyringService.preflightP2mrMessageSigning(
      account.address,
      datasigHashes
    )
    return { accountAddress: account.address, signatureBudget }
  }

  signP2mrMessage = async (
    message: string,
    p2mrAccountAddress?: string,
    expectedBudget?: ToSignMessage['signatureBudget']
  ): Promise<P2mrMessageProof> => {
    assertValidP2mrMessage(message)

    const account = await this.getCurrentAccount()
    if (!account) throw new Error('no current account')
    if (p2mrAccountAddress !== undefined && account.address !== p2mrAccountAddress) {
      throw new Error('P2MR signing account changed after approval')
    }
    const capabilities = getAccountCapabilities(account)
    if (!capabilities.canSignP2mrMessage || !account.p2mr) {
      throw new Error(t('not_supported'))
    }

    const pubkeyHex = account.p2mr.pubkey.toLowerCase()
    if (account.pubkey.toLowerCase() !== pubkeyHex) {
      throw new Error('P2MR account public key metadata mismatch')
    }
    const pubkey = qbitHexToBytes(pubkeyHex)
    const leafScript = singleKeyLeafScript(pubkey)
    if (qbitBytesToHex(leafScript) !== account.p2mr.leafScript.toLowerCase()) {
      throw new Error('P2MR account leaf script metadata mismatch')
    }
    const merkleRoot = p2mrLeafHash(P2MR_LEAF_VERSION_V1, leafScript)
    if (qbitBytesToHex(decodeP2mrAddress(account.address).program) !== qbitBytesToHex(merkleRoot)) {
      throw new Error('P2MR account address metadata mismatch')
    }

    const messageHash = qbitWalletMessageHash(message)
    const datasigHash = qbitDataSigPqcHash(messageHash)
    const signed = await keyringService.signP2mrMessageWithCounter(
      account.address,
      datasigHash,
      expectedBudget
    )
    await this.refreshDisplayedQbitAccountAfterSigning(account.address)
    if (signed.pubkey.toLowerCase() !== pubkeyHex) {
      throw new Error('P2MR signing key does not match the selected account')
    }

    return createP2mrMessageProof({
      message,
      address: account.address,
      pubkey,
      signature: signed.signature,
      leafVersion: P2MR_LEAF_VERSION_V1,
      leafScript,
      controlBlock: buildControlBlock(P2MR_LEAF_VERSION_V1, []),
    })
  }

  addContact = async (data: ContactBookItem) => {
    await contactBookService.addContact(data)
  }

  updateContact = async (data: ContactBookItem) => {
    await contactBookService.updateContact(data)
  }

  getContactByAddress = (address: string): ContactBookItem | undefined => {
    return contactBookService.getContactByAddress(address)
  }

  getContactByAddressAndChain = (
    address: string,
    chain: ChainType
  ): ContactBookItem | undefined => {
    return contactBookService.getContactByAddressAndChain(address, chain)
  }

  private _generateAlianName = (type: string, index: number) => {
    return `${BRAND_ALIAN_TYPE_TEXT[type]} ${index}`
  }

  removeContact = async (address: string, chain?: ChainType) => {
    if (chain) {
      await contactBookService.removeContact(address, chain)
    } else {
      console.warn('removeContact called without chain parameter, using old method')
      const contact = contactBookService.getContactByAddress(address)
      if (contact) {
        await contactBookService.removeContact(address, contact.chain)
      }
    }
  }

  replaceContact = async (address: string, chain: ChainType, data: ContactBookItem) => {
    await contactBookService.replaceContact(address, chain, data)
  }

  listContacts = (): ContactBookItem[] => {
    return contactBookService.listContacts()
  }

  saveContactsOrder = (contacts: ContactBookItem[]) => {
    return contactBookService.saveContactsOrder(contacts)
  }

  getContactsByMap = (): Record<string, ContactBookItem> => {
    return contactBookService.getContactsByMap()
  }

  getNextAlianName = (keyring: WalletKeyring) => {
    return this._generateAlianName(keyring.type, keyring.accounts.length + 1)
  }

  getAllAlianName = (): (ContactBookItem | undefined)[] => {
    return contactBookService.listAlias()
  }

  getInitAlianNameStatus = () => {
    return preferenceService.getInitAlianNameStatus()
  }

  updateInitAlianNameStatus = () => {
    preferenceService.changeInitAlianNameStatus()
  }

  getIsFirstOpen = () => {
    return preferenceService.getIsFirstOpen()
  }

  updateIsFirstOpen = () => {
    return preferenceService.updateIsFirstOpen()
  }

  getNetworkType = () => {
    const chainType = this.getChainType()
    return CHAINS_MAP[chainType]!.networkType
  }

  getQbitNetworkName = () => chainTypeToQbitNetworkName(this.getChainType())

  setChainType = (chainType: ChainType): Promise<void> => {
    return this.enqueueChainStateChange(() => this.performSetChainType(chainType))
  }

  /**
   * Provider switchChain/switchNetwork: switch the active chain and move the
   * requesting origin's grant onto it in the same queued step, so the chain
   * events already see the moved grant and that origin is never told it lost
   * access. Deliberately absent from the UI allowlist.
   */
  switchProviderChain = (origin: string, chainType: ChainType): Promise<void> => {
    return this.enqueueChainStateChange(() => this.performSetChainType(chainType, origin))
  }

  private grantSnapshot = (origin: string, chain: ChainType) => ({
    connected: permissionService.hasPermission(origin),
    canRead: permissionService.hasPermission(origin, chain),
  })

  /**
   * Tell one origin what changed after its grant was revoked or moved onto or
   * off the active `chain`; no other origin is told anything.
   */
  private announceGrantChange = async (
    origin: string,
    chain: ChainType,
    before: { connected: boolean; canRead: boolean }
  ): Promise<void> => {
    const { connected, canRead } = this.grantSnapshot(origin, chain)
    if (before.connected && !connected) {
      this.announceRevocation(origin)
      return
    }
    if (canRead === before.canRead) return
    if (!canRead) {
      sessionService.broadcastEvent(SESSION_EVENTS.accountsChanged, [], origin)
      return
    }
    const readable = await this.getProviderAccounts()
    if (readable.length > 0) {
      // Delivered only while the grant still matches the chain.
      sessionService.broadcastEvent(SESSION_EVENTS.accountsChanged, readable, origin, chain)
    }
  }

  /** Tell a revoked origin, and only it, that it lost access. */
  private announceRevocation = (origin: string): void => {
    sessionService.broadcastEvent(SESSION_EVENTS.accountsChanged, [], origin, undefined, true)
    sessionService.broadcastEvent(
      SESSION_EVENTS.disconnect,
      ORIGIN_DISCONNECTED,
      origin,
      undefined,
      true
    )
  }

  /** What getAccounts() returns to an origin with a grant for the active chain. */
  private getProviderAccounts = async (): Promise<string[]> => {
    try {
      const account = await this.getCurrentAccount()
      return account?.address ? [account.address] : []
    } catch (error) {
      log.warn('[WalletController] Failed to read the account to announce', summarizeError(error))
      return []
    }
  }

  private performSetChainType = async (
    chainType: ChainType,
    grantOrigin?: string
  ): Promise<void> => {
    chainType = normalizeChainType(chainType)
    const chain = CHAINS_MAP[chainType]!
    if (chain.disable || chain.mainnetReady === false) {
      throw new Error(`${chain.label} is not available yet`)
    }
    // Every path into local regtest (settings UI, dapp switchChain/switchNetwork,
    // network-type helpers) converges here. The background capability re-reads
    // the browser permission and verifies the service identity before any
    // chain, HD-path, endpoint, account or connected-site state is touched.
    if (chainType === ChainType.QBIT_REGTEST) {
      await regtestAccessService.assertAvailable()
    }
    const currentChainType = preferenceService.getChainType()
    const chainChanged = currentChainType !== chainType
    const sameQbitHdPathNetworkChange =
      chainChanged &&
      QBIT_CHAIN_TYPES.some(candidate => candidate === currentChainType) &&
      QBIT_CHAIN_TYPES.some(candidate => candidate === chainType) &&
      getQbitHdPathForChainType(currentChainType) === getQbitHdPathForChainType(chainType)

    const previousAccount = preferenceService.getCurrentAccount()
    const previousKeyringIndex = preferenceService.getCurrentKeyringIndex()
    const currentAccountIndex = previousAccount?.index ?? 0
    if (sameQbitHdPathNetworkChange) {
      try {
        await keyringService.rearmQbitRestoreFloors()
      } catch (error) {
        // The chain is still unchanged, but a conservative in-memory gate may
        // already be armed. Retry its current-network floor scan asynchronously.
        this.kickPendingQbitRestoreFloorScan()
        throw error
      }
    }
    await keyringService.syncQbitHdPath(getQbitHdPathForChainType(chainType))

    try {
      if (chainChanged) {
        preferenceService.setChainType(chainType)
      }

      const keyring = await this.getCurrentKeyring()
      if (!keyring) throw new Error('no current keyring')
      const selectedAccountIndex = keyring.accounts[currentAccountIndex] ? currentAccountIndex : 0
      // A provider request for the chain that is already active must not
      // re-announce an unchanged account to every origin on that chain.
      const quietReconcile =
        chainChanged ||
        (grantOrigin !== undefined &&
          keyring.accounts[selectedAccountIndex]?.pubkey === previousAccount?.pubkey)
      await this.selectKeyring(keyring, selectedAccountIndex, {
        persistPreference: true,
        ...(quietReconcile ? { broadcastAccountChange: false } : {}),
      })
    } catch (error) {
      try {
        preferenceService.setChainType(currentChainType)
        preferenceService.setCurrentKeyringIndex(previousKeyringIndex)
        preferenceService.setCurrentAccount(previousAccount)
      } catch (rollbackError) {
        log.error('[WalletController] Failed to restore chain preferences in memory', rollbackError)
      }

      try {
        await keyringService.syncQbitHdPath(getQbitHdPathForChainType(currentChainType))
      } catch (rollbackError) {
        log.error('[WalletController] Failed to restore the previous Qbit HD path', rollbackError)
      }

      try {
        await preferenceService.persist()
      } catch (rollbackError) {
        log.error('[WalletController] Failed to persist restored chain preferences', rollbackError)
      }

      // Path rollback or a completed same-path re-arm can leave restored
      // keyrings gated, so lift them again against the unchanged network.
      this.kickPendingQbitRestoreFloorScan()

      throw error
    }

    // The chain is committed. A grant that fails to move still leaves the
    // switch announced, with the origin told it lost access, before the
    // request rejects.
    let grantError: unknown
    // Only a grant moved onto the unchanged active chain is announced on its own.
    const grantBefore =
      grantOrigin !== undefined && !chainChanged
        ? this.grantSnapshot(grantOrigin, chainType)
        : undefined
    if (grantOrigin !== undefined) {
      try {
        await permissionService.updateConnectSite(grantOrigin, { chain: chainType }, true)
      } catch (error) {
        grantError = error
      }
    }

    if (!chainChanged) {
      if (grantBefore !== undefined) {
        await this.announceGrantChange(grantOrigin!, chainType, grantBefore)
      }
      if (grantError !== undefined) throw grantError
      return
    }

    // What was read of the previous network's funding transactions is of no
    // more use (see `qbitFundingTxReads`).
    this.qbitFundingTxReads.clear()
    this.qbitBalanceReuse.clear()
    this.qbitKeptBalances.clear()
    this.forgetQbitAccountTotals()

    // Restored seeds have unscanned floors on the newly active network; either
    // HD-path sync or the explicit same-path re-arm closed their signing gate.
    this.kickPendingQbitRestoreFloorScan()

    sessionService.broadcastChainChange({
      previousChain: currentChainType,
      chain: chainType,
      network: this.getQbitNetworkName(),
      accounts: await this.getProviderAccounts(),
    })

    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.CHAIN_CHANGED,
      params: {
        type: chainType,
      },
    })
    if (grantError !== undefined) throw grantError
  }

  getChainType = () => {
    return preferenceService.getChainType()
  }

  /**
   * Wire the platform's loopback-permission adapter into the regtest
   * capability and react to revocation. Called once by the extension
   * background before the startup chain is resolved.
   */
  initRegtestAccess = (options: {
    adapter: RegtestAccessAdapter
    fetch?: RegtestFetch
    ackStore?: RegtestAccessAckStore
    verification?: { timeoutMs?: number; maxBodyBytes?: number }
  }): void => {
    const ackStore: RegtestAccessAckStore = options.ackStore ?? {
      get: () => preferenceService.getRegtestAccessAck(),
      set: async ack => {
        preferenceService.setRegtestAccessAck(ack)
        await preferenceService.persist()
      },
    }
    regtestAccessService.removeAllListeners()
    regtestAccessService.init({
      adapter: options.adapter,
      ackStore,
      logger: log,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.verification ? { verification: options.verification } : {}),
      now: this.now,
    })
    regtestAccessService.on('changed', status => {
      bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
        method: BUS_METHODS.REGTEST_ACCESS_CHANGED,
        params: status,
      })
    })
    regtestAccessService.on('permissionRemoved', () => {
      void this.enqueueChainStateChange(() => this.leaveRegtestFailClosed('permission_removed'))
    })
  }

  /**
   * Capability-aware startup: a persisted regtest selection is honoured only
   * when the browser permission, the acknowledgement and the service identity
   * all check out right now. Otherwise the persisted chain is normalized to
   * mainnet before any API client is initialized or account refreshed.
   */
  prepareStartupChainType = async (): Promise<ChainType> => {
    const persisted = normalizeChainType(preferenceService.getChainType())
    if (persisted !== ChainType.QBIT_REGTEST || !regtestAccessService.isSupported()) {
      return persisted
    }
    let status: RegtestAccessStatus | undefined
    try {
      status = await regtestAccessService.refresh({ verify: true })
    } catch (error) {
      log.warn('[WalletController] Regtest capability check failed at startup', summarizeError(error))
    }
    if (status?.state === 'available') {
      return persisted
    }
    log.warn('[WalletController] Persisted regtest is not usable at startup; using mainnet', {
      state: status?.state,
      reason: status?.reason,
    })
    preferenceService.setChainType(ChainType.QBIT_MAINNET)
    try {
      await preferenceService.persist()
    } catch (error) {
      log.error('[WalletController] Failed to persist the startup mainnet fallback', summarizeError(error))
    }
    this.dropRegtestApiClients()
    return ChainType.QBIT_MAINNET
  }

  /** Cheap status read for the UI: re-reads permission + acknowledgement, no probe, no prompt. */
  getRegtestAccessStatus = (): Promise<RegtestAccessStatus> => {
    return regtestAccessService.refresh({ verify: false })
  }

  /** Explicit retry of the service verification (never prompts the browser). */
  verifyRegtestAccess = (): Promise<RegtestAccessStatus> => {
    return regtestAccessService.refresh({ verify: true })
  }

  /**
   * Record consent after the wallet UI's own gesture obtained the optional
   * permission. The grant is re-read from the browser inside the service; a
   * caller cannot pass a "granted" flag.
   */
  acknowledgeRegtestAccess = (): Promise<RegtestAccessStatus> => {
    return regtestAccessService.acknowledge()
  }

  /**
   * Disable local regtest inside the extension: leave the network first
   * (through the normal serialized transition), clear the app-level
   * acknowledgement and report the locked state. The browser permission is
   * left alone. Chrome refuses `permissions.remove()` for this origin because
   * the extension's `<all_urls>` content script makes the loopback pattern a
   * required scriptable host, so the grant stays until the user removes it
   * from Chrome's extension settings (which locks the capability through
   * `onRemoved`). The acknowledgement is the switch: without it every entry
   * into regtest re-asks for consent.
   */
  disableRegtestAccess = (): Promise<RegtestAccessStatus> =>
    this.enqueueChainStateChange(async () => {
      await this.leaveRegtestFailClosed('disable')
      await regtestAccessService.clearAcknowledgement()
      // Off regtest by now: a switcher open on another network reads again.
      this.dropRegtestApiClients('may-read-again')
      return regtestAccessService.refresh({ verify: false })
    })

  /**
   * Move off regtest without ever re-entering it. Unlocked wallets go through
   * the full transition (HD path, accounts, events); if that fails or the
   * wallet is locked, the persisted chain is pinned to mainnet directly. The
   * API clients follow the chain and the cached loopback ones are dropped, so
   * nothing stays bound to the loopback endpoint.
   */
  private leaveRegtestFailClosed = async (trigger: 'permission_removed' | 'disable'): Promise<void> => {
    if (preferenceService.getChainType() !== ChainType.QBIT_REGTEST) {
      return
    }
    if (this.isUnlocked()) {
      try {
        await this.performSetChainType(ChainType.QBIT_MAINNET)
        this.dropRegtestApiClients()
        return
      } catch (error) {
        log.error(
          `[WalletController] Chain transition off regtest failed (${trigger}); pinning mainnet directly`,
          summarizeError(error)
        )
      }
    }

    preferenceService.setChainType(ChainType.QBIT_MAINNET)
    try {
      await preferenceService.persist()
    } catch (error) {
      log.error('[WalletController] Failed to persist the mainnet fallback', summarizeError(error))
    }
    this.dropRegtestApiClients()

    // performSetChainType rolls its own failures back onto the *regtest* HD
    // path, so an unlocked keyring can still be deriving m/87'/1' here.
    // Announcing mainnet on top of that would present regtest-derived keys as
    // mainnet addresses, and anything received there would stop being derived
    // once a later unlock restores the real mainnet path. Re-sync the keyring
    // first, and if that cannot be completed, lock the wallet so nothing
    // derives from a path that disagrees with the announced chain.
    let resynced = false
    if (this.isUnlocked()) {
      try {
        await keyringService.syncQbitHdPath(getQbitHdPathForChainType(ChainType.QBIT_MAINNET))
        const keyring = await this.getCurrentKeyring()
        if (!keyring) throw new Error('no current keyring')
        const accountIndex = preferenceService.getCurrentAccount()?.index ?? 0
        await this.selectKeyring(keyring, keyring.accounts[accountIndex] ? accountIndex : 0, {
          persistPreference: true,
          broadcastAccountChange: false,
        })
        resynced = true
      } catch (error) {
        log.error(
          `[WalletController] Failed to move the keyring onto the mainnet path (${trigger}); locking`,
          summarizeError(error)
        )
      }
      if (!resynced) {
        try {
          await this.lockWallet()
        } catch (error) {
          log.error(
            '[WalletController] Failed to lock after an incomplete regtest fallback',
            summarizeError(error)
          )
        }
      }
    }

    sessionService.broadcastChainChange({
      previousChain: ChainType.QBIT_REGTEST,
      chain: ChainType.QBIT_MAINNET,
      network: this.getQbitNetworkName(),
      // Only a keyring moved onto the mainnet path has a mainnet address to give.
      accounts: resynced ? await this.getProviderAccounts() : [],
    })
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.CHAIN_CHANGED,
      params: { type: ChainType.QBIT_MAINNET },
    })
  }

  /**
   * Forget cached clients bound to the loopback endpoint, and what was read
   * through them: the wallet leaves regtest whenever it drops them. `totals`
   * is what the account totals' calls it overtakes answer (see
   * `forgetQbitAccountTotals`): `'may-read-again'` only once the wallet is
   * off regtest already and stays on its network, its wallets unchanged.
   */
  private dropRegtestApiClients(totals?: QbitAccountTotalsClearKind): void {
    for (const key of [...this.qbitApiClients.keys()]) {
      if (key.startsWith(`${ChainType.QBIT_REGTEST}:`)) {
        this.qbitApiClients.delete(key)
      }
    }
    this.qbitFundingTxReads.clear()
    this.qbitBalanceReuse.clear()
    this.qbitKeptBalances.clear()
    this.forgetQbitAccountTotals(totals)
  }

  /** The current account's spendable outputs, always read afresh; see `getQbitUtxoSnapshot`. */
  getQbitUtxos = async () => (await this.readQbitUtxoSnapshot(false)).utxos

  /**
   * The current account's spendable outputs on the active network, with the
   * reserved ones excluded, together with that account and network. The UI
   * caches this for its balance card and hands the outputs back when it
   * builds a send; the chain travels with them so the builder can tell a
   * cache loaded before a network switch from outputs that exist on the
   * network it is building for, and the address lets the UI drop an answer
   * for an account it has since left.
   *
   * Past the explorer's output limit the read walks the account's whole
   * history. A send screen opened again meanwhile joins the read already
   * running for the account instead of starting another walk only while
   * the address statistics read exactly as they did when that read started
   * (`orderQbitHistoryStates`). When they show the history has got further
   * (a broadcast, payment or confirmation the explorer has seen since),
   * the new read replaces the running one, which stops, and whose callers
   * are handed the new read's answer instead; it sees, for example, a
   * send's change. When they differ any other way (a pending send replaced
   * with the counts unchanged, or evicted so that they drop, or a lagging
   * node's older answer) the screen never gets the running read's outputs,
   * which may include change that no longer exists: it reads beside it,
   * sharing that read only with screens whose statistics read as its own
   * did. The running read carries on, so such answers cannot keep
   * restarting it, and its own screens get the outputs of the state they
   * saw, as a read of their own would have given them; a replacement or
   * eviction after its walk's statistics check is not in them. The walk
   * itself reads the history again whenever the statistics moved while it
   * ran, and the reservations apply to each answer after the read, so
   * outputs a send took while it ran are still left out. Without
   * statistics the read is not shared.
   *
   * A caller that passes `readId` can stop waiting with
   * `abandonQbitUtxoSnapshot(readId)`, as the send screen does when it is
   * left; so does every read of a page whose UI port disconnects. A walk
   * nothing waits for any more stops reading.
   *
   * It rides out the explorer's server errors
   * (`readQbitAddressUtxosRidingOut`) only when its caller asks, with
   * `rideOut` the boolean `true`, for a read it can abandon, under a usable
   * `readId`. The arguments cross a JSON port, so anything else, `'true'`
   * and `1` included, is no. The send screen asks for its own reads, the
   * one it opens with and each one it makes again while open (its account
   * or network changed, or the account's plan changed what it holds): it
   * covers the form for the first only, briefly, shows why Next waits
   * meanwhile, and abandons the read when the screen is left, when its
   * account or network changes, or when its page goes away.
   * Its other reads, behind its loading overlay, to prepare a send with no
   * outputs loaded or to send in one transaction, pass a `readId`, so that
   * the page going away abandons them, and do not ask: each reads as every
   * other read does, `getQbitUtxos` and the send builders among them, and
   * fails on a server error as fast as the explorer client alone, as 1.0.9
   * did, unless it joins a read of the screen's that rides them out, whose
   * ride-out it then shares, failing only once that gives up. How reads
   * share one is `sharedQbitAccountUtxos`'s.
   *
   * A read from history that completes leaves its outputs, before any
   * reservation, behind as the account's latest on that network, with the
   * address statistics its walk verified: past the explorer's limit
   * `getAddressBalanceV2` takes its split from them while the statistics
   * still read the same. A read that started later replaces them, even when
   * it found less history, and a read that fails or stops leaves nothing.
   * Locking the wallet or removing a keyring forgets them, and a read asked
   * for before then leaves nothing either.
   */
  getQbitUtxoSnapshot = async (
    readId?: string | null,
    rideOut?: boolean
  ): Promise<QbitUtxoSnapshot> => {
    // Before the first await: the page this read is tied to.
    const waiter = this.openQbitUtxoSnapshotWaiter(readId)
    try {
      return await this.readQbitUtxoSnapshot(
        true,
        waiter?.signal,
        waiter !== undefined && rideOut === true
      )
    } finally {
      waiter?.close()
    }
  }

  /**
   * The calling page stopped waiting for its `getQbitUtxoSnapshot(readId)`:
   * that call rejects, and the read behind it stops once no other caller
   * waits for it. An id the page has no read under is ignored.
   */
  abandonQbitUtxoSnapshot = async (readId: string): Promise<void> => {
    const waiters = this.qbitUtxoSnapshotWaiters.get(this.callingUiPort)
    if (typeof readId !== 'string') return
    waiters?.get(readId)?.abort(new Error('Qbit output read abandoned'))
  }

  /** Every output read the page behind `uiPort` waits for, which is gone. */
  private abandonQbitUtxoSnapshotsOf(uiPort: QbitSendClaimOwner): void {
    const waiters = this.qbitUtxoSnapshotWaiters.get(uiPort)
    this.qbitUtxoSnapshotWaiters.delete(uiPort)
    for (const waiter of waiters?.values() ?? []) {
      waiter.abort(new Error('Qbit output read abandoned'))
    }
  }

  /**
   * Register a snapshot read the calling page may abandon by `readId`.
   * Undefined, and so not abandonable, without a usable id.
   */
  private openQbitUtxoSnapshotWaiter(
    readId: string | null | undefined
  ): { signal: AbortSignal; close: () => void } | undefined {
    if (typeof readId !== 'string' || readId.length === 0 || readId.length > 64) return undefined
    const owner = this.callingUiPort
    let waiters = this.qbitUtxoSnapshotWaiters.get(owner)
    if (!waiters) {
      waiters = new Map()
      this.qbitUtxoSnapshotWaiters.set(owner, waiters)
    }
    const controller = new AbortController()
    const held = waiters
    held.set(readId, controller)
    return {
      signal: controller.signal,
      close: (): void => {
        if (held.get(readId) !== controller) return
        held.delete(readId)
        if (held.size === 0 && this.qbitUtxoSnapshotWaiters.get(owner) === held) {
          this.qbitUtxoSnapshotWaiters.delete(owner)
        }
      },
    }
  }

  /** The snapshot reads pages wait for, by UI port and the page's read id. */
  private readonly qbitUtxoSnapshotWaiters = new Map<
    QbitSendClaimOwner | undefined,
    Map<string, AbortController>
  >()

  private readQbitUtxoSnapshot = async (
    shareRead: boolean,
    signal?: AbortSignal,
    rideOut = false
  ): Promise<QbitUtxoSnapshot> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')

    const chain = this.getChainType()
    const client = this.getQbitApiClient(chain)
    // Before the statistics below are read: a clear while they are in
    // flight leaves the read of the outputs keeping nothing.
    const facts = this.beginQbitOutputsRead(chain, client)
    const activity = shareRead
      ? await Promise.resolve()
          .then(() => client.getAddressStats(account.address, signal ? { signal } : undefined))
          .then(qbitHistoryState)
          .catch(() => undefined)
      : undefined
    if (signal?.aborted) throw signal.reason
    const qbitUtxos =
      activity === undefined
        ? await this.qbitAccountUtxosOn(chain, account, client, signal, facts, rideOut)
        : await this.sharedQbitAccountUtxos(
            chain,
            account,
            client,
            activity,
            signal,
            facts,
            rideOut
          )
    return {
      address: account.address,
      chain,
      utxos: await this.excludeGuardedQbitUtxos(chain, account.address, qbitUtxos),
    }
  }

  /**
   * The account's outputs through the shared snapshot reads
   * (`qbitUtxoSnapshotReads`), joined as they describe, whichever caller
   * started the read, whether or not it asked to ride out server errors.
   *
   * A caller that did not ask, and joins a read that rides them out, shares
   * the ride-out: it gets that read's outputs, or its failure once the
   * ride-out gives up, as late as that is, not the quick failure a read of
   * its own would have met as in 1.0.9. It joins only a read already
   * running for the same account at the same state of its history, which
   * its own would repeat; on the send screen it can do so only from a form
   * its cached outputs serve, past the explorer's output limit or while the
   * screen reads them again after the account's plan changed what it holds.
   *
   * A caller that asked may have joined a read that does not ride them out,
   * or been moved to one as a later caller's replacement. When that read
   * fails as a ride-out would not have let it (`isQbitRideOutFailure`), it
   * reads the outputs again on its own, riding them out; any other failure,
   * one a ride-out meets the same way, it takes as the answer, as it does a
   * failure of a read that rode them out itself. Its own read runs outside
   * the shared reads: a caller arriving meanwhile starts or joins another,
   * which past the limit is a second walk of the history. That read keeps
   * the caller's place among the clears (`facts`), so a clear since the
   * caller was asked leaves it keeping nothing, and ranks among the reads
   * as it starts.
   */
  private async sharedQbitAccountUtxos(
    chain: ChainType,
    account: Account,
    client: QbitWalletApiClient,
    activity: QbitHistoryState,
    signal: AbortSignal | undefined,
    facts: QbitFundingFactsView,
    rideOut: boolean
  ): Promise<UnspentOutput[]> {
    try {
      return await this.qbitUtxoSnapshotReads.run(
        client,
        account.address,
        activity,
        readSignal =>
          this.qbitAccountUtxosOn(chain, account, client, readSignal, facts, rideOut).catch(
            (error: unknown) => {
              if (rideOut && typeof error === 'object' && error !== null) {
                this.qbitRiddenOutFailures.add(error)
              }
              throw error
            }
          ),
        signal
      )
    } catch (error) {
      if (
        !rideOut ||
        signal?.aborted === true ||
        !isQbitRideOutFailure(error) ||
        this.qbitRiddenOutFailures.has(error as object)
      ) {
        throw error
      }
      return this.qbitAccountUtxosOn(chain, account, client, signal, facts, true)
    }
  }

  /** Failures of shared reads that rode out server errors: those are not read again. */
  private readonly qbitRiddenOutFailures = new WeakSet<object>()

  /**
   * The shared snapshot reads in flight, per API client and address, each
   * for the state of the address's history its first caller's statistics
   * showed (`orderQbitHistoryStates`): a caller at the same state as one of
   * them joins it, one whose history has got further than the latest
   * replaces that one, and any other starts a read for its own state beside
   * the latest, which no later caller replaces.
   */
  private qbitUtxoSnapshotReads = new QbitReplaceableReads<UnspentOutput[], QbitHistoryState>(
    orderQbitHistoryStates
  )

  /**
   * The latest completed read of an account's outputs from history per API
   * client and address: what the balance split needs of its outputs
   * (`QbitReadOutput`), before any reservation, with the
   * address statistics (`qbitStatsSnapshot`) its walk verified. A read that
   * started later replaces one that started earlier, even when it found
   * less history, as after an eviction. Kept in memory only, for the
   * `QBIT_LATEST_UTXO_READS_PER_CLIENT` addresses most recently used, and
   * forgotten whenever the wallet locks (`lockWallet`, which the auto-lock
   * timer uses too, and the keyring service's own lock after an address-type
   * change it cannot roll back, in `changeAddressType`), when its data is
   * reset (`resetAllData`) or when a keyring is removed; none counts while
   * the wallet reads locked, and a read asked for before one of these keeps
   * nothing, whenever it starts (`beginQbitOutputsRead`). See
   * `qbitAccountUtxosOn` and `getAddressBalanceV2`.
   */
  private readonly qbitLatestUtxoReads = new QbitLatestAnswers<{
    stats: string
    utxos: QbitReadOutput[]
    /** The earliest tip height at which a coinbase output the read left out matures. */
    matureAt?: number
    /** The lowest tip height at which every coinbase output the read took in is mature. */
    matureFrom?: number
  }>(QBIT_LATEST_UTXO_READS_PER_CLIENT)

  /**
   * The reads behind classifying any address's outputs, shared by the
   * balance (`getAddressBalanceV2`) and every read of outputs
   * (`qbitAccountUtxosOn`, the recovery sources): one
   * limiter per API client, so the wallet keeps at most
   * `QBIT_CLASSIFY_MAX_READS_IN_FLIGHT` of them in flight to one explorer,
   * and what funding transactions said of their outputs, so a balance poll of
   * an address whose outputs did not change reads none of them again. The
   * balance reads no transaction at all for an output a coinbase maturity
   * deep, and keeps nothing of it, nor does the send screen's read
   * (`qbitAccountUtxosOn`), which lists those as candidates: a transaction
   * reads and checks each input it spends before its first signature
   * (`checkQbitSpendOn`), and keeps what it reads here. It keeps the facts of
   * at most `QBIT_FUNDING_FACTS_MAX_OUTPOINTS`
   * (65,536) outputs, so the balance of an address with more outputs younger
   * than that or unconfirmed reads none of them one by one: it answers with
   * the total alone, the split unknown, and backs off
   * (`getQbitSpendableBalanceV2`). Every
   * read of outputs a send, sweep or plan may spend (`qbitAccountUtxosOn`,
   * the recovery sources) still reads afresh an output that
   * is not a coinbase output and is younger than a coinbase must be to
   * mature, and its answer replaces the kept one; so after one wrong
   * `is_coinbase` answer the balance can count a reward younger than 1,000
   * blocks as Available until such a read or a clear, while no send can
   * select it (see `QbitFundingTxReads`). In memory only. Nothing is served from it or kept
   * in it while the wallet reads locked, and it is forgotten wherever
   * `qbitLatestUtxoReads` is (whenever the wallet locks, when its data is
   * reset, when a keyring is removed), when the network changes
   * (`performSetChainType`) and when the regtest clients are dropped
   * (`dropRegtestApiClients`); a read that began before then keeps nothing.
   */
  private readonly qbitFundingTxReads = new QbitFundingTxReads({
    usable: (): boolean => this.isUnlocked(),
  })

  /**
   * The balance answers of accounts with at least
   * `QBIT_BALANCE_REUSE_MIN_OUTPUTS` outputs kept for reuse
   * (`getAddressBalanceV2`), so that a poll of such an account that has not
   * changed reads its statistics and the tip, and no listing. In memory
   * only. Nothing is reused or kept while the wallet reads locked, and they
   * are forgotten wherever `qbitFundingTxReads` is, and again as a keyring
   * removal ends; a read that began before then keeps nothing. An answer is
   * reused only while no fact `qbitFundingTxReads` keeps has changed or gone
   * since its read began (`QbitFundingTxReads.factChanges`), as when a read
   * of outputs for a send replaces one the explorer answered wrongly before,
   * or facts are pushed out: the next poll then lists the outputs again with
   * the facts kept then.
   */
  private readonly qbitBalanceReuse = new QbitBalanceReuse({
    usable: (): boolean => this.isUnlocked(),
  })

  /**
   * The last complete balance answer per network and address, with when its
   * read began (`getAddressBalanceV2`), for a newly opened page to show at
   * once, dimmed, while its own first read runs (`getKeptAddressBalance`).
   * In memory only, a few addresses per network. Nothing is kept or served
   * while the wallet reads locked, and it is forgotten wherever
   * `qbitBalanceReuse` is, and as a transaction goes out and again as it
   * settles (`submitQbitTx`); a read that began before then keeps nothing.
   * See `QbitKeptBalances`.
   */
  private readonly qbitKeptBalances = new QbitKeptBalances({
    usable: (): boolean => this.isUnlocked(),
  })

  /**
   * The account switcher's totals (`getQbitAccountTotals`,
   * `readQbitAccountTotal`): each account's total from one small read of
   * its statistics, per API client and address, fresh for
   * `QBIT_ACCOUNT_TOTAL_FRESH_MS` (60 s) and fed by every balance read
   * (`getAddressBalanceV2`), so the current account rarely needs a read of
   * its own. Its reads are fresh reads, each a request of its own, and
   * have a limiter of their own, `QBIT_ACCOUNT_TOTALS_MAX_READS_IN_FLIGHT`
   * per client. Every submission of a transaction to an explorer
   * (`submitQbitTx`) leaves that client's totals in place but no longer
   * fresh, and those read soon after fresh for less long, or not kept when
   * a balance read fed them. In memory only, never persisted.
   * Nothing is served from it or kept in it while the wallet reads locked,
   * and it is forgotten wherever `qbitFundingTxReads` is
   * (`forgetQbitAccountTotals`: whenever the wallet locks, when its data is
   * reset, when a keyring is removed, when the network changes and when the
   * regtest clients are dropped); a read that began before then keeps
   * nothing, and one still waiting or in flight is cancelled, its caller
   * reading once more only after a wallet's removal or the regtest access
   * turned off while on another network. See `QbitAccountTotals`.
   */
  private readonly qbitAccountTotals = new QbitAccountTotals({
    usable: (): boolean => this.isUnlocked(),
  })

  /**
   * The outputs a send is built from: the ones the caller loaded, or the
   * account's outputs on `chain` when it loaded none. Outputs a caller
   * loaded must name the network they were loaded on, and it must be
   * `chain`. The UI's cache is not keyed by network, and the scriptPubKey
   * filter below cannot tell networks apart, so without this a switch in
   * another window between the cache being read and this request starting
   * would let the builder accept another network's outpoints and stamp the
   * identity with `chain`; the one-time signature would then be spent on a
   * transaction the node has to reject for missing inputs.
   */
  private async qbitSendInputsOn(
    chain: ChainType,
    account: Account,
    providedUtxos: UnspentOutput[] | undefined,
    providedUtxoChain: ChainType | undefined,
    providedUtxoAddress: string | undefined,
    facts: QbitFundingFactsView
  ): Promise<UnspentOutput[]> {
    if (providedUtxos === undefined) {
      return this.assertQbitAccountOutputs(
        account,
        await this.qbitAccountUtxosOn(chain, account, undefined, undefined, facts)
      )
    }
    if (providedUtxoChain === undefined) {
      throw new Error('Qbit inputs must name the network they were loaded on')
    }
    if (providedUtxoChain !== chain) {
      throw new Error('Qbit network changed since the inputs were loaded')
    }
    // Nor may another account's outputs, cached before a switch in another
    // window, stand in for the selected account's.
    if (providedUtxoAddress === undefined) {
      throw new Error('Qbit inputs must name the account they were read for')
    }
    if (providedUtxoAddress !== account.address) {
      throw new Error('Qbit account changed since the inputs were loaded')
    }
    return this.assertQbitAccountOutputs(account, providedUtxos)
  }

  /**
   * `outputs`, each the account's own (`isQbitAccountOutput`): an output
   * without a scriptPubKey, or with another, is refused rather than taken
   * for the account's or skipped. Both send builders' inputs pass here.
   */
  private assertQbitAccountOutputs(account: Account, outputs: UnspentOutput[]): UnspentOutput[] {
    const accountScriptPubKey = account.p2mr?.scriptPubKey
    for (const output of outputs) {
      if (!output.scriptPk) {
        throw new Error('Qbit inputs must carry their scriptPubKey')
      }
      if (!isQbitAccountOutput(output, accountScriptPubKey)) {
        throw new Error('Qbit inputs must belong to the selected account')
      }
    }
    return outputs
  }

  /**
   * The place of a read of outputs among the clears of `qbitFundingTxReads`
   * (`QbitClassifyOptions.facts`), taken by a caller when it is asked for
   * the outputs, before awaits of its own, so that a lock, a reset, a keyring
   * removal or a network switch while it waits leaves the read keeping and
   * served nothing. Its place among the clears of `qbitLatestUtxoReads` is
   * taken with it (`qbitOutputsReadPlaces`), so a lock, a reset or a keyring
   * removal meanwhile leaves it keeping no read of the history either, even
   * after a new unlock, through whichever caller it comes.
   */
  private beginQbitOutputsRead(
    chain: ChainType = this.getChainType(),
    client: QbitWalletApiClient = this.getQbitApiClient(chain)
  ): QbitFundingFactsView {
    const facts = this.qbitFundingTxReads.begin(client)
    this.qbitOutputsReadPlaces.set(facts, this.qbitLatestUtxoReads.start())
    return facts
  }

  /**
   * The place among the clears of `qbitLatestUtxoReads` that the caller of
   * each read of outputs took when it was asked for them, by the view of
   * `qbitFundingTxReads` it took with it (`beginQbitOutputsRead`), which it
   * hands the read (`qbitAccountUtxosOn`).
   */
  private readonly qbitOutputsReadPlaces = new WeakMap<QbitFundingFactsView, number>()

  /**
   * The account's unspent outputs on `chain`, before any reservation is
   * applied. The read, an over-limit walk included, stops once `signal`
   * aborts. A read from history that completes is kept as the account's
   * latest on `chain` (`qbitLatestUtxoReads`), in the order reads started,
   * under the address statistics its walk verified, not ones read before
   * it, which may have moved since; one that fails or stops leaves nothing,
   * and so does any read while the wallet is locked. `facts` is the place
   * among the clears of `qbitFundingTxReads` and of `qbitLatestUtxoReads`
   * its caller took when it was asked for the outputs, before awaits of its
   * own (`beginQbitOutputsRead`): a clear since then leaves the read keeping
   * nothing, however late it starts. Every caller takes it so; a view begun
   * anywhere else is refused.
   * With `rideOut`, which only a snapshot read its caller can abandon asks
   * for (`getQbitUtxoSnapshot`), the read rides out the explorer's server
   * errors (`readQbitAddressUtxosRidingOut`); without it, it fails on one as
   * fast as the explorer client alone.
   */
  private async qbitAccountUtxosOn(
    chain: ChainType,
    account: Account,
    client: QbitWalletApiClient = this.getQbitApiClient(chain),
    signal: AbortSignal | undefined,
    facts: QbitFundingFactsView,
    rideOut = false
  ): Promise<UnspentOutput[]> {
    // Ranked among the reads as it starts reading; placed among the clears
    // where its caller was asked.
    const order = this.qbitLatestUtxoReads.start()
    const since = this.qbitOutputsReadPlaces.get(facts)
    if (since === undefined) throw new Error('A read of outputs its caller did not begin')
    const read = rideOut ? readQbitAddressUtxosRidingOut : readQbitAddressUtxos
    const { utxos, historyStats, matureAt, matureFrom } = await read(client, account.address, {
      ...(signal ? { signal } : {}),
      fundingTxReads: this.qbitFundingTxReads,
      facts,
    })
    const outputs = utxos.map(v => ({
      txid: v.txid,
      vout: v.vout,
      satoshis: v.satoshis,
      scriptPk: v.scriptPk,
      addressType: v.addressType,
      pubkey: account.pubkey,
      ...(v.unconfirmed ? { unconfirmed: true, unconfirmedAncestors: v.unconfirmedAncestors } : {}),
    }))
    if (historyStats && this.isUnlocked()) {
      this.qbitLatestUtxoReads.keep(
        client,
        account.address,
        order,
        {
          stats: qbitStatsSnapshot(historyStats),
          utxos: utxos.map(qbitReadOutput),
          ...(matureAt !== undefined ? { matureAt } : {}),
          ...(matureFrom !== undefined ? { matureFrom } : {}),
        },
        since
      )
    }
    return outputs
  }

  /**
   * `chain` is the network the original is looked up on and the replacement
   * is priced for. A builder captures it before this first await, so a
   * network switched in another window while the lookup or the fee quote is
   * in flight cannot bind the replacement to a network its inputs do not
   * exist on.
   *
   * The explorer's JSON only names the transaction, reports whether it is
   * still pending and supplies the prevouts. Everything the replacement
   * copies comes from raw bytes that hash to `txid`, and only once this
   * account's signature over them verifies on every input, so a backend can
   * neither redirect the original's outputs nor present a send the account
   * never signed.
   *
   * The explorer reads of the original, its JSON, its raw bytes and what
   * spends it, share one deadline, `QBIT_FEE_BUMP_ASSESSMENT_DEADLINE_MS`,
   * and these are the slow reads of a bump: they all happen before the user
   * signs. It starts once the assessment has been through the send guard's
   * queue, which a broadcast can hold for as long as its own deadline: the
   * wait spends none of it. The check of the original's inputs, last, has a
   * deadline of its own after those reads (see there).
   * The original's output count goes with the plan, so its broadcast only
   * asks what spends them.
   */
  private assessQbitFeeBump = async (
    txid: string,
    requestedFeeRate?: number,
    chain: ChainType = this.getChainType()
  ): Promise<QbitFeeBumpAssessment> => {
    const operation = new QbitExplorerOperation(QBIT_FEE_BUMP_ASSESSMENT_DEADLINE_MS, undefined, {
      started: false,
    })
    if (!isQbitChainType(chain) || !isHexByteString(txid, 32)) {
      return { eligible: false, reason: 'unverifiable' }
    }
    const originalTxid = txid.toLowerCase()

    const account = preferenceService.getCurrentAccount()
    const signMethod = getAccountCapabilities(account).signMethod
    if (
      !account?.p2mr ||
      (signMethod !== AccountSignMethod.Local && signMethod !== AccountSignMethod.External)
    ) {
      return { eligible: false, reason: 'not_wallet_transaction' }
    }
    if (
      !isHexByteString(account.p2mr.scriptPubKey) ||
      !isHexByteString(account.p2mr.leafScript) ||
      !isHexByteString(account.p2mr.pubkey || account.pubkey, 32)
    ) {
      return { eligible: false, reason: 'unverifiable' }
    }
    // The signature check proves spends of the single-key leaf of this pubkey,
    // so the stored scripts the replacement is built from must be that leaf.
    const pubkeyLeafScript = singleKeyLeafScript(
      qbitHexToBytes(account.p2mr.pubkey || account.pubkey)
    )
    const pubkeyScriptPubKey = qbitP2mrScriptPubKey(
      p2mrLeafHash(P2MR_LEAF_VERSION_V1, pubkeyLeafScript)
    )
    if (
      qbitBytesToHex(pubkeyLeafScript) !== account.p2mr.leafScript.toLowerCase() ||
      qbitBytesToHex(pubkeyScriptPubKey) !== account.p2mr.scriptPubKey.toLowerCase()
    ) {
      return { eligible: false, reason: 'unverifiable' }
    }

    // A replacement conflicts with every transaction that spends one of the
    // original's outputs, and qbit Core evicts them all once its fee covers
    // theirs. The wallet sends from its own unconfirmed change, so a later
    // payment, the wallet's own or anyone's, would vanish with the bump; it
    // is refused instead. The wallet's own records catch a spend the
    // explorer has not indexed yet, and are asked first: both questions wait
    // their turn on the send guard's queue, and the deadline starts once they
    // are answered. The explorer, below, catches a spend made elsewhere.
    await this.settleQbitRecentSpends(chain, account.address)
    const dependentSpend = await qbitSendGuardService.hasDependentSpend(chain, originalTxid)
    // The replacement spends the original's inputs again, and the guard
    // refuses its claim while a send plan holds one of them (see below);
    // asked here, before the deadline starts, as the question above is.
    const planHeld = await qbitSendGuardService.getPlanHeldOutpointKeys(chain)
    operation.start()

    const client = this.getQbitApiClient(chain)
    let transaction: EsploraTx
    try {
      transaction = await client.getTx(originalTxid, operation.read())
    } catch (error) {
      if (error instanceof QbitApiError && error.kind === 'not_found' && error.status === 404) {
        return { eligible: false, reason: 'gone' }
      }
      throw error
    }

    if (transaction.txid.toLowerCase() !== originalTxid) {
      return { eligible: false, reason: 'unverifiable' }
    }
    if (transaction.status.confirmed) {
      return { eligible: false, reason: 'confirmed' }
    }

    let raw: QbitRawP2mrTransaction | undefined
    try {
      raw = qbitRawP2mrTransaction(
        (await getQbitRawTransaction(client, originalTxid, operation.read())).transaction
      )
    } catch (error) {
      if (error instanceof QbitApiError) {
        if (error.kind === 'not_found' && error.status === 404) {
          return { eligible: false, reason: 'gone' }
        }
        // @qbit-oss/api refuses malformed bytes, and bytes that do not hash
        // to the requested txid, as `parse`, and a reply past
        // `maxResponseBytes` as `response_too_large`.
        if (error.kind === 'parse' || error.kind === 'response_too_large') {
          return { eligible: false, reason: 'unverifiable' }
        }
        throw error
      }
      // Malformed bytes, or bytes that do not hash to the requested txid.
      return { eligible: false, reason: 'unverifiable' }
    }
    if (!raw) {
      return { eligible: false, reason: 'unverifiable' }
    }
    const original = raw.tx

    if (
      original.inputs.length === 0 ||
      original.outputs.length === 0 ||
      !original.inputs.some(input => input.sequence < 0xfffffffe)
    ) {
      return { eligible: false, reason: 'non_replaceable' }
    }
    if (transaction.vin.length !== original.inputs.length || !isSafeSatoshiValue(transaction.fee)) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const accountScriptPubKey = account.p2mr.scriptPubKey.toLowerCase()
    const seenOutpoints = new Set<string>()
    const spentOutputs: P2mrSpentOutput[] = []
    let totalInput = 0
    for (const [index, input] of original.inputs.entries()) {
      const inputTxid = raw.inputTxids[index]!
      const listed = transaction.vin[index]!
      if (
        typeof listed.txid !== 'string' ||
        listed.txid.toLowerCase() !== inputTxid ||
        listed.vout !== input.prevout.vout
      ) {
        return { eligible: false, reason: 'unverifiable' }
      }
      const prevout = listed.prevout
      const outpoint = `${inputTxid}:${input.prevout.vout}`
      if (
        listed.is_coinbase ||
        !prevout ||
        !isSafeSatoshiValue(prevout.value, 1) ||
        !isHexByteString(prevout.scriptpubkey) ||
        prevout.scriptpubkey.toLowerCase() !== accountScriptPubKey ||
        seenOutpoints.has(outpoint)
      ) {
        return { eligible: false, reason: 'not_wallet_transaction' }
      }
      seenOutpoints.add(outpoint)
      // Explorer-supplied, but committed to by every input's signature below.
      spentOutputs.push({
        value: BigInt(prevout.value),
        scriptPubKey: qbitHexToBytes(prevout.scriptpubkey),
      })
      totalInput += prevout.value
      if (!Number.isSafeInteger(totalInput)) {
        return { eligible: false, reason: 'unverifiable' }
      }
    }

    let totalOutput = 0
    const outputValues: number[] = []
    for (const output of original.outputs) {
      const value = Number(output.value)
      if (!isSafeSatoshiValue(value) || !isQbitFeeBumpCopyableOutput(output)) {
        return { eligible: false, reason: 'unverifiable' }
      }
      outputValues.push(value)
      totalOutput += value
      if (!Number.isSafeInteger(totalOutput)) {
        return { eligible: false, reason: 'unverifiable' }
      }
    }

    const originalFee = totalInput - totalOutput
    if (originalFee < 0 || originalFee !== transaction.fee) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const leafScript = qbitHexToBytes(account.p2mr.leafScript)
    const controlBlock = buildControlBlock(P2MR_LEAF_VERSION_V1, [])
    const outputScripts = original.outputs.map(output => output.scriptPubKey)
    const originalEstimate = estimateQbitP2mrTransaction({
      inputCount: original.inputs.length,
      outputScriptLengths: outputScripts.map(script => script.length),
      leafScriptLength: leafScript.length,
      controlBlockLength: controlBlock.length,
    })
    if (originalEstimate.vsize !== raw.size) {
      return { eligible: false, reason: 'unverifiable' }
    }

    if (
      !qbitP2mrTransactionSignedBy({
        transaction: raw,
        spentOutputs,
        pubkey: qbitHexToBytes(account.p2mr.pubkey || account.pubkey),
      })
    ) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const walletOutputIndexes = outputScripts.flatMap((script, index) =>
      qbitBytesToHex(script) === accountScriptPubKey ? [index] : []
    )
    if (walletOutputIndexes.length === 0) {
      return { eligible: false, reason: 'no_change' }
    }
    const changeOutputIndex = walletOutputIndexes[0]!
    if (
      walletOutputIndexes.length !== 1 ||
      changeOutputIndex !== original.outputs.length - 1 ||
      !outputScripts.some((script, index) => index !== changeOutputIndex && script[0] !== 0x6a)
    ) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const changeBefore = outputValues[changeOutputIndex]!
    if (changeBefore < QBIT_P2MR_DUST) {
      return { eligible: false, reason: 'unverifiable' }
    }

    // A later spend the wallet's own records hold (see above).
    if (dependentSpend) {
      return { eligible: false, reason: 'has_descendants' }
    }
    // A send plan holds an input of the original: a completed plan holds
    // its payment's until the payment confirms or the plan is dismissed, so
    // that nothing outside the plan spends them while the payment it names
    // is unconfirmed, a replacement included. The guard refuses the bump's
    // claim for it, so it is not offered; once the plan lets go, it is.
    if ([...seenOutpoints].some(key => planHeld.has(key))) {
      return { eligible: false, reason: 'held_by_send_plan' }
    }
    let spenders: (string | undefined)[]
    try {
      spenders = await getQbitTxSpenders(
        client,
        originalTxid,
        original.outputs.length,
        operation.read()
      )
    } catch (error) {
      if (error instanceof QbitApiError) throw error
      return { eligible: false, reason: 'unverifiable' }
    }
    if (spenders.some(spender => spender !== undefined)) {
      return { eligible: false, reason: 'has_descendants' }
    }

    let feeRate = requestedFeeRate
    if (feeRate === undefined) {
      const feeSummary = await operation.within(this.getFeeSummary(chain))
      feeRate = Math.max(
        ...feeSummary.list
          .map(item => item.feeRate)
          .filter(item => Number.isFinite(item) && item > 0)
      )
    }
    if (!Number.isFinite(feeRate) || feeRate! <= 0) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const originalFeeRate = originalFee / raw.size
    // qbit Core asks a replacement for a higher rate and for added fee of
    // 0.25 bits per vbyte of its own size (DEFAULT_INCREMENTAL_RELAY_FEE{250}
    // sat/kvB). The wallet deliberately asks more, as it did while its floor
    // was 1 bit/vB (#182): a rate of at least the next whole bits/vB above the
    // original's, and added fee of at least 1 bit per vbyte (checked below).
    // The bump is then valid also at a node that raises its incremental
    // relay fee to 1 bit/vB, and a bump of a transaction paying less than
    // 1 bit/vB reaches at least 1 bit/vB, the rate the wallet sends at
    // without an estimate, rather than rising by only 0.25.
    const targetFeeRate = Math.max(feeRate!, Math.floor(originalFeeRate) + 1)
    const withChangeEstimate = estimateQbitP2mrTransaction({
      inputCount: original.inputs.length,
      outputScriptLengths: outputScripts.map(script => script.length),
      leafScriptLength: leafScript.length,
      controlBlockLength: controlBlock.length,
      feeRate: targetFeeRate,
    })
    const targetFee = Math.max(
      originalFee + 1,
      originalFee + withChangeEstimate.vsize,
      withChangeEstimate.fee
    )
    if (!Number.isSafeInteger(targetFee)) {
      return { eligible: false, reason: 'unverifiable' }
    }

    const changeAfterTarget = changeBefore - (targetFee - originalFee)
    let outputs: P2mrTransactionOutput[]
    let replacementFee: number
    let replacementVsize: number
    let changeAfter: number
    let changeDropped: boolean

    if (changeAfterTarget >= QBIT_P2MR_DUST) {
      outputs = original.outputs.map((output, index) => ({
        value: index === changeOutputIndex ? BigInt(changeAfterTarget) : output.value,
        scriptPubKey: output.scriptPubKey,
      }))
      replacementFee = targetFee
      replacementVsize = withChangeEstimate.vsize
      changeAfter = changeAfterTarget
      changeDropped = false
    } else {
      outputs = original.outputs.flatMap((output, index) =>
        index === changeOutputIndex
          ? []
          : [{ value: output.value, scriptPubKey: output.scriptPubKey }]
      )
      const withoutChangeEstimate = estimateQbitP2mrTransaction({
        inputCount: original.inputs.length,
        outputScriptLengths: outputs.map(output => output.scriptPubKey.length),
        leafScriptLength: leafScript.length,
        controlBlockLength: controlBlock.length,
      })
      replacementFee = originalFee + changeBefore
      replacementVsize = withoutChangeEstimate.vsize
      changeAfter = 0
      changeDropped = true
    }

    const feeDelta = replacementFee - originalFee
    const replacementFeeRate = replacementFee / replacementVsize
    if (
      !qbitReplacementFeeAllowed(
        { fee: originalFee, vsize: raw.size },
        { fee: replacementFee, vsize: replacementVsize }
      )
    ) {
      return { eligible: false, reason: 'insufficient_change' }
    }

    // The bump spends the original's inputs again, and the wallet's signing
    // of it checks each of them against its funding transaction
    // (`signQbitP2mrLocally`): an unconfirmed one must be the account's own
    // change all the way down. The original's need not be: nothing above
    // asks more of them than the account's signature, which a website's
    // request, or other software holding the same key, can have given to a
    // spend of anything that pays the account. The same check here, last,
    // so that a bump offered passed, when it was assessed, the check its
    // signing makes; an External signer's bump, signed elsewhere, has this
    // check and the build's, and no other. It reads the tip once, at once
    // and outside the limiter, the funding transaction of each input, and,
    // for an unconfirmed one, every parent of each unconfirmed transaction
    // before it, confirmed parents included: each transaction once, through
    // the limiter. Its deadline is its own, the signing's
    // (`QBIT_SPEND_CHECK_DEADLINE_MS`), from here, as the reads above may
    // have spent most of theirs (see `QBIT_FEE_BUMP_ASSESSMENT_DEADLINE_MS`),
    // and it leaves nothing running when it settles. Only its own failure
    // is a verdict: one that could not check an input (`unchecked`) is
    // none, and is thrown as any other read here that fails.
    // Each input as its signature commits to it; one these do not name (none
    // can be missing) would be refused by the check as no output at all.
    const inputTxids = raw.inputTxids
    try {
      await this.checkQbitSpendOn(
        chain,
        account.address,
        original.inputs.map((input, index) => ({
          txid: inputTxids[index] ?? '',
          vout: input.prevout.vout,
          satoshis: Number(spentOutputs[index]?.value ?? -1n),
          scriptPk: accountScriptPubKey,
        }))
      )
    } catch (error) {
      const problem = qbitSpendCheckProblemOf(error)
      if (problem === 'not_spendable') return { eligible: false, reason: 'inputs_not_spendable' }
      if (problem === 'mismatch' || problem === 'not_found') {
        return { eligible: false, reason: 'unverifiable' }
      }
      throw error
    }

    return {
      eligible: true,
      plan: {
        account,
        original,
        spentOutputs,
        outputs,
        details: {
          originalTxid,
          originalOutputCount: original.outputs.length,
          originalFee,
          replacementFee,
          feeDelta,
          originalFeeRate,
          replacementFeeRate,
          replacementVsize,
          changeBefore,
          changeAfter,
          changeDropped,
        },
      },
    }
  }

  getQbitFeeBumpEligibility = async (txid: string): Promise<QbitFeeBumpEligibility> => {
    try {
      const assessment = await this.assessQbitFeeBump(txid)
      if (!assessment.eligible) return assessment
      return { eligible: true, ...assessment.plan.details }
    } catch (error) {
      log.warn('[WalletController] Unable to verify qbit fee-bump eligibility', error)
      return { eligible: false, reason: 'unverifiable' }
    }
  }

  createBumpFeeQbitPsbt = async ({
    txid,
    feeRate,
  }: {
    txid: string
    feeRate?: number
  }): Promise<ToSignData> => {
    // The original is fetched, and the replacement priced and bound, on the
    // network active when the request starts: its inputs exist nowhere else,
    // and a switch in another window during the lookup or the preflight
    // must not bind it to whichever network is active when they return.
    const chain = this.getChainType()
    let assessment: QbitFeeBumpAssessment
    try {
      assessment = await this.assessQbitFeeBump(txid, feeRate, chain)
    } catch (error) {
      log.warn('[WalletController] Unable to prepare qbit fee replacement', error)
      throw new Error(t('fee_bump_unavailable'))
    }
    if (!assessment.eligible) {
      throw new Error(`${t('fee_bump_unavailable')} (${assessment.reason})`)
    }

    const { account, original, spentOutputs, outputs, details } = assessment.plan
    if (preferenceService.getCurrentAccount()?.address !== account.address) {
      throw new Error(t('fee_bump_unavailable'))
    }

    const pubkey = account.p2mr!.pubkey || account.pubkey
    const leafScript = qbitHexToBytes(account.p2mr!.leafScript)
    const leafHash = p2mrLeafHash(P2MR_LEAF_VERSION_V1, leafScript)
    const controlBlock = buildControlBlock(P2MR_LEAF_VERSION_V1, [])
    const psbt = createP2mrPsbt({
      version: original.version,
      locktime: original.locktime,
      inputs: original.inputs.map((input, index) => ({
        prevout: input.prevout,
        sequence: input.sequence,
        witnessUtxo: spentOutputs[index]!,
        leafScript,
        controlBlock,
        merkleRoot: leafHash,
      })),
      outputs,
    })

    const builtSummary = decodeQbitPsbt(psbt)
    const builtFee = Number(builtSummary.fee)
    const builtVsize = estimateQbitP2mrTransaction({
      inputCount: builtSummary.inputs.length,
      outputScriptLengths: builtSummary.outputs.map(output => output.scriptPubKey.length),
      leafScriptLength: leafScript.length,
      controlBlockLength: controlBlock.length,
    }).vsize
    if (builtFee !== details.replacementFee || builtVsize !== details.replacementVsize) {
      throw new Error(t('fee_bump_unavailable'))
    }

    const toSignInputs = original.inputs.map((_, index) => ({
      index,
      publicKey: pubkey,
    }))
    const qbitP2mrSigningKeys = original.inputs.map((_, inputIndex) => ({
      inputIndex,
      publicKey: pubkey,
      leafHash: qbitBytesToHex(leafHash),
    }))
    const signatureBudget = await keyringService.preflightP2mrPsbtSigning(account.address, {
      psbt,
      keys: qbitSigningKeysFromSerializable(qbitP2mrSigningKeys),
    })

    // Every output the replacement pays besides change. The user has nothing
    // else to compare the replacement with, so the recipients the original
    // signed for are shown beside the transaction it replaces.
    const network = chainTypeToQbitNetworkName(chain)
    const accountScriptPubKey = account.p2mr!.scriptPubKey.toLowerCase()
    const recipientDetails = outputs.flatMap(output =>
      output.scriptPubKey[0] === 0x6a || qbitBytesToHex(output.scriptPubKey) === accountScriptPubKey
        ? []
        : [
            {
              label: t('to'),
              value: outputScriptToAddress(output.scriptPubKey, network),
              type: PsbtActionDetailType.ADDRESS,
            },
            {
              label: t('amount'),
              value: Number(output.value),
              type: PsbtActionDetailType.SATOSHIS,
            },
          ]
    )

    return {
      psbtHex: qbitPsbtToHex(psbt),
      toSignInputs,
      qbitP2mrSigningKeys,
      // The replacement was verified against the live original on the
      // network captured before the lookup, so it is bound to that network
      // like a fresh send.
      qbitBroadcastIdentity: qbitBroadcastIdentityOf(psbt, chain),
      signatureBudget,
      feeBump: details,
      autoFinalized: true,
      estimatedFee: details.replacementFee,
      action: {
        name: t('bump_fee'),
        description: t('fee_bump_review_description'),
        details: [
          {
            label: t('replaces_transaction'),
            value: details.originalTxid,
            type: PsbtActionDetailType.TEXT,
          },
          ...recipientDetails,
          {
            label: t('original_fee'),
            value: details.originalFee,
            type: PsbtActionDetailType.SATOSHIS,
          },
          {
            label: t('replacement_fee'),
            value: details.replacementFee,
            type: PsbtActionDetailType.SATOSHIS,
          },
          {
            label: t('fee_increase'),
            value: details.feeDelta,
            type: PsbtActionDetailType.SATOSHIS,
            highlight: true,
          },
          // Rounded down, never shown above the rate paid.
          {
            label: t('original_fee_rate'),
            value: `${formatQbitFeeRateRoundedDown(details.originalFeeRate)} bits/vB`,
            type: PsbtActionDetailType.TEXT,
          },
          {
            label: t('replacement_fee_rate'),
            value: `${formatQbitFeeRateRoundedDown(details.replacementFeeRate)} bits/vB`,
            type: PsbtActionDetailType.TEXT,
          },
        ],
        type: PsbtActionType.CUSTOM,
      },
    }
  }

  /**
   * Read and check the funding transaction of every one of `inputs`, the
   * inputs a transaction of `address` on `chain` spends, before its first
   * signature (`checkQbitSpendInputs`), through the shared reader and its
   * limiter. `facts` is the place among the reader's clears its caller took
   * when it was asked (`beginQbitOutputsRead`); `signal` stops it; with
   * `rideOut` it rides out the explorer's server errors, as only a send
   * plan's check does; `ownTransactions` are transactions the caller holds,
   * keyed by txid, outputs in order. A failed input rejects with the cause in the
   * user's language (`qbitSpendCheckFailure`); once `signal` aborts it rejects
   * with its reason.
   */
  private async checkQbitSpendOn(
    chain: ChainType,
    address: string,
    inputs: readonly QbitSpendInput[],
    {
      facts,
      signal,
      rideOut = false,
      ownTransactions,
      deadlineMs,
    }: {
      facts?: QbitFundingFactsView
      signal?: AbortSignal
      rideOut?: boolean
      ownTransactions?: ReadonlyMap<string, readonly { value: number; script: string }[]>
      /** Its own deadline, when not `QBIT_SPEND_CHECK_DEADLINE_MS`. */
      deadlineMs?: number
    } = {}
  ): Promise<QbitCheckedSpend> {
    try {
      return await checkQbitSpendInputs(this.getQbitApiClient(chain), address, inputs, {
        fundingTxReads: this.qbitFundingTxReads,
        ...(facts ? { facts } : {}),
        ...(signal ? { signal } : {}),
        ...(rideOut ? { rideOutServerErrors: true as const } : {}),
        ...(ownTransactions ? { ownTransactions } : {}),
        ...(deadlineMs !== undefined ? { deadlineMs } : {}),
      })
    } catch (error) {
      if (signal?.aborted) throw signal.reason
      if (error instanceof QbitSpendInputCheckError) throw qbitSpendCheckFailure(error)
      throw error
    }
  }

  createSendQbitPsbt = async ({
    to,
    amount,
    feeRate,
    qbitUtxos: providedUtxos,
    qbitUtxoChain: providedUtxoChain,
    qbitUtxoAddress: providedUtxoAddress,
    enableRBF = true,
    memo,
    memos,
  }: {
    to: string
    amount: number
    feeRate?: number
    qbitUtxos?: UnspentOutput[]
    /** Required with `qbitUtxos`: the network they were loaded on. */
    qbitUtxoChain?: ChainType
    /** Required with `qbitUtxos`: the account they were read for; see `qbitSendInputsOn`. */
    qbitUtxoAddress?: string
    enableRBF?: boolean
    memo?: string
    memos?: string[]
  }): Promise<ToSignData> => {
    amount = paramsUtils.formatAmount(amount)
    if (amount < QBIT_P2MR_DUST) {
      throw new Error(`Amount must be at least ${QBIT_P2MR_DUST} sats.`)
    }

    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    assertCanCreateQbitP2mrSend(account)

    if (!account.p2mr) {
      throw new Error('Missing P2MR account metadata')
    }

    const networkType = this.getNetworkType()
    if (!isValidAddress(to, networkType) || getAddressType(to, networkType) !== AddressType.P2MR) {
      throw new Error('Invalid address.')
    }

    // The fee is quoted and the inputs are selected on the network active
    // when the request starts, and they exist nowhere else, so the request
    // carries that network from here on; a switch in another window while
    // the quote or the inputs are in flight cannot rebind it.
    const chain = this.getChainType()
    // Before the fee quote: a clear while it is in flight leaves the read of
    // the outputs keeping nothing.
    const facts = this.beginQbitOutputsRead(chain)
    let resolvedFeeRate = feeRate
    if (resolvedFeeRate === undefined) {
      const feeSummary = await this.getFeeSummary(chain)
      resolvedFeeRate = feeSummary.list[1]?.feeRate // use normal fee rate
    }
    assertQbitFeeRateWithinPolicy(resolvedFeeRate)

    // Every output the send may spend is the selected account's: outputs
    // read for another account are refused, and so is an output without
    // the account's scriptPubKey (`qbitSendInputsOn`).
    const inputs = await this.qbitSendInputsOn(
      chain,
      account,
      providedUtxos,
      providedUtxoChain,
      providedUtxoAddress,
      facts
    )
    const spendableUtxos = await this.excludeGuardedQbitUtxos(chain, account.address, inputs)
    if (spendableUtxos.length === 0) {
      throw new Error('Insufficient balance.')
    }

    const pubkey = account.p2mr.pubkey || account.pubkey
    const leafScript = qbitHexToBytes(account.p2mr.leafScript)
    const leafHash = p2mrLeafHash(P2MR_LEAF_VERSION_V1, leafScript)
    const controlBlock = buildControlBlock(P2MR_LEAF_VERSION_V1, [])
    const recipientScriptPubKey = addressToScriptPk(to, networkType)
    const changeScriptPubKey = qbitHexToBytes(account.p2mr.scriptPubKey)
    const memoOutputs = qbitMemoOutputs(memo, memos)
    const memoOutputScriptLengths = memoOutputs.map(output => output.scriptPubKey.length)
    const sequence = enableRBF ? QBIT_P2MR_RBF_SEQUENCE : QBIT_P2MR_NON_RBF_SEQUENCE

    const selection = selectQbitP2mrSendCoins({
      utxos: spendableUtxos,
      amount,
      outputScriptLengths: [recipientScriptPubKey.length, ...memoOutputScriptLengths],
      changeScriptLength: changeScriptPubKey.length,
      leafScriptLength: leafScript.length,
      controlBlockLength: controlBlock.length,
      feeRate: resolvedFeeRate,
    })
    if (!selection.ok) {
      if (selection.reason === 'exceeds_maximum_total_fee') {
        throw new Error('Fee exceeds the wallet safety maximum.')
      }
      if (selection.reason === 'exceeds_standard_size') {
        throw new Error(
          `Amount needs more than ${selection.maxInputCount} inputs, over the standard transaction size; at most ${selection.maxStandardAmount} sats can be sent in one transaction.`
        )
      }
      if (selection.reason === 'exceeds_ancestor_size') {
        throw new Error(t('send_exceeds_ancestor_size'))
      }
      throw new Error('Insufficient balance.')
    }
    const {
      selected: selectedUtxos,
      fee,
      change,
      includeChange,
      changeDroppedSats,
      maximumTotalFee,
    } = selection
    const estimatedVsize = selection.estimate.vsize
    if (fee > maximumTotalFee) {
      throw new Error('Fee exceeds the wallet safety maximum.')
    }
    // Every input the send spends, read and checked against its funding
    // transaction before anything is built over it (`checkQbitSpendInputs`):
    // what the listing or the page said of it is not taken for it. One that
    // fails names its cause and fails the build, and nothing is chosen in its
    // place, so the amount and fee shown are what is signed. A local signing
    // checks the inputs again (`signQbitP2mrLocally`). For an account whose
    // signer is elsewhere (an external or cold-wallet signer) this is the only
    // check: its signature counter unit is taken on that signer, after this
    // has returned.
    const checked = await this.checkQbitSpendOn(
      chain,
      account.address,
      qbitSpendInputsOf(selectedUtxos),
      { facts }
    )

    const outputs: P2mrTransactionOutput[] = [
      {
        value: BigInt(amount),
        scriptPubKey: recipientScriptPubKey,
      },
      ...memoOutputs,
    ]
    if (includeChange) {
      outputs.push({
        value: BigInt(change),
        scriptPubKey: changeScriptPubKey,
      })
    }

    const psbt = createP2mrPsbt({
      inputs: qbitCheckedP2mrInputs(checked, selectedUtxos, {
        sequence,
        leafScript,
        controlBlock,
        merkleRoot: leafHash,
      }),
      outputs,
    })

    const toSignInputs = selectedUtxos.map((_, index) => ({
      index,
      publicKey: pubkey,
    }))
    const qbitP2mrSigningKeys = selectedUtxos.map((_, inputIndex) => ({
      inputIndex,
      publicKey: pubkey,
      leafHash: qbitBytesToHex(leafHash),
    }))
    const signatureBudget =
      getAccountCapabilities(account).signMethod === AccountSignMethod.Local
        ? await keyringService.preflightP2mrPsbtSigning(account.address, {
            psbt,
            keys: qbitSigningKeysFromSerializable(qbitP2mrSigningKeys),
          })
        : {
            required: qbitP2mrSigningKeys.length,
            cached: 0,
            remainingBefore: account.p2mr.signatureCounter.remaining,
            remainingAfter: Math.max(
              0,
              account.p2mr.signatureCounter.remaining - qbitP2mrSigningKeys.length
            ),
            limit: account.p2mr.signatureCounter.limit,
          }

    const title = `${t('send')} ${this.getQbitUnit()}`
    return {
      psbtHex: qbitPsbtToHex(psbt),
      toSignInputs,
      qbitP2mrSigningKeys,
      qbitBroadcastIdentity: qbitBroadcastIdentityOf(psbt, chain),
      signatureBudget,
      autoFinalized: true,
      estimatedFee: fee,
      estimatedVsize,
      inputCount: selectedUtxos.length,
      changeDroppedSats,
      inputsDominateFee: qbitP2mrInputsDominateFee(selection.estimate),
      maximumTotalFee,
      action: {
        name: title,
        description: '',
        details: [
          {
            label: t('to'),
            value: to,
            type: PsbtActionDetailType.ADDRESS,
          },
          {
            label: t('amount'),
            value: amount,
            type: PsbtActionDetailType.SATOSHIS,
          },
        ],
        type: PsbtActionType.CUSTOM,
      },
    }
  }

  private createSendAllQbitPsbtForAccount = async (
    data: {
      to: string
      feeRate: number
      qbitUtxos?: UnspentOutput[]
      /** Required with `qbitUtxos`: the network they were loaded on. */
      qbitUtxoChain?: ChainType
      /** Required with `qbitUtxos`: the account they were read for; see `qbitSendInputsOn`. */
      qbitUtxoAddress?: string
      enableRBF?: boolean
      memo?: string
      memos?: string[]
    },
    account: Account,
    options: {
      preflight?: boolean
      reservationsAlreadyFiltered?: boolean
      /** A consolidation batch of a source no recovery migration can read. */
      migrationConsolidation?: boolean
      /**
       * The operation whose deadline and cancellation the check of the
       * inputs runs under (a consolidation batch's), within its own
       * deadline: it reads nothing once that operation is over.
       */
      operation?: QbitExplorerOperation
    } = {}
  ): Promise<ToSignData> => {
    const {
      to,
      qbitUtxos: providedUtxos,
      qbitUtxoChain: providedUtxoChain,
      qbitUtxoAddress: providedUtxoAddress,
      enableRBF = true,
      memo,
      memos,
    } = data
    const {
      preflight = true,
      reservationsAlreadyFiltered = false,
      migrationConsolidation = false,
    } = options
    let { feeRate } = data

    assertCanCreateQbitP2mrSend(account)

    if (!account.p2mr) {
      throw new Error('Missing P2MR account metadata')
    }

    const networkType = this.getNetworkType()
    if (!isValidAddress(to, networkType) || getAddressType(to, networkType) !== AddressType.P2MR) {
      throw new Error('Invalid address.')
    }

    // The fee is quoted and the inputs are selected on the network active
    // when the request starts, and they exist nowhere else, so the request
    // carries that network from here on; a switch in another window while
    // the quote or the inputs are in flight cannot rebind it.
    const chain = this.getChainType()
    // As in `createSendQbitPsbt`.
    const facts = this.beginQbitOutputsRead(chain)
    if (feeRate === undefined) {
      const feeSummary = await this.getFeeSummary(chain)
      // The normal rate, which is QBIT_FALLBACK_FEE_RATE without an estimate.
      feeRate = feeSummary.list[1]?.feeRate ?? QBIT_FALLBACK_FEE_RATE
    }
    assertQbitFeeRateWithinPolicy(feeRate)

    const fetchedUtxos = await this.qbitSendInputsOn(
      chain,
      account,
      providedUtxos,
      providedUtxoChain,
      providedUtxoAddress,
      facts
    )
    // Each one the account's own, as `qbitSendInputsOn` checked.
    const spendableUtxos = reservationsAlreadyFiltered
      ? fetchedUtxos
      : await this.excludeGuardedQbitUtxos(chain, account.address, fetchedUtxos)
    if (spendableUtxos.length === 0) {
      throw new Error('Insufficient balance.')
    }

    const pubkey = account.p2mr.pubkey || account.pubkey
    const leafScript = qbitHexToBytes(account.p2mr.leafScript)
    const leafHash = p2mrLeafHash(P2MR_LEAF_VERSION_V1, leafScript)
    const controlBlock = buildControlBlock(P2MR_LEAF_VERSION_V1, [])
    const recipientScriptPubKey = addressToScriptPk(to, networkType)
    const memoOutputs = qbitMemoOutputs(memo, memos)
    const sequence = enableRBF ? QBIT_P2MR_RBF_SEQUENCE : QBIT_P2MR_NON_RBF_SEQUENCE
    // Past the standard weight the largest outputs fill the transaction and
    // the rest stay in the account; the result reports them to the user.
    const selection = selectQbitP2mrSendAllCoins({
      utxos: spendableUtxos,
      outputScriptLengths: [
        recipientScriptPubKey.length,
        ...memoOutputs.map(output => output.scriptPubKey.length),
      ],
      leafScriptLength: leafScript.length,
      controlBlockLength: controlBlock.length,
      feeRate,
    })
    const { selected: selectedUtxos, fee, amount, estimate } = selection
    if (!estimate || amount < QBIT_P2MR_DUST) {
      throw new Error('Insufficient balance.')
    }
    if (selection.exceedsAncestorSize) {
      throw new Error(t('send_exceeds_ancestor_size'))
    }
    // As in `createSendQbitPsbt`: every input read and checked before the
    // build, and for an external or cold-wallet signer, whose unit is taken
    // on that signer, the only check. Consolidation batches and recovery
    // sweeps are built here too; a batch's check ends with the batch, at its
    // deadline or its cancellation, whichever comes first.
    const within = options.operation?.read()
    const checked = await this.checkQbitSpendOn(
      chain,
      account.address,
      qbitSpendInputsOf(selectedUtxos),
      {
        facts,
        ...(within?.signal ? { signal: within.signal } : {}),
        ...(within?.deadlineMs !== undefined
          ? { deadlineMs: Math.min(QBIT_SPEND_CHECK_DEADLINE_MS, within.deadlineMs) }
          : {}),
      }
    )

    const psbt = createP2mrPsbt({
      inputs: qbitCheckedP2mrInputs(checked, selectedUtxos, {
        sequence,
        leafScript,
        controlBlock,
        merkleRoot: leafHash,
      }),
      outputs: [
        {
          value: BigInt(amount),
          scriptPubKey: recipientScriptPubKey,
        },
        ...memoOutputs,
      ],
    })

    const toSignInputs = selectedUtxos.map((_, index) => ({
      index,
      publicKey: pubkey,
    }))
    const qbitP2mrSigningKeys = selectedUtxos.map((_, inputIndex) => ({
      inputIndex,
      publicKey: pubkey,
      leafHash: qbitBytesToHex(leafHash),
    }))
    const signingInput = { psbt, keys: qbitSigningKeysFromSerializable(qbitP2mrSigningKeys) }
    const signatureBudget = !preflight
      ? undefined
      : migrationConsolidation
        ? await keyringService.preflightP2mrPsbtSigning(account.address, signingInput, {
            allowMigrationConsolidation: true,
          })
        : await keyringService.preflightP2mrPsbtSigning(account.address, signingInput)

    const title = `${t('send')} ${this.getQbitUnit()}`
    return {
      psbtHex: qbitPsbtToHex(psbt),
      toSignInputs,
      qbitP2mrSigningKeys,
      qbitBroadcastIdentity: qbitBroadcastIdentityOf(psbt, chain),
      ...(signatureBudget ? { signatureBudget } : {}),
      autoFinalized: true,
      estimatedFee: fee,
      estimatedVsize: estimate.vsize,
      inputCount: selectedUtxos.length,
      changeDroppedSats: 0,
      inputsDominateFee: qbitP2mrInputsDominateFee(estimate),
      maximumTotalFee: selection.maximumTotalFee,
      leftBehindInputCount: selection.leftBehind.length,
      leftBehindSats: selection.leftBehindSatoshis,
      action: {
        name: title,
        description: '',
        details: [
          {
            label: t('to'),
            value: to,
            type: PsbtActionDetailType.ADDRESS,
          },
          {
            label: t('amount'),
            value: amount,
            type: PsbtActionDetailType.SATOSHIS,
          },
        ],
        type: PsbtActionType.CUSTOM,
      },
    }
  }

  createSendAllQbitPsbt = async (data: {
    to: string
    feeRate: number
    qbitUtxos?: UnspentOutput[]
    /** Required with `qbitUtxos`: the network they were loaded on. */
    qbitUtxoChain?: ChainType
    /** Required with `qbitUtxos`: the account they were read for; see `qbitSendInputsOn`. */
    qbitUtxoAddress?: string
    enableRBF?: boolean
    memo?: string
    memos?: string[]
  }): Promise<ToSignData> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    return this.createSendAllQbitPsbtForAccount(data, account)
  }

  /**
   * Where the current account stands against the explorer's listing limit:
   * whether the explorer refuses to list its outputs, as it answers now
   * (`getQbitUtxoListLimit`), and the limit its refusal states.
   */
  getQbitConsolidationStatus = async (): Promise<QbitConsolidationStatus> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    const chain = this.getChainType()
    if (!account.p2mr) throw new Error(t('not_supported'))
    const client = this.getQbitApiClient(chain)
    const stats = await client.getAddressStats(account.address)
    const counts = qbitAddressOutputCounts(stats, account.address)
    const listing = await getQbitUtxoListLimit(client, account.address, stats)
    return {
      chain,
      address: account.address,
      ...counts,
      overLimit: listing.overLimit,
      outputLimit: listing.overLimit ? (listing.limit ?? null) : null,
      maxInputCount: this.qbitConsolidationMaxInputCount(account),
      batchShape: this.qbitConsolidationShape(account),
    }
  }

  /**
   * The next batch of a consolidation of the current account, whose outputs
   * the explorer refuses to list (`getQbitUtxoListLimit`): its largest mature
   * confirmed outputs, up to the request's batch size, sent whole to its own
   * address. The batch size (`maxInputs`) is a whole number from 2 to the
   * account's `maxInputCount`, the most one transaction carries within the
   * standard size; omitted, it is that most.
   * Anything else is refused with a `RangeError` before any explorer read.
   * The fee rate (`feeRate`) must be within the wallet's policy; omitted,
   * it is the normal rate. Any other value, `null` included, is refused with
   * a `RangeError` before any explorer read as well.
   * The outputs come from a walk of the account's history that continues
   * where the previous batch stopped, never from a balance. Each is checked
   * unspent at `/tx/:txid/outspends` here and again before signing, and the
   * ones a send claim, signing lock or recent broadcast holds stay out, so a
   * batch whose broadcast is unresolved is never spent twice and a run cut
   * short resumes from what is still unspent. The batch goes through the
   * ordinary confirm, sign and broadcast flow.
   */
  createQbitConsolidationPsbt = async (
    data: QbitConsolidationRequest = {}
  ): Promise<ToSignData> => {
    // Started once the batch has the account's scan: waiting behind another
    // batch, which its own deadline bounds, spends none of it.
    const operation = new QbitExplorerOperation(QBIT_CONSOLIDATION_BATCH_DEADLINE_MS, undefined, {
      started: false,
    })
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    assertCanCreateQbitP2mrSend(account)
    if (!account.p2mr) throw new Error('Missing P2MR account metadata')
    const request = qbitConsolidationRequestOf(data)
    const maxInputCount = this.qbitConsolidationMaxInputCount(account)
    // Checked before the fee quote, the statistics and the walk below read
    // anything.
    const batchSize = qbitConsolidationBatchSize(request, maxInputCount)
    // The batch's inputs exist on this network only; the builder refuses
    // them if the wallet has moved to another one since.
    const chain = this.getChainType()
    // Unless given, the normal rate, which is QBIT_FALLBACK_FEE_RATE without
    // an estimate.
    // Only an omitted rate is not given: JSON drops a key whose value is
    // `undefined`, but turns NaN and ±Infinity into `null`, so `null` is
    // refused below like the value it may stand for, before any explorer
    // read, never read as omitted (`??` would read it so).
    const requestedFeeRate: unknown = request.feeRate
    const feeRate =
      requestedFeeRate === undefined
        ? ((await operation.within(this.getFeeSummary(chain))).list[1]?.feeRate ??
          QBIT_FALLBACK_FEE_RATE)
        : requestedFeeRate
    assertQbitFeeRateWithinPolicy(feeRate)

    const client = this.getQbitApiClient(chain)
    const stats = await client.getAddressStats(account.address, operation.read())
    const counts = qbitAddressOutputCounts(stats, account.address)
    // The explorer's answer, not the count: it keeps refusing an account
    // that once passed its limit, with fewer outputs than that now.
    const listing = await getQbitUtxoListLimit(client, account.address, stats, operation.read())
    if (!listing.overLimit) {
      throw new Error(t('consolidation_error_within_limit'))
    }
    // A recovery migration cannot read such an account's outputs to plan
    // them, so while one is open the keyring signs its consolidation as well
    // as its plans, until it lists again (#344).
    const migrationConsolidation = isQbitHistoryOverReadLimit(stats)
    // A batch with too few inputs is not a failure of the walk, so it is
    // reported once the walk's operation has settled.
    const batch = await this.withQbitConsolidationScan(chain, account.address, async entry => {
      operation.start()
      const inputs = await this.selectQbitConsolidationInputs(
        chain,
        account,
        client,
        entry,
        maxInputCount,
        batchSize,
        feeRate,
        operation
      )
      // One input merges nothing. A walk with history left to read may
      // still find more on the next request.
      if (inputs.length < 2) return { ready: false as const, exhausted: entry.scan.exhausted }
      const built = await this.createSendAllQbitPsbtForAccount(
        {
          to: account.address,
          feeRate,
          qbitUtxos: inputs.map(input => ({
            txid: input.txid,
            vout: input.vout,
            satoshis: input.value,
            scriptPk: input.scriptPk,
            addressType: AddressType.P2MR,
            pubkey: account.pubkey,
          })),
          qbitUtxoChain: chain,
          qbitUtxoAddress: account.address,
          enableRBF: request.enableRBF ?? true,
        },
        account,
        // The check of its inputs is one more read of the batch's.
        { migrationConsolidation, operation }
      )
      const builtPsbt = qbitPsbtFromHex(built.psbtHex)
      const outpoints = qbitPsbtOutpoints(builtPsbt).map(
        outpoint => `${outpoint.txid.toLowerCase()}:${outpoint.vout}`
      )
      // The builder drops inputs a guard took meanwhile; what is left must
      // still merge. The next request selects around them.
      if (outpoints.length < 2) return { ready: false as const, exhausted: entry.scan.exhausted }
      const outputCounts = new Map<string, number>(
        inputs.map(input => [`${input.txid}:${input.vout}`, input.outputCount])
      )
      // Later batches take other outputs while this one may be signed or in
      // flight; selection returns them once nothing holds them and the
      // explorer shows them unspent (the batch was never signed).
      for (const outpoint of outpoints) {
        const candidate = entry.scan.candidates.get(outpoint)
        if (!candidate) continue
        entry.scan.candidates.delete(outpoint)
        entry.handedOut.set(outpoint, candidate)
      }
      return {
        ready: true as const,
        toSignData: built,
        psbt: builtPsbt,
        fundingOutputCounts: outpoints.map(outpoint => outputCounts.get(outpoint)!),
      }
    })
    if (!batch.ready) {
      throw new Error(
        t(
          batch.exhausted ? 'consolidation_error_nothing_ready' : 'consolidation_error_keep_reading'
        )
      )
    }
    const { toSignData, psbt, fundingOutputCounts } = batch
    this.recordQbitConsolidationBatch(qbitPsbtTxid(psbt), fundingOutputCounts)
    const qbitConsolidation: QbitConsolidationBatch = {
      confirmedOutputCount: counts.confirmedUnspent,
      outputLimit: listing.limit ?? null,
      amount: Number(decodeQbitPsbt(psbt).outputs[0]!.value),
      fundingOutputCounts,
      maxInputs: batchSize,
    }
    return {
      ...toSignData,
      qbitConsolidation,
      action: {
        ...toSignData.action!,
        name: t('consolidate_outputs'),
      },
    }
  }

  private recordQbitConsolidationBatch(txid: string, fundingOutputCounts: number[]): void {
    this.qbitConsolidationBatches.delete(txid)
    this.qbitConsolidationBatches.set(txid, fundingOutputCounts)
    for (const oldest of this.qbitConsolidationBatches.keys()) {
      if (this.qbitConsolidationBatches.size <= QBIT_CONSOLIDATION_BATCH_RECORD_LIMIT) break
      this.qbitConsolidationBatches.delete(oldest)
    }
  }

  /** The shape of a consolidation batch: a whole-balance send to the account itself. */
  private qbitConsolidationShape(account: Account): QbitConsolidationBatchShape {
    return {
      outputScriptLengths: [qbitHexToBytes(account.p2mr!.scriptPubKey).length],
      leafScriptLength: qbitHexToBytes(account.p2mr!.leafScript).length,
      controlBlockLength: buildControlBlock(P2MR_LEAF_VERSION_V1, []).length,
    }
  }

  /** Inputs one consolidation batch can carry. */
  private qbitConsolidationMaxInputCount(account: Account): number {
    return qbitP2mrMaxStandardInputCount(this.qbitConsolidationShape(account))
  }

  /**
   * The largest unguarded, mature, confirmed outputs the scan holds, up to
   * `batchSize`, each confirmed unspent and worth more than the fee its
   * input adds at `feeRate`. The scan first reads further pages until it
   * holds that many, and enough to pay the batch's fee and a dust output, or
   * its page budget runs out, so the largest-first choice spans everything
   * read so far. Outputs found spent leave the scan and the next largest
   * take their place. Empty when what was read cannot make such a batch.
   * Inputs earlier batches handed out are checked again up to twice
   * `maxInputCount`, the account's most, whatever this batch's size.
   * Every read runs under `operation`, the batch's deadline.
   */
  private async selectQbitConsolidationInputs(
    chain: ChainType,
    account: Account,
    client: QbitWalletApiClient,
    entry: QbitConsolidationScanEntry,
    maxInputCount: number,
    batchSize: number,
    feeRate: number,
    operation: QbitExplorerOperation
  ): Promise<QbitHistoryOutputCandidate[]> {
    const { scan, handedOut } = entry
    const tipHeight = await client.getTipHeight(operation.read())
    if (!Number.isSafeInteger(tipHeight) || tipHeight < 0) {
      throw new Error('invalid qbit tip height')
    }
    await this.settleQbitRecentSpends(chain, account.address)
    const reserved = await qbitSendGuardService.getReservedOutpointKeys(chain, account.address)
    const accountScriptPubKey = account.p2mr!.scriptPubKey.toLowerCase()
    const shape = { ...this.qbitConsolidationShape(account), feeRate }
    // An output worth no more than the fee its own input adds would only
    // shrink the merged output; such dust stays where it is.
    const inputFee = qbitP2mrInputFee(shape)
    const usable = (): QbitHistoryOutputCandidate[] =>
      [...scan.candidates.values()].filter(
        candidate =>
          candidate.scriptPk.toLowerCase() === accountScriptPubKey &&
          candidate.value > inputFee &&
          (!candidate.coinbase || isQbitCoinbaseMature(candidate.blockHeight, tipHeight)) &&
          !reserved.has(`${candidate.txid}:${candidate.vout}`)
      )
    type Chosen = QbitHistoryOutputCandidate & { satoshis: number }
    const choose = (): Chosen[] =>
      sortQbitCoinsByValue(
        usable().map(candidate => ({ ...candidate, satoshis: candidate.value }))
      ).slice(0, batchSize)
    // Whether a batch of `chosen` merges anything: two inputs or more that
    // pay their fee and leave at least a dust output.
    const affordable = (chosen: readonly Chosen[]): boolean =>
      chosen.length >= 2 &&
      selectQbitP2mrSendAllCoins({ ...shape, utxos: chosen }).amount >= QBIT_P2MR_DUST
    const resetScan = (): void => {
      this.qbitConsolidationScans.delete(`${chain}:${account.address}`)
    }
    // A failure a retry would hit again (a cursor the explorer no longer
    // accepts, a candidate whose transaction a reorg removed) would fail
    // every later batch on this scan; the next batch walks from the top.
    const resettingScanOnLastingFailure = async <T>(operation: Promise<T>): Promise<T> => {
      try {
        return await operation
      } catch (error) {
        if (!isQbitTransientApiError(error)) resetScan()
        throw error
      }
    }
    // Inputs of earlier batches nothing holds any more were spent once their
    // batch went out, or the batch was never signed; the explorer says which,
    // and the unspent ones return to the walk. The budget stays at the
    // account's most, so batches of a smaller size still return what larger
    // ones handed out.
    const released = [...handedOut.values()]
      .filter(candidate => !reserved.has(`${candidate.txid}:${candidate.vout}`))
      .slice(0, 2 * maxInputCount)
    if (released.length > 0) {
      const spent = await resettingScanOnLastingFailure(
        findQbitSpentOutpoints(client, released, operation)
      )
      for (const candidate of released) {
        const outpoint = `${candidate.txid}:${candidate.vout}`
        handedOut.delete(outpoint)
        if (spent.has(outpoint)) {
          scan.spent.add(outpoint)
        } else {
          scan.candidates.set(outpoint, candidate)
        }
      }
    }
    let pagesLeft = QBIT_CONSOLIDATION_PAGES_PER_BATCH
    for (let round = 1; ; round += 1) {
      pagesLeft -= await resettingScanOnLastingFailure(
        continueQbitAddressOutputScan(client, scan, {
          operation,
          maxPages: Math.max(1, pagesLeft),
          enough: () => {
            if (pagesLeft <= 0) return true
            const chosen = choose()
            // Past the candidate cap the walk stops growing, unless what it
            // holds cannot make a batch at all.
            return (
              affordable(chosen) &&
              (chosen.length >= batchSize ||
                scan.candidates.size >= QBIT_CONSOLIDATION_MAX_CANDIDATES)
            )
          },
        })
      )
      const chosen = choose()
      if (!affordable(chosen)) {
        // Everything read is spent, held, immature or dust. A later batch
        // reads on, or once the history is exhausted starts over and picks
        // up outputs that confirmed or matured since.
        if (scan.exhausted) resetScan()
        return []
      }
      const spent = await resettingScanOnLastingFailure(
        findQbitSpentOutpoints(client, chosen, operation)
      )
      if (spent.size === 0) return chosen
      for (const outpoint of spent) {
        scan.candidates.delete(outpoint)
        scan.spent.add(outpoint)
      }
      if (round >= QBIT_CONSOLIDATION_VERIFY_ROUNDS) {
        throw new Error(t('consolidation_error_outputs_moving'))
      }
    }
  }

  /**
   * Run `operation` on the consolidation scan of `address` on `chain`, one
   * operation per scan at a time, starting a fresh scan when there is none
   * or it has sat unused too long.
   */
  private withQbitConsolidationScan<T>(
    chain: ChainType,
    address: string,
    operation: (entry: QbitConsolidationScanEntry) => Promise<T>
  ): Promise<T> {
    const key = `${chain}:${address}`
    const previous = this.qbitConsolidationQueues.get(key) ?? Promise.resolve()
    const run = previous.then(() => {
      let entry = this.qbitConsolidationScans.get(key)
      const now = this.now()
      if (!entry || now - entry.usedAt > QBIT_CONSOLIDATION_SCAN_TTL_MS) {
        entry = {
          scan: createQbitAddressOutputScan(address),
          handedOut: new Map(),
          usedAt: now,
          failures: 0,
        }
        this.qbitConsolidationScans.set(key, entry)
      }
      entry.usedAt = now
      const current = entry
      return operation(current).then(
        result => {
          current.failures = 0
          return result
        },
        error => {
          current.failures += 1
          if (
            current.failures >= QBIT_CONSOLIDATION_SCAN_FAILURE_LIMIT &&
            this.qbitConsolidationScans.get(key) === current
          ) {
            this.qbitConsolidationScans.delete(key)
          }
          throw error
        }
      )
    })
    const settled = run.then(
      () => undefined,
      () => undefined
    )
    this.qbitConsolidationQueues.set(key, settled)
    void settled.then(() => {
      if (this.qbitConsolidationQueues.get(key) === settled) {
        this.qbitConsolidationQueues.delete(key)
      }
    })
    return run
  }

  /**
   * Refuse a consolidation batch before any signature counter is reserved
   * when the explorer shows one of its inputs spent, or cannot say: its
   * inputs come from a history walk, so each one's `/tx/:txid/outspends` is
   * read again right before the one-time signatures are spent.
   */
  private async assertQbitConsolidationInputsUnspent(
    chain: ChainType,
    psbt: QbitPsbt,
    fundingOutputCounts: readonly number[]
  ): Promise<void> {
    const outpoints = qbitPsbtOutpoints(psbt)
    if (!Array.isArray(fundingOutputCounts) || fundingOutputCounts.length !== outpoints.length) {
      throw new Error('invalid Qbit consolidation batch')
    }
    const spent = await findQbitSpentOutpoints(
      this.getQbitApiClient(chain),
      outpoints.map((outpoint, index) => ({
        ...outpoint,
        outputCount: fundingOutputCounts[index]!,
      }))
    )
    if (spent.size > 0) {
      throw new Error(t('consolidation_error_input_spent'))
    }
  }

  getToSignData = async ({
    psbtHex,
    options,
    action,
  }: {
    psbtHex: string
    options?: SignPsbtOptions
    action?: PsbtActionInfo
  }): Promise<ToSignData> => {
    const toSignInputs = await this.formatOptionsToSignInputs(psbtHex, options)
    const result = await this.formatPsbt(
      transactionCore.Psbt.fromHex(psbtHex),
      toSignInputs,
      options?.autoFinalized
    )
    return {
      psbtHex: result.psbt.toHex(),
      toSignInputs: result.toSignInputs,
      autoFinalized: result.autoFinalized,
      action: action || {
        name: '',
        description: '',
        type: PsbtActionType.DEFAULT,
      },
    }
  }

  private getQbitMigrationProtectedAssetCount = async (
    account: Account,
    psbt: QbitPsbt,
    signingInputIndexes: ReadonlySet<number>
  ): Promise<number> => {
    const recoveryState = await keyringService.getQbitRecoveryState(
      account.address,
      chainTypeToQbitNetworkName(this.getChainType())
    )
    if (
      recoveryState?.status !== 'migrating' ||
      recoveryState.migration?.network !== chainTypeToQbitNetworkName(this.getChainType())
    ) {
      return 0
    }

    const inputOutpoints = qbitPsbtOutpoints(psbt)
    if (
      signingInputIndexes.size !== inputOutpoints.length ||
      inputOutpoints.some((_, inputIndex) => !signingInputIndexes.has(inputIndex))
    ) {
      return 0
    }
    const signedOutpoints = inputOutpoints
    const currentUtxos = await this.getQbitUtxos()
    const currentUtxoValues = new Map(
      currentUtxos.map(utxo => [`${utxo.txid.toLowerCase()}:${utxo.vout}`, BigInt(utxo.satoshis)])
    )
    if (
      signedOutpoints.length === 0 ||
      signedOutpoints.some(
        outpoint => !currentUtxoValues.has(`${outpoint.txid.toLowerCase()}:${outpoint.vout}`)
      )
    ) {
      return 0
    }
    const coverage = await this.getQbitProtectedAssetCoverage(signedOutpoints)
    if (coverage.protectedOutpoints.size === 0) return 0
    if (coverage.protectedOutpoints.size === signedOutpoints.length) return coverage.assetCount

    // Protected UTXOs are often too small to fund their own move, so ordinary
    // wallet UTXOs may ride along — but only to pay the fee. Any excess must
    // return to this account as change, so external outputs never carry more
    // value than the protected inputs themselves and the escape cannot drain
    // ordinary funds. Input values come from the wallet's own UTXO view; the
    // P2MR sighash commits spent output values, so a PSBT lying about them
    // cannot produce a broadcastable transaction.
    if (!account.p2mr) return 0
    // That view lists a deep output with the value the explorer's listing
    // gives (`getQbitUtxos`), and a website's PSBT skips the check when it is
    // signed: each value is checked against its funding transaction here,
    // before it counts, so a listing that overstates a protected output
    // cannot widen what may leave for an external output.
    const scriptPk = account.p2mr.scriptPubKey
    await this.checkQbitSpendOn(
      this.getChainType(),
      account.address,
      signedOutpoints.map(outpoint => ({
        txid: outpoint.txid,
        vout: outpoint.vout,
        satoshis: Number(currentUtxoValues.get(`${outpoint.txid.toLowerCase()}:${outpoint.vout}`)),
        scriptPk,
      }))
    )
    let totalInputValue = 0n
    let ordinaryInputValue = 0n
    for (const outpoint of signedOutpoints) {
      const key = `${outpoint.txid.toLowerCase()}:${outpoint.vout}`
      const value = currentUtxoValues.get(key)!
      totalInputValue += value
      if (!coverage.protectedOutpoints.has(key)) ordinaryInputValue += value
    }
    const accountScriptPubKey = account.p2mr.scriptPubKey.toLowerCase()
    let totalOutputValue = 0n
    let changeValue = 0n
    // The unsigned transaction's outputs, as decoding gives them, also for a
    // draft whose outputs exceed its inputs: its fee is below zero, and it
    // moves nothing under the migration's assertion.
    for (const output of psbtUnsignedTransaction(psbt).outputs) {
      totalOutputValue += output.value
      if (qbitBytesToHex(output.scriptPubKey) === accountScriptPubKey) {
        changeValue += output.value
      }
    }
    const fee = totalInputValue - totalOutputValue
    if (fee < 0n || ordinaryInputValue > fee + changeValue) return 0
    return coverage.assetCount
  }

  /**
   * Open the batch a signPsbts approval covers, and mark each prepared entry
   * with it: its entries are signed one at a time, in any order, so each may
   * find signatures the others reserved spent, which only a batch member
   * may. Only a batch this wallet's keys sign has one. Resolves with the
   * batch's id, which the request then holds until it settles.
   */
  openQbitProviderSignatureBatch = async (
    toSignDatas: ToSignData[]
  ): Promise<string | undefined> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    const batch = await this.openQbitSignatureBatch(account, toSignDatas)
    if (!batch) return undefined
    toSignDatas.forEach((toSignData, index) => {
      toSignData.qbitSignatureBatch = { id: batch.id, index, budget: { ...batch.budget } }
    })
    return batch.id
  }

  /**
   * Close the batches a request opened, once it settles, answered or failed;
   * see openQbitProviderSignatureBatch. Only the ids the request recorded
   * when it opened them: the page's own parameters name none.
   */
  releaseQbitSignatureBatches = (batchIds: readonly string[]): void => {
    if (batchIds.length > 0) keyringService.releaseP2mrPsbtSigningBatches(batchIds)
  }

  private openQbitSignatureBatch = async (
    account: Account,
    toSignDatas: readonly ToSignData[],
    options?: { reuseScope?: string }
  ): Promise<{ id: string; budget: QbitSignatureBudgetImpact } | undefined> => {
    if (
      toSignDatas.length < 2 ||
      !account.p2mr ||
      getAccountCapabilities(account).signMethod !== AccountSignMethod.Local ||
      !toSignDatas.every(
        toSignData => toSignData.qbitP2mrSigningKeys?.length && toSignData.signatureBudget
      )
    ) {
      return undefined
    }
    return keyringService.openP2mrPsbtSigningBatch(
      account.address,
      toSignDatas.map(toSignData => ({
        psbt: qbitPsbtFromHex(toSignData.psbtHex),
        keys: qbitSigningKeysFromSerializable(toSignData.qbitP2mrSigningKeys!),
        approvedBudget: toSignData.signatureBudget!,
      })),
      options
    )
  }

  /**
   * The website PSBTs whose approval is open now, by the hash of their bytes
   * (`qbitPsbtKey`), each with the origin of the website that asked, under
   * the token of the request that admitted it: admitted when that request's
   * approval is installed (`admitQbitWebsitePsbts`), so a request refused
   * for another pending approval admits nothing and displaces nothing, and
   * removed when the approval settles, or with every other by a reset
   * (`forgetQbitWebsitePsbts`). Neither a lock nor a wallet's removal ends
   * one: neither changes the bytes, and the approval stays open across
   * either, so one left open across a lock (a swap with a counterparty's
   * input, say) can still be signed after the unlock. A local signing of
   * exactly one of them, for that website, while it is admitted, skips the
   * check of its inputs (`qbitProviderSigningOf`, tested again as the
   * keyring is called). At most `QBIT_WEBSITE_PSBTS_KEPT`; past that an
   * admission is refused.
   */
  private readonly qbitWebsitePsbts = new Map<string, Map<symbol, string>>()

  /** The entries `prepareQbitProviderPsbt` returned: only they may be admitted. */
  private readonly qbitPreparedWebsitePsbts = new WeakSet<object>()

  /** Prepare a website's PSBT for its approval (`prepareWebsiteQbitPsbt`). */
  prepareQbitProviderPsbt = async (
    psbtHex: string,
    options: QbitProviderSignPsbtOptions
  ): Promise<ToSignData> => {
    const prepared = await this.prepareWebsiteQbitPsbt(psbtHex, options)
    this.qbitPreparedWebsitePsbts.add(prepared)
    return prepared
  }

  /**
   * Admit the website PSBTs of a provider request whose approval is being
   * installed: each entry `prepareQbitProviderPsbt` returned for it, with
   * the provider context the request gave it. Returns what removes them
   * again, once the approval settles. Refused (throws) when it would hold
   * more than `QBIT_WEBSITE_PSBTS_KEPT`; nothing is pushed out. No page can
   * call it (`UI_CONTROLLER_METHODS`).
   */
  admitQbitWebsitePsbts = (toSignDatas: readonly ToSignData[]): (() => void) => {
    const admitted = toSignDatas.flatMap(toSignData => {
      const origin = toSignData.providerContext?.origin
      return this.qbitPreparedWebsitePsbts.has(toSignData) && typeof origin === 'string' && origin
        ? [{ key: qbitPsbtKey(qbitPsbtFromHex(toSignData.psbtHex)), origin }]
        : []
    })
    let held = 0
    for (const entries of this.qbitWebsitePsbts.values()) held += entries.size
    if (held + admitted.length > QBIT_WEBSITE_PSBTS_KEPT) {
      throw new Error('Too many website signing requests are open')
    }
    const token = Symbol('website PSBT request')
    for (const { key, origin } of admitted) {
      let entries = this.qbitWebsitePsbts.get(key)
      if (!entries) {
        entries = new Map()
        this.qbitWebsitePsbts.set(key, entries)
      }
      entries.set(token, origin)
    }
    return () => {
      for (const { key } of admitted) {
        const entries = this.qbitWebsitePsbts.get(key)
        entries?.delete(token)
        if (entries?.size === 0) this.qbitWebsitePsbts.delete(key)
      }
    }
  }

  /** A reset, either way it runs: no website PSBT skips the check of its inputs any more. */
  private forgetQbitWebsitePsbts = (): void => {
    this.qbitWebsitePsbts.clear()
  }

  private prepareWebsiteQbitPsbt = async (
    psbtHex: string,
    options: QbitProviderSignPsbtOptions
  ): Promise<ToSignData> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    assertCanCreateQbitP2mrSend(account)
    if (!account.p2mr) {
      throw new Error('active account is not a Qbit P2MR account')
    }

    const psbt = qbitPsbtFromHex(psbtHex)
    // The provider request was already checked against the active network,
    // and the guard looks up its inputs there; the request carries that
    // network so signing stays bound to it.
    const chain = this.getChainType()
    await qbitSendGuardService.assertNoOverlap(chain, qbitPsbtOutpoints(psbt), qbitPsbtTxid(psbt))
    // Read with a known funding shortfall reported rather than refused: the
    // plan below decides whether this account may sign such a draft
    // (`assertQbitProviderShortfallSigning`). With an input's value unknown,
    // neither a fee nor a shortfall is known, and the plan's validation
    // refuses the PSBT, as every input needs its witness UTXO.
    const summary = decodeQbitPsbt(psbt, { allowOutputsAboveInputs: true })
    const shortfall = summary.shortfall
    assertQbitProviderAnchorValue(summary.outputs)
    const accountLeafScript = account.p2mr.leafScript.toLowerCase()
    const accountScriptPubKey = account.p2mr.scriptPubKey.toLowerCase()
    const publicKey = account.p2mr.pubkey.toLowerCase()
    if (account.pubkey.toLowerCase() !== publicKey) {
      throw new Error('P2MR account public key metadata mismatch')
    }

    const qbitP2mrSigningKeys: QbitP2mrSigningKeyInput[] = []
    summary.inputs.forEach((input, inputIndex) => {
      input.leafScripts.forEach(leaf => {
        if (qbitBytesToHex(leaf.script) !== accountLeafScript) return
        const leafHash = qbitBytesToHex(p2mrLeafHash(leaf.leafVersion, leaf.script))
        // Refuses a leaf listed twice, so each leaf is planned once, and one
        // whose control block does not commit, before any counter moves.
        assertQbitP2mrSigningLeafRecord(input, inputIndex, leafHash)
        // The input's own `PSBT_IN_SIGHASH_TYPE`, which the protocol library
        // requires the plan to match. An input that names none signs with the
        // default type, exactly as before.
        const hashType = qbitProviderPsbtHashType(
          input.sighashType,
          inputIndex,
          summary.outputs.length,
          input.witnessUtxo !== undefined &&
            qbitBytesToHex(input.witnessUtxo.scriptPubKey) === accountScriptPubKey
        )
        qbitP2mrSigningKeys.push({
          inputIndex,
          publicKey,
          leafHash,
          ...(hashType === SIGHASH_DEFAULT ? {} : { hashType }),
        })
      })
    })

    if (qbitP2mrSigningKeys.length === 0) {
      throw new Error('PSBT has no inputs signable by the active Qbit account')
    }
    if (shortfall !== undefined) {
      assertQbitProviderShortfallSigning(
        shortfall,
        qbitP2mrSigningKeys,
        getAccountCapabilities(account).signMethod,
        options.autoFinalized
      )
    }

    const signingKeys = qbitSigningKeysFromSerializable(qbitP2mrSigningKeys)
    // The library refuses a shortfall again here unless every plan names
    // 0x81 or 0x83 (`p2mrSigningOptionsFor`).
    validateP2mrSigningPlans({ psbt, keys: signingKeys, ...p2mrSigningOptionsFor(signingKeys) })
    // Decided before the budget preflight, which can issue a restored-floor
    // challenge, so a refusal leaves none for this PSBT; the request's
    // failure cleanup releases those of earlier signPsbts entries. A draft
    // short of funds is never finalized: it comes back for others to fund.
    const autoFinalized =
      shortfall !== undefined
        ? false
        : qbitProviderPsbtAutoFinalized(psbt, signingKeys, options.autoFinalized)

    const protectedAssetCount =
      getAccountCapabilities(account).signMethod === AccountSignMethod.Local
        ? await this.getQbitMigrationProtectedAssetCount(
            account,
            psbt,
            new Set(qbitP2mrSigningKeys.map(key => key.inputIndex))
          )
        : 0
    // A recovery migration's reviewed movements must be signed over the whole
    // transaction: a partial signature could be lifted into one that moves
    // the ordinary funds the migration check exists to protect.
    if (protectedAssetCount > 0 && qbitP2mrSigningKeys.some(key => key.hashType !== undefined)) {
      throw new WalletError(
        ErrorCodes.INVALID_PARAMS,
        'a recovery migration signs only under the default sighash type'
      )
    }
    const signingInput = { psbt, keys: signingKeys }
    const signatureBudget =
      getAccountCapabilities(account).signMethod === AccountSignMethod.Local
        ? protectedAssetCount > 0
          ? await keyringService.preflightP2mrPsbtSigning(account.address, signingInput, {
              allowMigrationProtectedAssetTransfer: true,
            })
          : await keyringService.preflightP2mrPsbtSigning(account.address, signingInput)
        : {
            required: qbitP2mrSigningKeys.length,
            cached: 0,
            remainingBefore: account.p2mr.signatureCounter.remaining,
            remainingAfter: Math.max(
              0,
              account.p2mr.signatureCounter.remaining - qbitP2mrSigningKeys.length
            ),
            limit: account.p2mr.signatureCounter.limit,
          }

    const toSignInputs = [...new Set(qbitP2mrSigningKeys.map(key => key.inputIndex))].map(
      index => ({ index, publicKey })
    )
    const partialDetails = [
      // The gap for the outputs shown, ahead of what each signature commits
      // to, excluding any network fee. Outputs a signature does not lock in
      // can still change or go, so it is no fee, no amount anyone must add,
      // and no promise of payment.
      ...(shortfall !== undefined
        ? [
            {
              label: t('qbit_funding_shortfall'),
              value: Number(shortfall),
              type: PsbtActionDetailType.SATOSHIS,
              warning: true,
            },
          ]
        : []),
      ...qbitPartialSignatureDetails(qbitP2mrSigningKeys, summary.outputs, this.getNetworkType()),
    ]
    return {
      psbtHex: qbitPsbtToHex(psbt),
      toSignInputs,
      qbitP2mrSigningKeys,
      qbitBroadcastIdentity: qbitBroadcastIdentityOf(psbt, chain),
      signatureBudget,
      autoFinalized,
      action:
        protectedAssetCount > 0
          ? {
              name: t('sign_transaction'),
              description: t('qbit_recovery_migration_signing_only'),
              details: [
                {
                  label: t('qbit_recovery_migrating_title'),
                  value: protectedAssetCount,
                  type: PsbtActionDetailType.TEXT,
                  warning: true,
                },
              ],
              type: PsbtActionType.CUSTOM,
            }
          : partialDetails.length > 0
            ? {
                name: t('sign_transaction'),
                description: t(
                  shortfall !== undefined
                    ? 'qbit_funding_shortfall_description'
                    : 'qbit_partial_signature_description'
                ),
                details: partialDetails,
                type: PsbtActionType.CUSTOM,
              }
            : {
                name: '',
                description: '',
                type: PsbtActionType.DEFAULT,
              },
    }
  }

  /**
   * Parse a signed PSBT or raw transaction into the exact bytes that will be
   * broadcast, plus the txid and outpoints the send guard checks. Everything
   * here runs before any network request, so a failure proves non-submission.
   */
  private prepareQbitBroadcast(
    txData: string,
    chain: ChainType = this.getChainType()
  ): {
    chain: ChainType
    client: QbitWalletApiClient
    rawtx: string
    txid: string
    outpoints: QbitOutpoint[]
  } {
    const client = this.getQbitApiClient(chain)
    return { chain, client, ...qbitSignedTransaction(txData) }
  }

  /**
   * `client.broadcastTx`, which every submission of a transaction to an
   * explorer goes through: `pushTx`, and `attemptQbitBroadcast` for the
   * send, the send plans, fee bumps, consolidation and a dapp's push. The
   * account totals read through `client` stop being fresh as the bytes go
   * out and again once the submission settles, whatever its outcome, and a
   * total read while it is under way, or soon after, counts as possibly from
   * before it (`qbitAccountTotals.submission`). Called only once the bytes
   * are to be sent.
   */
  private async submitQbitTx(
    client: QbitWalletApiClient,
    ...submission: Parameters<QbitWalletApiClient['broadcastTx']>
  ): Promise<string> {
    const settled = this.qbitAccountTotals.submission(client)
    // A kept balance answer may predate the transaction: a page opened after
    // it reads its own, and no read begun before it settled keeps its
    // answer. The reads in flight go on telling their pages how they go.
    const keptSettled = this.qbitKeptBalances.submission()
    try {
      return await client.broadcastTx(...submission)
    } finally {
      settled()
      keptSettled()
    }
  }

  /**
   * Broadcast signed bytes and throw on failure: a recovery migration's
   * plan. An accepted broadcast records its inputs as recently spent inside
   * the guard. A failure records nothing. The provider's pushTx and pushPsbt
   * broadcast through `broadcastQbitProviderTx`, and its sendQbit under its
   * claim through `broadcastQbitTx`.
   */
  pushTx = async (txData: string, qbitSendBroadcastClaim?: QbitSendBroadcastClaim) => {
    const { chain, client, rawtx, txid, outpoints } = this.prepareQbitBroadcast(txData)
    if (!qbitSendBroadcastClaim) {
      return qbitSendGuardService.broadcastIfAllowed(chain, txid, outpoints, () =>
        this.submitQbitTx(client, rawtx)
      )
    }
    return qbitSendGuardService.broadcastIfAllowed(
      chain,
      txid,
      outpoints,
      async spendCheck => {
        assertQbitExplorerSpendCheck(spendCheck)
        await this.checkQbitBroadcastOnExplorer(client, spendCheck)
        return this.submitQbitTx(client, rawtx)
      },
      qbitSendBroadcastClaim
    )
  }

  /**
   * The explorer check a broadcast makes right before dispatch: `spendCheck`,
   * as the send guard hands it to its callback (see
   * `QbitSendGuardService.broadcastIfAllowed`), with this controller's pause
   * between its two rounds. It runs under `operation`, the broadcast's
   * deadline, when given, and leaves `submissionMs` of it for the pass's
   * submission; see `assertNoExplorerSpendConflict`.
   */
  private checkQbitBroadcastOnExplorer(
    client: QbitWalletApiClient,
    spendCheck: QbitExplorerSpendCheck,
    operation?: QbitExplorerOperation,
    submissionMs?: number
  ): Promise<void> {
    return assertNoExplorerSpendConflict(client, spendCheck, {
      intervalMs: this.qbitFeeBumpRecheckIntervalMs,
      ...(operation ? { operation } : {}),
      ...(submissionMs === undefined ? {} : { submissionMs }),
    })
  }

  /**
   * Broadcast bytes a dapp pushed (the provider's pushTx and pushPsbt) and
   * report the verdict the send path reaches (`broadcastQbitTx`) instead of
   * the bare error: a 2xx must echo the txid; an apparent failure is looked
   * up, and reported as success when the network holds the transaction;
   * `not_sent` is reported only for bytes that never left the wallet or that
   * the node definitively rejected with absence proven; and anything else is
   * `unknown`, naming the network and txid so the dapp can look the
   * transaction up before it retries. Once the active network is read,
   * every outcome is a verdict, never an error.
   *
   * The guard's records follow the verdict only as far as a dapp's bytes can
   * be trusted. An accepted or found transaction records its inputs as
   * recently spent, as for any broadcast. An unknown outcome reserves them
   * only for a transaction the user approved signing for a dapp
   * (`recordQbitProviderSignings`): a push needs no approval, and a dapp can
   * push any bytes over the account's public outputs. A proven rejection
   * forgets nothing on record: a txid does not cover the witness, so a dapp
   * can have the node reject a variant of a transaction the node holds, and
   * lookups that lag the node would then free inputs that transaction
   * spends. The probe cycle frees them once it finds the spender gone.
   */
  broadcastQbitProviderTx = async (txData: string): Promise<QbitBroadcastResult> => {
    const chain = this.getChainType()
    let prepared: ReturnType<WalletController['prepareQbitBroadcast']>
    try {
      prepared = this.prepareQbitBroadcast(txData, chain)
    } catch (error) {
      return this.qbitBroadcastFailure({
        chain,
        outcome: 'not_sent',
        reason: 'invalid_transaction',
        detail: sanitizeQbitBroadcastDetail(qbitBroadcastErrorMessage(error)),
      })
    }
    const { txid, outpoints } = prepared
    try {
      return await this.attemptQbitBroadcast(txData, undefined, chain, txid, undefined, true)
    } catch (error) {
      // attemptQbitBroadcast reports every failure as a verdict; anything it
      // throws is unexpected, and may come after the bytes left, so it is an
      // unknown outcome like any other.
      console.error('Unexpected failure broadcasting a Qbit transaction a dapp pushed', error)
      try {
        await qbitSendGuardService.recordInconclusiveProviderPush(chain, txid, outpoints)
      } catch {
        // The bytes were validated before dispatch; the verdict stands.
      }
      return this.qbitBroadcastFailure({ chain, txid, outcome: 'unknown', reason: 'unexpected' })
    }
  }

  /**
   * Remember the transactions the user just approved signing for a dapp
   * (provider signPsbt and signPsbts), so that the dapp's broadcast of one
   * through `broadcastQbitProviderTx` keeps its inputs reserved when its
   * outcome is unknown. Every record is queued on the send guard before
   * this returns, so a broadcast requested afterwards is decided after it
   * and the caller need not wait. Never rejects: a transaction left
   * unrecorded is treated as any other push.
   */
  recordQbitProviderSignings = (
    identities: readonly (QbitBroadcastIdentity | undefined)[]
  ): Promise<void> =>
    Promise.all(
      identities.map(identity =>
        identity
          ? qbitSendGuardService
              .recordProviderSigning(identity.chain, identity.txid)
              .catch(error => {
                log.warn('Could not record a Qbit transaction signed for a dapp', error)
              })
          : undefined
      )
    ).then(() => undefined)

  /**
   * Pause between the repeated absence probes that follow a definitive node
   * rejection. Instance-level so tests can collapse it without fake timers.
   */
  qbitBroadcastProbeDelayMs = QBIT_BROADCAST_ABSENCE_PROBE_DELAY_MS

  /**
   * Pauses before re-sending the same bytes after an unknown outcome whose
   * lookup missed the transaction; their number bounds the re-sends.
   * Instance-level for the same reason.
   */
  qbitBroadcastResendDelaysMs: readonly number[] = QBIT_BROADCAST_RESEND_DELAYS_MS

  /**
   * Pause between the two rounds of explorer reads a fee bump or a
   * restored claim waits for before it goes out. Instance-level for the
   * same reason.
   */
  qbitFeeBumpRecheckIntervalMs = QBIT_FEE_BUMP_RECHECK_INTERVAL_MS

  /**
   * UI-facing broadcast that reports a plain, serializable verdict instead of
   * throwing across the extension port (which strips error prototypes); the
   * provider's sendQbit broadcasts its approved claim through it as well, so
   * a dapp gets the same verdicts and its claim the same treatment. The
   * network and expected txid are captured before dispatch and retained on
   * every failure, including the refusals made before the bytes are parsed,
   * so the caller can retry the exact same bytes or probe the network
   * without signing again, and can release the send claim minted for that
   * transaction when it abandons them. A caller that already knows which
   * transaction the bytes must be (the identity fixed when the wallet built
   * the request) passes `expectedTxid`, and bytes for any other transaction
   * are refused before dispatch.
   *
   * Only two situations report `not_sent`: the request never left the wallet
   * (payload, guard, or network-switch failure, observed through the dispatch
   * marker rather than by inspecting the error), or the node definitively
   * rejected the bytes *and* repeated follow-up lookups all found the
   * transaction absent, with no earlier call for them ended `unknown`
   * (see `QbitSendGuardService.hasUnknownBroadcastOutcome`). Every other
   * failure is `unknown`, because a lost
   * response may hide an accepted transaction; the API client never re-sends
   * a submission that may have reached the node, and reports one as
   * `unknown_outcome`. An apparent failure whose lookup finds the
   * transaction pending or confirmed is reported as success, and a transient
   * failure whose lookup misses it is sent again, a few times at most, with
   * exactly the same bytes (see `attemptQbitBroadcast`). One guard
   * refusal is the exception to the first rule: a claim the guard no longer
   * holds for this exact transaction is what an earlier, lost success leaves
   * behind, so that refusal is probed and reported like a lost response.
   * When the probe misses and the guard has no record of the claim at all,
   * which is what a background restart leaves the page holding, the
   * wallet's own claim is restored under the checks minting applies and the
   * retained bytes are dispatched, so recovery needs no second signature.
   * `retryOfUnknownOutcome` is passed only by the wallet's recovery screen,
   * when its verdict for these bytes is `unknown`: a claim restored then
   * counts as an earlier unknown outcome (see
   * `QbitSendGuardService.restoreBroadcastClaim`). The provider never
   * passes it.
   */
  broadcastQbitTx = async (
    txData: string,
    qbitSendBroadcastClaim?: QbitSendBroadcastClaim | null,
    expectedChain?: ChainType | null,
    expectedTxid?: string | null,
    retryOfUnknownOutcome?: boolean | null
  ): Promise<QbitBroadcastResult> => {
    // Before the first await: the port this verdict is handed back to. The
    // attempt is marked in flight synchronously as well, so that port
    // disconnecting mid-broadcast defers to the verdict instead of
    // releasing a claim the node may be consuming right now.
    const uiPort = this.callingUiPort
    const claim = qbitSendBroadcastClaim ?? undefined
    if (claim) qbitSendGuardService.beginBroadcastAttempt(claim, uiPort)
    let verdict: QbitSendClaimVerdict = 'inconclusive'
    // The broadcast of a signing the auto-lock waited for, or that ended in
    // the minute before its deadline (its page is owed the minute after it,
    // and that minute has not run out), holds the auto-lock as that signing
    // did: a large transaction's broadcast can outlast the minute, and a lock
    // would take its verdict off the screen. The page then gets its minute
    // from the verdict. See `beginLocalSigning`.
    const owedUntil = uiPort === undefined ? undefined : this.autoLockHoldPages.get(uiPort)
    const hold =
      uiPort !== undefined && owedUntil !== undefined && owedUntil > this.now()
        ? this.beginLocalSigning(uiPort)
        : undefined
    try {
      const result = await this.attemptQbitBroadcast(
        txData,
        claim,
        expectedChain,
        expectedTxid,
        uiPort,
        false,
        retryOfUnknownOutcome === true
      )
      verdict = result.success
        ? 'accepted'
        : result.outcome !== 'not_sent'
          ? 'inconclusive'
          : // The lookup marker is present only for verdicts reached after
            // dispatch; a refusal that never left the wallet carries none.
            result.lookup === undefined
            ? 'refused'
            : 'proven_absent'
      return result
    } finally {
      try {
        if (claim) await qbitSendGuardService.settleBroadcastAttempt(claim, verdict)
      } finally {
        if (hold) this.endLocalSigning(hold, true)
      }
    }
  }

  private attemptQbitBroadcast = async (
    txData: string,
    claim: QbitSendBroadcastClaim | undefined,
    expectedChain?: ChainType | null,
    expectedTxid?: string | null,
    uiPort?: QbitSendClaimOwner,
    providerPush = false,
    retryOfUnknownOutcome = false,
    // A send plan's step goes out under the plan's hold, the authority to
    // spend what the plan holds (see `QbitSendGuardService.broadcastIfAllowed`),
    // and a step replacing an earlier version of itself names that version.
    planHold?: QbitSendPlanHold,
    planReplacement?: QbitSendPlanReplacement
  ): Promise<QbitBroadcastResult> => {
    const chain = this.getChainType()
    // Every refusal below happens before dispatch, so nothing was sent and
    // the caller may abandon the retained bytes. The recovery screen releases
    // the send claim only for a verdict that names the claim's own network
    // and txid, so each of these verdicts names the transaction the caller
    // bound the broadcast to: a verdict without it would leave the claim's
    // inputs reserved, and unspendable, until the background restarts.
    const boundTxid = qbitBoundBroadcastTxid(expectedTxid, claim)
    if (expectedChain !== undefined && expectedChain !== null && expectedChain !== chain) {
      return this.qbitBroadcastFailure({
        chain: expectedChain,
        txid: boundTxid,
        outcome: 'not_sent',
        reason: 'chain_changed',
      })
    }

    let prepared: ReturnType<WalletController['prepareQbitBroadcast']>
    try {
      prepared = this.prepareQbitBroadcast(txData, chain)
    } catch (error) {
      return this.qbitBroadcastFailure({
        chain,
        txid: boundTxid,
        outcome: 'not_sent',
        reason: 'invalid_transaction',
        detail: sanitizeQbitBroadcastDetail(qbitBroadcastErrorMessage(error)),
      })
    }
    const { client, rawtx, txid, outpoints } = prepared
    // One deadline for the whole call: every pass, its fee bump check and
    // submission, and every lookup, longer for bytes that take longer to
    // upload. It starts once the call has the send guard's queue, so a send
    // waiting behind another (which its own deadline bounds) is still tried.
    // Once it passes, a lookup fails, which leaves the verdict unknown, and a
    // pass with too little of it left sends nothing.
    const operation = new QbitExplorerOperation(qbitBroadcastDeadlineMs(rawtx), undefined, {
      started: false,
    })
    const minPassMs = qbitBroadcastMinPassMs(rawtx)
    // Re-sends start within a window as much longer, so a first attempt
    // that timed out at the end of its upload's budget can still be re-sent.
    const resendWindowMs = qbitBroadcastResendWindowMs(rawtx)

    // A local signer can only return the transaction the wallet built, but an
    // external or cold-wallet signer hands back whatever was pasted or
    // scanned, and the UI cannot parse it. The UI therefore names the txid
    // fixed at creation, and bytes for any other transaction are refused
    // here, before dispatch: otherwise a lost answer would leave recovery
    // probing and showing that txid for a transaction that may have gone
    // out under a different one. A send claim binds the txid the same way
    // inside the guard; this check covers the claim-less path as well. The
    // verdict names the expected transaction, never the bytes' own.
    if (expectedTxid !== undefined && expectedTxid !== null) {
      const expected = typeof expectedTxid === 'string' ? expectedTxid.trim().toLowerCase() : ''
      if (expected !== txid.toLowerCase()) {
        return this.qbitBroadcastFailure({
          chain,
          txid: boundTxid,
          outcome: 'not_sent',
          reason: 'invalid_transaction',
          detail: 'signed transaction does not match the approved transaction',
        })
      }
    }

    // Set the moment the guard hands control to the network callback, so a
    // guard rejection (no dispatch) is never confused with a transport error.
    // Every pass starts them over; `firstDispatchAt` is when any pass first
    // handed the bytes to the network.
    let dispatched = false
    let chainChangedBeforeDispatch = false
    let dependentSpendRefused = false
    let deadlineRefused = false
    // Why the explorer check failed, when it could not reach a verdict.
    let checkFailureReason: QbitBroadcastFailure['reason'] | undefined
    let firstDispatchAt: number | undefined
    // Re-sends of the same bytes so far (see below), and the verdict the
    // last dispatched pass reached while they are under way, which a
    // re-send refused before dispatch leaves standing.
    let resends = 0
    let unresolved: QbitBroadcastFailure | undefined
    const assertChainUnchanged = (): void => {
      if (this.getChainType() !== chain) {
        chainChangedBeforeDispatch = true
        throw new Error('Qbit network changed before broadcast')
      }
    }
    // A pass is sent only with at least a submission's reply budget of the
    // deadline left, its upload included: one cut off in flight would only
    // add an unknown outcome. A re-send of the same bytes needs as much.
    const assertTimeToSend = (): void => {
      if (operation.remainingMs() < minPassMs) {
        deadlineRefused = true
        throw new Error('Qbit broadcast deadline left no time to send')
      }
    }
    // The guard queue may hold a re-send past the window it was due in, and
    // the explorer check takes at least its pause: none goes out once the
    // window has passed.
    const assertResendWindowOpen = (): void => {
      if (
        resends > 0 &&
        firstDispatchAt !== undefined &&
        Date.now() - firstDispatchAt >= resendWindowMs
      ) {
        throw new Error('Qbit broadcast re-send window has passed')
      }
    }
    const broadcast = async (spendCheck: QbitExplorerSpendCheck): Promise<string> => {
      // The guard hands every broadcast its check, `{}` when there is none to
      // make; one handed none is refused before dispatch, never sent unchecked.
      assertQbitExplorerSpendCheck(spendCheck)
      operation.start()
      assertTimeToSend()
      assertResendWindowOpen()
      // The guard queue may run this later than it was requested; re-check
      // the network right before the bytes leave the wallet.
      assertChainUnchanged()
      // A fee bump was assessed against the payments spending its original
      // when it was built, and the guard has just checked its own records
      // again; a payment made elsewhere since then shows only on the
      // explorer. Asked here, with the guard's queue held, so nothing this
      // wallet does can come in between; a refusal is still pre-dispatch.
      // Only what spends the original is read: its output count comes with
      // the claim, from the bytes the assessment verified before signing.
      // A claim restored after a restart may replace a payment whatever the
      // page says it replaces, and the guard's records of what spends its
      // inputs went with the restart: what spends them is read as well.
      if (qbitExplorerSpendCheckIsNeeded(spendCheck)) {
        try {
          await this.checkQbitBroadcastOnExplorer(client, spendCheck, operation, minPassMs)
        } catch (error) {
          dependentSpendRefused = true
          // Refused for lack of time, as a pass with too little left is.
          if (error instanceof QbitExplorerSpendCheckTimeoutError) deadlineRefused = true
          // A failed check is reported by its cause, as any explorer error:
          // never as a conflict. An answer it could not use is an unexpected
          // response, and a read is no submission the node could reject or
          // the explorer could refuse as too large.
          if (error instanceof QbitExplorerSpendCheckFailedError) {
            const { reason } = QbitApiError.is(error.failure)
              ? classifyQbitBroadcastError(error.failure)
              : { reason: 'invalid_response' as const }
            checkFailureReason = reason === 'rejected' || reason === 'too_large' ? 'server' : reason
          }
          throw error
        }
        assertChainUnchanged()
        assertResendWindowOpen()
      }
      // Before anything is sent: the fee bump check may have spent the rest.
      assertTimeToSend()
      const submission = operation.read()
      dispatched = true
      if (firstDispatchAt === undefined) firstDispatchAt = Date.now()
      const response = await this.submitQbitTx(client, rawtx, submission)
      // Validate inside the guard: `broadcastIfAllowed` consumes the send
      // claim as soon as this callback resolves, so a 2xx that does not echo
      // the txid (a proxy page, an unexpected backend) must reject here to
      // keep the claim reserved for a byte-identical retry. The node may
      // still have accepted the bytes, so the caller lets the lookup decide;
      // the response body never leaves this scope.
      if (typeof response !== 'string' || response.trim().toLowerCase() !== txid.toLowerCase()) {
        throw new QbitBroadcastResponseMismatchError()
      }
      return txid
    }

    // One pass, and one more after the guard's refusal of a claim it has no
    // record of was resolved by restoring that claim, plus one per re-send.
    let restored = false
    for (;;) {
      dispatched = false
      chainChangedBeforeDispatch = false
      dependentSpendRefused = false
      deadlineRefused = false
      checkFailureReason = undefined
      try {
        if (planHold) {
          await qbitSendGuardService.broadcastIfAllowed(
            chain,
            txid,
            outpoints,
            broadcast,
            claim,
            planHold,
            planReplacement
          )
        } else if (claim) {
          await qbitSendGuardService.broadcastIfAllowed(chain, txid, outpoints, broadcast, claim)
        } else {
          await qbitSendGuardService.broadcastIfAllowed(chain, txid, outpoints, broadcast)
        }
        return { success: true, chain, txid, via: 'broadcast' }
      } catch (error) {
        // The guard may refuse a pass in its queue without running it.
        operation.start()
        if (dispatched) {
          const classification = classifyQbitBroadcastError(error)
          // A re-send's rejection says nothing about the pass before it,
          // whose bytes may have reached another node behind the same
          // endpoint: after an unknown outcome, only success may follow,
          // and one lookup is all that can find it. The same holds after
          // an earlier call for these bytes ended unknown: a Retry from the
          // recovery screen is a new call. A dapp's push is left its own
          // verdict: its bytes may not be the ones that went out before (a
          // txid does not cover the witness), and its proven absence
          // forgets nothing.
          const afterUnknown =
            unresolved !== undefined ||
            (classification.definitiveRejection &&
              !providerPush &&
              (await qbitSendGuardService.hasUnknownBroadcastOutcome(chain, txid)))
          const resolved = await this.resolveQbitBroadcastAfterFailure(
            chain,
            txid,
            outpoints,
            afterUnknown ? { ...classification, definitiveRejection: false } : classification,
            claim,
            operation,
            true,
            providerPush
          )
          // The API client never re-sends a submission that may have reached
          // the node, so a transient failure on the way (a 502, a timeout, a
          // reply that is not the txid) leaves the outcome unknown. Once the
          // lookup has reconciled it and missed the transaction, send the
          // very same bytes again, a bounded number of times: the txid is the
          // operation's identity, and a node that already holds it answers
          // with the txid or as already known (-27), which is success. Each
          // re-send passes the guard again, so it goes out only while the
          // claim for exactly this transaction is still held (and, for a
          // claim-less push, while no claim, lock or other broadcast has
          // taken its inputs since), and the network is re-checked as for
          // the first. It stops at the first success, at a node verdict, at
          // a lookup that cannot run and at the end of the window: none of
          // those is a transient failure of this request.
          const delay = this.qbitBroadcastResendDelaysMs[resends]
          if (
            resolved.success === true ||
            resolved.outcome !== 'unknown' ||
            resolved.lookup !== 'gone' ||
            !isQbitBroadcastResendable(error) ||
            delay === undefined ||
            firstDispatchAt === undefined ||
            Date.now() + delay - firstDispatchAt >= resendWindowMs
          ) {
            return resolved
          }
          await qbitBroadcastProbeDelay(delay)
          resends += 1
          unresolved = resolved
          continue
        }
        // A re-send refused before dispatch sent nothing, so the unknown
        // outcome of the pass before it stands, never a "not sent". The
        // transaction is looked up once more first: the guard no longer
        // holding the claim is what that pass landing leaves behind once a
        // lookup elsewhere found it, and the explorer may have caught up
        // during the pause.
        if (unresolved) {
          return (
            (await this.qbitBroadcastFoundAfterRefusal(chain, txid, outpoints, claim, operation)) ??
            unresolved
          )
        }
        // A retry of a fee bump whose earlier dispatch the node took finds
        // its original gone, replaced by the bump itself, and the check
        // above cannot pass again. Look the bump up before refusing: found,
        // it is the success the first answer lost. Anything else leaves
        // this call's refusal standing, as nothing was dispatched.
        if (dependentSpendRefused) {
          const found = await this.qbitBroadcastFoundAfterRefusal(
            chain,
            txid,
            outpoints,
            claim,
            operation
          )
          if (found) return found
        }
        // The guard consumes a send claim the moment its broadcast callback
        // resolves, so a retry whose first answer was lost between the
        // background and the UI presents a claim the guard no longer holds;
        // so does every claim once the background has restarted. Nothing was
        // dispatched by *this* call, but the guard's refusal says nothing
        // about the earlier one, and a "not sent" verdict here would free the
        // inputs of a payment the node may already hold. Probe the network
        // instead: a found transaction is the success that was lost, and
        // anything else stays inconclusive. When the probe misses, a claim
        // the guard never saw (the restart case; a claim it consumed or
        // released is never restored) is restored, once, under the same
        // checks minting applies, and these exact bytes are dispatched under
        // it: otherwise every retry would repeat the probe and recovery
        // would require a second one-time signature.
        if (error instanceof QbitSendBroadcastClaimInactiveError) {
          const resolved = await this.resolveQbitBroadcastAfterFailure(
            chain,
            txid,
            outpoints,
            { reason: 'guard_blocked', definitiveRejection: false, detail: error.message },
            claim,
            operation,
            false
          )
          if (restored || !claim || resolved.success === true || resolved.lookup !== 'gone') {
            return resolved
          }
          const restoration = await this.restoreQbitSendBroadcastClaim(
            claim,
            chain,
            txid,
            outpoints,
            uiPort,
            retryOfUnknownOutcome
          )
          if (restoration === 'restored') {
            restored = true
            continue
          }
          if (restoration === 'account_changed') {
            return { ...resolved, detail: 'Qbit account changed since the transaction was created' }
          }
          return resolved
        }
        const refusal = {
          chain,
          txid,
          reason: chainChangedBeforeDispatch
            ? ('chain_changed' as const)
            : deadlineRefused
              ? ('timeout' as const)
              : (checkFailureReason ?? ('guard_blocked' as const)),
          detail: sanitizeQbitBroadcastDetail(qbitBroadcastErrorMessage(error)),
        }
        // Nothing left the wallet in this call, which says nothing about an
        // earlier call for these bytes whose outcome stayed unknown: a Retry
        // from the recovery screen, a claim restored on its unknown verdict,
        // or one whose last verdict was inconclusive. That outcome stands,
        // and the inputs stay reserved; "not sent" would let the screen free
        // inputs a payment may still be spending. A dapp's push keeps its own
        // verdict, as above.
        if (!providerPush && (await qbitSendGuardService.hasUnknownBroadcastOutcome(chain, txid))) {
          try {
            await qbitSendGuardService.recordInconclusiveBroadcast(
              chain,
              txid,
              outpoints,
              claim,
              false
            )
          } catch {
            // The bytes were validated before dispatch; the verdict stands.
          }
          return this.qbitBroadcastFailure({ ...refusal, outcome: 'unknown' })
        }
        return this.qbitBroadcastFailure({ ...refusal, outcome: 'not_sent' })
      }
    }
  }

  /**
   * Look `txid` up after a refusal that dispatched nothing: a transaction
   * the network holds is the success an earlier dispatch's lost answer
   * hid, and is recorded as accepted. Anything else, a lookup failure
   * included, leaves the refusal standing (`undefined`).
   */
  private async qbitBroadcastFoundAfterRefusal(
    chain: ChainType,
    txid: string,
    outpoints: readonly QbitOutpoint[],
    claim: QbitSendBroadcastClaim | undefined,
    operation: QbitExplorerOperation
  ): Promise<QbitBroadcastResult | undefined> {
    try {
      const lifecycle = await this.probeQbitBroadcastLifecycle(chain, txid, operation)
      if (lifecycle.state === 'gone') return undefined
    } catch {
      return undefined
    }
    await this.recordQbitBroadcastAcceptance(claim, chain, txid, outpoints)
    return { success: true, chain, txid, via: 'lookup' }
  }

  /**
   * Restore, for the broadcast about to be dispatched, a wallet-owned send
   * claim the guard has no record of. The retained bytes and their claim
   * outlive the background worker in the page's memory: after the worker
   * restarts, the guard holds nothing, and a retry would otherwise never
   * dispatch again. Restoring re-files the reservation minting made, so the
   * dispatch consumes it or, failing inconclusively, keeps the inputs
   * reserved, exactly as for a claim that was never lost. Everything
   * minting validated is validated again: the claim is the wallet's own,
   * names the network, txid and inputs of the bytes being dispatched, and
   * belongs to the selected account, whose address a wallet claim is filed
   * under; as for an externally signed reservation, another account being
   * selected refuses the restoration and selecting the building account
   * again accepts it. The guard applies its own checks first (a claim it
   * consumed or released is never restored, whatever the account; no
   * overlap) and marks the attempt in flight.
   */
  private async restoreQbitSendBroadcastClaim(
    claim: QbitSendBroadcastClaim,
    chain: ChainType,
    txid: string,
    outpoints: readonly QbitOutpoint[],
    uiPort: QbitSendClaimOwner | undefined,
    retryOfUnknownOutcome: boolean
  ): Promise<'restored' | 'account_changed' | 'refused'> {
    if (
      claim.origin !== QBIT_WALLET_SEND_CLAIM_ORIGIN ||
      claim.chain !== chain ||
      typeof claim.txid !== 'string' ||
      claim.txid.toLowerCase() !== txid.toLowerCase() ||
      !Array.isArray(claim.outpoints) ||
      !sameQbitOutpoints(claim.outpoints, outpoints)
    ) {
      return 'refused'
    }
    const account = preferenceService.getCurrentAccount()
    if (!account) return 'refused'
    const restoration = await qbitSendGuardService.restoreBroadcastClaim(
      claim,
      account.address,
      uiPort,
      retryOfUnknownOutcome
    )
    return restoration === 'address_mismatch' ? 'account_changed' : restoration
  }

  /**
   * Probe a transaction the UI already tried to broadcast. Reports plain
   * values instead of throwing so a lookup failure stays distinguishable from
   * a definitive absence; neither ever proves the transaction was not sent.
   * The lookup has `QBIT_BROADCAST_STATUS_CHECK_DEADLINE_MS`, past which it
   * is `unavailable`: the recovery screen ignores its exits until then.
   */
  checkQbitBroadcastStatus = async (
    txid: string,
    chain?: ChainType | null,
    qbitSendBroadcastClaim?: QbitSendBroadcastClaim | null
  ): Promise<QbitBroadcastStatusCheck> => {
    const normalized = typeof txid === 'string' ? txid.trim().toLowerCase() : ''
    if (!/^[0-9a-f]{64}$/.test(normalized)) {
      return { found: false, txid: normalized, state: 'unavailable', detail: 'invalid txid' }
    }
    const currentChain = this.getChainType()
    if (chain !== undefined && chain !== null && chain !== currentChain) {
      return {
        found: false,
        txid: normalized,
        state: 'unavailable',
        detail: 'Qbit network changed since the broadcast',
      }
    }
    try {
      const lifecycle = await this.probeQbitBroadcastLifecycle(
        currentChain,
        normalized,
        new QbitExplorerOperation(QBIT_BROADCAST_STATUS_CHECK_DEADLINE_MS)
      )
      if (lifecycle.state === 'gone') return { found: false, txid: normalized, state: 'gone' }
      if (lifecycle.state === 'pending') {
        await qbitSendGuardService.observePendingSpender(currentChain, normalized)
      }
      await this.consumeQbitBroadcastClaimAfterAcceptance(
        qbitSendBroadcastClaim ?? undefined,
        currentChain,
        normalized
      )
      return { found: true, txid: normalized, state: lifecycle.state }
    } catch (error) {
      const detail = sanitizeQbitBroadcastDetail(qbitBroadcastErrorMessage(error))
      return detail === undefined
        ? { found: false, txid: normalized, state: 'unavailable' }
        : { found: false, txid: normalized, state: 'unavailable', detail }
    }
  }

  private async probeQbitBroadcastLifecycle(
    chain: ChainType,
    txid: string,
    operation: QbitExplorerOperation
  ): Promise<{ state: 'confirmed' | 'pending' | 'gone' }> {
    if (this.getChainType() !== chain) {
      throw new Error('Qbit network changed while checking the broadcast')
    }
    return this.qbitTxLifecycleStatusOn(chain, txid, operation)
  }

  /**
   * Decide a broadcast of `txid` (spending `outpoints`) that may have
   * reached the node, and keep the guard's record of its inputs in step: a
   * found transaction consumes its claim and records its inputs as spent,
   * an unknown outcome records them as possibly spent, and proven absence
   * forgets what an earlier attempt recorded, unless a call for these bytes
   * ended unknown, which makes this outcome unknown too. For a dapp's
   * push (`providerPush`, see `broadcastQbitProviderTx`), an unknown
   * outcome records them only for a transaction the user approved signing,
   * and proven absence forgets nothing. The lookups run under `operation`,
   * the broadcast's deadline: one it cuts short is `unavailable`, and the
   * outcome unknown, so the claim and inputs stay reserved.
   */
  private async resolveQbitBroadcastAfterFailure(
    chain: ChainType,
    txid: string,
    outpoints: readonly QbitOutpoint[],
    classification: QbitBroadcastErrorClassification,
    claim: QbitSendBroadcastClaim | undefined,
    operation: QbitExplorerOperation,
    dispatched = true,
    providerPush = false
  ): Promise<QbitBroadcastResult> {
    // A definitive rejection still has to prove absence: the indexer can lag
    // the node, so a single immediate miss is not enough. Every other failure
    // gets one probe that can only upgrade the verdict to success.
    const probes = classification.definitiveRejection ? QBIT_BROADCAST_ABSENCE_PROBES : 1
    let lookup: QbitBroadcastLookup = 'gone'
    for (let attempt = 0; attempt < probes; attempt += 1) {
      if (attempt > 0) await qbitBroadcastProbeDelay(this.qbitBroadcastProbeDelayMs)
      try {
        const lifecycle = await this.probeQbitBroadcastLifecycle(chain, txid, operation)
        if (lifecycle.state !== 'gone') {
          await this.recordQbitBroadcastAcceptance(claim, chain, txid, outpoints)
          return { success: true, chain, txid, via: 'lookup' }
        }
      } catch {
        lookup = 'unavailable'
        break
      }
    }
    let outcome: QbitBroadcastFailure['outcome'] =
      classification.definitiveRejection && lookup === 'gone' ? 'not_sent' : 'unknown'
    try {
      // The absence stands only while no call for these bytes has ended
      // without a verdict, decided in the same step as forgetting what an
      // earlier attempt recorded: one that ended while this call was still
      // looking keeps its unknown outcome and its inputs reserved, and so
      // does this call.
      if (
        outcome === 'not_sent' &&
        !providerPush &&
        !(await qbitSendGuardService.forgetProvenAbsentBroadcast(chain, txid))
      ) {
        outcome = 'unknown'
      }
      if (providerPush) {
        if (outcome === 'unknown') {
          await qbitSendGuardService.recordInconclusiveProviderPush(chain, txid, outpoints)
        }
      } else if (outcome === 'unknown') {
        await qbitSendGuardService.recordInconclusiveBroadcast(
          chain,
          txid,
          outpoints,
          claim,
          dispatched
        )
      }
    } catch {
      // The bytes were validated before dispatch; the verdict stands.
    }
    return this.qbitBroadcastFailure({
      chain,
      txid,
      outcome,
      reason: classification.reason,
      lookup,
      detail: classification.detail,
    })
  }

  /**
   * `broadcastIfAllowed` only consumes a send claim when the broadcast
   * callback resolves. When a lookup proves the node accepted the
   * transaction despite an error response, consume the claim the same way a
   * clean broadcast would have: the inputs are spent now, and stay reserved
   * as recently spent until the explorer can be trusted to show it. Only
   * the claim that authorized this exact transaction on this network is
   * spent by it: a claim supplied for another txid or chain stays active for
   * its own broadcast.
   */
  private async recordQbitBroadcastAcceptance(
    claim: QbitSendBroadcastClaim | undefined,
    chain: ChainType,
    txid: string,
    outpoints: readonly QbitOutpoint[]
  ): Promise<void> {
    try {
      await qbitSendGuardService.recordAcceptedBroadcast(chain, txid, outpoints, claim)
    } catch {
      // The bytes were validated before dispatch; the verdict stands.
    }
  }

  /**
   * The same for a status check, which only has the claim to say which
   * inputs the found transaction spends: a claim the guard still holds is
   * consumed into recently spent inputs, and any other is left alone.
   */
  private async consumeQbitBroadcastClaimAfterAcceptance(
    claim: QbitSendBroadcastClaim | undefined,
    chain: ChainType,
    txid: string
  ): Promise<void> {
    if (!claim) return
    try {
      await qbitSendGuardService.consumeBroadcastClaim(claim, { chain, txid })
    } catch {
      // A malformed or already-consumed claim has nothing left to consume.
    }
  }

  private qbitBroadcastFailure(input: {
    chain?: ChainType | undefined
    txid?: string | undefined
    outcome: QbitBroadcastFailure['outcome']
    reason: QbitBroadcastFailure['reason']
    lookup?: QbitBroadcastLookup | undefined
    detail?: string | undefined
  }): QbitBroadcastFailure {
    const failure: QbitBroadcastFailure = {
      success: false,
      outcome: input.outcome,
      reason: input.reason,
    }
    if (input.chain !== undefined) failure.chain = input.chain
    if (input.txid !== undefined) failure.txid = input.txid
    if (input.lookup !== undefined) failure.lookup = input.lookup
    if (input.detail !== undefined) failure.detail = input.detail
    return failure
  }

  /* send plans (#188) */

  /**
   * Price a send plan for the selected account on the active network: the
   * merges that combine its outputs, then the one payment to `to`. Keeps it
   * as a draft for `startQbitSendPlan`; a draft reserves nothing. Expected
   * refusals are results, not errors.
   */
  prepareQbitSendPlan = (params: QbitSendPlanPrepareParams): Promise<QbitSendPlanPrepareResult> =>
    this.qbitSendPlans.prepare(params)

  /** Start the reviewed plan: hold its outputs, store it and start signing. */
  startQbitSendPlan = (draftId: string): Promise<QbitSendPlanStartResult> =>
    this.qbitSendPlans.start(draftId)

  /** The selected account's plan on the active network, if any; also advances it. */
  getQbitSendPlan = (): Promise<QbitSendPlanView | null> => this.qbitSendPlans.view()

  /**
   * Re-authorise the plan's signing for this session and carry it on, once
   * the plan stored states the terms of the view the page shows:
   * `termsDigest` is that view's (`QbitSendPlanView.termsDigest`), and a
   * continue of anything else is refused (`QbitSendPlanEngine.continue`).
   */
  continueQbitSendPlan = (planId: string, termsDigest: string): Promise<QbitSendPlanView> =>
    this.qbitSendPlans.continue(planId, termsDigest)

  /** Cancel the plan; null once nothing is left of it. */
  cancelQbitSendPlan = (planId: string): Promise<QbitSendPlanView | null> =>
    this.qbitSendPlans.cancel(planId)

  /** Remove a completed plan. */
  dismissQbitSendPlan = (planId: string): Promise<void> => this.qbitSendPlans.dismiss(planId)

  /**
   * Hand the send plans the wallet removal records stored, as the
   * background starts, once the preferences have loaded and before the
   * stored plans are held again (restoreQbitSendPlans) or anything of a plan
   * advances: each holds the accounts it names back until it is forgotten
   * (QbitSendPlanEngine.endPlansOf). A record this version cannot read is
   * kept as it is stored, and the accounts it names stay held back.
   */
  restoreQbitSendPlanRemovals = (): void => {
    const { records, unreadable } = preferenceService.getQbitSendPlanRemovals()
    if (unreadable.count > 0) {
      log.warn(
        `[WalletController] ${unreadable.count} wallet removal record(s) unreadable by this version: the accounts they name are held back`
      )
    }
    this.qbitSendPlans.restoreRemovals({ records, unreadable: unreadable.accounts })
  }

  /**
   * Hold again what the stored send plans held, once the plan store has
   * loaded at start-up and before anything can spend; the wallet removal
   * records are handed over first (restoreQbitSendPlanRemovals).
   */
  restoreQbitSendPlans = (): Promise<void> => this.qbitSendPlans.restore()

  /** Start advancing the stored send plans, once start-up is over. */
  startQbitSendPlanEngine = (): void => {
    this.listenForKeyringLocks()
    this.qbitSendPlans.startAdvancing()
  }

  /**
   * Every lock reaches the send plans once: their drafts go, and a signing
   * stops before its next signature (`QbitSendPlanEngine.onLock`). Every
   * lock but a wallet reset, which halts the plans itself, goes through the
   * keyring service's `setLocked`, which emits `lock`: the lock button, the
   * auto-lock and a computer lock or the last window closing through
   * `lockWallet`, and the keyring's own lock after an address-type change it
   * cannot roll back, or any other, without it. `lockWallet` tells the plans
   * first, before it waits for the keyring, and the event tells them of
   * every other lock; so a new way to lock reaches them without a call of
   * its own.
   */
  private listenForKeyringLocks = (): void => {
    if (this.keyringLocksHeard) return
    this.keyringLocksHeard = true
    keyringService.on('lock', () => {
      if (this.qbitSendPlanLocksTold === 0) this.qbitSendPlans.onLock()
    })
  }

  /**
   * Hold an auto-lock that falls due while a send plan signs, as a page's
   * signing holds it (see `beginLocalSigning`), for the plan's whole signing
   * and for no page: closing the popup does not stop it. Its ceiling past
   * the deadline is AUTO_LOCK_SIGNING_GRACE_MS plus twice the time the
   * plan's remaining signatures are expected to take
   * (`estimateQbitSendPlanSigningSeconds`), so a slow machine still
   * finishes and a stalled one locks in the end. When the hold ends past the
   * deadline, or less than a minute before it, while the wallet is
   * unlocked, the auto-lock locks no sooner than a minute
   * (AUTO_LOCK_SIGNING_HANDOFF_MS) after that: the plan's broadcasts follow,
   * and its completion may come seconds later, which is owed its own minute
   * (`holdAutoLockAfterQbitSendPlanCompleted`). The lock button, the
   * computer locking and the last window closing lock at once all the same.
   * Returns the function that ends the hold.
   */
  private holdAutoLockForQbitSendPlan = (estimatedSigningMs: number): (() => void) => {
    const signing: LocalSigning = {
      page: undefined,
      stop: new AbortController(),
      locksBefore: this.lockRequests,
      planGraceMs: AUTO_LOCK_SIGNING_GRACE_MS + 2 * Math.max(0, estimatedSigningMs),
    }
    this.localSignings.add(signing)
    // An auto-lock already held past its deadline, for a page's signing or
    // the minute after one, is held for the plan's ceiling from now on.
    if (this.autoLockOverdue() && this.autoLockHeld()) this.holdAutoLockForSigning()
    let ended = false
    return () => {
      if (ended) return
      ended = true
      this.endLocalSigning(signing, false)
    }
  }

  /** What the send plan engine uses of this controller; see `QbitSendPlanEngineHost`. */
  private qbitSendPlanHost = (): QbitSendPlanEngineHost => ({
    activeChain: () => this.getChainType(),
    currentAccount: () => preferenceService.getCurrentAccount(),
    isUnlocked: () => this.isUnlocked(),
    lockCount: () => this.lockRequests,
    recipientScript: (chain, to): Uint8Array => {
      const networkType = CHAINS_MAP[chain]?.networkType
      if (
        networkType === undefined ||
        !isValidAddress(to, networkType) ||
        getAddressType(to, networkType) !== AddressType.P2MR
      ) {
        throw new Error('Invalid address.')
      }
      return addressToScriptPk(to, networkType)
    },
    memoOutputs: (memo, memos): P2mrTransactionOutput[] => qbitMemoOutputs(memo, memos),
    beginOutputsRead: (): QbitFundingFactsView => this.beginQbitOutputsRead(),
    spendableOutputs: async (chain, account, exceptPlanId, since): Promise<UnspentOutput[]> => {
      const outputs = await this.qbitSendInputsOn(
        chain,
        account,
        undefined,
        undefined,
        undefined,
        since as QbitFundingFactsView
      )
      await this.settleQbitRecentSpends(chain, account.address)
      // What the plan's own hold would refuse, a dapp's signed inputs
      // included, not only what an ordinary send treats as reserved.
      const unavailable = await qbitSendGuardService.getPlanUnavailableOutpointKeys(
        chain,
        account.address,
        exceptPlanId
      )
      return outputs.filter(utxo => !unavailable.has(`${utxo.txid.toLowerCase()}:${utxo.vout}`))
    },
    txidOf: (psbt, chain) => qbitBroadcastIdentityOf(psbt, chain).txid,
    lifecycle: async (chain, txid): Promise<'confirmed' | 'pending' | 'gone'> =>
      (await this.qbitTxLifecycleStatusOn(chain, txid)).state,
    spenders: async (chain, txid): Promise<(string | undefined)[]> => {
      const outspends: unknown = await this.getQbitApiClient(chain).getTxOutspends(txid)
      const count = Array.isArray(outspends) ? outspends.length : 0
      if (count === 0) throw new Error('invalid qbit outspends')
      return qbitTxSpendersFromOutspends(outspends, txid, count)
    },
    transaction: async (chain, txid): Promise<QbitSendPlanSpenderRead> => {
      const transaction = await this.getQbitApiClient(chain).getTx(txid)
      if (transaction.txid.toLowerCase() !== txid) throw new Error('invalid qbit transaction')
      // A fee the plan store would refuse in `paidBy` is no answer.
      if (!Number.isSafeInteger(transaction.fee) || transaction.fee < 0) {
        throw new Error('invalid qbit transaction')
      }
      return {
        // The outpoints it spends, which the engine holds against the
        // outspends that named it (see its `identifySpender`).
        inputs: transaction.vin.map(input => {
          if (!Number.isSafeInteger(input?.vout)) throw new Error('invalid qbit transaction')
          return { txid: normalizeQbitTxid(input.txid), vout: input.vout }
        }),
        outputs: transaction.vout.map(output => ({
          script: output.scriptpubkey.toLowerCase(),
          value: output.value,
        })),
        fee: transaction.fee,
      }
    },
    checkSpendInputs: async (chain, address, inputs, ownTransactions, signal): Promise<void> => {
      // An input spending an output of one of the plan's own merges
      // (`ownTransactions`, by txid, outputs in order) is checked against
      // it, with no lookup; every other is read, riding out server errors,
      // within a deadline that grows with the transactions looked up: a
      // plan checks every input of its steps in one pass before it signs.
      await this.checkQbitSpendOn(chain, address, inputs, {
        signal,
        rideOut: true,
        ownTransactions,
        deadlineMs: qbitSpendCheckDeadlineMs(
          new Set(
            inputs
              .filter(input => !ownTransactions.has(input.txid.toLowerCase()))
              .map(input => input.txid.toLowerCase())
          ).size
        ),
      })
    },
    broadcast: ({ chain, rawtx, txid, hold, replaces }) =>
      this.attemptQbitBroadcast(
        rawtx,
        undefined,
        chain,
        txid,
        undefined,
        false,
        false,
        hold,
        replaces
      ),
    holdAutoLock: estimatedSigningMs => this.holdAutoLockForQbitSendPlan(estimatedSigningMs),
    announce: (planId, revision): void => {
      // The engine's run names what the revision is of: a page orders the
      // views of one run by revision, and reads a change of another run.
      bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
        method: BUS_METHODS.QBIT_SEND_PLAN_CHANGED,
        params: { planId, revision, backgroundId: this.qbitSendPlans.backgroundId },
      })
    },
    completed: (): void => this.holdAutoLockAfterQbitSendPlanCompleted(),
    afterSigning: address => this.refreshDisplayedQbitAccountAfterSigning(address),
    judgeRemoval: id => this.judgeQbitSendPlanRemoval(id),
    forgetRemoval: id => preferenceService.forgetQbitSendPlanRemoval(id),
  })

  /**
   * Tell every wallet page, once, that a wallet removal that completed left
   * `notEnded` of the removed wallet's send plans, which the plans hold back
   * and keep trying to end; a page says so to the user. Counts only: the
   * page reads nothing of the plans. What is left later is not told again,
   * and a page opened later is not told.
   */
  private announceQbitSendPlansNotEnded = (
    notEnded: NonNullable<QbitSendPlanEnding['notEnded']>
  ): void => {
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.QBIT_SEND_PLANS_NOT_ENDED,
      params: qbitSendPlansNotEndedNotice(notEnded),
    })
  }

  /**
   * The removal records written in this run whose removal is under way, or
   * failed once the wallet's slot began to be emptied, by id: the slots
   * judge them only through settleQbitSendPlanRemovalsOfUnknownOutcome,
   * never at a kick (judgeQbitSendPlanRemoval).
   */
  private readonly qbitSendPlanRemovalsUnsettled = new Set<string>()

  /**
   * The removals of this run that failed once the wallet's slot began to be
   * emptied, by the id of their record: the wallet's slot and keyring type,
   * and the accounts whose plans the removal ends. Whether storage holds
   * such a removal is not known until a write of the vault from memory has
   * landed (settleQbitSendPlanRemovalsOfUnknownOutcome).
   */
  private readonly qbitSendPlanRemovalsUnknown = new Map<
    string,
    { index: number; type: string; accounts: readonly { chain: ChainType; address: string }[] }
  >()

  /** Whether a settling of the removals of unknown outcome waits on the chain-state queue. */
  private qbitSendPlanRemovalSettleQueued = false

  /**
   * How many times in a row storage refused the write that settles the
   * removals of unknown outcome, and the timer of its next try
   * (retryQbitSendPlanRemovalSettle).
   */
  private qbitSendPlanRemovalSettleRefusals = 0
  private qbitSendPlanRemovalSettleTimer: unknown = undefined

  /**
   * What the wallet named by removal record `id` is now
   * (QbitSendPlanEngineHost.judgeRemoval). A removal empties the wallet's
   * slot for good, and a wallet added later takes a new slot, the same
   * wallet added again included: so the slot holding a wallet of the
   * record's type means its wallet is there still, and an empty slot,
   * another type's wallet or no such slot means it is gone. The slots tell
   * it only while the wallet is unlocked, with its slots loaded: they are
   * read at once and checked again after, and a lock, which empties every
   * slot, leaves no answer. A record of this run is not judged so while its
   * removal runs, nor after one that failed once the slot began to be
   * emptied: storage then holds the removal or not whatever memory holds,
   * and a kick can land while another removal of the same slot has emptied
   * it in memory only. Such a record is settled after a write of the vault
   * has landed (settleQbitSendPlanRemovalsOfUnknownOutcome). After a
   * restart memory is what storage holds.
   */
  private judgeQbitSendPlanRemoval = (
    id: string
  ): 'removed' | 'stays' | 'forgotten' | undefined => {
    const record = preferenceService.getQbitSendPlanRemovals().records.find(each => each.id === id)
    if (!record) return 'forgotten'
    const { index, type } = record.wallet
    if (this.qbitSendPlanRemovalsUnsettled.has(id)) return undefined
    if (!this.isUnlocked()) return undefined
    const slots = keyringService.keyrings
    if (slots.length === 0) return undefined
    const stays = this.isKeyringSlotInUse(index, type)
    if (!this.isUnlocked() || keyringService.keyrings !== slots) return undefined
    return stays ? 'stays' : 'removed'
  }

  /**
   * Store, before the removal of `target` changes anything, the record of
   * the send plans it ends (`accounts`), and hand it to the engine, which
   * holds those accounts back until the record is forgotten (see
   * QbitSendPlanEngine.endPlansOf). Nothing when no account's plans end.
   * When storage refuses it, the removal is refused, nothing removed or
   * ended, for the user to try again.
   */
  private recordQbitSendPlanRemoval = async (
    target: WalletKeyring,
    accounts: readonly { chain: ChainType; address: string }[]
  ): Promise<string | undefined> => {
    if (accounts.length === 0) return undefined
    let id: string
    try {
      id = (
        await preferenceService.addQbitSendPlanRemoval(
          { index: target.index, type: target.type },
          accounts
        )
      ).id
    } catch (error) {
      log.warn(
        '[WalletController] A wallet removal could not record its send plans',
        summarizeError(error)
      )
      throw new Error(
        'The wallet cannot be removed now: the record of its send plans could not be saved. Try again.'
      )
    }
    this.qbitSendPlanRemovalsUnsettled.add(id)
    this.qbitSendPlans.removalRecorded(id, accounts)
    return id
  }

  /**
   * The removal of `target` that stored record `id`, naming `accounts`,
   * failed. Refused before the slot began to be emptied (`slotEmptying`
   * false), it removed nothing: the record is taken back, best effort, and
   * one storage refuses goes at a later kick, or once a restart finds the
   * wallet there, its accounts held back until then
   * (QbitSendPlanEngine.removalUndone). Failed later, its vault write may
   * have reached storage or not, as the keyring store's own write of the
   * new vault comes before the removal's: the record stays, its accounts
   * held back, until a write of the vault from memory has landed, tried now
   * and after every unlock and every removal that succeeds, and again while
   * storage refuses it (settleQbitSendPlanRemovalsOfUnknownOutcome), or a
   * restart judges it.
   */
  private settleFailedQbitSendPlanRemoval = async (
    id: string,
    slotEmptying: boolean,
    target: WalletKeyring,
    accounts: readonly { chain: ChainType; address: string }[]
  ): Promise<void> => {
    if (slotEmptying) {
      log.warn(
        '[WalletController] A wallet removal failed once it began to empty the slot: its send plans stay held back until a write of the vault tells whether it was removed'
      )
      this.qbitSendPlanRemovalsUnknown.set(id, { index: target.index, type: target.type, accounts })
      void this.settleQbitSendPlanRemovalsOfUnknownOutcome()
      return
    }
    this.qbitSendPlanRemovalsUnsettled.delete(id)
    await this.qbitSendPlans.removalUndone(id).catch((error: unknown) => {
      log.warn(
        '[WalletController] A refused wallet removal could not take back its record',
        summarizeError(error)
      )
    })
  }

  /**
   * Settle the removals of this run whose outcome is unknown
   * (qbitSendPlanRemovalsUnknown), on the chain-state queue, so that no
   * removal, reset, boot or unlock runs meanwhile; one settling waits there
   * at a time. Only while unlocked, and never while a wallet reset's
   * outcome is unknown, when nothing may write the keyring's stored state
   * from memory: the vault is written from memory, with no change, and once
   * that write has landed storage holds what memory holds. With nothing
   * awaited from there, while still unlocked with the same slots, each is
   * judged from its slot: a wallet of its type there, it removed nothing,
   * and its record is taken back (QbitSendPlanEngine.removalUndone); else
   * the wallet is gone, and its plans end as a removal ends them
   * (QbitSendPlanEngine.endPlansOf with the record's id). A write that is
   * refused, or a lock meanwhile, settles nothing: the outcome stays
   * unknown, and the accounts held back. A refused write is tried again
   * while the wallet stays unlocked (retryQbitSendPlanRemovalSettle).
   *
   * The write waits first for the wallet additions under way
   * (walletAdditionsSettled), as a reset does: one may have put its wallet
   * in the slots and not saved it yet, and if its save fails, this write
   * would have saved it all the same. Those additions never wait on the
   * chain-state queue (trackWalletAddition), and this settling is not one
   * of them, so it never waits for itself. Unlike a reset, it holds no
   * page's call, so an addition that begins once the wait is over can
   * still put its wallet in the slots before this write reads them, which
   * it does only once the vault writes queued before it have ended: this
   * write then stores that wallet before the addition's own write does, as
   * any vault write queued then would. The verdicts read only the removals'
   * own slots, which no addition fills: it takes a new one.
   */
  private settleQbitSendPlanRemovalsOfUnknownOutcome = (): Promise<void> => {
    if (this.qbitSendPlanRemovalsUnknown.size === 0) {
      this.stopQbitSendPlanRemovalSettleRetry()
      return Promise.resolve()
    }
    if (this.qbitSendPlanRemovalSettleQueued) return Promise.resolve()
    this.qbitSendPlanRemovalSettleQueued = true
    return this.enqueueChainStateChange(async () => {
      this.qbitSendPlanRemovalSettleQueued = false
      if (this.qbitSendPlanRemovalsUnknown.size === 0) {
        this.stopQbitSendPlanRemovalSettleRetry()
        return
      }
      // This is the next try, whatever began it: none other is due before it ends.
      this.qbitSendPlanTimers.clearTimeout(this.qbitSendPlanRemovalSettleTimer)
      this.qbitSendPlanRemovalSettleTimer = undefined
      if (!this.isUnlocked() || this.walletResetOutcomeUnknown) return
      await this.walletAdditionsSettled()
      if (!this.isUnlocked() || this.walletResetOutcomeUnknown) return
      const slots = keyringService.keyrings
      try {
        if (!(await keyringService.persistAllKeyrings([]))) return
      } catch (error) {
        this.retryQbitSendPlanRemovalSettle(error)
        return
      }
      this.stopQbitSendPlanRemovalSettleRetry()
      if (!this.isUnlocked() || keyringService.keyrings !== slots) return
      const verdicts = [...this.qbitSendPlanRemovalsUnknown].map(([id, removal]) => ({
        id,
        removal,
        stays: this.isKeyringSlotInUse(removal.index, removal.type),
      }))
      for (const { id, removal, stays } of verdicts) {
        this.qbitSendPlanRemovalsUnknown.delete(id)
        if (stays) {
          // The engine knows the wallet stays before anything is awaited.
          this.qbitSendPlanRemovalsUnsettled.delete(id)
          await this.qbitSendPlans.removalUndone(id)
          continue
        }
        let ending: QbitSendPlanEnding
        try {
          ending = await this.qbitSendPlans.endPlansOf(removal.accounts, id)
        } finally {
          // Only once its plans' ending ran does the engine know the wallet
          // is gone: until then no kick judges the record from the slots
          // (judgeQbitSendPlanRemoval), which would end them a second time.
          this.qbitSendPlanRemovalsUnsettled.delete(id)
        }
        const { mayHaveBeenSent, notEnded } = ending
        if (mayHaveBeenSent.length > 0) {
          log.warn(`[WalletController] ${qbitSendPlansMayHavePaidNote(mayHaveBeenSent.length)}`)
        }
        // The removal completed after all: every page is told what it left.
        if (notEnded) {
          log.warn(`[WalletController] ${qbitSendPlansNotEndedNote(notEnded)}`)
          this.announceQbitSendPlansNotEnded(notEnded)
        }
      }
    })
  }

  /**
   * Storage refused the write that settles the removals of unknown outcome
   * (settleQbitSendPlanRemovalsOfUnknownOutcome): it is logged at the first
   * refusal in a row, and tried again later, spaced as a removal record
   * whose forgetting storage refuses is (qbitSendPlanRetrySpacing): the
   * next try 15 seconds after the first refusal, then twice as long each
   * time, every 8 minutes at most, one write each. A try settles nothing
   * while the wallet is locked, and writes nothing then; an unlock tries at
   * once. Nothing is tried once no such removal remains.
   */
  private retryQbitSendPlanRemovalSettle = (error: unknown): void => {
    this.qbitSendPlanRemovalSettleRefusals += 1
    if (this.qbitSendPlanRemovalSettleRefusals === 1) {
      log.warn(
        '[WalletController] The vault could not be written to settle a wallet removal: its send plans stay held back, and it is tried again',
        summarizeError(error)
      )
    }
    this.qbitSendPlanTimers.clearTimeout(this.qbitSendPlanRemovalSettleTimer)
    this.qbitSendPlanRemovalSettleTimer = this.qbitSendPlanTimers.setTimeout(() => {
      this.qbitSendPlanRemovalSettleTimer = undefined
      void this.settleQbitSendPlanRemovalsOfUnknownOutcome()
    }, qbitSendPlanRetrySpacing(this.qbitSendPlanRemovalSettleRefusals))
  }

  /** The write that settles the removals of unknown outcome landed, or none is left: no try is due. */
  private stopQbitSendPlanRemovalSettleRetry = (): void => {
    this.qbitSendPlanTimers.clearTimeout(this.qbitSendPlanRemovalSettleTimer)
    this.qbitSendPlanRemovalSettleTimer = undefined
    this.qbitSendPlanRemovalSettleRefusals = 0
  }

  /**
   * A removal of the wallet in slot `index` completed, its vault write
   * landed: an earlier removal of that wallet in this run whose outcome is
   * unknown (qbitSendPlanRemovalsUnknown) removed it or not, but storage
   * holds no wallet in that slot now, so it is settled with this one, its
   * wallet gone. Its accounts' plans end as that removal ends them
   * (QbitSendPlanEngine.endPlansOf with its record's id). Resolves to the
   * accounts of those settled: the user removed the wallet once, and the
   * removal tells every page once what is left of its accounts and theirs
   * together (announceQbitSendPlansNotEnded). Never rejects.
   */
  private settleQbitSendPlanRemovalsOfSlot = async (
    index: number
  ): Promise<{ chain: ChainType; address: string }[]> => {
    const settled: { chain: ChainType; address: string }[] = []
    for (const [id, removal] of [...this.qbitSendPlanRemovalsUnknown]) {
      if (removal.index !== index) continue
      this.qbitSendPlanRemovalsUnknown.delete(id)
      settled.push(...removal.accounts)
      let ending: QbitSendPlanEnding
      try {
        ending = await this.qbitSendPlans.endPlansOf(removal.accounts, id)
      } finally {
        // As for every settling: judged by no kick before its ending ran.
        this.qbitSendPlanRemovalsUnsettled.delete(id)
      }
      const { mayHaveBeenSent } = ending
      if (mayHaveBeenSent.length > 0) {
        log.warn(`[WalletController] ${qbitSendPlansMayHavePaidNote(mayHaveBeenSent.length)}`)
      }
    }
    return settled
  }

  getAccounts = async () => {
    const keyrings = await this.getKeyrings()
    const accounts: Account[] = keyrings.reduce<Account[]>(
      (pre, cur) => pre.concat(cur.accounts),
      []
    )
    return accounts
  }

  /**
   * Whether slot `index` holds a wallet right now, of `type` when given: not
   * the empty slot a removal leaves, and not a slot a lock or a failed
   * addition took away.
   */
  private isKeyringSlotInUse = (index: number, type?: string): boolean => {
    if (!Number.isSafeInteger(index) || index < 0) {
      return false
    }
    const keyring = keyringService.keyrings[index]
    if (!keyring || keyring.type === KeyringType.Empty) {
      return false
    }
    return type === undefined || keyring.type === type
  }

  /**
   * The slot of a keyring the keyring service has just added. That is the
   * last slot unless another wallet was added since, so look it up; the last
   * slot stands in only when a lock replaced the keyrings meanwhile.
   */
  private addedKeyringIndex = (keyring: Keyring): number => {
    const index = keyringService.keyrings.indexOf(keyring)
    return index === -1 ? keyringService.keyrings.length - 1 : index
  }

  /**
   * The default name of the wallet in slot `index`: "Wallet N", where N is
   * the wallet's place among the wallets in use (the empty slots removals
   * leave do not count), raised past numbers other wallets' stored names
   * use (see defaultWalletName). A new wallet is always the last one, so its
   * N is the number of wallets once it is added.
   */
  private defaultKeyringAlianName = (index: number, firstWalletName = 'Wallet 1'): string => {
    let position = 0
    const otherNames: string[] = []
    keyringService.keyrings.forEach((keyring, slot) => {
      if (!keyring || keyring.type === KeyringType.Empty) {
        return
      }
      if (slot <= index) {
        position += 1
      }
      if (slot !== index) {
        otherNames.push(preferenceService.getKeyringAlianName('keyring_' + slot))
      }
    })
    return defaultWalletName(position, otherNames, firstWalletName)
  }

  /**
   * A wallet's name, as stored: a stored name is never rewritten. A wallet
   * in use without one (an earlier build created it and its name was never
   * read, or never reached the disk) gets its default name here and keeps
   * it. With `initName` false, for a wallet that is not added yet, this only
   * reads.
   */
  private keyringAlianName = (index: number, type: string, initName: boolean): string => {
    const key = 'keyring_' + index
    const stored = preferenceService.getKeyringAlianName(key)
    if (stored || !initName) {
      return stored
    }
    // A keyring of a type this build does not ship keeps the "Unsupported
    // Wallet" label it is documented under; every other wallet is "Wallet N".
    const name = KEYRING_TYPES[type]
      ? this.defaultKeyringAlianName(index)
      : `Unsupported Wallet #${index + 1}`
    // Only a wallet still in its slot keeps the name. After a lock or a
    // removal that came in while the wallets were read there is nothing to
    // name, and the next read names the wallet again.
    if (this.isKeyringSlotInUse(index, type)) {
      preferenceService.setKeyringAlianName(key, name)
    }
    return name
  }

  /** A wallet's palette key: the stored one, else its slot's. Never writes. */
  private keyringColor = (key: string, index: number): WalletColorKey =>
    resolveWalletColor(preferenceService.getKeyringColor(key), index)

  /**
   * Store the name and color of a wallet just added to slot `index`: the
   * palette key of its slot, and `alianName` when the user typed one, else
   * its default name. Both replace anything stored under its key before,
   * which no earlier wallet can own: slots are never reused, so only an
   * addition that failed, or a reset that did not clear the preferences,
   * leaves anything there. Skipped when the slot no longer holds a wallet (a
   * lock replaced the keyrings meanwhile): reads show the slot color, and
   * the first read after the next unlock names the wallet.
   */
  private assignNewKeyringIdentity = (index: number, alianName?: string | null): void => {
    if (!this.isKeyringSlotInUse(index)) {
      return
    }
    const key = 'keyring_' + index
    const typedName = typeof alianName === 'string' ? alianName.trim() : ''
    preferenceService.setKeyringColor(key, walletColorForSlot(index))
    preferenceService.setKeyringAlianName(key, typedName || this.defaultKeyringAlianName(index, 'Main Wallet'))
  }

  displayedKeyringToWalletKeyring = (
    displayedKeyring: DisplayedKeyring,
    index: number,
    initName = true
  ) => {
    const networkType = this.getNetworkType()
    const addressType = displayedKeyring.addressType
    const key = 'keyring_' + index
    const type = displayedKeyring.type
    const accounts: Account[] = []

    for (let j = 0; j < displayedKeyring.accounts.length; j++) {
      let pubkey: string
      let address: string
      let p2mr: Account['p2mr'] | undefined

      if (type === KeyringType.ColdWalletKeyring) {
        // For cold wallets, we might not have pubkey, so we use the address directly
        // The account might be just an address string for cold wallets
        if (typeof displayedKeyring.accounts[j] === 'string') {
          address = displayedKeyring.accounts[j] as unknown as string
          pubkey = ''
        } else {
          const account = displayedKeyring.accounts[j] as any
          pubkey = account.pubkey || ''
          address = account.address || publicKeyToAddress(pubkey, addressType, networkType)
        }
      } else if (type === KeyringType.WatchAddressKeyring) {
        // getAccounts() returns addresses directly for WatchAddressKeyring
        const addressFromKeyring = displayedKeyring.accounts[j]!.pubkey
        pubkey = ''
        address = addressFromKeyring
      } else if (type === KeyringType.QbitHdKeyring || addressType === AddressType.P2MR) {
        const account = displayedKeyring.accounts[j]!
        const accountPubkey = account.pubkey
        const qbitNetwork = chainTypeToQbitNetworkName(this.getChainType())
        const p2mrAccount = account.keyring
        pubkey = accountPubkey
        address = p2mrAccount?.addresses?.[qbitNetwork]
        if (!address) {
          throw new Error('Missing P2MR account address metadata')
        }
        p2mr = {
          pubkey,
          path: p2mrAccount.path,
          scriptPubKey: p2mrAccount.scriptPubKey,
          leafScript: p2mrAccount.leafScript,
          addresses: p2mrAccount.addresses,
          hkdf: p2mrAccount.hkdf,
          signatureCounter: p2mrAccount.signatureCounter,
        }
      } else {
        const { pubkey: accountPubkey } = displayedKeyring.accounts[j]!
        pubkey = accountPubkey
        address = publicKeyToAddress(pubkey, addressType, networkType)
      }

      const accountKey = key + '#' + j
      const defaultName = this._generateAlianName(type, j + 1)
      const alianName = preferenceService.getAccountAlianName(accountKey, defaultName)!
      const flag = preferenceService.getAddressFlag(address)
      const account: Account = {
        type,
        pubkey,
        address,
        alianName,
        index: j,
        key: accountKey,
        flag,
      }
      if (p2mr) {
        account.p2mr = p2mr
      }
      accounts.push(account)
    }
    const hdPath =
      type === KeyringType.HdKeyring || type === KeyringType.QbitHdKeyring
        ? displayedKeyring.keyring.hdPath
        : ''
    const accountIndexDerivation: boolean =
      type === KeyringType.HdKeyring
        ? (displayedKeyring.keyring.accountIndexDerivation ?? false)
        : false
    const alianName = this.keyringAlianName(index, type, initName)
    const keyring: WalletKeyring = {
      index,
      key,
      type,
      addressType,
      accounts,
      alianName,
      color: this.keyringColor(key, index),
      hdPath,
      accountIndexDerivation,
      ...(type === KeyringType.QbitHdKeyring && displayedKeyring.keyring.qbitRecovery
        ? { qbitRecovery: displayedKeyring.keyring.qbitRecovery }
        : {}),
      ...(type === KeyringType.QbitHdKeyring && displayedKeyring.keyring.qbitFloorsPending === true
        ? { qbitFloorsPending: true as const }
        : {}),
    }
    return keyring
  }

  corruptedDisplayedKeyringToWalletKeyring = (
    displayedKeyring: DisplayedKeyring,
    index: number,
    corruptedReason: string,
    initName = true
  ): CorruptedWalletKeyring => {
    const key = 'keyring_' + index
    const type = displayedKeyring.type
    const alianName = this.keyringAlianName(index, type, initName)

    return {
      index,
      key,
      type,
      addressType: displayedKeyring.addressType,
      accounts: [],
      alianName,
      color: this.keyringColor(key, index),
      hdPath: '',
      accountIndexDerivation: false,
      isCorrupted: true,
      corruptedReason,
    }
  }

  safeDisplayedKeyringToWalletKeyring = (
    displayedKeyring: DisplayedKeyring | undefined,
    index: number,
    initName = true
  ): WalletKeyringWithStatus | null => {
    if (!displayedKeyring || displayedKeyring.type === KeyringType.Empty) {
      return null
    }

    try {
      const keyring = this.displayedKeyringToWalletKeyring(displayedKeyring, index, initName)
      if (keyring.accounts.length === 0) {
        return this.corruptedDisplayedKeyringToWalletKeyring(
          displayedKeyring,
          index,
          'No account',
          initName
        )
      }
      return keyring
    } catch (e) {
      log.warn('[WalletController] Marking invalid keyring as corrupted', {
        index,
        type: displayedKeyring.type,
        error: e,
      })
      return this.corruptedDisplayedKeyringToWalletKeyring(
        displayedKeyring,
        index,
        'Invalid Public Key',
        initName
      )
    }
  }

  isUsableKeyring = (keyring: WalletKeyringWithStatus | null): keyring is WalletKeyring => {
    return Boolean(keyring && !('isCorrupted' in keyring && keyring.isCorrupted))
  }

  getKeyrings = async (): Promise<WalletKeyringWithStatus[]> =>
    this.walletKeyringsOf(await keyringService.getAllDisplayedKeyrings())

  /**
   * The wallets as the keyring service holds them when this is called, read
   * slot by slot even while the service keeps a list of them: for decisions
   * an earlier list must not make. A kept list already shows every change the
   * service has finished; this also shows one still being saved, such as a
   * receive address being issued. Like any read of them, it keeps the list it
   * read only when no change lands while it reads.
   */
  private readKeyringsAfresh = async (): Promise<WalletKeyringWithStatus[]> =>
    this.walletKeyringsOf(await keyringService.getAllDisplayedKeyrings(true))

  private walletKeyringsOf = (displayedKeyrings: DisplayedKeyring[]): WalletKeyringWithStatus[] => {
    const keyrings: WalletKeyring[] = []
    for (let index = 0; index < displayedKeyrings.length; index++) {
      const displayedKeyring = displayedKeyrings[index]!
      if (displayedKeyring.type !== KeyringType.Empty) {
        const keyring = this.safeDisplayedKeyringToWalletKeyring(
          displayedKeyring,
          displayedKeyring.index
        )
        if (keyring) {
          keyrings.push(keyring)
        }
      }
    }

    return keyrings
  }

  getCurrentKeyring = async (): Promise<WalletKeyring | null> => {
    const storedIndex = preferenceService.getCurrentKeyringIndex()
    const removalAtStart = this.removalUnderWay
    const generation = this.walletResetGeneration
    let currentKeyringIndex = storedIndex
    const displayedKeyrings = await keyringService.getAllDisplayedKeyrings()
    // The wallets read may be out of date: another wallet was made current
    // while they were read, as a switch or a removal does, a removal under
    // way when this read began has settled since, perhaps putting back the
    // wallet whose slot they show empty, or a reset erased them all. Answer
    // for the wallet current now, never for one a later announcement
    // replaced or a reset erased, and never store over it.
    if (
      preferenceService.getCurrentKeyringIndex() !== storedIndex ||
      (removalAtStart !== undefined && removalAtStart !== this.removalUnderWay) ||
      this.walletResetSince(generation)
    ) {
      return this.getCurrentKeyring()
    }
    if (currentKeyringIndex === undefined) {
      const currentAccount = preferenceService.getCurrentAccount()
      for (let i = 0; i < displayedKeyrings.length; i++) {
        if (displayedKeyrings[i]!.type !== currentAccount?.type) {
          continue
        }
        const found = displayedKeyrings[i]!.accounts.find(v => v.pubkey === currentAccount?.pubkey)
        if (found) {
          currentKeyringIndex = i
          break
        }
      }
      if (currentKeyringIndex === undefined) {
        currentKeyringIndex = 0
      }
    }

    let currentKeyring = this.safeDisplayedKeyringToWalletKeyring(
      displayedKeyrings[currentKeyringIndex]!,
      currentKeyringIndex
    )

    if (!this.isUsableKeyring(currentKeyring)) {
      // A removal under way may have emptied this wallet's slot. It settles
      // which wallet is current after it and announces it, or puts the
      // wallet back when its save fails: wait for it, and answer for the
      // wallet current then (see removalUnderWay).
      const removal = this.removalUnderWay
      if (removal) {
        await removal
        return this.getCurrentKeyring()
      }
      for (let i = 0; i < displayedKeyrings.length; i++) {
        if (displayedKeyrings[i]!.type === KeyringType.Empty) {
          continue
        }

        const fallbackKeyring = this.safeDisplayedKeyringToWalletKeyring(displayedKeyrings[i]!, i)
        if (this.isUsableKeyring(fallbackKeyring)) {
          currentKeyringIndex = i
          preferenceService.setCurrentKeyringIndex(currentKeyringIndex)
          preferenceService.setCurrentAccount(fallbackKeyring.accounts[0])
          currentKeyring = fallbackKeyring
          break
        }
      }
    }

    return this.isUsableKeyring(currentKeyring) ? currentKeyring : null
  }

  /**
   * The account stored as current, as the wallet current (getCurrentKeyring)
   * lists it. The wallets read may be out of date: an account derived while
   * they were read, then selected and announced to connected sites, is not
   * among them. So when the wallet as read does not hold the account stored
   * as current, the wallets are read again, three reads at most, before the
   * wallet's first account stands in for it, as it does when no account is
   * stored. The stand-in is never stored. Three reads in a row miss the
   * stored account only when the wallet no longer holds it, as when its
   * accounts were derived again for another address type or network and
   * none of them is selected yet, or when changes keep overtaking the reads.
   */
  getCurrentAccount = async () => {
    for (let read = 1; ; read++) {
      const currentKeyring = await this.getCurrentKeyring()
      if (!currentKeyring) return null
      const account = preferenceService.getCurrentAccount()
      let currentAccount: Account | undefined = undefined
      currentKeyring.accounts.forEach(v => {
        if (v.pubkey === account?.pubkey) {
          currentAccount = v
        }
      })
      if (!currentAccount && account && read < 3) {
        continue
      }
      if (!currentAccount) {
        currentAccount = currentKeyring.accounts[0]
      }
      if (currentAccount) {
        currentAccount.flag = preferenceService.getAddressFlag(currentAccount.address)
      }

      return currentAccount
    }
  }

  getConnectedSites = (): ConnectedSite[] => {
    const data = permissionService.getConnectedSites()
    return data
  }
  setRecentConnectedSites = (sites: ConnectedSite[]) => {
    permissionService.setRecentConnectedSites(sites)
  }
  getRecentConnectedSites = (): ConnectedSite[] => {
    return permissionService.getRecentConnectedSites()
  }
  getCurrentSite = (tabId: number): ConnectedSite | null => {
    const { origin, name, icon } = sessionService.getSession(tabId) || {}
    if (!origin) {
      return null
    }
    const site = permissionService.getSite(origin)
    if (site) {
      return site
    }
    return {
      origin,
      name: name!,
      icon: icon!,
      chain: this.getChainType(),
      isConnected: false,
      isSigned: false,
      isTop: false,
    }
  }
  getCurrentConnectedSite = (tabId: number): ConnectedSite | undefined => {
    const { origin } = sessionService.getSession(tabId) || {}
    return permissionService.getWithoutUpdate(origin!)
  }
  setSite = async (data: ConnectedSite): Promise<void> => {
    await permissionService.setSite(data)
    if (data.isConnected) {
      sessionService.broadcastEvent(
        SESSION_EVENTS.networkChanged,
        this.getQbitNetworkName(),
        data.origin
      )
    }
  }
  updateConnectSite = async (origin: string, data: Partial<ConnectedSite>): Promise<void> => {
    // Site settings such as quick multi-sign change neither the network nor
    // what the origin can read, so they apply at once and announce nothing.
    if (!('chain' in data) && !('isConnected' in data)) {
      await permissionService.updateConnectSite(origin, data, true)
      return
    }
    // A grant change queues behind chain switches, so the origin is told what
    // it can read on a chain it has already been told about.
    return this.enqueueChainStateChange(async () => {
      const chain = this.getChainType()
      const before = this.grantSnapshot(origin, chain)
      await permissionService.updateConnectSite(origin, data, true)
      await this.announceGrantChange(origin, chain, before)
    })
  }

  removeConnectedSite = async (origin: string): Promise<void> => {
    await permissionService.removeConnectedSite(origin)
    this.announceRevocation(origin)
  }

  /**
   * Throws unless `keyring`, as a page passed it in, is well formed and its
   * slot holds a wallet of its type: "Unknown wallet" for a malformed one,
   * its list of accounts included, and "The selected wallet is no longer
   * available" for one never added or removed. A corrupted wallet still holds
   * its slot, so it passes. Whether the slot holds the wallet the page listed
   * there is walletInUse's to check.
   */
  private assertWalletInUse = (keyring: WalletKeyring): void => {
    const index: unknown =
      keyring !== null && typeof keyring === 'object' ? keyring.index : undefined
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) {
      throw new Error('Unknown wallet')
    }
    if (keyring.key !== 'keyring_' + index || typeof keyring.type !== 'string') {
      throw new Error('Unknown wallet')
    }
    // The first account names the wallet (walletInUse).
    const accounts: unknown = keyring.accounts
    if (
      !Array.isArray(accounts) ||
      (accounts.length > 0 && (accounts[0] === null || typeof accounts[0] !== 'object'))
    ) {
      throw new Error('Unknown wallet')
    }
    if (!this.isKeyringSlotInUse(index, keyring.type)) {
      throw new Error('The selected wallet is no longer available')
    }
  }

  /**
   * The keyring of `keyring`, as a page passed it in, once it is in use
   * (assertWalletInUse) and is the wallet the page listed in its slot. A slot
   * can come to hold another wallet of the same type: an addition whose save
   * fails gives its slot back, as does the fresh wallet of a recovery
   * migration whose save fails, and the next wallet added takes it; a reset
   * empties every slot. So the wallet listed in the slot now must hold the
   * page's first account, matched as resolveQueuedWalletKeyring matches it:
   * by public key, or by address for an account without one. A corrupted
   * wallet lists no account, so its copy is taken only for a wallet listed in
   * its slot under the same key and type that lists no account either, as a
   * removal takes it. A copy read before the wallet's accounts were derived
   * again, by a change of its address type or a switch between mainnet and a
   * test network, no longer matches either, and is refused until the page
   * reads the wallets again. Act on the keyring returned only while its slot
   * still holds it (assertSlotHolds).
   */
  private walletInUse = async (keyring: WalletKeyring): Promise<Keyring> => {
    this.assertWalletInUse(keyring)
    // The wallets are listed from the keyrings as they are now, `live`
    // included: the keyring service keeps no list from before a change.
    const live = keyringService.keyrings[keyring.index]!
    const currentKeyrings = await this.getKeyrings()
    const current = keyring.accounts[0]
      ? this.resolveQueuedWalletKeyring(currentKeyrings, keyring)
      : currentKeyrings.find(
          candidate =>
            candidate.index === keyring.index &&
            candidate.key === keyring.key &&
            candidate.type === keyring.type &&
            !candidate.accounts[0]
        )
    if (!current || current.index !== keyring.index) {
      throw new Error('The selected wallet is no longer available')
    }
    return live
  }

  /**
   * Throws unless slot `index` still holds `live`, the keyring walletInUse
   * returned for it. A removal puts an empty keyring in the slot before
   * anything else, a lock or a reset empties every slot, and a slot given
   * back holds another keyring once the next wallet is added. So a caller
   * that reads or writes right after this check, with nothing awaited in
   * between, never does so for a wallet that is gone.
   */
  private assertSlotHolds = (index: number, live: Keyring): void => {
    if (keyringService.keyrings[index] !== live) {
      throw new Error('The selected wallet is no longer available')
    }
  }

  // Renames of wallets and accounts and color changes run one at a time, in
  // the order they came in: each reads the wallets before it writes, and that
  // read can take longer for one change than for the next, which would then
  // be overwritten by the change that came before it.
  private walletLabelChangeTail: Promise<void> = Promise.resolve()

  private enqueueWalletLabelChange = <T>(change: () => Promise<T>): Promise<T> => {
    const queuedChange = this.walletLabelChangeTail.then(this.judgedWhenItStarts(change))
    this.walletLabelChangeTail = queuedChange.then(
      () => undefined,
      () => undefined
    )
    return queuedChange
  }

  /**
   * Rename a wallet. Refuses, and writes nothing for, a name that is not a
   * string or is blank, and a wallet that is not in use or not the wallet
   * the page listed in its slot (walletInUse): a rename that reaches the
   * background after another window removed the wallet would otherwise store
   * the name again for the empty slot, and one for a wallet whose slot
   * another wallet took would rename that wallet. Resolves with the wallet as
   * given, with the new name and its color.
   */
  setKeyringAlianName = async (keyring: WalletKeyring, name: string): Promise<WalletKeyring> => {
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('Invalid wallet name')
    }
    return this.enqueueWalletLabelChange(async () => {
      const live = await this.walletInUse(keyring)
      this.assertSlotHolds(keyring.index, live)
      preferenceService.setKeyringAlianName(keyring.key, name)
      return Object.assign({}, keyring, {
        alianName: name,
        color: this.keyringColor(keyring.key, keyring.index),
      })
    })
  }

  /**
   * Set a wallet's color to a palette key (WALLET_COLOR_KEYS). Refuses, and
   * writes nothing for, a color that is not a palette key (null and other
   * non-strings included) and a wallet that is not in use or not the wallet
   * the page listed in its slot (walletInUse). Resolves with the wallet as
   * given, with the new color, as setKeyringAlianName does.
   */
  setKeyringColor = async (
    keyring: WalletKeyring,
    color: WalletColorKey
  ): Promise<WalletKeyring> => {
    if (!isWalletColorKey(color)) {
      throw new Error('Unknown wallet color')
    }
    return this.enqueueWalletLabelChange(async () => {
      const live = await this.walletInUse(keyring)
      this.assertSlotHolds(keyring.index, live)
      preferenceService.setKeyringColor(keyring.key, color)
      return Object.assign({}, keyring, { color })
    })
  }

  /**
   * Rename an account, as a page passed it in, only while the wallet in its
   * slot still lists it (accountInUse): a page that missed a reset would
   * otherwise name the next wallet's account under the same key. In order
   * with the wallets' renames and color changes (enqueueWalletLabelChange),
   * as it reads the wallets before it writes too.
   */
  setAccountAlianName = (account: Account, name: string): Promise<Account> =>
    this.enqueueWalletLabelChange(async () => {
      const { slot, live } = await this.accountInUse(account)
      this.assertSlotHolds(slot, live)
      preferenceService.setAccountAlianName(account.key, name)
      account.alianName = name
      return account
    })

  /**
   * The slot of `account`, as a page passed it in, and the keyring in it,
   * while the wallet listed in that slot still holds an account under the
   * same key with the same public key, or the same address for an account
   * without one, as changeKeyring matches the account it selects. The
   * keyring is the one in the slot before the wallets were read: act on it
   * only while the slot still holds it (assertSlotHolds).
   */
  private accountInUse = async (account: Account): Promise<{ slot: number; live: Keyring }> => {
    if (account === null || typeof account !== 'object' || typeof account.key !== 'string') {
      throw new Error('Unknown account')
    }
    const before = [...keyringService.keyrings]
    const owner = (await this.getKeyrings()).find(candidate =>
      candidate.accounts.some(
        listed =>
          listed.key === account.key &&
          (account.pubkey ? listed.pubkey === account.pubkey : listed.address === account.address)
      )
    )
    const live = owner ? before[owner.index] : undefined
    if (!owner || !live || !this.isKeyringSlotInUse(owner.index, owner.type)) {
      throw new Error('The selected account is no longer available')
    }
    return { slot: owner.index, live }
  }

  addAddressFlag = (account: Account, flag: AddressFlagType) => {
    account.flag = preferenceService.addAddressFlag(account.address, flag)
    return account
  }
  removeAddressFlag = (account: Account, flag: AddressFlagType) => {
    account.flag = preferenceService.removeAddressFlag(account.address, flag)
    return account
  }

  getFeeSummary = async (chainType: ChainType = this.getChainType()): Promise<FeeSummary> => {
    const { endpoint, apiSurface } = this.getQbitApiEndpoint(chainType)
    const cacheKey = this.getQbitFeeQuoteCacheKey(chainType, apiSurface, endpoint)
    const now = this.now()
    const cached = this.qbitFeeQuoteCache.get(cacheKey)
    const cacheAge = cached ? now - cached.fetchedAt : Number.POSITIVE_INFINITY

    if (cached && cacheAge >= 0 && cacheAge < QBIT_FEE_QUOTE_TTL_MS) {
      const summary = cloneFeeSummary(cached.summary)
      summary.quote = {
        ...summary.quote!,
        freshness: 'cached',
      }
      return summary
    }

    let refresh = this.qbitFeeQuoteRefreshes.get(cacheKey)
    if (!refresh) {
      refresh = (async () => {
        try {
          const feeTiers = await this.getQbitApiClient(chainType).getFeeTiers()
          const fetchedAt = this.now()
          const summary = qbitFeeSummaryFromTiers(feeTiers, apiSurface, {
            freshness: 'live',
            fetchedAt,
          })
          if (summary.quote?.availability === 'available') {
            this.qbitFeeQuoteCache.set(cacheKey, {
              fetchedAt,
              summary: cloneFeeSummary(summary),
            })
          } else {
            this.qbitFeeQuoteCache.delete(cacheKey)
          }
          return summary
        } catch (error) {
          this.qbitFeeQuoteCache.delete(cacheKey)
          log.warn('Failed to refresh qbit fee estimates; using the fallback rate:', error)
          return qbitUnavailableFeeSummary(apiSurface, cached ? 'stale' : 'unavailable')
        }
      })()
      this.qbitFeeQuoteRefreshes.set(cacheKey, refresh)
      const clearRefresh = () => {
        if (this.qbitFeeQuoteRefreshes.get(cacheKey) === refresh) {
          this.qbitFeeQuoteRefreshes.delete(cacheKey)
        }
      }
      void refresh.then(clearRefresh, clearRefresh)
    }
    return cloneFeeSummary(await refresh)
  }

  getLowFeeSummary = async () => {
    return this.getFeeSummary()
  }

  /**
   * The current account, the wallet's accounts and the fee quote a PSBT
   * review is relative to, on the network current when the read started.
   */
  private readQbitPsbtReviewContext = async (): Promise<QbitPsbtReviewContext> => {
    const chain = this.getChainType()
    const networkType = this.getNetworkType()
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')
    const [walletAccounts, feeSummary] = await Promise.all([
      this.getAccounts(),
      this.getFeeSummary().catch((e): FeeSummary | undefined => {
        log.warn('Failed to fetch qbit fee summary for PSBT decode:', e)
        return undefined
      }),
    ])
    // The spend summary is relative to the current account and the wallet's
    // accounts read above; an account switch while they were read would
    // describe the PSBT for an account that will not sign it.
    if (preferenceService.getCurrentAccount()?.address !== account.address) {
      throw new Error('The current account changed while the PSBT was decoded')
    }
    return {
      chain,
      networkType,
      account,
      wallet: qbitWalletOwnership([account, ...walletAccounts]),
      feeSummary,
    }
  }

  /**
   * Decode a P2MR PSBT and summarize what its exact bytes do to the wallet.
   * A PSBT a website supplied also has its fee judged without the size
   * estimate; omitted, `suppliedByWebsite` judges it as one the wallet built.
   */
  private reviewQbitP2mrPsbt = (
    psbtHex: string,
    { networkType, account, wallet, feeSummary }: QbitPsbtReviewContext,
    { statedRecipients, suppliedByWebsite = false }: DecodePsbtOptions = {}
  ): DecodedPsbt => {
    const psbt = qbitPsbtFromHex(psbtHex)
    // A draft whose outputs exceed its inputs is reviewed too, with its
    // shortfall: it has no fee yet, and is not completed. Whether it may be
    // signed is decided elsewhere (`assertQbitProviderShortfallSigning`).
    const summary = decodeQbitPsbt(psbt, { allowOutputsAboveInputs: true })
    const fee = Number(summary.fee ?? 0n)
    const fundingShortfall = summary.shortfall === undefined ? undefined : Number(summary.shortfall)
    const finalTxVBytes = qbitPsbtReviewVsize(psbt, summary)

    const inputInfos = summary.inputs.map(input => {
      const witnessUtxo = input.witnessUtxo
      return {
        txid: qbitInternalBytesToTxid(input.prevout.txid),
        vout: input.prevout.vout,
        sequence: input.sequence,
        address: witnessUtxo
          ? scriptPkToAddress(qbitBytesToHex(witnessUtxo.scriptPubKey), networkType)
          : '',
        value: Number(witnessUtxo?.value ?? 0n),
        ...(witnessUtxo ? { witnessUtxoScriptHex: qbitBytesToHex(witnessUtxo.scriptPubKey) } : {}),
        sighashType: input.scriptSigs[0]?.signature.hashType ?? 0,
      }
    })
    const outputInfos = summary.outputs.map((output): DecodedPsbt['outputInfos'][number] => {
      const opReturn = decodeOpReturnScript(output.scriptPubKey)
      if (opReturn) {
        return {
          type: 'op_return',
          address: '',
          value: Number(output.value),
          scriptPubKeyHex: qbitBytesToHex(output.scriptPubKey),
          opReturn,
        }
      }

      const scriptPubKeyHex = qbitBytesToHex(output.scriptPubKey)
      const address = scriptPkToAddress(scriptPubKeyHex, networkType)
      if (address === '') {
        // Named by its script, so the approval never shows an empty recipient.
        return {
          type: isPayToAnchorScript(scriptPubKeyHex) ? 'p2a' : 'unknown_script',
          address: '',
          value: Number(output.value),
          scriptPubKeyHex,
        }
      }
      return { address, value: Number(output.value), scriptPubKeyHex }
    })
    const feeRate = finalTxVBytes > 0 ? fee / finalTxVBytes : 0
    const isCompleted = summary.fee !== undefined
    // The inputs the account signs are those that carry its leaf, as
    // `prepareQbitProviderPsbt` plans them. A `SIGHASH_SINGLE` signature locks
    // in one output; the rest, and any excess over its input, cannot count as
    // the wallet's.
    const accountLeafScript = account.p2mr?.leafScript.toLowerCase()
    const namedInputs = summary.inputs.flatMap((input, inputIndex) =>
      input.sighashType !== undefined &&
      accountLeafScript !== undefined &&
      input.leafScripts.some(leaf => qbitBytesToHex(leaf.script) === accountLeafScript)
        ? [
            {
              inputIndex,
              hashType: input.sighashType,
              value: Number(input.witnessUtxo?.value ?? 0n),
            },
          ]
        : []
    )
    const lockedOutputs = qbitLockedOutputs(namedInputs)
    // A signature under 0x81 fixes every output but not the other inputs, so
    // another approval of the same outputs can fund them with a second input
    // of the wallet's: an output counts as coming back only if a
    // `SIGHASH_SINGLE` signature of this request locks it in. The same holds
    // for a `SIGHASH_NONE` type, which fixes no output, though this wallet
    // signs none. The default type and `SIGHASH_ALL` cover the whole
    // transaction.
    const anyoneCanPayAll = namedInputs.some(
      input =>
        input.hashType !== SIGHASH_DEFAULT &&
        input.hashType !== SIGHASH_ALL &&
        (input.hashType & SIGHASH_OUTPUT_MASK) !== SIGHASH_SINGLE
    )
    const { spendSummary, risks, recommendedFeeRate } = summarizeQbitPsbtSpend({
      inputs: inputInfos,
      outputs: outputInfos,
      fee,
      feeRate,
      isCompleted,
      account: account.address,
      wallet,
      statedRecipients,
      feeSummary,
      checkFeeShareWithoutSize: suppliedByWebsite,
      lockedOutputs,
      anyoneCanPayAll,
      ...(fundingShortfall !== undefined ? { fundingShortfall } : {}),
    })
    // The wallet's outputs are known only from the scripts and addresses it
    // derives for its accounts, as their 'wallet' role is: the PSBT's own
    // records about an output, such as derivation paths, are its author's.
    // One paying the signing account is change only when the wallet funds
    // every input and the request does not name it as its recipient; it may
    // otherwise be the payment itself.
    const signingAccount = qbitWalletOwnership([account])
    const walletFundsEveryInput = inputInfos.every(
      input =>
        input.witnessUtxoScriptHex !== undefined &&
        qbitWalletOwns(wallet, {
          scriptPubKeyHex: input.witnessUtxoScriptHex,
          address: input.address,
        })
    )
    const namedRecipients = new Set(
      (statedRecipients ?? []).filter(address => address !== '').map(address => address.toLowerCase())
    )
    const ownedLocks = walletOwnedLocks(inputInfos, wallet, lockedOutputs)
    const outputOwners = outputInfos.map((output, index): PsbtOutputOwner => {
      if (spendSummary.outputRoles[index] !== 'wallet') return 'none'
      if (!qbitWalletOwns(signingAccount, output)) return 'other_account'
      // Change only if the wallet is sure to get it back: not when a
      // signature that locks in other outputs leaves this one open, nor when
      // one under 0x81 lets another approval's input pay for it.
      const guaranteed =
        (ownedLocks.size === 0 && !anyoneCanPayAll) ||
        (ownedLocks.get(index) ?? 0) >= output.value
      return walletFundsEveryInput &&
        guaranteed &&
        !namedRecipients.has(output.address.toLowerCase())
        ? 'change'
        : 'this_account'
    })

    return {
      inputInfos,
      outputInfos,
      feeRate,
      fee,
      features: {
        rbf: summary.inputs.some(input => input.sequence < 0xfffffffe),
      },
      risks,
      isScammer: false,
      recommendedFeeRate: recommendedFeeRate ?? QBIT_FALLBACK_FEE_RATE,
      shouldWarnFeeRate: (spendSummary.feeAssessment?.reasons.length ?? 0) > 0,
      isCompleted,
      ...(fundingShortfall !== undefined ? { fundingShortfall } : {}),
      spendSummary,
      outputOwners,
      version: summary.version,
      locktime: summary.locktime,
    }
  }

  private decodeQbitP2mrPsbt = async (
    psbtHex: string,
    options: DecodePsbtOptions = {}
  ): Promise<DecodedPsbt> => {
    return this.reviewQbitP2mrPsbt(psbtHex, await this.readQbitPsbtReviewContext(), options)
  }

  decodePsbt = async (psbtHex: string, website: string, options?: DecodePsbtOptions) => {
    void website
    try {
      return await this.decodeQbitP2mrPsbt(psbtHex, options)
    } catch (e) {
      log.warn('Failed to decode qbit P2MR PSBT locally:', e)
      throw new Error('Invalid qbit P2MR PSBT')
    }
  }

  /**
   * Each PSBT of a local batch, reviewed as it would be on its own: the same
   * spend summary and risks from its exact bytes, with the recipients its own
   * request names, for one account and quote.
   */
  private analyzeLocalQbitPsbts = (
    toSignDatas: ToSignData[],
    context: QbitPsbtReviewContext
  ): LocalPsbtSummary => {
    let totalFee = 0
    let totalInput = 0
    let completedCount = 0
    let parseErrorCount = 0
    const items: LocalPsbtSummary['items'] = []

    for (const toSignData of toSignDatas) {
      try {
        const decoded = this.reviewQbitP2mrPsbt(
          toSignData.psbtHex,
          context,
          psbtReviewOptions(toSignData)
        )
        const itemTotalInput = decoded.inputInfos.reduce((sum, input) => sum + input.value, 0)
        const { fee, isCompleted } = decoded
        if (isCompleted) {
          totalFee += fee
          totalInput += itemTotalInput
          completedCount++
        }

        items.push({
          inputCount: decoded.inputInfos.length,
          outputCount: decoded.outputInfos.length,
          // Rounded down, never shown above the rate paid.
          feeRate: isCompleted ? formatQbitFeeRateRoundedDown(decoded.feeRate) : '-',
          fee,
          totalInput: itemTotalInput,
          isCompleted,
          ...(decoded.fundingShortfall !== undefined
            ? { fundingShortfall: decoded.fundingShortfall }
            : {}),
          hasSighashNone: false,
          parseError: false,
          risks: decoded.risks,
          spendSummary: decoded.spendSummary,
        })
      } catch (e) {
        log.error('Local qbit PSBT analysis failed:', e)
        parseErrorCount++
        items.push({
          inputCount: 0,
          outputCount: 0,
          feeRate: '-',
          fee: 0,
          totalInput: 0,
          isCompleted: false,
          hasSighashNone: false,
          parseError: true,
          risks: [],
        })
      }
    }

    return {
      totalFee,
      totalInput,
      completedCount,
      hasSighashNone: false,
      parseErrorCount,
      items,
      account: context.account.address,
      chain: context.chain,
    }
  }

  analyzeLocalPsbts = async (toSignDatas: ToSignData[]): Promise<LocalPsbtSummary> => {
    const context = await this.readQbitPsbtReviewContext()
    // The quote and the addresses belong to the network current when the
    // read started; a network switch since would describe the batch for
    // neither network.
    if (this.getChainType() !== context.chain) {
      throw new Error('The network changed while the PSBTs were analyzed')
    }
    const summary = this.analyzeLocalQbitPsbts(toSignDatas, context)
    // A local batch is the one its signer reviews here, so each review of
    // the same approval (the same bytes with the same budgets, as before a
    // quick-sign) reopens the same batch and keeps what its signed entries
    // spent. Budgets prepared again after an entry spent open a batch of
    // their own. A provider request's batch was opened at its approval.
    if (
      summary.parseErrorCount === 0 &&
      !toSignDatas.some(
        toSignData =>
          toSignData.providerContext ||
          toSignData.qbitRecoveryMigration ||
          toSignData.qbitSignatureBatch
      )
    ) {
      const batch = await this.openQbitSignatureBatch(context.account, toSignDatas, {
        reuseScope: 'qbit-local-batch',
      })
      if (batch) summary.signatureBatch = batch
    }
    return summary
  }

  /**
   * Sign one PSBT of a local (non-provider) batch the user quick-signs, which
   * skips the review each PSBT gets on its own. Its exact bytes are reviewed
   * again here, for the account and network now current. Signing is refused
   * when those are not the ones the batch was analyzed for, when the PSBT
   * does not decode, when it carries a risk the user did not explicitly
   * confirm (an abnormal fee or an unrecognised output), or a critical risk,
   * which no confirmation allows. A provider request is reviewed one PSBT at
   * a time, and a recovery migration signs for its source account in its own
   * flow; neither comes through here.
   */
  signLocalBatchPsbt = async (
    toSignData: ToSignData,
    review: LocalPsbtBatchReview,
    options?: QbitSigningOptions
  ): Promise<SignedData> => {
    // Before the first await: the port the signed bytes are handed back to.
    const uiPort = this.callingUiPort
    // A batch whose wallet locked between two entries signs none of the
    // rest, and says why, so its screen stops at the first.
    if (this.readsLocked()) throw new WalletError(ErrorCodes.WALLET_LOCKED_DURING_SIGNING)
    // Held, and stopped with its page, from the entry's own review read on;
    // a lock there reads as a lock too, so the batch stops at it.
    const signing = this.beginLocalSigning(uiPort)
    let signed = false
    try {
      if (signing.stop.signal.aborted) throw new QbitSigningAbortedError()
      const result = await this.signLocalBatchEntry(toSignData, review, options, uiPort)
      signed = true
      return result
    } catch (error) {
      throw this.signingErrorAfterLocks(error, signing.locksBefore)
    } finally {
      this.endLocalSigning(signing, signed)
    }
  }

  private signLocalBatchEntry = async (
    toSignData: ToSignData,
    review: LocalPsbtBatchReview,
    options: QbitSigningOptions | undefined,
    uiPort: QbitSendClaimOwner | undefined
  ): Promise<SignedData> => {
    if (toSignData?.providerContext) {
      throw new Error('A provider request is signed one transaction at a time')
    }
    if (toSignData?.qbitRecoveryMigration) {
      throw new Error('A recovery migration is signed from its own review')
    }
    if (
      typeof review?.account !== 'string' ||
      typeof review.chain !== 'string' ||
      !Array.isArray(review.confirmedRisks)
    ) {
      throw new TypeError('invalid batch review')
    }
    const context = await this.readQbitPsbtReviewContext()
    const [item] = this.analyzeLocalQbitPsbts([toSignData], context).items
    // Read after the last await, so signPsbtV2 signs for the account and on
    // the network checked here.
    if (
      context.account.address !== review.account ||
      context.chain !== review.chain ||
      preferenceService.getCurrentAccount()?.address !== review.account ||
      this.getChainType() !== review.chain
    ) {
      throw new Error('The current account or network changed after the batch was reviewed')
    }
    if (!item || item.parseError) throw new Error('Invalid qbit P2MR PSBT')
    if (item.risks.some(risk => risk.level === 'critical')) {
      throw new Error('The transaction has a risk that cannot be confirmed')
    }
    if (item.risks.some(risk => !review.confirmedRisks.includes(risk.type))) {
      throw new Error('The transaction has a risk that was not confirmed')
    }
    return uiPort === undefined
      ? this.signPsbtV2(toSignData, options)
      : this.signBatchEntryForUiPort(uiPort, toSignData, options)
  }

  /**
   * Sign a batch entry for the page behind `uiPort`, with that page as the
   * calling port again, which signPsbtV2 reads: the entry's review awaited a
   * read, and the port signLocalBatchPsbt's call set is gone by then. It is
   * the rest of a page's call already let through, not a page's call, so a
   * reset does not hold it; the reset's lock stops the signing instead. A
   * page's own calls go through runForUiPort.
   */
  private signBatchEntryForUiPort = (
    uiPort: QbitSendClaimOwner,
    toSignData: ToSignData,
    options: QbitSigningOptions | undefined
  ): Promise<SignedData> =>
    this.withCallingUiPort(uiPort, () => this.signPsbtV2(toSignData, options))

  getWalletConfig = async () => {
    return getLocalWalletConfig()
  }

  getSkippedVersion = async () => {
    return preferenceService.getSkippedVersion()
  }

  setSkippedVersion = async (version: string) => {
    return preferenceService.setSkippedVersion(version)
  }

  /**
   * Check if a website is a known phishing site
   * @param website Website URL or origin to check
   * @returns Object containing check results with isScammer flag and optional warning message
   */
  checkWebsite = async (
    website: string
  ): Promise<WebsiteSafetyResult> => {
    let result: WebsiteSafetyResult
    try {
      result = phishingDetectService.checkWebsite(website)
    } catch (error) {
      log.error('[Phishing] Local website safety check failed:', error)
      result = createUnverifiedWebsiteResult(
        'detector-failure',
        getWebsiteSafetyWarning('detector-failure')
      )
    }

    return result
  }

  getAddressSummary = async (address: string) => {
    return qbitStatsToAddressSummary(await this.getQbitApiClient().getAddressStats(address))
  }

  setPsbtSignNonSegwitEnable(psbt: transactionCore.Psbt, enabled: boolean) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    //@ts-ignore
    psbt.__CACHE.__UNSAFE_SIGN_NONSEGWIT = enabled
  }

  getVersionDetail = async (version: string) => {
    return getLocalVersionNotice(version)
  }

  /* Biometric (WebAuthn PRF) unlock. The ceremony and key derivation run in
   * the UI page; the background only stores and invalidates the wrapped
   * record. */
  getBiometricUnlockStatus = async (): Promise<BiometricUnlockStatus> => {
    return biometricUnlockService.getStatus()
  }

  saveBiometricUnlockRecord = (record: BiometricUnlockRecord, password: string): Promise<void> =>
    biometricUnlockService.saveRecord(record, password)

  getBiometricUnlockRecord = async (): Promise<BiometricUnlockRecord | null> => {
    return biometricUnlockService.getRecord()
  }

  clearBiometricUnlock = async (): Promise<void> => {
    return biometricUnlockService.clearRecord()
  }

  getAutoLockTimeId = async () => {
    return preferenceService.getAutoLockTimeId()
  }

  setAutoLockTimeId = async (timeId: number) => {
    // Only a time offered now: a retired id, or anything else, changes
    // neither the setting nor the running time.
    if (!isAutoLockTimeId(timeId)) {
      throw new Error('Unknown auto-lock time')
    }
    await preferenceService.setAutoLockTimeId(timeId)
    // An overdue auto-lock held for a signing stays held, as on a screen
    // action: the new time applies from the next start of the time.
    if (this.overdueAutoLockHeld()) return
    this._resetTimeout()
  }

  getLockOnComputerLock = async () => {
    return preferenceService.getLockOnComputerLock()
  }

  setLockOnComputerLock = async (enabled: boolean) => {
    return preferenceService.setLockOnComputerLock(enabled)
  }

  getLockOnWindowsClosed = async () => {
    return preferenceService.getLockOnWindowsClosed()
  }

  setLockOnWindowsClosed = async (enabled: boolean) => {
    return preferenceService.setLockOnWindowsClosed(enabled)
  }

  getDeveloperMode = async () => {
    return preferenceService.getDeveloperMode()
  }

  setDeveloperMode = async (developerMode: boolean) => {
    preferenceService.setDeveloperMode(developerMode)
  }

  getThemeMode = async () => {
    return preferenceService.getThemeMode()
  }

  setThemeMode = async (themeMode: ThemeMode) => {
    preferenceService.setThemeMode(themeMode)
  }

  setOpenInSidePanel = async (openInSidePanel: boolean) => {
    preferenceService.setOpenInSidePanel(openInSidePanel)
    this.applySidePanelPreference(openInSidePanel)
  }

  /**
   * Make the toolbar button open the side panel, or the popup, as
   * `openInSidePanel` says. Where the browser has no side panel this does
   * nothing; a failure is logged.
   */
  private applySidePanelPreference = (openInSidePanel: boolean): void => {
    if (typeof chrome === 'undefined') return
    try {
      const chromeWithSidePanel = chrome as any
      if (chromeWithSidePanel.sidePanel) {
        Promise.resolve(
          chromeWithSidePanel.sidePanel.setPanelBehavior({
            openPanelOnActionClick: openInSidePanel,
          })
        ).catch((error: unknown) => {
          console.error('Failed to update side panel behavior:', error)
        })
      }
    } catch (error) {
      console.error('Failed to update side panel behavior:', error)
    }
  }

  /**
   * When the armed auto-lock timer is due, by the wall clock. A timer does
   * not count the time the computer sleeps, so on its own it would let the
   * first screen action after waking extend a session whose time had passed.
   * A forward jump of the wall clock can bring the lock early; never later.
   */
  private autoLockDueAt: number | undefined

  /** Local signing calls under way; see `beginLocalSigning`. */
  private localSignings = new Set<LocalSigning>()

  /** The UI ports that closed most recently, oldest first; see `stopLocalSigningsOf`. */
  private closedUiPorts = new Set<QbitSendClaimOwner>()

  /**
   * Set while an auto-lock that fell due is held: the wall-clock time when it
   * locks after all. See `holdAutoLockForSigning` and `settleAutoLockAfterSignings`.
   */
  private autoLockHoldEndsAt: number | undefined

  /**
   * Set once a timer saw the deadline pass: its marker ran out
   * (`autoLockDeadlineTimer`), or a hold began because the deadline's timer
   * ran out (or the deadline was found overdue). The deadline has passed
   * even if the wall clock moved back since, until a new deadline starts
   * (`clearAutoLockHold`). See `settleAutoLockAfterSignings`.
   */
  private autoLockHeldPastDeadline = false

  /**
   * The timer that ends a hold for good, armed when the hold first starts (or
   * a page is first owed its minute) and re-armed by nothing until the hold
   * ends, and whether it ran out. A hold that starts over (after the minute
   * after a signing, for the next signing) lasts no longer, whatever the wall
   * clock says. See `armAutoLockHoldExpiry`.
   */
  private autoLockHoldTimer: ReturnType<typeof setTimeout> | undefined
  private autoLockHoldExpired = false
  /** When `autoLockHoldTimer` runs out, by the wall clock when it was armed. */
  private autoLockHoldExpiresAt: number | undefined

  /**
   * The timer of the ordinary signing's limit, AUTO_LOCK_SIGNING_GRACE_MS
   * past the deadline, armed with the hold and never moved by a send plan's
   * ceiling, and whether it ran out: from then on only a plan's signing, or
   * the send plans' minute while its timer runs, holds the auto-lock, and
   * once neither does what is left locks, whatever the wall clock did. See
   * `holdAutoLockForSigning`, `endLocalSigning` and `lockPastAutoLockGrace`.
   */
  private autoLockGraceTimer: ReturnType<typeof setTimeout> | undefined
  private autoLockGraceExpired = false

  /**
   * The deadline's marker: a timer armed with each deadline (`_resetTimeout`)
   * for the auto-lock time, and re-armed by nothing until the deadline starts
   * over or goes (`clearAutoLockHold`); no hold ending clears it. When it
   * runs out the deadline has passed (`autoLockHeldPastDeadline`), and with
   * nothing holding the auto-lock it locks, as the auto-lock's timer would
   * have: that timer is re-armed from the wall clock when a hold ends, and
   * moving the wall clock back must not move the deadline later. See
   * `autoLockDeadlineReached`.
   */
  private autoLockDeadlineTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * The pages owed the minute after their signing while an auto-lock is held
   * (those whose signing ended while it was held or about to fall due), each
   * with the wall-clock end of its minute, and the send plans' minute under
   * QBIT_SEND_PLANS_AUTO_LOCK_OWNER. See `settleAutoLockAfterSignings`,
   * `stopLocalSigningsOf` and `oweQbitSendPlansAutoLockMinute`.
   */
  private autoLockHoldPages = new Map<
    QbitSendClaimOwner | typeof QBIT_SEND_PLANS_AUTO_LOCK_OWNER,
    number
  >()

  /**
   * The timer that ends every minute owed, AUTO_LOCK_SIGNING_HANDOFF_MS after
   * the latest event that owed one (`armAutoLockMinutesTimer`). Each minute
   * lasts as long, so when it runs out every minute in `autoLockHoldPages`
   * has ended: their ends there are the wall clock's, and moving that back
   * must not stretch them.
   */
  private autoLockMinutesTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * The timer of the send plans' minute, armed again with each one owed
   * (`oweQbitSendPlansAutoLockMinute`) for AUTO_LOCK_SIGNING_HANDOFF_MS: it
   * runs out after the plans' latest minute, where `autoLockMinutesTimer`
   * runs out after the latest minute of any. Past the ordinary signing's
   * limit, the plans' minute holds the auto-lock while this runs, whatever
   * the wall clock did. See `lockPastAutoLockGrace`.
   */
  private autoLockPlansMinuteTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * Start a local signing call for the wallet page `page`, from its first
   * check through its reads and its wait in the send guard's queue to its
   * last input. Only screen actions start the auto-lock time over, and a
   * large signing runs for minutes while the user waits; a lock then detaches
   * the keyring, and the signing fails at its next input. So an auto-lock
   * that falls due during the call waits for it, for at most
   * AUTO_LOCK_SIGNING_GRACE_MS past the time it fell due, and locks
   * AUTO_LOCK_SIGNING_HANDOFF_MS after the last such call ends: time for the
   * page to hand the signed transaction to its broadcast and show the result.
   * That broadcast holds it the same way (see `broadcastQbitTx`), and the
   * minute then runs from its verdict. A signing is not a screen action, so back-to-back signings never extend
   * that limit. It holds only while its page waits: when the page closes,
   * nothing can receive the signed bytes, so the signing stops before its
   * next input (`stopLocalSigningsOf`) and holds nothing. A signing that came
   * through no page never holds. The lock button, the computer locking and
   * the last window closing still lock at once.
   */
  private beginLocalSigning = (page: QbitSendClaimOwner | undefined): LocalSigning => {
    const signing: LocalSigning = {
      page,
      stop: new AbortController(),
      locksBefore: this.lockRequests,
    }
    // Its page closed before the call got here: it stops before its first
    // input and holds nothing.
    if (page !== undefined && this.closedUiPorts.has(page)) signing.stop.abort()
    this.localSignings.add(signing)
    return signing
  }

  /** The local signing call `signing` ended; `signed` says whether it handed back signed bytes. */
  private endLocalSigning = (signing: LocalSigning, signed: boolean): void => {
    const held = this.signingHoldsAutoLock(signing)
    this.localSignings.delete(signing)
    if (!held) return
    // Its page may still be handing the result off, or showing what went
    // wrong, when the deadline comes. Once the deadline has passed it is owed
    // the minute whatever the outcome, since the user waited for it. Before
    // that, only signed bytes are owed it (under a hold, or with the deadline
    // less than the minute away), so a call that fails at once never
    // stretches the session past its deadline.
    const now = this.now()
    const dueAt = this.autoLockDueAt
    if (
      signing.page !== undefined &&
      dueAt !== undefined &&
      (this.autoLockOverdue() ||
        (signed &&
          (this.autoLockHoldEndsAt !== undefined || dueAt - now < AUTO_LOCK_SIGNING_HANDOFF_MS)))
    ) {
      this.autoLockHoldPages.set(signing.page, now + AUTO_LOCK_SIGNING_HANDOFF_MS)
      this.armAutoLockMinutesTimer()
    }
    // A send plan's hold that ends past the deadline, or less than the minute
    // before it, in the session that took it, is owed the minute as a page's
    // signing is, whatever the plan does next: signed, it moves on to its
    // broadcasts, and it may complete seconds later; or it paused, and says
    // why. With the deadline further away nothing is owed: the deadline
    // comes later than the minute would. The session check is a safeguard:
    // every lock ends the plans' holds itself (`QbitSendPlanEngine.onLock`,
    // from `lockKeyring` before it waits, or from the keyring's own `lock`
    // event), while the deadline is cleared, so none is left to end in a
    // later session.
    const planMinuteDue =
      signing.planGraceMs !== undefined &&
      signing.locksBefore === this.lockRequests &&
      dueAt !== undefined &&
      (this.autoLockOverdue() || dueAt - now < AUTO_LOCK_SIGNING_HANDOFF_MS)
    // Owing the minute records it and arms its timer now, before anything
    // below, which may return while another signing still holds the
    // auto-lock: the minute stays owed all the same. It is not owed while
    // the wallet is locked, or a wallet removal or reset is under way.
    let plansMinuteOwed = false
    if (planMinuteDue) plansMinuteOwed = this.oweQbitSendPlansAutoLockMinute()
    if (this.signingsHoldingAutoLock() > 0) {
      // A send plan's ceiling held an overdue auto-lock; what still holds it
      // is held as its own signings are, an ordinary one no longer than
      // AUTO_LOCK_SIGNING_GRACE_MS past the deadline. Past that, only the
      // plan's minute holds it (settled below).
      if (
        signing.planGraceMs === undefined ||
        this.autoLockHoldEndsAt === undefined ||
        !this.autoLockOverdue() ||
        this.holdAutoLockForSigning()
      ) {
        return
      }
      if (!plansMinuteOwed) {
        this.autoLockNow()
        return
      }
    }
    // Bookkeeping only: it must never turn the signing's own outcome into a
    // failure. If it fails, the auto-lock timer armed before stays.
    try {
      this.settleAutoLockAfterSignings()
    } catch (error) {
      log.error('[WalletController] Auto-lock update after signing failed', summarizeError(error))
    }
  }

  /** Whether `signing` holds the auto-lock: its page still waits for it, or it is a send plan's. */
  private signingHoldsAutoLock = (signing: LocalSigning): boolean =>
    (signing.page !== undefined || signing.planGraceMs !== undefined) &&
    !signing.stop.signal.aborted

  private signingsHoldingAutoLock = (): number =>
    [...this.localSignings].filter(this.signingHoldsAutoLock).length

  /**
   * The page `page` closed: stop its signings before their next input, since
   * nothing can receive their signed bytes, and end the hold of an overdue
   * auto-lock that only they held. The page is remembered, so that a signing
   * call of it still on its way stops as it arrives.
   */
  private stopLocalSigningsOf = (page: QbitSendClaimOwner): void => {
    this.closedUiPorts.add(page)
    if (this.closedUiPorts.size > CLOSED_UI_PORTS_KEPT) {
      this.closedUiPorts.delete(this.closedUiPorts.values().next().value!)
    }
    for (const signing of this.localSignings) {
      if (signing.page === page) signing.stop.abort()
    }
    this.autoLockHoldPages.delete(page)
    if (this.signingsHoldingAutoLock() > 0) return
    // Nothing held and nothing owed: the deadline's timer stands.
    if (this.autoLockHoldEndsAt === undefined && this.autoLockHoldPages.size === 0) return
    this.settleAutoLockAfterSignings()
  }

  /**
   * The error a local signing call reports for `error`: a lock since
   * `locksBefore` detaches the keyring, so the call fails at its next step
   * with whatever it hit first (the keyring's liveness check, the vault write
   * that has no password any more, or a read of the account). It reads as
   * WALLET_LOCKED_DURING_SIGNING instead: the transaction was not signed, so
   * nothing was sent. An error that carries a code, such as a migration
   * review the lock closed, keeps it: its screen acts on that code.
   */
  private signingErrorAfterLocks = (error: unknown, locksBefore: number): unknown =>
    this.lockRequests !== locksBefore && (error as { code?: unknown } | null)?.code === undefined
      ? new WalletError(ErrorCodes.WALLET_LOCKED_DURING_SIGNING)
      : error

  /** Whether the wallet reads locked; false when that cannot be read. */
  private readsLocked = (): boolean => {
    try {
      return !this.isUnlocked()
    } catch {
      return false
    }
  }

  private armAutoLockTimer = (ms: number): void => {
    clearTimeout(this.timer)
    this.timer = setTimeout(this.autoLockNow, ms)
  }

  /**
   * Arm the timer that ends the hold for good, `ms` from now, unless one is
   * armed already: when it runs out the auto-lock locks, and no signing holds
   * it again until it has.
   */
  /**
   * Arm the deadline's marker `ms` from now (see `autoLockDeadlineTimer`),
   * unless one is armed already: the marker armed first stands, whatever
   * the wall clock says since.
   */
  private armAutoLockDeadline = (ms: number): void => {
    if (this.autoLockDeadlineTimer !== undefined) return
    this.autoLockDeadlineTimer = setTimeout(this.autoLockDeadlineReached, ms)
  }

  /**
   * The deadline's marker ran out: the deadline has passed, whatever the wall
   * clock says. With nothing holding the auto-lock (no signing's hold, no
   * minute owed), it runs now, as its timer would have; a hold in place locks
   * by its own timers, which no wall clock moves later.
   */
  private autoLockDeadlineReached = (): void => {
    this.autoLockDeadlineTimer = undefined
    this.autoLockHeldPastDeadline = true
    if (this.autoLockHoldEndsAt === undefined) this.autoLockNow()
  }

  private armAutoLockHoldExpiry = (ms: number): void => {
    if (this.autoLockHoldTimer !== undefined) return
    this.autoLockHoldExpiresAt = this.now() + ms
    this.autoLockHoldTimer = setTimeout(() => {
      this.autoLockHoldTimer = undefined
      this.autoLockHoldExpiresAt = undefined
      this.autoLockHoldExpired = true
      this.autoLockNow()
    }, ms)
  }

  /**
   * Arm the timer of the ordinary signing's limit, `ms` from now, unless one
   * is armed already (see `autoLockGraceTimer`); at once when that is not
   * ahead. When it runs out, the auto-lock locks unless a send plan's
   * signing or the send plans' minute holds it (`lockPastAutoLockGrace`).
   */
  private armAutoLockGraceExpiry = (ms: number): void => {
    if (this.autoLockGraceTimer !== undefined || this.autoLockGraceExpired) return
    if (ms <= 0) {
      this.autoLockGraceExpired = true
      return
    }
    this.autoLockGraceTimer = setTimeout(() => {
      this.autoLockGraceTimer = undefined
      this.autoLockGraceExpired = true
      this.lockPastAutoLockGrace()
    }, ms)
  }

  /** Whether a send plan's signing holds the auto-lock. */
  private planSigningHoldsAutoLock = (): boolean =>
    [...this.localSignings].some(
      signing => signing.planGraceMs !== undefined && this.signingHoldsAutoLock(signing)
    )

  /**
   * Past the ordinary signing's limit (`autoLockGraceExpired`), only a send
   * plan's signing holds the auto-lock, or the send plans' minute while its
   * timer runs (`autoLockPlansMinuteTimer`): with neither, it locks. The end
   * the hold has for good, a plan's ceiling, locks by its own timer.
   */
  private lockPastAutoLockGrace = (): void => {
    if (
      this.autoLockGraceExpired &&
      !this.planSigningHoldsAutoLock() &&
      this.autoLockPlansMinuteTimer === undefined
    ) {
      this.autoLockNow()
    }
  }

  /**
   * Move the end of the hold, armed already, to `ms` from now when that is
   * later. Only a send plan's ceiling does, once for each of its signings
   * (see `holdAutoLockForSigning`).
   */
  private extendAutoLockHoldExpiry = (ms: number): void => {
    if (this.autoLockHoldTimer === undefined) return
    if (this.autoLockHoldExpiresAt !== undefined && this.now() + ms <= this.autoLockHoldExpiresAt) {
      return
    }
    clearTimeout(this.autoLockHoldTimer)
    this.autoLockHoldTimer = undefined
    this.armAutoLockHoldExpiry(ms)
  }

  /** Run the auto-lock now, logging rather than throwing a failure. */
  private autoLockNow = (): void => {
    this.autoLock().catch(error => {
      log.error('[WalletController] Auto-lock failed', summarizeError(error))
    })
  }

  /**
   * End the hold and every minute owed, and the deadline's marker with them:
   * the deadline starts over (`_resetTimeout`) or goes (a lock, a reset).
   */
  private clearAutoLockHold = (): void => {
    this.releaseAutoLockHold()
    this.autoLockHeldPastDeadline = false
    clearTimeout(this.autoLockDeadlineTimer)
    this.autoLockDeadlineTimer = undefined
  }

  /**
   * End the hold and every minute owed, while the deadline stands: its marker
   * still runs, and a deadline it saw pass stays passed.
   */
  private releaseAutoLockHold = (): void => {
    this.autoLockHoldEndsAt = undefined
    clearTimeout(this.autoLockHoldTimer)
    this.autoLockHoldTimer = undefined
    this.autoLockHoldExpiresAt = undefined
    this.autoLockHoldExpired = false
    clearTimeout(this.autoLockGraceTimer)
    this.autoLockGraceTimer = undefined
    this.autoLockGraceExpired = false
    this.autoLockHoldPages.clear()
    clearTimeout(this.autoLockMinutesTimer)
    this.autoLockMinutesTimer = undefined
    clearTimeout(this.autoLockPlansMinuteTimer)
    this.autoLockPlansMinuteTimer = undefined
  }

  /**
   * A minute is owed from now: arm the timer that ends every minute owed
   * (`autoLockMinutesTimer`) AUTO_LOCK_SIGNING_HANDOFF_MS from now, after the
   * latest of them.
   */
  private armAutoLockMinutesTimer = (): void => {
    clearTimeout(this.autoLockMinutesTimer)
    this.autoLockMinutesTimer = setTimeout(this.autoLockMinutesEnded, AUTO_LOCK_SIGNING_HANDOFF_MS)
  }

  /** Every minute owed ran out: the auto-lock locks as what still holds it has it. */
  private autoLockMinutesEnded = (): void => {
    this.autoLockMinutesTimer = undefined
    if (this.autoLockHoldPages.size === 0) return
    this.autoLockHoldPages.clear()
    if (this.signingsHoldingAutoLock() > 0) return
    try {
      this.settleAutoLockAfterSignings()
    } catch (error) {
      log.error('[WalletController] Auto-lock update after a minute failed', summarizeError(error))
    }
  }

  /**
   * Owe the send plans the minute from now, while the wallet is unlocked
   * with an auto-lock time running: it then locks no sooner than
   * AUTO_LOCK_SIGNING_HANDOFF_MS from now, within the limit
   * `settleAutoLockAfterSignings` keeps. The latest event's minute replaces
   * an earlier one, so the minutes of several plans never add up past one
   * minute after the latest; and its end is a timer's
   * (`autoLockMinutesTimer`, and its own `autoLockPlansMinuteTimer` past
   * the ordinary signing's limit), so moving the wall clock back cannot
   * stretch it. Nothing is owed while a wallet removal or
   * reset is under way: it ends plans, their holds with them, and what they
   * would have shown. Returns whether the minute is owed.
   */
  private oweQbitSendPlansAutoLockMinute = (): boolean => {
    if (
      this.autoLockDueAt === undefined ||
      this.removalUnderWay !== undefined ||
      this.qbitSendPlansHaltedForReset
    ) {
      return false
    }
    try {
      if (!this.isUnlocked() || !keyringService.hasVault()) return false
    } catch {
      return false
    }
    this.autoLockHoldPages.set(
      QBIT_SEND_PLANS_AUTO_LOCK_OWNER,
      this.now() + AUTO_LOCK_SIGNING_HANDOFF_MS
    )
    this.armAutoLockMinutesTimer()
    clearTimeout(this.autoLockPlansMinuteTimer)
    this.autoLockPlansMinuteTimer = setTimeout(() => {
      this.autoLockPlansMinuteTimer = undefined
      this.lockPastAutoLockGrace()
    }, AUTO_LOCK_SIGNING_HANDOFF_MS)
    return true
  }

  /**
   * A send plan completed (`QbitSendPlanEngineHost.completed`): the network
   * took its payment, and the user is shown so. While the wallet is
   * unlocked, the auto-lock locks no sooner than AUTO_LOCK_SIGNING_HANDOFF_MS
   * after this: a deadline, or the end of a hold, that falls inside that
   * minute moves to its end, within the limit `settleAutoLockAfterSignings`
   * keeps, and a deadline further away stays. An auto-lock past its deadline
   * that nothing holds has ended its session: a completion does not bring it
   * back. Never throws.
   */
  private holdAutoLockAfterQbitSendPlanCompleted = (): void => {
    try {
      const dueAt = this.autoLockDueAt
      if (dueAt === undefined) return
      if (
        this.autoLockOverdue()
          ? !this.autoLockHeld()
          : dueAt - this.now() >= AUTO_LOCK_SIGNING_HANDOFF_MS
      ) {
        return
      }
      if (!this.oweQbitSendPlansAutoLockMinute() || this.signingsHoldingAutoLock() > 0) return
      this.settleAutoLockAfterSignings()
    } catch (error) {
      log.error(
        '[WalletController] Auto-lock update after a send plan failed',
        summarizeError(error)
      )
    }
  }

  /** Whether an auto-lock is held now, by a signing or in the minute after one. */
  private autoLockHeld = (): boolean =>
    this.autoLockHoldEndsAt !== undefined && this.now() < this.autoLockHoldEndsAt

  /**
   * Whether the auto-lock deadline has passed: by the wall clock, or as a hold
   * whose timer saw it pass, even if the wall clock moved back since.
   */
  private autoLockOverdue = (): boolean =>
    this.autoLockHeldPastDeadline ||
    (this.autoLockDueAt !== undefined && this.now() >= this.autoLockDueAt)

  /** An overdue auto-lock held for a signing: no screen action or setting change starts its time over. */
  private overdueAutoLockHeld = (): boolean => this.autoLockOverdue() && this.autoLockHeld()

  /**
   * Hold an auto-lock that fell due while a local signing runs: re-arm its
   * timer for AUTO_LOCK_SIGNING_GRACE_MS past the time it fell due (see
   * `beginLocalSigning`). Returns whether it is held; past that limit it is
   * not.
   */
  private holdAutoLockForSigning = (): boolean => {
    const dueAt = this.autoLockDueAt
    if (dueAt === undefined || this.signingsHoldingAutoLock() === 0) return false
    // The hold lasts until AUTO_LOCK_SIGNING_GRACE_MS past the deadline by
    // the wall clock, and ends for good when the timer its first start armed
    // runs out, so moving the clock back cannot stretch it. A send plan's
    // signing holds it for the plan's own ceiling instead, when that is longer.
    if (this.autoLockHoldExpired) return false
    const now = this.now()
    const holding = [...this.localSignings].filter(this.signingHoldsAutoLock)
    // The ordinary limit, by a timer armed with the hold: once it ran out,
    // only a plan's signing holds.
    this.armAutoLockGraceExpiry(
      Math.min(dueAt + AUTO_LOCK_SIGNING_GRACE_MS - now, AUTO_LOCK_SIGNING_GRACE_MS)
    )
    const planHolds = holding.some(signing => signing.planGraceMs !== undefined)
    if (this.autoLockGraceExpired && !planHolds) return false
    const grace = Math.max(
      AUTO_LOCK_SIGNING_GRACE_MS,
      ...holding.map(signing => signing.planGraceMs ?? AUTO_LOCK_SIGNING_GRACE_MS)
    )
    const remaining = Math.min(dueAt + grace - now, grace)
    if (remaining <= 0) return false
    this.autoLockHoldEndsAt = now + remaining
    this.autoLockHeldPastDeadline = true
    this.armAutoLockTimer(remaining)
    this.armAutoLockHoldExpiry(remaining)
    // An end armed earlier, for an ordinary signing, a page's minute or a
    // screen action in it, comes no sooner than a plan's ceiling while the
    // plan signs: the later of the two, never past the ceiling. Each plan
    // signing moves it once, so moving the clock back cannot stretch it.
    const plans = holding.filter(
      signing => signing.planGraceMs !== undefined && signing.planCeilingApplied !== true
    )
    if (plans.length > 0) {
      for (const signing of plans) signing.planCeilingApplied = true
      this.extendAutoLockHoldExpiry(remaining)
    }
    return true
  }

  /**
   * No signing holds the auto-lock any more: a signing ended, or a page closed
   * and stopped its own. The auto-lock locks at its deadline, or at the end of
   * the last minute still owed to a page or to the send plans
   * (`autoLockHoldPages`) when that comes later, and never later than
   * AUTO_LOCK_SIGNING_GRACE_MS past the deadline; the send plans' minute
   * never later than that or the end the hold has for good, a plan's ceiling
   * when a plan's signing held it, whichever is later. So no minute moves the
   * latest time the wallet locks, which the hold's timer
   * (`armAutoLockHoldExpiry`) keeps. Past that time it locks now. Every timer
   * this arms lasts no longer than the auto-lock time, or the grace and the
   * minute, whatever the wall clock did.
   */
  private settleAutoLockAfterSignings = (): void => {
    const dueAt = this.autoLockDueAt
    if (dueAt === undefined || !this.isUnlocked() || !keyringService.hasVault()) {
      this.clearAutoLockHold()
      return
    }
    const now = this.now()
    // A deadline the timer already saw pass counts as passed, whatever the
    // wall clock says now.
    const deadline = this.autoLockHeldPastDeadline ? Math.min(dueAt, now) : dueAt
    const owedUntil = Math.max(-Infinity, ...this.autoLockHoldPages.values())
    if (owedUntil <= deadline) {
      // The deadline stands: its marker runs on, and locks at the deadline
      // even if the timer armed here, from the wall clock, comes later.
      this.releaseAutoLockHold()
      if (now >= deadline) {
        this.autoLockNow()
        return
      }
      this.armAutoLockTimer(Math.min(deadline - now, this.autoLockTimeMs()))
      return
    }
    const pageLimit = deadline + AUTO_LOCK_SIGNING_GRACE_MS
    const plansLimit = Math.max(pageLimit, this.autoLockHoldExpiresAt ?? -Infinity)
    const locksAt = Math.max(
      ...[...this.autoLockHoldPages].map(([owner, until]) =>
        Math.min(owner === QBIT_SEND_PLANS_AUTO_LOCK_OWNER ? plansLimit : pageLimit, until)
      )
    )
    if (now >= locksAt) {
      this.clearAutoLockHold()
      this.autoLockNow()
      return
    }
    this.autoLockHoldEndsAt = locksAt
    this.armAutoLockTimer(Math.min(locksAt - now, AUTO_LOCK_SIGNING_GRACE_MS))
    // From here on the limit stands, also if the wall clock moves back
    // before a signing holds the auto-lock again.
    this.armAutoLockHoldExpiry(
      Math.min(
        deadline + AUTO_LOCK_SIGNING_GRACE_MS - now,
        AUTO_LOCK_SIGNING_GRACE_MS + AUTO_LOCK_SIGNING_HANDOFF_MS
      )
    )
    // A deadline the wall clock says has passed stays passed. Otherwise the
    // deadline's marker, armed with it, tells when it passes; it is armed
    // here only for a deadline that has none.
    if (now >= deadline) this.autoLockHeldPastDeadline = true
    else this.armAutoLockDeadline(deadline - now)
  }

  /** The auto-lock time the user chose, in milliseconds. */
  private autoLockTimeMs = (): number => getLockTimeInfo(preferenceService.getAutoLockTimeId()).time

  /**
   * A screen action: start the auto-lock time over, unless the auto-lock is
   * overdue, which locks instead (see `lockIfAutoLockOverdue`). On the unlock
   * screen an action re-arms the timer as before, so an unlock it overlaps is
   * not locked straight away. An overdue auto-lock held for a signing, or in
   * the minute after one, neither locks nor starts over: a screen action
   * never extends a session whose time has passed.
   */
  setLastActiveTime = async () => {
    if (await this.lockIfAutoLockOverdue()) return
    if (this.overdueAutoLockHeld()) return
    this._resetTimeout()
  }

  /**
   * Auto-lock now if its deadline has passed: on a screen action, and when
   * the computer's idle state changes, as it does on waking, since the timer
   * does not count the time the computer sleeps. Only an unlocked wallet that
   * has a vault has a session to end: during first-time onboarding there is
   * no vault to unlock again, and locking would strand the user. An auto-lock
   * held by or after a local signing does not lock yet (see
   * `beginLocalSigning`). Resolves with whether it locked.
   */
  lockIfAutoLockOverdue = async (): Promise<boolean> => {
    if (this.autoLockDueAt === undefined || !this.autoLockOverdue()) return false
    if (!this.isUnlocked() || !keyringService.hasVault()) return false
    if (this.autoLockHeld() || this.holdAutoLockForSigning()) return false
    await this.autoLock()
    return true
  }

  private _resetTimeout = () => {
    const owed = new Map(this.autoLockHoldPages)
    // A minute carried keeps the timer that ends it, armed when it was owed.
    const minutesTimer = this.autoLockMinutesTimer
    this.autoLockMinutesTimer = undefined
    this.clearAutoLockHold()
    const autoLockMs = this.autoLockTimeMs()
    const now = this.now()
    this.autoLockDueAt = now + autoLockMs
    this.armAutoLockDeadline(autoLockMs)
    // A screen action never cuts a minute owed short, a page's or the send
    // plans'. Every auto-lock time offered outlasts the minute, so only a
    // shorter one carries it. A minute never has more than
    // AUTO_LOCK_SIGNING_HANDOFF_MS left: an end further away comes only from
    // a wall clock moved back, and that minute is dropped with its timer, as
    // one the new deadline outlasts is.
    const owedUntil = Math.max(-Infinity, ...owed.values())
    if (owedUntil > this.autoLockDueAt && owedUntil - now <= AUTO_LOCK_SIGNING_HANDOFF_MS) {
      for (const [owner, until] of owed) this.autoLockHoldPages.set(owner, until)
      this.autoLockMinutesTimer = minutesTimer
      this.autoLockHoldEndsAt = owedUntil
      this.armAutoLockTimer(Math.min(owedUntil - now, AUTO_LOCK_SIGNING_HANDOFF_MS))
      this.armAutoLockHoldExpiry(autoLockMs + AUTO_LOCK_SIGNING_GRACE_MS)
      return
    }
    clearTimeout(minutesTimer)
    this.armAutoLockTimer(autoLockMs)
  }

  /** The auto-lock: its timer ran out, or its deadline passed. */
  private autoLock = (): Promise<void> => {
    if (this.isUnlocked() && this.holdAutoLockForSigning()) return Promise.resolve()
    clearTimeout(this.timer)
    this.timer = null
    this.autoLockDueAt = undefined
    this.clearAutoLockHold()
    // A timer armed on the unlock screen finds nothing to lock, and must not
    // cut short an unlock under way.
    if (!this.isUnlocked()) return Promise.resolve()
    // lockWallet marks the wallet locked before its first await.
    const locked = this.lockWallet()
    bgEventBus.emit(BUS_EVENTS.broadcastToUI, {
      method: BUS_METHODS.AUTO_LOCKED,
      params: {},
    })
    return locked
  }

  /**
   * Lock because the computer locked or the last browser window closed, when
   * that event's setting is on. A setting that cannot be read counts as on.
   * The caller waits for the worker's start-up first: only a keyring that has
   * started can hold an unlocked wallet, since the keyring keeps its secrets
   * in memory. Without a vault there is nothing to lock: during first-time
   * onboarding the wallet could not be unlocked again, and the screens that
   * create or restore it would fail. Locks whether or not the wallet reads
   * unlocked, so an unlock still waiting or running ends locked (see
   * `unlock`). Resolves with whether it locked.
   */
  lockOnSystemEvent = async (event: 'computer-locked' | 'windows-closed'): Promise<boolean> => {
    if (!keyringService.memStore || !keyringService.hasVault()) return false
    let enabled = true
    try {
      enabled =
        event === 'computer-locked'
          ? preferenceService.getLockOnComputerLock()
          : preferenceService.getLockOnWindowsClosed()
    } catch (error) {
      log.error('[WalletController] Lock settings unreadable; locking', summarizeError(error))
    }
    if (!enabled) return false
    await this.lockWallet()
    return true
  }

  getEnableRBF = async () => {
    return preferenceService.getEnableRBF()
  }

  setEnableRBF = async (enableRBF: boolean) => {
    await preferenceService.setEnableRBF(enableRBF)
  }

  createTmpKeyringWithPublicKey = async (publicKey: string, addressType: AddressType) => {
    const networkType = this.getNetworkType()
    if (!canDeriveAddressFromPublicKey(publicKey, addressType, networkType)) {
      throw new Error('Invalid Public Key')
    }

    const originKeyring = keyringService.createTmpKeyring(KeyringType.ReadonlyKeyring, [publicKey])
    const displayedKeyring = await keyringService.displayForKeyring(originKeyring, addressType, -1)
    const tmpKeyring = this.displayedKeyringToWalletKeyring(displayedKeyring, -1, false)
    return tmpKeyring
  }

  /** Tracked as a wallet addition under way (see trackWalletAddition). */
  createKeyringWithPublicKey = (
    ...args: Parameters<WalletController['performCreateKeyringWithPublicKey']>
  ): Promise<void> =>
    this.trackWalletAddition(() => this.performCreateKeyringWithPublicKey(...args))

  private performCreateKeyringWithPublicKey = async (
    data: string,
    addressType: AddressType,
    alianName?: string
  ): Promise<void> => {
    let originKeyring: Keyring
    const networkType = this.getNetworkType()
    if (!canDeriveAddressFromPublicKey(data, addressType, networkType)) {
      throw new Error('Invalid Public Key')
    }

    try {
      originKeyring = await keyringService.importPublicKeyOnly(data, addressType as AddressType)
    } catch (e) {
      throw e
    }

    await this.completeWalletAddition(originKeyring, addressType, alianName)
  }

  createTmpKeyringWithAddress = async (address: string) => {
    const networkType = this.getNetworkType()
    if (!isValidAddress(address, networkType)) {
      throw new Error('Invalid address')
    }
    const addressType = getAddressType(address, networkType)
    const originKeyring = keyringService.createTmpKeyring(KeyringType.WatchAddressKeyring, [
      address,
    ])
    const displayedKeyring = await keyringService.displayForKeyring(originKeyring, addressType, -1)
    return this.displayedKeyringToWalletKeyring(displayedKeyring, -1, false)
  }

  /** Tracked as a wallet addition under way (see trackWalletAddition). */
  createKeyringWithAddress = (
    ...args: Parameters<WalletController['performCreateKeyringWithAddress']>
  ): Promise<void> => this.trackWalletAddition(() => this.performCreateKeyringWithAddress(...args))

  private performCreateKeyringWithAddress = async (address: string): Promise<void> => {
    const networkType = this.getNetworkType()
    if (!isValidAddress(address, networkType)) {
      throw new Error('Invalid address')
    }
    const addressType = getAddressType(address, networkType)
    const originKeyring = await keyringService.importWatchAddress(address, addressType)
    await this.completeWalletAddition(originKeyring, addressType)
  }

  createDummyPsbt = async ({
    txType,
  }: {
    txType: DummyTxType
  }): Promise<{
    psbtHex: string
    toSignInputs: ToSignInput[]
  }> => {
    const account = preferenceService.getCurrentAccount()
    if (!account) throw new Error('no current account')

    const { psbt, toSignInputs } = txHelpers.createDummyTx({
      txType,
      address: account.address,
      pubkey: account.pubkey,
    })

    const toSignData = await this.getToSignData({
      psbtHex: psbt.toHex(),
      options: {
        toSignInputs: toSignInputs as any,
        autoFinalized: false,
      },
    })
    return toSignData
  }

  getQbitUnit() {
    const chainType = this.getChainType()
    return CHAINS_MAP[chainType]!.unit
  }
}
export default new WalletController()
