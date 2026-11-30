import {
  bytesToHex,
  type P2mrSigningKey,
  type P2mrTransactionOutput,
  type Psbt,
} from '@qbit-oss/protocol'
import {
  AccountSignMethod,
  ErrorCodes,
  QBIT_P2MR_DUST,
  assertQbitFeeRateWithinPolicy,
  estimateQbitSendPlanSigningSeconds,
  getAccountCapabilities,
  isQbitSendPlanAmount,
  planQbitSend,
  sanitizeQbitBroadcastDetail,
  selectQbitP2mrSendCoins,
  type Account,
  type QbitBroadcastResult,
  type QbitSendPlan,
  type QbitSendPlanAction,
  type QbitSendPlanPauseReason,
  type QbitSendPlanPrepareParams,
  type QbitSendPlanPrepareResult,
  type QbitSendPlanReview,
  type QbitSendPlanRevision,
  type QbitSendPlanStartResult,
  type QbitSendPlanStepView,
  type QbitSendPlanTarget,
  type QbitSendPlanView,
  type QbitSelectableCoin,
  type QbitSignatureBudgetImpact,
} from '@qbit/wallet-shared'
import { ChainType } from '@qbit/wallet-types'
import {
  QBIT_RESTORED_FLOOR_CHALLENGE_TTL_MS,
  QBIT_RESTORED_FLOOR_CONFIRMATION_REQUIRED_CODE,
  QBIT_SIGNING_ABORTED_CODE,
} from '@qbit/keyring-service'

import {
  QBIT_SEND_PLAN_FINAL_SEQUENCE,
  QBIT_SEND_PLAN_RBF_SEQUENCE,
  buildQbitSendPlanSteps,
  checkQbitSendPlanStepPsbt,
  qbitSendPlanAccountKeys,
  qbitSendPlanAddressScript,
  qbitSendPlanPaymentTerms,
  qbitSendPlanPsbtFromHex,
  qbitSendPlanPsbtHex,
  qbitSendPlanSignedTransaction,
  qbitSendPlanSigningKeys,
  qbitSendPlanStepExpectation,
  qbitSendPlanStoredPayment,
  sameQbitSendPlanOutputs,
  type QbitSendPlanAccountKeys,
} from '../utils/qbit-send-plan-psbt'
import {
  lowestQbitSendPlanPaymentRaiseRate,
  lowestQbitSendPlanRaiseRate,
  priceQbitSendPlanMerge,
  priceQbitSendPlanPayment,
  qbitSendPlanMergeReplaceable,
  qbitSendPlanPaymentRaises,
  type QbitSendPlanRevisionShape,
} from '../utils/qbit-send-plan-revision'
import {
  QbitSendPlanNotAsShownError,
  qbitSendPlanTermsDigest,
  readQbitSendPlanTermsDigest,
} from '../utils/qbit-send-plan-terms'
// The causes alone: the engine reads nothing through the API module itself.
import type { QbitSpendInputProblem } from '../utils/qbit-api'
import {
  QBIT_RECENT_SPEND_GONE_GRACE_MS,
  QBIT_RECENT_SPEND_TTL_MS,
  QbitSendPlanHeldError,
  QbitSendPlanHoldConflictError,
  type QbitOutpoint,
  type QbitSendGuardService,
  type QbitSendPlanHold,
  type QbitSendPlanHoldRestoration,
  type QbitSendPlanOutpoints,
  type QbitSendPlanReplacement,
} from './qbitSendGuards'
import {
  QBIT_SEND_PLAN_MAX_CARRIED,
  QBIT_SEND_PLAN_MAX_EARLIER_PAYMENTS,
  QbitSendPlanStoreError,
  qbitSendPlanOutpoints,
  type QbitSendPlanCarriedStep,
  type QbitSendPlanPaidBy,
  type QbitSendPlanPaymentVersion,
  type QbitSendPlanRecord,
  type QbitSendPlanRecordInput,
  type QbitSendPlanStepRecord,
  type QbitSendPlanStore,
  type QbitSendPlanUnreadable,
} from './qbitSendPlanStore'

/**
 * How often the timer advances a plan that is signing, waiting, sending or
 * cancelling, and the least time between two explorer reads of the same
 * transaction, whatever advances the plan (see `QbitSendPlanEngine.lookup`).
 */
export const QBIT_SEND_PLAN_TICK_MS = 15_000

/**
 * How long a reviewed plan can be started at most; the review states the
 * end, which is earlier when the restored-floor challenge it carries
 * expires first (see `QbitSendPlanEngine.reviewExpiry`).
 */
export const QBIT_SEND_PLAN_DRAFT_TTL_MS = 10 * 60_000

/** A merge accepted this long ago and still unconfirmed is slow (`QbitSendPlanView.slowMerge`). */
export const QBIT_SEND_PLAN_SLOW_MERGE_MS = 30 * 60_000

/**
 * How many times one merge is sent while each attempt is proven not sent:
 * the first send and two more, a tick apart. The plan pauses after that.
 */
export const QBIT_SEND_PLAN_MERGE_SEND_ATTEMPTS = 3

/**
 * `QbitSendPlanView.revision` is the stored record's revision times this,
 * plus the changes the view showed since that revision was written (signing
 * progress, and anything derived from the clock or the lock). A write always
 * comes before this many such changes (see `QbitSendPlanEngine.viewOf`).
 */
export const QBIT_SEND_PLAN_VIEW_REVISION_STRIDE = 1_000_000

/**
 * A cancelled plan that cannot settle a merge whose outcome is unknown (its
 * lookups never answer) lets go of that merge's inputs after this long,
 * as the send guard lets go of a recent spend it never sees settled.
 */
export const QBIT_SEND_PLAN_CANCEL_BACKSTOP_MS = QBIT_RECENT_SPEND_TTL_MS

/** The id an unreadable stored plan without a readable id is shown under. */
export const QBIT_SEND_PLAN_UNREADABLE_ID = 'unreadable'

/** At most this many outspends reads per advance of a waiting plan. */
const QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE = 8

/** At most this many lookups of already confirmed merges per advance of a waiting plan. */
const QBIT_SEND_PLAN_CONFIRMED_LOOKUPS_PER_ADVANCE = 8

/** One advance runs at most this many iterations before it lets the timer come back. */
const QBIT_SEND_PLAN_MAX_ITERATIONS = 1_000

/** A read-modify-write that keeps meeting newer revisions gives up after this many tries. */
const QBIT_SEND_PLAN_MUTATE_ATTEMPTS = 16
/** Why a plan cannot be prepared for the selected account, or no longer can be. */
const QBIT_SEND_PLAN_ACCOUNT_REQUIRED = 'Qbit send plans need an account this wallet signs for'
/**
 * Why no plan can be prepared for the selected account while a wallet
 * removal's record names it (`QbitSendPlanEngine.removalRecorded`), true in
 * every such case: the removal is under way or of unknown outcome; it
 * removed the wallet and something of its plans is left to end, or its
 * record waits for an entry the store cannot attribute to go; it was
 * refused and its record is not forgotten yet; or the record is one this
 * version cannot read. The same phrase added again signs for the account
 * all the same. A payment in one transaction does not need a plan.
 */
const QBIT_SEND_PLAN_REMOVAL_UNDER_WAY =
  'A wallet removal that involves this account has not finished, so a payment in several transactions cannot start yet.'

const PLAN_ID = /^[0-9a-f]{32}$/
/** The networks a plan can be on; pinned against the controller's and the preferences' lists. */
export const QBIT_CHAINS = new Set<unknown>([
  ChainType.QBIT_MAINNET,
  ChainType.QBIT_TESTNET4,
  ChainType.QBIT_REGTEST,
])
/**
 * The pause of a plan whose inputs failed their check, for each cause there
 * is: a cause added to `QbitSpendInputProblem` does not compile until it has
 * its own pause here.
 */
const INPUT_CHECK_PAUSES: Record<QbitSpendInputProblem, QbitSendPlanPauseReason> = {
  mismatch: 'input_check_mismatch',
  not_spendable: 'input_check_not_spendable',
  not_found: 'input_check_not_found',
  unchecked: 'input_check_unchecked',
}
const PAUSE_REASONS = new Set<string>([
  'locked',
  'interrupted',
  'merge_refused',
  'outputs_spent',
  'payment_fee_too_low',
  'payment_refused',
  'unreadable',
  ...Object.values(INPUT_CHECK_PAUSES),
])
const REPLANNABLE = new Set<string>([
  'merge_refused',
  'outputs_spent',
  'payment_refused',
  // An input whose funding transaction is gone (replaced or dropped while
  // unconfirmed) never comes back, so Continue alone would pause again; and
  // one that is not spendable may only become so in time (a reward
  // maturing, ancestors confirming) or never (someone else's unconfirmed
  // payment). A replan is the user's own choice, read from the outputs as
  // they are now, and its new inputs are checked before it signs anything.
  'input_check_not_found',
  'input_check_not_spendable',
])
const CONTINUABLE = new Set<string>([
  'locked',
  'interrupted',
  'payment_refused',
  'payment_fee_too_low',
  // Continue checks the inputs again, and signs only if they pass.
  ...Object.values(INPUT_CHECK_PAUSES),
])

/** The node's reasons for refusing a transaction whose inputs are spent or missing. */
const INPUTS_GONE_REASON =
  /bad-txns-inputs-missingorspent|missing-inputs|missing inputs|txn-mempool-conflict|bad-txns-inputs-spent/i
/** The node's reasons for refusing a transaction for its fee. */
const FEE_REASON =
  /mempool min fee not met|min relay fee not met|insufficient fee|min-fee-not-met|mempool full/i
/** The node's reason for refusing a child of too many or too large unconfirmed ancestors. */
const ANCESTOR_REASON = /too-long-mempool-chain/i

/** A refusal's detail that names an RPC code and nothing more (see `refusalHasReason`). */
const CODE_ONLY_DETAIL = /^(?:HTTP \d+:\s*)?(?:RPC error -?\d+)?$/i

/**
 * Whether a broadcast proven not sent says why: the node's reject reason,
 * which the explorer relays in some deployments. The production explorer
 * relays a refusal as its RPC code alone (`{"code":-26}`), and the broadcast
 * path's detail then names the code only; a plan then decides from what the
 * explorer can still tell, never from text that is not there.
 */
function refusalHasReason(result: QbitBroadcastResult): boolean {
  if (result.success) return false
  return !CODE_ONLY_DETAIL.test((result.detail ?? '').trim())
}

/** An output of the account, as a send reads it. */
export interface QbitSendPlanCoin extends QbitSelectableCoin {
  scriptPk?: string
}

/** The keyring operations the engine signs with; see `KeyringService`. */
export interface QbitSendPlanKeyring {
  preflightP2mrPsbtSigning(
    address: string,
    input: { psbt: Psbt; keys: readonly P2mrSigningKey[] }
  ): Promise<QbitSignatureBudgetImpact>
  openP2mrPsbtSigningBatch(
    address: string,
    inputs: readonly {
      psbt: Psbt
      keys: readonly P2mrSigningKey[]
      approvedBudget: QbitSignatureBudgetImpact
    }[]
  ): Promise<{ id: string; budget: QbitSignatureBudgetImpact }>
  releaseP2mrPsbtSigningBatches(batchIds: readonly string[]): void
  signP2mrPsbtWithCounter(
    address: string,
    input: { psbt: Psbt; keys: readonly P2mrSigningKey[] },
    expectedBudget: QbitSignatureBudgetImpact,
    signatureBatch: { id: string; index: number },
    options: {
      onProgress?: (signed: number, total: number, cached: number) => void
      signal?: AbortSignal
    }
  ): Promise<{ psbt: Psbt; counterResults: readonly { cached: boolean }[] }>
  confirmQbitRestoredFloorSigning(challengeId: string): Promise<void>
  releaseQbitRestoredFloorSigningChallenges(challengeIds: readonly string[]): void
  /** Whether the wallet keeps its keys: none once a reset erased them. */
  hasVault(): boolean
  /**
   * Whether storage holds the vault, as the next start reads it, where
   * `hasVault` answers from memory; rejects when storage cannot be read.
   */
  hasPersistedVault(): Promise<boolean>
}

/** What the engine needs from the wallet controller. */
export interface QbitSendPlanEngineHost {
  /** The wallet's active network. */
  activeChain(): ChainType
  /** The selected account. */
  currentAccount(): Account | null | undefined
  isUnlocked(): boolean
  /** How many locks were asked for so far: one during a signing means the wallet locked. */
  lockCount(): number
  /**
   * The script paying `to` when it is a P2MR address of `chain`, exactly as
   * the ordinary send accepts it; throws otherwise.
   */
  recipientScript(chain: ChainType, to: string): Uint8Array
  /** The memo outputs the ordinary send builds; throws for memos it refuses. */
  memoOutputs(memo: string | undefined, memos: string[] | undefined): P2mrTransactionOutput[]
  /**
   * The place among the clears of what the wallet read of funding
   * transactions that a read of outputs asked for now takes, handed back to
   * `spendableOutputs` as `since`: a lock or a wallet's removal after it
   * leaves that read keeping nothing. Opaque to the engine.
   */
  beginOutputsRead(): unknown
  /**
   * `account`'s outputs on `chain` as the ordinary send reads them, less
   * every one a plan's hold would be refused on
   * (`QbitSendGuardService.getPlanUnavailableOutpointKeys`), the holds of
   * plan `exceptPlanId` left out of that. Throws when they cannot be read.
   * `since` is what `beginOutputsRead` gave when the request began.
   */
  spendableOutputs(
    chain: ChainType,
    account: Account,
    exceptPlanId: string | undefined,
    since: unknown
  ): Promise<QbitSendPlanCoin[]>
  /** The id of `psbt`'s transaction on `chain` (`qbitBroadcastIdentityOf`). */
  txidOf(psbt: Psbt, chain: ChainType): string
  /** Where `txid` stands on `chain`; throws when the explorer gives no answer. */
  lifecycle(chain: ChainType, txid: string): Promise<'confirmed' | 'pending' | 'gone'>
  /** What spends each output of `txid` on `chain`, in output order; throws without an answer. */
  spenders(chain: ChainType, txid: string): Promise<(string | undefined)[]>
  /**
   * Transaction `txid` on `chain` as the explorer reports it: the outpoint
   * each of its inputs spends, its txid lower-case; its outputs, in output
   * order, each script as lower-case hex; and its fee. Throws without an
   * answer, or when the answer names another transaction. Of the rest only
   * the inputs and the fee are checked, each input's txid 64 hex digits and
   * output index a safe integer, and the fee a non-negative safe integer
   * (the store refuses any other in `paidBy`), or it throws; the outputs'
   * values and scripts are taken as the explorer gives them.
   */
  transaction(chain: ChainType, txid: string): Promise<QbitSendPlanSpenderRead>
  /**
   * Read and check the funding transaction of every one of `inputs`, inputs
   * the plan is about to sign for `address` on `chain`, riding out the
   * explorer's server errors, until `signal` aborts or its deadline passes,
   * which grows with the funding transactions it looks up
   * (`qbitSpendCheckDeadlineMs`) (`checkQbitSpendInputs`). An input spending
   * an output of one of `ownTransactions`, the plan's own merges by txid
   * with their outputs in order, is checked against it with no lookup.
   * Rejects with an error whose `problem` names the cause when an input
   * fails, and with `signal`'s reason once it aborts.
   */
  checkSpendInputs(
    chain: ChainType,
    address: string,
    inputs: readonly { txid: string; vout: number; satoshis: number; scriptPk: string }[],
    ownTransactions: ReadonlyMap<string, readonly { value: number; script: string }[]>,
    signal: AbortSignal
  ): Promise<void>
  /**
   * The wallet's broadcast of raw transaction `rawtx`, `txid` on `chain`,
   * under `hold` when the plan holds every input it spends, and, with
   * `replaces`, as the replacement of an earlier version of the step that
   * may still be in the network (see `QbitSendPlanReplacement`).
   */
  broadcast(params: {
    chain: ChainType
    rawtx: string
    txid: string
    hold: QbitSendPlanHold | undefined
    replaces?: QbitSendPlanReplacement
  }): Promise<QbitBroadcastResult>
  /**
   * Hold an auto-lock that falls due while the plan signs, as a page's
   * signing does, for at most a ceiling derived from `estimatedSigningMs`,
   * the time the plan's remaining signatures are expected to take. Returns
   * the function that ends the hold.
   */
  holdAutoLock(estimatedSigningMs: number): () => void
  /**
   * Tell every wallet page that plan `planId` changed
   * (`BUS_METHODS.QBIT_SEND_PLAN_CHANGED`), naming the engine's run
   * (`QbitSendPlanEngine.backgroundId`), which `revision` is of.
   */
  announce(planId: string, revision: number): void
  /**
   * Plan `planId` was just stored `completed` over a revision that was not:
   * the network accepted its payment, or the plan found it, or what paid in
   * its place. Called once for each such write, once it landed and after the
   * holds followed it and the pages heard of it, whether or not those
   * failed. Must not throw.
   */
  completed(planId: string): void
  /** After a signing: refresh the account's signature counter on display. */
  afterSigning(address: string): Promise<void>
  /**
   * What the wallet named by wallet removal record `id` is now, judged from
   * the keyring as storage holds it (see `QbitSendPlanEngine.endPlansOf`):
   * `removed`, its wallet gone for good; `stays`, its wallet still there;
   * `forgotten`, no record stored under `id` any more; or nothing while
   * that cannot be told, the wallet locked, or the record's removal under
   * way or of an outcome storage may not show yet.
   */
  judgeRemoval(id: string): 'removed' | 'stays' | 'forgotten' | undefined
  /** Forget wallet removal record `id` on disk; rejects when storage refuses, the record staying. */
  forgetRemoval(id: string): Promise<void>
}

export interface QbitSendPlanTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export interface QbitSendPlanEngineOptions {
  host: QbitSendPlanEngineHost
  /** Read when used, so a module that has not loaded a service yet is not asked for it. */
  store: () => QbitSendPlanStore
  guard: () => QbitSendGuardService
  keyring: () => QbitSendPlanKeyring
  now?: () => number
  timers?: QbitSendPlanTimers
  /** Logs a failure the engine recovers from; never given plan contents. */
  log?: (message: string, error?: unknown) => void
}

/** A validated `QbitSendPlanPrepareParams`. */
export interface QbitSendPlanRequest {
  to: string
  target: QbitSendPlanTarget
  feeRate: number
  /** Absent when the request names none: true for a new plan, the open plan's for a revision. */
  enableRBF?: boolean
  memo?: string
  memos?: string[]
  revise?: QbitSendPlanRevision
}

/**
 * The boundary check of a plan's request, shared by prepare and by start,
 * which checks the request a draft was made from again. Throws for a
 * request the UI port should never carry: not an object; `to` not a
 * string (whether it pays a P2MR address of the active network is checked
 * against that network, as the ordinary send does); a target other than
 * an amount that `isQbitSendPlanAmount` accepts or everything; a fee rate
 * outside `assertQbitFeeRateWithinPolicy` (`null`, which is how NaN and
 * ±Infinity cross the port, included: it is never read as "the default");
 * `enableRBF` that is not a boolean; a memo that is not a string, or memos
 * that are not strings; and a revision that is not of a plan id and a
 * known kind.
 */
export function readQbitSendPlanRequest(params: unknown): QbitSendPlanRequest {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new TypeError('Qbit send plan request must be an object')
  }
  const { to, target, feeRate, enableRBF, memo, memos, revise } = params as Partial<
    Record<keyof QbitSendPlanPrepareParams, unknown>
  >
  if (typeof to !== 'string' || to.length === 0) throw new Error('Invalid address.')
  const { kind, amount } = (target ?? {}) as { kind?: unknown; amount?: unknown }
  let readTarget: QbitSendPlanTarget
  if (kind === 'everything') {
    readTarget = { kind: 'everything' }
  } else if (kind === 'amount') {
    if (!isQbitSendPlanAmount(amount)) {
      throw new RangeError(`amount must be a safe integer >= ${QBIT_P2MR_DUST}`)
    }
    readTarget = { kind: 'amount', amount }
  } else {
    throw new RangeError("target must be { kind: 'amount', amount } or { kind: 'everything' }")
  }
  assertQbitFeeRateWithinPolicy(feeRate)
  if (enableRBF !== undefined && typeof enableRBF !== 'boolean') {
    throw new TypeError('enableRBF must be a boolean')
  }
  if (memo !== undefined && typeof memo !== 'string') throw new TypeError('memo must be a string')
  if (
    memos !== undefined &&
    (!Array.isArray(memos) || memos.some((item: unknown) => typeof item !== 'string'))
  ) {
    throw new TypeError('memos must be a list of strings')
  }
  let readRevise: QbitSendPlanRevision | undefined
  if (revise !== undefined) {
    const { planId, kind: reviseKind } = (revise ?? {}) as { planId?: unknown; kind?: unknown }
    if (typeof planId !== 'string' || !PLAN_ID.test(planId)) {
      throw new TypeError('revise.planId must be a plan id')
    }
    if (
      reviseKind !== 'replan' &&
      reviseKind !== 'raise_merge_fee' &&
      reviseKind !== 'raise_payment_fee'
    ) {
      throw new TypeError('revise.kind is not a known revision')
    }
    readRevise = { planId, kind: reviseKind }
  }
  return {
    to,
    target: readTarget,
    feeRate,
    ...(enableRBF !== undefined ? { enableRBF } : {}),
    ...(memo !== undefined ? { memo } : {}),
    ...(memos !== undefined ? { memos: [...(memos as string[])] } : {}),
    ...(readRevise ? { revise: readRevise } : {}),
  }
}

/** A signature batch open for the steps left to sign. */
interface PlanBatch {
  id: string
  /** By step txid: its entry and the figures it was approved with. */
  entries: Map<string, { index: number; budget: QbitSignatureBudgetImpact }>
}

/**
 * The signature figures the user approved in this session, by a start (its
 * review's) or a continue (`QbitSendPlanEngine.readApproval`), and what the
 * plan's own signings took since, which every batch opened later in the
 * session (after a lock closed the last one, or for a continue's signing)
 * must account for exactly (see `assertContinues`).
 */
interface PlanApproval {
  /** The key's signatures left when the figures were approved. */
  remainingBefore: number
  limit: number
  /** By step txid: the signatures it needed and those cached, when approved. */
  entries: Map<string, { required: number; cached: number }>
  /**
   * Counter units the plan's own signings took since the approval, as the
   * keyring reported them: every input signed anew (not served from the
   * signature cache), by the steps signed to the end and by the signings
   * cut short alike.
   */
  spent: number
  /**
   * Signings cut short with an input in flight since `spent` was last read
   * against the counter: each may have taken one unit more than it
   * reported, since the keyring takes an input's unit before it makes that
   * input's signature. A signing the keyring stopped before an input (its
   * abort) took none.
   */
  unreported: number
}

/** A challenge the page confirmed for one step, to sign it under. */
interface PageChallenge {
  stepTxid: string
  risk: NonNullable<QbitSignatureBudgetImpact['restoredFloorRisk']>
}

/** What the engine keeps of a plan in this service-worker session. */
interface PlanSession {
  hold: QbitSendPlanHold | undefined
  /** Signing is authorised in this session: by start or continue, never by a restart. */
  authorised: boolean
  batch: PlanBatch | undefined
  /**
   * The figures the user approved; without them no batch opens and the plan
   * signs nothing (see `QbitSendPlanEngine.reopenBatch`).
   */
  approval: PlanApproval | undefined
  /**
   * A continue authorised signing and its figures are still to be read: at
   * the plan's next advance with the wallet unlocked, before anything else
   * is done for it (see `QbitSendPlanEngine.readApproval`).
   */
  approvalDue: boolean
  pageChallenge: PageChallenge | undefined
  /** Whether the account's key signs under restored-floor confirmations. */
  restoredFloor: boolean
  /** Raw signed merges by txid, for re-sends: memory only, never stored. */
  signedMerges: Map<string, string>
  signing: { step: number; signed: number; total: number } | undefined
  /**
   * By step txid: the most inputs a signing of it reached in this session,
   * all of them once it signed, so the view's count never goes back when a
   * lock cuts a signing short and the transaction is signed again.
   */
  reached: Map<string, number>
  stop: AbortController | undefined
  releaseAutoLock: (() => void) | undefined
  running: Promise<void> | undefined
  rerun: boolean
  /** View changes shown since record revision `tickRevision`. */
  ticks: number
  tickRevision: number
  lastViewKey: string | undefined
  /** Written once in this session before anything else (see `adopt`). */
  adopted: boolean
  restoreConflict: boolean
  /**
   * By txid: when it was last dispatched or found in the network. A lookup
   * that began before then and missed it says nothing of it (see `noteMiss`).
   */
  seen: Map<string, number>
  /**
   * By txid: the run of lookups that have missed it since it was last
   * dispatched or found, as when the first and the latest of them were
   * read (see `provenAbsent`).
   */
  missed: Map<string, { since: number; last: number }>
  /**
   * By txid: the last lifecycle read of it (the one begun last), and when it
   * was made, `state` undefined when it had no answer. A read within
   * `QBIT_SEND_PLAN_TICK_MS` of it is answered from here (see `lookup`).
   */
  lookups: Map<string, { at: number; state: 'confirmed' | 'pending' | 'gone' | undefined }>
  /**
   * By txid: the lifecycle reads of it that are out, in the order they
   * began, each until it lands; a pass makes none beside them (see
   * `readLifecycle`).
   */
  reading: Map<string, Set<Promise<'confirmed' | 'pending' | 'gone' | undefined>>>
  /** By txid: the last outspends read of it, as `lookups` keeps lifecycle reads. */
  outspends: Map<string, { at: number; spenders: (string | undefined)[] | undefined }>
  /**
   * By txid: what the last read of a transaction found spending an input of
   * the payment gave (`identifySpender`), and when: its inputs, its outputs
   * and its fee, which never change, or `undefined` when it had no answer or
   * did not list an input the transaction was found spending, which is read
   * again a tick later at the earliest, or at once with `fresh`.
   */
  spenderReads: Map<string, { at: number; read: QbitSendPlanSpenderRead | undefined }>
  /** By merge txid: sends proven not sent so far, and when the next may go. */
  notSent: Map<string, { attempts: number; nextAt: number }>
  /** Round-robin positions of the throttled reads of a waiting plan. */
  outspendsCursor: number
  confirmedCursor: number
  /**
   * Round-robin position of the reads of what spends the payment's inputs,
   * by a paused plan or a completed one whose named transaction is gone.
   */
  paymentInputsCursor: number
  /**
   * When a round of afresh reads of the merges the payment spends, made
   * immediately before a dispatch of the payment (see `stepSending`), last
   * went without an answer: the next round waits a tick, so a plan that
   * cannot read them keeps no read loop going.
   */
  mergesUnreadAt: number | undefined
  /**
   * When the last pass over the merges sent, made while the plan signs,
   * ended: the next waits a tick after it, whichever signature it runs
   * beside (see `followSentMerges`).
   */
  sentMergesReadAt: number | undefined
  /**
   * The pass over the merges sent that is under way, if any: one at a time.
   * A signature ends without waiting for it; every other lookup of the plan
   * waits for it to end first (`lookup`), and so do `halt` and `idle`.
   */
  sentMergesPass: Promise<void> | undefined
  /**
   * How many lookups are waiting for the pass under way to end: while any
   * is, the pass starts no further read (`reconcileSentMerges`).
   */
  sentMergesPassWaiters: number
  /**
   * The inputs (outpoint keys) of the plan's steps that this session has
   * checked in one pass before it signed anything of them (see
   * `checkPlanInputs`): the inputs of every step at its first signature,
   * and those a revision or a restart brings in, at the first signature
   * after it. Each step's own check before its signature is made anyway; an
   * input that fails one leaves the set as its plan pauses, with every other
   * input of the same funding transaction (`forgetCheckedInputs`), so the
   * pass reads them again before anything more is signed.
   */
  checkedInputs: Set<string>
  /**
   * Settled when the first signing of a start passed its checks (true),
   * the advance ended before that (false), or the keyring refused the
   * page's confirmation (rejected); see `start`.
   */
  firstSigning: { resolve: (passed: boolean) => void; reject: (error: unknown) => void } | undefined
  /**
   * The challenge the page confirmed for the plan's first signature was let
   * go of before that signature checked it: a lock cleared it, or a signing
   * stopped short released it (see `begin`).
   */
  pageChallengeGone: boolean
  /**
   * The start is being undone, or is about to be (its first signing ended
   * with the page's challenge gone): nothing more is done or written for
   * the plan, so the record stays the one the start wrote.
   */
  undoing: boolean
  /**
   * The plan's start was undone with nothing of it signed or sent: the
   * revision that start wrote, whose record goes, then its holds; every
   * advance tries again until both have, as long as the stored record is
   * still that revision (see `removeUndone`).
   */
  removing: number | undefined
  /**
   * A start is writing the plan and has not authorised its signing yet:
   * nothing adopts or advances the plan until `begin` hands it over, so a
   * page's read in between cannot take the new plan for one a restart
   * left (see `adopt`).
   */
  starting: boolean
  /**
   * How many continues are writing the resumed plan and have not authorised
   * its signing yet: nothing advances the plan until none is, so no advance
   * finds it signing unauthorised and pauses it again (see `continue`). A
   * count, since pages can continue at once, and one that finds nothing to
   * continue ends while another still writes.
   */
  continuing: number
  /**
   * How many cancels of the plan are under way: counted before a cancel
   * awaits anything, until it has written the plan or found nothing to
   * cancel. Meanwhile no merge leaves (see `dispatch`): one being written
   * ahead as the cancel starts would otherwise go once its write is
   * through, the cancel's own write still in flight. A count, since pages
   * can cancel at once.
   */
  cancels: number
}

/** The session's state a revision's start replaced, which undoing it puts back. */
type PlanSessionState = Pick<
  PlanSession,
  | 'authorised'
  | 'approval'
  | 'approvalDue'
  | 'pageChallenge'
  | 'restoredFloor'
  | 'signedMerges'
  | 'reached'
  | 'notSent'
  | 'adopted'
  | 'restoreConflict'
>

/** A revision's start in flight: the plan it replaces, and everything held across the swap. */
interface PlanRevisionStart {
  /** The stored record the revision replaced, as it was. */
  replaced: QbitSendPlanRecord
  before: PlanSessionState
  /** What the plan holds until the start settles: the old plan's holds and every outpoint of the new one. */
  held: QbitOutpoint[]
}

/**
 * What a prepare, a start or a continue of an account began under: the
 * engine's generation, which every reset moves on, and how many times the
 * account's plans had been ended (`QbitSendPlanEngine.endPlansOf`). Once
 * either has moved on, or while an ending of the account's plans is under
 * way, the work has lost (`QbitSendPlanEngine.lost`): it keeps, writes,
 * holds and authorises nothing more.
 */
interface WorkTicket {
  generation: number
  /** The account, as `accountKeyOf` names it. */
  account: string
  endings: number
}

/** What `QbitSendPlanEngine.endPlansOf` did with the plans of a removed wallet's accounts. */
export interface QbitSendPlanEnding {
  /** The plans ended, as a cancel ends one: gone, or cancelling until a merge's outcome is known. */
  ended: string[]
  /** Those of them whose payment may already be in the network: their record and holds went all the same. */
  mayHaveBeenSent: string[]
  /**
   * Only when something of the accounts is left stored, a storage write
   * having been refused: the plans not ended, and the entries the store
   * cannot read that were not dropped, by id (`QBIT_SEND_PLAN_UNREADABLE_ID`
   * for an entry without a readable one); or, with `storeUnavailable`,
   * neither, the store answering nothing. What is left is held back until a
   * later attempt ends it (see `QbitSendPlanEngine.endPlansOf`).
   */
  notEnded?: { plans: string[]; unreadable: string[]; storeUnavailable?: true }
}

/**
 * What a wallet removal's ending left (`QbitSendPlanEnding.notEnded`), as
 * every wallet page is told of it once the removal completes
 * (BUS_METHODS.QBIT_SEND_PLANS_NOT_ENDED): how many plans and entries the
 * store cannot read, and whether the store answered nothing. Numbers and a
 * flag only, which cross the JSON port as they are.
 */
export interface QbitSendPlansNotEndedNotice {
  plans: number
  unreadable: number
  storeUnavailable: boolean
}

/** `notEnded` as a wallet page is told of it (`QbitSendPlansNotEndedNotice`). */
export function qbitSendPlansNotEndedNotice(
  notEnded: QbitSendPlanEnding['notEnded']
): QbitSendPlansNotEndedNotice {
  return {
    plans: notEnded?.plans.length ?? 0,
    unreadable: notEnded?.unreadable.length ?? 0,
    storeUnavailable: notEnded?.storeUnavailable === true,
  }
}

/** The warning that `count` plans of a removed wallet were ended though their payment may be in the network. */
export function qbitSendPlansMayHavePaidNote(count: number): string {
  return `${count} send plan(s) of the removed wallet may have paid already`
}

/**
 * The warning naming what an ending left (`QbitSendPlanEnding.notEnded`),
 * which is held back until it is ended, after a restart too (see
 * `QbitSendPlanEngine.endPlansOf`).
 */
export function qbitSendPlansNotEndedNote(
  notEnded: NonNullable<QbitSendPlanEnding['notEnded']>
): string {
  const left = notEnded.storeUnavailable
    ? 'the plan store cannot be read'
    : `${notEnded.plans.length} plan(s), ${notEnded.unreadable.length} entr(ies) the store cannot read`
  return `Send plans of the removed wallet not ended yet (${left}): held back until they are ended`
}

/** The warning that a wallet removal's record could not be forgotten: its accounts stay held back. */
export const QBIT_SEND_PLAN_REMOVAL_KEPT_NOTE =
  'A wallet removal’s record of its send plans could not be forgotten: its accounts stay held back, and it is tried again'

/**
 * How long after the `refusals`th refusal in a row a write is tried again:
 * `QBIT_SEND_PLAN_TICK_MS` times 2 to the power `refusals - 1`, at most 32
 * times it (8 minutes). So the tries come 15, 45, 105, 225 and 465 seconds
 * after the first refusal, then every 8 minutes. For the forgetting of a
 * removal record whose wallet is gone (`QbitSendPlanEngine.settleRemovals`)
 * and for the wallet's settling of a removal of unknown outcome.
 */
export function qbitSendPlanRetrySpacing(refusals: number): number {
  return QBIT_SEND_PLAN_TICK_MS * 2 ** Math.min(Math.max(refusals, 1) - 1, 5)
}

/**
 * A wallet removal's record, as the engine follows it (see
 * `QbitSendPlanEngine.endPlansOf`): the accounts whose plans the removal
 * ends, by `accountKeyOf`, and what became of its wallet once that is known.
 */
interface RemovalRecord {
  accounts: ReadonlySet<string>
  /**
   * `removed`: the wallet is gone, and the plans of the accounts are ended,
   * then the record forgotten once nothing of them is left. `stays`: the
   * wallet is there still, and the record is forgotten, nothing ended.
   * Unset while that is not known: nothing is ended or forgotten.
   */
  wallet?: 'removed' | 'stays'
}

/** The warning that nothing an ending left is left any more. */
export const QBIT_SEND_PLANS_ENDED_NOW_NOTE =
  'Send plans of the removed wallet that were not ended are ended now'

/** A reviewed plan waiting for start; memory only. */
interface PlanDraft {
  draftId: string
  /** What the prepare that made it began under; its start goes on under the same. */
  ticket: WorkTicket
  /** Which prepare made it, in the order prepares began: an account's newest wins (see `keepNewDraft`). */
  sequence: number
  planId: string
  chain: ChainType
  account: { address: string; pubkey: string }
  request: QbitSendPlanRequest
  target: 'amount' | 'everything'
  amount: number
  change: number
  feeRate: number
  steps: QbitSendPlanStepRecord[]
  carried: QbitSendPlanCarriedStep[]
  paidFee: number
  /** The earlier versions of the payment a raise of its fee keeps; none for a new plan or a replan. */
  earlierPayments: QbitSendPlanPaymentVersion[]
  /** The engine's bookkeeping a fee raise keeps for the steps it keeps; none for a new plan or a replan. */
  extra?: Record<string, unknown>
  revise: { planId: string; revision: number } | undefined
  batch: PlanBatch
  approval: PlanApproval
  pageChallenge: PageChallenge | undefined
  restoredFloor: boolean
  expiresAt: number
  timer: unknown
  review: QbitSendPlanReview
}

/** The outcome of one unit of an advance: more to do now, or nothing until something changes. */
type StepOutcome = 'again' | 'idle'

/** A transaction as the explorer reports it (see `QbitSendPlanEngineHost.transaction`). */
export interface QbitSendPlanSpenderRead {
  inputs: QbitOutpoint[]
  outputs: { script: string; value: number }[]
  fee: number
}

/**
 * A transaction the explorer shows spending an input of a plan's payment:
 * `spender`, and `outpoint`, the input as `outpointKey` writes it.
 */
interface PaymentInputSpend {
  spender: string
  outpoint: string
}

/** What a transaction spending an input of a plan's payment is to the plan (see `identifySpender`). */
type SpenderIdentity =
  | { kind: 'payment' }
  | { kind: 'version'; version: QbitSendPlanPaymentVersion }
  | { kind: 'recipient'; paidBy: QbitSendPlanPaidBy }
  | { kind: 'elsewhere' }

/**
 * The key a plan of `account` signs with, lower-case: its P2MR key, or the
 * account's own when that is empty, as the ordinary send reads it. Prepare
 * builds the plan with it and start checks the draft against it.
 */
function planPubkeyOf(account: Account): string {
  const p2mrPubkey = account.p2mr?.pubkey ?? ''
  return (p2mrPubkey.length > 0 ? p2mrPubkey : account.pubkey).toLowerCase()
}

/**
 * The key of `address` on `chain` that drafts and starts are kept under:
 * one of each per account and network.
 */
function accountKeyOf(chain: ChainType, address: string): string {
  return `${chain}:${address}`
}

/** The network of an account named by `accountKeyOf`. */
function chainOfAccountKey(account: string): ChainType {
  return account.slice(0, account.indexOf(':')) as ChainType
}

/** The address of an account named by `accountKeyOf`. */
function addressOfAccountKey(account: string): string {
  return account.slice(account.indexOf(':') + 1)
}

/**
 * Whether `entry`, which the store cannot read, could be the plan of the
 * account of `address` on `chain`: what it names of an account, its network,
 * its address, both or neither, is that account's. Plans are filed by network
 * and address (`QbitSendPlanStore`), and an address belongs to one of the
 * three plan networks only (`QBIT_CHAINS`: mainnet's P2MR addresses begin
 * `qb1`, testnet4's `tq1`, regtest's `qbrt1`), so an entry naming another
 * network or another address is no plan of the account.
 */
function couldBePlanOf(entry: QbitSendPlanUnreadable, chain: ChainType, address: string): boolean {
  return (
    (entry.chain === undefined || entry.chain === chain) &&
    (entry.address === undefined || entry.address === address)
  )
}

/**
 * The one of `accounts` whose entry `entry` is, which the store cannot read:
 * the account it is filed under, by network and address, or the account of
 * the address it names without a network, which it can be the plan of alone
 * (`couldBePlanOf`). Nothing for an entry naming no address, which may be
 * the plan of any account of its network or of any network.
 */
function accountOfEntry(
  entry: QbitSendPlanUnreadable,
  accounts: ReadonlySet<string>
): string | undefined {
  if (entry.address === undefined) return undefined
  if (entry.chain !== undefined) {
    const account = accountKeyOf(entry.chain, entry.address)
    return accounts.has(account) ? account : undefined
  }
  for (const account of accounts) {
    if (addressOfAccountKey(account) === entry.address) return account
  }
  return undefined
}

/** `items[index]`, which the caller knows is there; a broken invariant throws. */
function at<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new Error('Qbit send plan step is missing')
  return item
}

function outpointKey(outpoint: QbitOutpoint): string {
  return `${outpoint.txid}:${outpoint.vout}`
}

/**
 * The outputs of `record`'s own merges, by txid, as its record holds them:
 * each pays its one output, of `outputValue`, to the account's own script.
 * A merge's stored bytes are bound to that record before the merge is
 * signed (`checkQbitSendPlanStepPsbt`), and the payment, the one step that
 * spends merges, is signed after them, so an input spending one is checked
 * against what was signed, with no lookup and no decoding of stored PSBTs.
 */
function qbitSendPlanOwnOutputs(
  record: QbitSendPlanRecord,
  keys: { scriptPubKey: Uint8Array }
): Map<string, { value: number; script: string }[]> {
  const script = bytesToHex(keys.scriptPubKey)
  const own = new Map<string, { value: number; script: string }[]>()
  for (const step of record.steps) {
    if (step.kind === 'merge' && step.outputValue !== undefined) {
      own.set(step.txid.toLowerCase(), [{ value: step.outputValue, script }])
    }
  }
  return own
}

/** The pause of an error that is a failed check of inputs, by its cause; none otherwise. */
function inputCheckPauseOf(error: unknown): QbitSendPlanPauseReason | undefined {
  const problem =
    error !== null && typeof error === 'object'
      ? (error as { problem?: unknown }).problem
      : undefined
  return typeof problem === 'string' &&
    Object.prototype.hasOwnProperty.call(INPUT_CHECK_PAUSES, problem)
    ? INPUT_CHECK_PAUSES[problem as QbitSpendInputProblem]
    : undefined
}

/**
 * Take every input of the funding transaction a failed check of inputs names
 * (`QbitSpendInputCheckError`: its `txid`) out of what `session` has checked
 * in one pass (`PlanSession.checkedInputs`), so the next pass reads them
 * again: a failure of the whole transaction (it is gone, cannot be read, or
 * the answer is another transaction's) names only its first output there,
 * and no other output of it is any better known.
 */
function forgetCheckedInputs(session: PlanSession, failure: unknown): void {
  const named =
    failure !== null && typeof failure === 'object' ? (failure as { txid?: unknown }) : undefined
  const txid = named?.txid
  if (typeof txid !== 'string' || txid === '') return
  const spent = `${txid.toLowerCase()}:`
  for (const key of session.checkedInputs) {
    if (key.toLowerCase().startsWith(spent)) session.checkedInputs.delete(key)
  }
}

/** The error behind `error` (`Error.cause`), or `error` itself. */
function errorCause(error: unknown): unknown {
  const cause =
    error !== null && typeof error === 'object' ? (error as { cause?: unknown }).cause : undefined
  return cause ?? error
}

function randomHex(bytes: number): string {
  const values = new Uint8Array(bytes)
  globalThis.crypto.getRandomValues(values)
  return [...values].map(value => value.toString(16).padStart(2, '0')).join('')
}

function figuresOf(budget: QbitSignatureBudgetImpact): QbitSignatureBudgetImpact {
  return {
    required: budget.required,
    cached: budget.cached,
    remainingBefore: budget.remainingBefore,
    remainingAfter: budget.remainingAfter,
    limit: budget.limit,
  }
}

function paymentOf(record: QbitSendPlanRecord): QbitSendPlanStepRecord {
  return at(record.steps, record.steps.length - 1)
}

function mergesOf(record: QbitSendPlanRecord): QbitSendPlanStepRecord[] {
  return record.steps.slice(0, -1)
}

/** `record` with step `txid` changed by `change`, as a new record to put. */
function withStep(
  record: QbitSendPlanRecordInput,
  txid: string,
  change: (step: QbitSendPlanStepRecord) => QbitSendPlanStepRecord
): QbitSendPlanRecordInput {
  return { ...record, steps: record.steps.map(step => (step.txid === txid ? change(step) : step)) }
}

/** A step moved to `status`, keeping the signed PSBT only a payment needs from 'signed' on. */
function stepWithStatus(
  step: QbitSendPlanStepRecord,
  status: QbitSendPlanStepRecord['status'],
  signedPsbtHex?: string
): QbitSendPlanStepRecord {
  const next: QbitSendPlanStepRecord = { ...step, status }
  delete next.signedPsbtHex
  const bytes = signedPsbtHex ?? step.signedPsbtHex
  if (step.kind === 'payment' && status !== 'planned' && bytes !== undefined) {
    next.signedPsbtHex = bytes
  }
  return next
}

/** A merge's inputs, which it spends, and its output 0, which the payment spends. */
function mergeOutput(step: QbitSendPlanStepRecord): QbitOutpoint {
  return { txid: step.txid, vout: 0 }
}

/**
 * Whether `merge` is a replacement whose earlier version confirmed instead:
 * it can never be in the network, so it is never signed or sent, and the
 * payment built on it is void.
 */
function isVoid(merge: QbitSendPlanStepRecord): boolean {
  return merge.replaces?.confirmed === true
}

/** The earlier version `merge` replaces while either may still confirm. */
function pendingReplaced(
  merge: QbitSendPlanStepRecord
): NonNullable<QbitSendPlanStepRecord['replaces']> | undefined {
  return merge.replaces && !merge.replaces.confirmed ? merge.replaces : undefined
}

/** The plan's replacement that `merge` is, as the send guard admits one (see `QbitSendPlanReplacement`). */
function replacementOf(merge: QbitSendPlanStepRecord): QbitSendPlanReplacement | undefined {
  const replaced = pendingReplaced(merge)
  return replaced ? { replaces: replaced.txid, outputCount: 1 } : undefined
}

/**
 * What `record` needs held now. While the plan is open: the inputs of every
 * merge that has not confirmed (a confirmed spend needs no reservation, and
 * the guard's recent spends are bounded), output 0 of every merge and, while
 * a raised merge or the version it replaced may still confirm, of that
 * version too, the outputs the payment spends directly, and the inputs of
 * every carried merge; for a void replacement, only the output of the
 * version that confirmed instead. Once completed: the payment's inputs
 * until the transaction the plan names is seen confirmed (its payment step
 * `confirmed`, see `stepCompleted`), the plan is dismissed, or it reopens
 * and holds what it holds then. While cancelling: only the inputs of merges
 * whose outcome is unknown.
 */
function desiredHolds(record: QbitSendPlanRecord): Set<string> {
  const held = new Set<string>()
  const addInputs = (inputs: readonly { txid: string; vout: number }[]): void => {
    for (const input of inputs) held.add(outpointKey(input))
  }
  if (record.phase === 'completed') {
    const payment = paymentOf(record)
    if (payment.status !== 'confirmed') addInputs(payment.inputs)
    return held
  }
  if (record.phase === 'cancelling') {
    for (const merge of mergesOf(record)) {
      if (merge.status === 'unknown') addInputs(merge.inputs)
    }
    for (const item of record.carried ?? []) {
      if (item.status === 'unknown') addInputs(item.inputs)
    }
    return held
  }
  const confirmedOnce = mergeConfirmedTimes(record)
  for (const merge of mergesOf(record)) {
    if (isVoid(merge)) {
      // Its earlier version confirmed and spent the inputs for good: that
      // version's output is the plan's funds now, for the replan to spend.
      held.add(`${merge.replaces?.txid ?? ''}:0`)
      continue
    }
    if (merge.status !== 'confirmed' && confirmedOnce[merge.txid] === undefined) {
      addInputs(merge.inputs)
    }
    held.add(outpointKey(mergeOutput(merge)))
    // Until the replacement or the version it replaces has confirmed,
    // either may: both outputs stay held.
    const replaced = pendingReplaced(merge)
    if (replaced) held.add(`${replaced.txid}:0`)
  }
  // A void merge's output can never exist: the payment built on it is void.
  const voidOutputs = new Set(
    mergesOf(record)
      .filter(isVoid)
      .map(merge => `${merge.txid}:0`)
  )
  addInputs(paymentOf(record).inputs.filter(input => !voidOutputs.has(outpointKey(input))))
  for (const item of record.carried ?? []) addInputs(item.inputs)
  return held
}

/**
 * Whether `record` failed the checks of what its transactions are (see
 * `signStep` and `stepSending`): paused `unreadable`, or cancelling after
 * such a pause, which keeps it. Such a plan stays so until its deletion
 * ends it: no write takes it out of that state (see
 * `QbitSendPlanEngine.mutate`), so nothing of it is signed, sent or sent
 * again, it shows nothing of what it states (`QbitSendPlanEngine.viewOf`),
 * and its cancel is the one thing it offers (`actionsOf`).
 */
function failedItsChecks(record: Pick<QbitSendPlanRecordInput, 'phase' | 'pause'>): boolean {
  return (
    (record.phase === 'paused' || record.phase === 'cancelling') &&
    record.pause?.reason === 'unreadable'
  )
}

/** The pause reason of a stored record as the shared type names it; unknown text reads as interrupted. */
function pauseReasonOf(record: QbitSendPlanRecord): QbitSendPlanPauseReason | undefined {
  if (record.phase !== 'paused' || !record.pause) return undefined
  return (
    PAUSE_REASONS.has(record.pause.reason) ? record.pause.reason : 'interrupted'
  ) as QbitSendPlanPauseReason
}

/**
 * Whether a transaction of `record`, or one that a fee raise replaced and
 * that may still confirm, has been sent or may be in the network
 * (`QbitSendPlanView.sent`): a step that is unknown, in the network or
 * confirmed; a merge that replaces an earlier version, which was in the
 * network when it was replaced (until that version is proven absent, when
 * the step forgets it); a carried merge; fees an earlier version of the
 * plan paid for merges it sent that are, or may still be, in the network or
 * confirmed (`paidFee`, which a carried merge proven absent leaves); or a
 * version of the payment that may still confirm (`paymentVersionMayConfirm`).
 * A step proven not sent is `planned` or `signed` again, and counts for
 * nothing.
 */
function sentAnything(record: QbitSendPlanRecord): boolean {
  return (
    record.steps.some(
      step =>
        step.status === 'unknown' ||
        step.status === 'broadcast' ||
        step.status === 'confirmed' ||
        step.replaces !== undefined
    ) ||
    (record.carried ?? []).length > 0 ||
    (record.paidFee ?? 0) > 0 ||
    paymentVersionMayConfirm(record)
  )
}

/** Whether the payment may be in the network, after which nothing of the plan can be cancelled. */
function paymentMayBeSent(record: QbitSendPlanRecord): boolean {
  const status = paymentOf(record).status
  return status === 'unknown' || status === 'broadcast' || status === 'confirmed'
}

/**
 * Whether a cancel ends `record`: an open plan whose payment cannot be in
 * the network yet and no version of whose payment may still confirm
 * (`paymentVersionMayConfirm`), or one that failed the checks of what its
 * transactions are, whatever its payment's state, since nothing else ends
 * that one (see `failedItsChecks`).
 */
function cancellable(record: QbitSendPlanRecord): boolean {
  return (
    record.phase !== 'completed' &&
    (failedItsChecks(record) || (!paymentMayBeSent(record) && !paymentVersionMayConfirm(record)))
  )
}

/**
 * Whether a version of `record`'s payment whose bytes left the wallet may
 * still confirm though the plan does not count it as sent: the payment's own
 * or an earlier version's, one of whose broadcasts ended without a verdict
 * (`QbitSendPlanDispatch` `unknown`). Proven absent, such a version allows
 * the same inputs to be sent again, which cannot pay twice, never a replan
 * from other outputs, and the plan is never cancelled into nothing: a cancel
 * would stop tracking a version that may still pay the recipient, and free
 * its inputs for a second payment. While one may still confirm, neither is
 * offered; the plan offers Continue, which sends the same payment again,
 * whatever it paused for (see `actionsOf`), keeps every hold, and completes
 * once any version is found. A version stops counting once an input of the
 * payment is found spent by a transaction that is no version of it, or a
 * merge it spends is found unable to confirm (see `settlePaymentInputSpender`
 * and `sendMerge`); then no version can confirm. Removing the wallet or
 * resetting it ends such a plan all the same (see `endPlansOf`). Until the
 * plan completes, its view says so (`QbitSendPlanView.paymentMayConfirm`).
 *
 * A plan that a transaction made elsewhere ever completed (one that paid
 * the recipient the amount in the payment's place and is no version of it,
 * `paidBy`) counts that the same way, for good (`paidElsewhereSeen`): no
 * replan and no cancel until every input of its payment is spent by a
 * transaction found confirmed (see `QbitSendPlanEngine.reopenCompleted`).
 * Sending the same payment again (`dispatchedVersionMayConfirm`) is what
 * Continue offers only while the payment's own inputs are not known spent
 * elsewhere.
 */
function paymentVersionMayConfirm(record: QbitSendPlanRecord): boolean {
  return dispatchedVersionMayConfirm(record) || paidElsewhereSeen(record)
}

/**
 * Whether a version of `record`'s payment whose bytes left the wallet may
 * still confirm, its dispatch `unknown` (see `paymentVersionMayConfirm`).
 */
function dispatchedVersionMayConfirm(record: QbitSendPlanRecord): boolean {
  return (
    paymentOf(record).dispatch === 'unknown' ||
    (record.earlierPayments ?? []).some(version => version.dispatch === 'unknown')
  )
}

/**
 * Whether a plan paused for `reason` can no longer send its own payment
 * without a revision: an input of it is spent elsewhere (`outputs_spent`),
 * or a merge it spends was refused, or confirmed in its earlier version
 * instead (`merge_refused`, see `QbitSendPlanEngine.supersede`).
 */
function paymentCannotGo(reason: string | undefined): boolean {
  return reason === 'outputs_spent' || reason === 'merge_refused'
}

/**
 * The key under `extra` of the last transaction made elsewhere that paid
 * the recipient in the payment's place (see `paidElsewhereSeen`).
 */
const LAST_PAID_BY = 'lastPaidBy'

/**
 * Whether a transaction made elsewhere ever paid the recipient the amount
 * in `record`'s payment's place: the plan names one (`paidBy`), or keeps
 * the last one under `extra` (`lastPaidBy`), which it writes whenever it
 * names one and keeps while it names its own payment or a version, and
 * while it is paused. Only the rule lets it go: the transaction the plan
 * names found confirmed, a reopening `outputs_spent` once every input of
 * the payment is spent by a transaction found confirmed, or the record's
 * end (see `QbitSendPlanEngine.reopenCompleted`). An entry that cannot be
 * read counts all the same: storage damage fails safe.
 */
function paidElsewhereSeen(record: QbitSendPlanRecord): boolean {
  return record.paidBy !== undefined || (record.extra !== undefined && LAST_PAID_BY in record.extra)
}

/**
 * The last transaction made elsewhere that paid the recipient in `record`'s
 * payment's place, as `extra` keeps it: what the plan needs to name it
 * again, read as the store checks `paidBy` (a txid of 64 lower-case hex
 * digits that is no version of the payment, an amount of at least 1, a fee
 * of at least 0). Undefined when there is none, or when the entry cannot be
 * read so, never a throw: a plan names no transaction from such an entry,
 * and keeps the state all the same (`paidElsewhereSeen`).
 */
function lastPaidByOf(record: QbitSendPlanRecord): QbitSendPlanPaidBy | undefined {
  const value: unknown = record.extra?.[LAST_PAID_BY]
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { txid, amount, fee } = value as { txid?: unknown; amount?: unknown; fee?: unknown }
  const count = (item: unknown, min: number): item is number =>
    typeof item === 'number' && Number.isSafeInteger(item) && item >= min
  if (typeof txid !== 'string' || !/^[0-9a-f]{64}$/.test(txid)) return undefined
  const versions = [
    paymentOf(record).txid,
    ...(record.earlierPayments ?? []).map(item => item.txid),
  ]
  if (versions.includes(txid) || !count(amount, 1) || !count(fee, 0)) return undefined
  return { txid, amount, fee }
}

/**
 * `record` keeping `paidBy` as the last transaction made elsewhere that
 * paid in its payment's place (see `paidElsewhereSeen`); none lets that go.
 */
function withLastPaidBy(
  record: QbitSendPlanRecordInput,
  paidBy: QbitSendPlanPaidBy | undefined
): QbitSendPlanRecordInput {
  const extra: Record<string, unknown> = { ...(record.extra ?? {}) }
  if (paidBy === undefined) delete extra[LAST_PAID_BY]
  else extra[LAST_PAID_BY] = { txid: paidBy.txid, amount: paidBy.amount, fee: paidBy.fee }
  const next: QbitSendPlanRecordInput = { ...record, extra }
  if (Object.keys(extra).length === 0) delete next.extra
  return next
}

/** Whether the bytes of a version of `record`'s payment ever left the wallet. */
function paymentDispatched(record: QbitSendPlanRecord): boolean {
  return paymentOf(record).dispatch !== undefined || (record.earlierPayments ?? []).length > 0
}

/** `record`'s payment as an earlier version of it, once a raise builds it again. */
function paymentVersionOf(record: QbitSendPlanRecord): QbitSendPlanPaymentVersion | undefined {
  const payment = paymentOf(record)
  if (payment.dispatch === undefined) return undefined
  return {
    txid: payment.txid,
    unsignedPsbtHex: payment.unsignedPsbtHex,
    vsize: payment.vsize,
    fee: payment.fee,
    feeRate: payment.feeRate,
    amount: record.amount,
    change: record.change,
    dispatch: payment.dispatch,
  }
}

/** The phase a plan resumes in once nothing stops it: what its steps still need. */
function resumedPhase(record: QbitSendPlanRecord): 'signing' | 'waiting' | 'sending' {
  const payment = paymentOf(record)
  if (
    mergesOf(record).some(merge => merge.status === 'planned' && !isVoid(merge)) ||
    payment.status === 'planned'
  ) {
    return 'signing'
  }
  return mergesOf(record).every(merge => merge.status === 'confirmed') ? 'sending' : 'waiting'
}

/**
 * What the user may do with `record` now; see `QbitSendPlanAction`. `slow`
 * is whether a merge has stayed unconfirmed for long (`slowMergeOf`): only
 * then may a merge's fee be raised, and only while the plan writes nothing
 * by itself, so that a raise the view offers can be started on the plan
 * it was reviewed on.
 */
function actionsOf(
  record: QbitSendPlanRecord,
  unlocked: boolean,
  slow = false
): QbitSendPlanAction[] {
  const actions: QbitSendPlanAction[] = []
  if (record.phase === 'completed') return ['dismiss']
  // A plan that failed the checks of what its transactions are stores what
  // this wallet did not make (see `signStep`): nothing but its cancel ends
  // it, so that is offered while it is paused, whatever its payment's
  // state, and nothing else ever is.
  if (failedItsChecks(record)) return record.phase === 'paused' ? ['cancel'] : []
  const reason = pauseReasonOf(record)
  // Nothing revises a plan whose payment may be in the network: a revision
  // would stop tracking a payment the network may hold.
  const revisable = !paymentMayBeSent(record) && record.phase !== 'cancelling'
  // A version of the payment that may still confirm is tracked until it
  // confirms or can no longer confirm: no replan, no cancel.
  const versionMayConfirm = paymentVersionMayConfirm(record)
  // A payment refused without a readable reason may have been refused for
  // its fee: a raise is offered as for one refused for its fee, and only
  // when the plan can keep one more version of its payment and a rate a
  // page can send builds another payment, paying more (see `paymentRaiseOf`).
  if (paymentFeeRaiseAsked(record) && paymentRaiseOf(record).ok) {
    actions.push('raise_payment_fee')
  }
  // While a version of the payment may still confirm, whatever the plan
  // paused for, Continue is the way on that cannot pay twice: the same
  // merges and the same payment, sent again. Continue authorises signing,
  // which only the user at an unlocked wallet gives: never while it is
  // locked, whatever the plan paused for (see `QbitSendPlanEngine.continue`).
  // Only a version whose own inputs are not known spent elsewhere can go
  // again: one the plan forgot, while another transaction that paid the
  // recipient may still confirm, is not offered (`paymentVersionMayConfirm`).
  if (
    unlocked &&
    reason !== undefined &&
    (CONTINUABLE.has(reason) || (revisable && dispatchedVersionMayConfirm(record)))
  ) {
    actions.push('continue')
  }
  // Never a replan while a version of the payment may still confirm: a
  // replan pays from other outputs, and both could confirm.
  if (revisable && reason !== undefined && REPLANNABLE.has(reason) && !versionMayConfirm) {
    actions.push('replan')
  }
  // A merge's fee is raised while the plan waits for its merges, or is
  // paused for anything but a lock (a plan paused by a lock signs on by
  // itself after the unlock). A signing writes the plan with every merge it
  // sends, and a raise starts only on the revision its review read; and a
  // signing looks up the merges it has sent only for what confirmed or was
  // seen (`reconcileSentMerges`), so the version a merge replaced is settled
  // only once the plan waits or pauses.
  const settled = record.phase === 'waiting' || (record.phase === 'paused' && reason !== 'locked')
  // Once the payment's bytes left the wallet its inputs never change, so
  // every version of it spends the same ones and at most one confirms: a
  // merge's fee is no longer raised, which would build the payment on the
  // replacement's output. So too once a transaction made elsewhere paid
  // the recipient in the payment's place (`paidElsewhereSeen`): the payment
  // conflicts with it on an input they both spend.
  if (
    revisable &&
    slow &&
    settled &&
    mergeFeeRaisable(record) &&
    !paymentDispatched(record) &&
    !paidElsewhereSeen(record)
  ) {
    actions.push('raise_merge_fee')
  }
  // A cancel would stop tracking a version of the payment that may still
  // confirm, and free its inputs for a second payment (see `cancellable`).
  if (revisable && !versionMayConfirm) actions.push('cancel')
  return actions
}

/**
 * Whether `record` paused on its payment's fee, with nothing that stands
 * against a revision (see `actionsOf`): the network refused the payment for
 * its fee, or without a readable reason, which may be for it. A raise of
 * the payment's fee is offered then only when one can be made
 * (`paymentRaiseOf`); one asked for when it cannot is refused with the
 * reason (see `QbitSendPlanEngine.prepareFeeRaise`).
 */
function paymentFeeRaiseAsked(record: QbitSendPlanRecord): boolean {
  const reason = pauseReasonOf(record)
  return (
    !paymentMayBeSent(record) &&
    record.phase !== 'cancelling' &&
    (reason === 'payment_fee_too_low' ||
      (reason === 'payment_refused' && record.pause?.unexplained === true))
  )
}

/**
 * Whether a raise of `record`'s payment's fee can be made, and from what
 * rate: the lowest a page can send at which it builds another payment that
 * pays more (`paymentRaiseRate`), or why none can. `actionsOf` offers the
 * raise, and `QbitSendPlanEngine.prepareFeeRaise` prices one, only on a
 * rate, so neither goes where the other cannot. A plan that keeps as many
 * earlier versions of its payment as it can takes no raise more, whatever
 * its funds (`fee_raise_limit_reached`, see `paymentRaiseLimitReached`);
 * otherwise none is made when no rate a page can send makes the payment pay
 * more (`fee_not_raisable`).
 */
function paymentRaiseOf(
  record: QbitSendPlanRecord
):
  | { ok: true; rate: number }
  | { ok: false; reason: 'fee_raise_limit_reached' | 'fee_not_raisable' } {
  if (paymentRaiseLimitReached(record)) return { ok: false, reason: 'fee_raise_limit_reached' }
  const rate = paymentRaiseRate(record)
  return rate === undefined ? { ok: false, reason: 'fee_not_raisable' } : { ok: true, rate }
}

/**
 * The earlier versions of `record`'s payment that a raise of its fee keeps:
 * those the plan keeps now, then the payment itself once its bytes left the
 * wallet, since whichever version confirms is the payment.
 */
function earlierPaymentsAfterRaise(record: QbitSendPlanRecord): QbitSendPlanPaymentVersion[] {
  const replaced = paymentVersionOf(record)
  return [...(record.earlierPayments ?? []), ...(replaced ? [replaced] : [])]
}

/**
 * Whether a raise of `record`'s payment's fee would keep more earlier
 * versions of its payment than a plan can (`QBIT_SEND_PLAN_MAX_EARLIER_PAYMENTS`,
 * past which the store refuses the plan): its fee has been raised as many
 * times as a plan allows. The same payment can still be sent again, or the
 * plan cancelled, as `actionsOf` offers.
 */
function paymentRaiseLimitReached(record: QbitSendPlanRecord): boolean {
  return earlierPaymentsAfterRaise(record).length > QBIT_SEND_PLAN_MAX_EARLIER_PAYMENTS
}

/** The most any version of `record`'s payment pays as fee: the payment's own, or an earlier version's. */
function highestPaymentFee(record: QbitSendPlanRecord): number {
  return Math.max(
    paymentOf(record).fee,
    ...(record.earlierPayments ?? []).map(version => version.fee)
  )
}

/**
 * The lowest rate a page can send, in hundredths of a bit/vB, at which a
 * raise of `record`'s payment's fee builds another payment that pays more
 * than every version of it so far (`lowestQbitSendPlanPaymentRaiseRate`,
 * over the payment's own inputs, for its target and its outputs, as
 * `QbitSendPlanEngine.prepareFeeRaise` prices it). Undefined when none can:
 * a payment for an amount without change already pays as fee everything its
 * inputs hold above the amount, whatever the rate, and priced again is the
 * very transaction it was; a large payment whose change is just above dust
 * cannot pay the fee of any higher rate in hundredths; and so too when the
 * payment's transaction cannot be read, as no raise could build on it.
 */
function paymentRaiseRate(record: QbitSendPlanRecord): number | undefined {
  const payment = paymentOf(record)
  try {
    const keys = qbitSendPlanAccountKeys(record.account.pubkey)
    const { memoOutputs } = qbitSendPlanPaymentTerms(payment.unsignedPsbtHex, record.change)
    const shape: QbitSendPlanRevisionShape = {
      paymentOutputScriptLengths: [
        qbitSendPlanAddressScript(record.chain, record.recipient).length,
        ...memoOutputs.map(output => output.scriptPubKey.length),
      ],
      accountScriptLength: keys.scriptPubKey.length,
      leafScriptLength: keys.leafScript.length,
      controlBlockLength: keys.controlBlock.length,
    }
    return lowestQbitSendPlanPaymentRaiseRate(
      shape,
      payment.inputs.reduce((total, input) => total + input.satoshis, 0),
      payment.inputs.length,
      record.target === 'everything'
        ? { kind: 'everything' }
        : { kind: 'amount', amount: record.amount },
      record.feeRate,
      highestPaymentFee(record)
    )
  } catch {
    return undefined
  }
}

/**
 * Whether a merge of `record` is in the network unconfirmed, so a revision
 * can replace it with one paying a higher fee, and nothing of the plan
 * stands against one: no merge is void.
 */
function mergeFeeRaisable(record: QbitSendPlanRecord): boolean {
  const merges = mergesOf(record)
  return merges.some(merge => merge.status === 'broadcast') && !merges.some(isVoid)
}

/**
 * Whether a merge of `record` has stayed unconfirmed for long: accepted by
 * the network more than `QBIT_SEND_PLAN_SLOW_MERGE_MS` ago and not
 * confirmed since, as the record last saw it. The view says so
 * (`QbitSendPlanView.slowMerge`) when it offers the raise (see `actionsOf`).
 */
function slowMergeOf(record: QbitSendPlanRecord, now: number): boolean {
  const times = mergeBroadcastTimes(record)
  return mergesOf(record).some(merge => {
    const broadcastAt = times[merge.txid]
    return (
      merge.status === 'broadcast' &&
      broadcastAt !== undefined &&
      now - broadcastAt > QBIT_SEND_PLAN_SLOW_MERGE_MS
    )
  })
}

/**
 * A time by merge txid that the engine keeps in `extra` under `key`, as
 * stored: anything but a non-negative safe integer is left out.
 */
function mergeTimes(
  record: Pick<QbitSendPlanRecord, 'extra'>,
  key: 'mergeBroadcastAt' | 'mergeConfirmedAt'
): Record<string, number> {
  const value = record.extra?.[key]
  const times: Record<string, number> = {}
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return times
  for (const [txid, at] of Object.entries(value as Record<string, unknown>)) {
    if (typeof at === 'number' && Number.isSafeInteger(at) && at >= 0) times[txid] = at
  }
  return times
}

/** When each merge was first seen accepted. */
function mergeBroadcastTimes(record: QbitSendPlanRecord): Record<string, number> {
  return mergeTimes(record, 'mergeBroadcastAt')
}

/**
 * When each merge was first seen confirmed. Its inputs were let go of then,
 * and are never held again: a reorganisation that takes it out again
 * leaves them spent by it, and its bytes go out again without the plan's
 * hold.
 */
function mergeConfirmedTimes(record: QbitSendPlanRecord): Record<string, number> {
  return mergeTimes(record, 'mergeConfirmedAt')
}

/** When the plan was cancelled, as engine bookkeeping in `extra`. */
function cancelledAt(record: QbitSendPlanRecord): number | undefined {
  const value = record.extra?.['cancelledAt']
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function withExtra(
  record: QbitSendPlanRecordInput,
  changes: Record<string, unknown>
): QbitSendPlanRecordInput {
  return { ...record, extra: { ...(record.extra ?? {}), ...changes } }
}

/**
 * `record` without carried merge `txid`, which is proven absent: the fee it
 * would have paid comes off `paidFee`, which counts only the fees of merges
 * an earlier version of the plan sent that are, or may still be, in the
 * network or confirmed.
 */
function withoutAbsentCarried(record: QbitSendPlanRecord, txid: string): QbitSendPlanRecordInput {
  const item = (record.carried ?? []).find(candidate => candidate.txid === txid)
  const next: QbitSendPlanRecordInput = {
    ...record,
    carried: (record.carried ?? []).filter(candidate => candidate.txid !== txid),
  }
  if (item) {
    const paidFee = Math.max(0, (record.paidFee ?? 0) - item.fee)
    if (paidFee > 0) next.paidFee = paidFee
    else delete next.paidFee
  }
  return next
}

/** The figures of a failed broadcast a pause may show: never a URL or a payload. */
function refusalDetail(result: QbitBroadcastResult): string | undefined {
  if (result.success) return undefined
  return sanitizeQbitBroadcastDetail(result.detail ?? result.reason)
}

function errorDetail(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return message ? sanitizeQbitBroadcastDetail(message) : undefined
}

function errorCode(error: unknown): unknown {
  return error !== null && typeof error === 'object'
    ? (error as { code?: unknown }).code
    : undefined
}

function isStoreConflict(error: unknown): boolean {
  return (
    error instanceof QbitSendPlanStoreError &&
    (error.code === 'stale_revision' || error.code === 'not_found')
  )
}

/** Thrown when a budget no longer continues the approval it was opened under. */
class QbitSendPlanBudgetChangedError extends Error {
  constructor() {
    super('The signature budget changed since the plan was approved')
    this.name = 'QbitSendPlanBudgetChangedError'
  }
}

/** Thrown when a batch would open in a session that holds no approval to continue. */
class QbitSendPlanNotApprovedError extends Error {
  constructor() {
    super('The signatures this plan still needs are not approved in this session')
    this.name = 'QbitSendPlanNotApprovedError'
  }
}

/**
 * The approval of `steps` at the fresh figures `inputs` hold for them, in
 * the same order: what the user approves when they start or continue the
 * plan, nothing taken since.
 */
function approvalOf(
  steps: readonly QbitSendPlanStepRecord[],
  inputs: readonly { approvedBudget: QbitSignatureBudgetImpact }[]
): PlanApproval {
  const first = at(inputs, 0).approvedBudget
  return {
    remainingBefore: first.remainingBefore,
    limit: first.limit,
    entries: new Map(
      steps.map((step, index) => {
        const budget = at(inputs, index).approvedBudget
        return [step.txid, { required: budget.required, cached: budget.cached }]
      })
    ),
    spent: 0,
    unreported: 0,
  }
}

function newSession(): PlanSession {
  return {
    hold: undefined,
    authorised: false,
    batch: undefined,
    approval: undefined,
    approvalDue: false,
    pageChallenge: undefined,
    restoredFloor: false,
    signedMerges: new Map(),
    signing: undefined,
    reached: new Map(),
    stop: undefined,
    releaseAutoLock: undefined,
    running: undefined,
    rerun: false,
    ticks: 0,
    tickRevision: 0,
    lastViewKey: undefined,
    adopted: false,
    restoreConflict: false,
    seen: new Map(),
    missed: new Map(),
    lookups: new Map(),
    reading: new Map(),
    outspends: new Map(),
    spenderReads: new Map(),
    notSent: new Map(),
    outspendsCursor: 0,
    confirmedCursor: 0,
    paymentInputsCursor: 0,
    mergesUnreadAt: undefined,
    sentMergesReadAt: undefined,
    sentMergesPass: undefined,
    sentMergesPassWaiters: 0,
    checkedInputs: new Set(),
    firstSigning: undefined,
    pageChallengeGone: false,
    undoing: false,
    removing: undefined,
    continuing: 0,
    cancels: 0,
    starting: false,
  }
}

/**
 * The engine of send plans (issue #188): it prepares and prices a plan,
 * reserves its outputs, signs every transaction, broadcasts the merges,
 * waits for them to confirm, broadcasts the payment, and carries the plan
 * through a closed popup, a lock, a restart and an update.
 *
 * The plan lives in the plan store, the one source of truth: every unit of
 * work re-reads its record and writes through the store's revision check, so
 * a stale unit of work never overwrites newer state, and one `advance` runs
 * per plan at a time (a call while one runs coalesces into one more). What
 * the store does not keep is this session's: the guard's hold (restored from
 * the store at start-up), signed merges (signed again if lost: same inputs
 * and outputs, so the same id), the authorisation to sign (given by start
 * and continue, never by a restart) and the signing's progress.
 *
 * Every broadcast is written ahead: the step is stored `unknown` before its
 * bytes leave, and goes back to `planned` (merge) or `signed` (payment) only
 * when the broadcast path proves it was not sent. A step whose stored status
 * does not prove it absent is looked up before it is signed or sent again.
 */
export class QbitSendPlanEngine {
  private readonly host: QbitSendPlanEngineHost
  private readonly storeOf: () => QbitSendPlanStore
  private readonly guardOf: () => QbitSendGuardService
  private readonly keyringOf: () => QbitSendPlanKeyring
  private readonly now: () => number
  private readonly timers: QbitSendPlanTimers
  private readonly log: (message: string, error?: unknown) => void
  private readonly sessions = new Map<string, PlanSession>()
  private readonly drafts = new Map<string, PlanDraft>()
  /** How many prepares began, for `PlanDraft.sequence`. */
  private prepares = 0
  /** The start under way for an account, by `chain:address`: one at a time (see `start`). */
  private readonly starts = new Map<
    string,
    { draftId: string; result: Promise<QbitSendPlanStartResult> }
  >()
  /** The continues under way for an account, by `chain:address` (see `continue`). */
  private readonly continues = new Map<string, Set<Promise<unknown>>>()
  /**
   * By `chain:address`: how many times the account's plans were ended
   * (`endPlansOf`), and how many endings of them are under way.
   */
  private readonly endings = new Map<string, { count: number; underWay: number }>()
  /**
   * The accounts an ending left something of, a storage write having been
   * refused (`endPlansOf`): each keeps one ending more under way, so nothing
   * of it is signed, broadcast or advanced and no work begins for it, until
   * an attempt at a later kick finds nothing of it left (`endLeftOver`).
   */
  private readonly endingsLeft = new Set<string>()
  /**
   * The records of wallet removals not forgotten yet, by id
   * (`removalRecorded`, `restoreRemovals`): each holds its accounts back
   * until it is forgotten on disk (see `endPlansOf`).
   */
  private readonly removals = new Map<string, RemovalRecord>()
  /** The accounts that stored removal records this version cannot read name: held back for good. */
  private removalsUnreadable = new Set<string>()
  /**
   * The accounts the removal records hold back (`holdForRemovals`), each
   * keeping one ending more under way, as `endingsLeft` does.
   */
  private readonly removalHeld = new Set<string>()
  /**
   * The removal records storage refused to forget, by id: how many times in
   * a row, and when the next try is due (`settleRemovals`).
   */
  private readonly removalsRefused = new Map<string, { refusals: number; retryAt: number }>()
  /** The attempt under way to end what endings left, if one is (`endLeftOver`). */
  private endingLeftOver: Promise<void> | undefined = undefined
  /** What endings left, as last reported or logged (`leftKey`): an attempt logs only a change. */
  private endingsLeftNoted = ''
  /** By network: how many wallet removals hold it (see `holdNetworksIfIdle`). */
  private readonly networkHolds = new Map<ChainType, number>()
  private timer: unknown = undefined
  private started = false
  /** Whether `restore` has run: what `resume` runs again. */
  private restored = false
  /** How many resets are under way (`halt` to `resume`): while any is, nothing of a plan runs. */
  private halts = 0
  /**
   * Whether the store may still hold orphaned plans, those of a wallet whose
   * keys are gone (see `keysErased`): until it is known to hold none,
   * nothing of a plan runs, whatever `resume` is called, and their erase is
   * tried again.
   */
  private keysGone = false
  /**
   * Whether a keyring reset threw (`keyringResetFailed`) and what storage
   * holds of the vault, and so whether the keys are gone, has not been read
   * yet: until it is, nothing of a plan runs, and it is read again.
   */
  private keysUnknown = false
  /** The timer of the next attempt to settle the stopped plans (`settleLater`). */
  private eraseTimer: unknown = undefined
  /** Plans a discard made readable, being held again (`takeUpMadeReadable`): a reset waits for them. */
  private readonly takingUp = new Set<Promise<void>>()
  /** Moves on with every reset: a loop of an earlier generation stops at its next step. */
  private generation = 0
  /**
   * Names this run of the background in every view and every announcement
   * (`QbitSendPlanView.backgroundId`): random, and new with every engine,
   * which a start of the service worker makes as it reads the stored plans
   * again. A page orders views by revision within one run only.
   */
  readonly backgroundId = randomHex(16)

  constructor(options: QbitSendPlanEngineOptions) {
    this.host = options.host
    this.storeOf = options.store
    this.guardOf = options.guard
    this.keyringOf = options.keyring
    this.now = options.now ?? Date.now
    this.timers = options.timers ?? {
      setTimeout: (callback, ms): unknown => setTimeout(callback, ms),
      clearTimeout: (handle): void => clearTimeout(handle as ReturnType<typeof setTimeout>),
    }
    this.log = options.log ?? ((): void => undefined)
  }

  private get store(): QbitSendPlanStore {
    return this.storeOf()
  }

  private get guard(): QbitSendGuardService {
    return this.guardOf()
  }

  private get keyring(): QbitSendPlanKeyring {
    return this.keyringOf()
  }

  /**
   * Hold again what every stored plan held before the service worker
   * started, before anything can spend: run once the store has loaded, and
   * again after a reset that failed. A plan whose outputs something else
   * holds too is held in full all the same, and pauses `outputs_spent` the
   * first time it is advanced. A spend the guard recorded for one of the
   * plan's own transactions is no such thing: after a failed reset the
   * guard still has what the plan's own broadcasts recorded (the inputs of
   * a merge that confirmed, which its hold had let go of), while a spend
   * recorded for any other transaction still pauses it.
   *
   * A wallet that keeps no keys has no plans: what the store holds then was
   * left by a reset that erased the keys and not the plans, and a signed
   * payment among them needs no key to go out. Those are erased here, never
   * held, and stay stopped until the erase succeeds (see `keysErased`).
   */
  async restore(): Promise<void> {
    if (this.orphanedPlansStored()) {
      this.restored = true
      await this.eraseOrphanedPlans()
      if (this.orphanedPlansStored()) {
        this.settleLater()
        return
      }
    }
    const restoration = await this.guard.restorePlanHolds(this.store.planHolds())
    this.restored = true
    this.keepRestoration(restoration)
    const unreadable = this.store.unreadable()
    if (unreadable.document !== undefined || unreadable.plans.length > 0) {
      this.log(
        `Qbit send plans unreadable by this version: ${
          unreadable.document ? 'the whole document' : `${unreadable.plans.length} plan(s)`
        }`
      )
    }
  }

  /**
   * Keep what a restore of plans' holds gave (`restorePlanHolds`): each
   * plan's hold, and, for a plan whose outputs something else holds too or
   * spent, a conflict it pauses `outputs_spent` for at its next advance,
   * unless every such conflict is a spend recorded for one of its own
   * transactions (see `restore`).
   */
  private keepRestoration(restoration: QbitSendPlanHoldRestoration): void {
    for (const [planId, hold] of restoration.holds) this.session(planId).hold = hold
    for (const { planId, conflicts } of restoration.conflicts) {
      const own = this.ownTxidsOf(planId)
      const foreign = conflicts.some(
        conflict =>
          conflict.kind !== 'recent_spend' ||
          conflict.spender === undefined ||
          !own.has(conflict.spender)
      )
      if (foreign) this.session(planId).restoreConflict = true
    }
  }

  /** Start advancing the stored plans: once the background has started. */
  startAdvancing(): void {
    this.started = true
    this.kickAll()
  }

  /** The wallet locked: drafts go, and signing stops before its next signature. */
  onLock(): void {
    for (const draft of [...this.drafts.values()]) this.dropDraft(draft)
    for (const [planId, session] of this.sessions) {
      session.stop?.abort()
      // A lock closed every signature batch and every challenge.
      session.batch = undefined
      if (session.pageChallenge) session.pageChallengeGone = true
      session.pageChallenge = undefined
      this.endAutoLockHold(session)
      if (this.started) this.refreshView(planId)
    }
  }

  /**
   * The wallet unlocked: a plan paused by a lock in this session goes on by
   * itself, and the figures of a continue that a lock kept from being read
   * are read before it does anything else (`readApproval`). A plan of
   * another network is not advanced now, and the key may sign there before
   * it is: such a continue of it approves no figures, and its next
   * signature waits for another continue. Each removal record storage
   * refused to forget is tried again now (`settleRemovals`).
   */
  onUnlock(): void {
    if (!this.started) return
    // Every removal record storage refused to forget is tried at this kick,
    // whenever its next try was due (`settleRemovals`).
    for (const refused of this.removalsRefused.values()) refused.retryAt = this.now()
    const chain = this.host.activeChain()
    for (const [planId, session] of this.sessions) {
      if (session.approvalDue && this.storedChainOf(planId) !== chain) session.approvalDue = false
      this.refreshView(planId)
    }
    this.kickAll()
  }

  /**
   * Every transaction stored plan `planId` sent or may send: each version of
   * each merge (the earlier one a raise replaced included), each merge an
   * earlier version of the plan carried, and each version of the payment.
   * None when the plan cannot be read.
   */
  private ownTxidsOf(planId: string): Set<string> {
    let record: QbitSendPlanRecord | undefined
    try {
      record = this.store.get(planId)
    } catch {
      return new Set()
    }
    if (!record) return new Set()
    return new Set([
      ...record.steps.flatMap(step => [step.txid, ...(step.replaces ? [step.replaces.txid] : [])]),
      ...(record.carried ?? []).map(item => item.txid),
      ...(record.earlierPayments ?? []).map(version => version.txid),
    ])
  }

  /** The network stored plan `planId` is on, or nothing when it cannot be read. */
  private storedChainOf(planId: string): ChainType | undefined {
    try {
      return this.store.get(planId)?.chain
    } catch {
      return undefined
    }
  }

  /**
   * Forget everything in memory: drafts go, signing stops, and sessions and
   * the timers go; an advance of an earlier generation stops at its next
   * step. `halt` starts with this when the wallet is reset.
   */
  reset(): void {
    this.generation += 1
    for (const draft of [...this.drafts.values()]) this.dropDraft(draft)
    for (const session of this.sessions.values()) {
      session.stop?.abort()
      this.endAutoLockHold(session)
      if (session.batch) this.keyring.releaseP2mrPsbtSigningBatches([session.batch.id])
      this.firstSigningFailed(session, undefined)
    }
    this.sessions.clear()
    if (this.timer !== undefined) this.timers.clearTimeout(this.timer)
    this.timer = undefined
    if (this.eraseTimer !== undefined) this.timers.clearTimeout(this.eraseTimer)
    this.eraseTimer = undefined
  }

  /**
   * The wallet is about to be reset: stop every plan before anything else
   * is, and resolve once nothing of a plan is under way. From here until
   * `resume`, nothing of a plan is signed, broadcast, written or held:
   * drafts go and signing stops (`reset`); no advance, read, prepare,
   * start, continue or cancel of a plan begins; and an advance, start or
   * continue under way loses at its next step (an advance broadcasts
   * nothing more, see `mayBroadcast`), and has ended when this resolves, as
   * has the holding again of plans a discard made readable, which lets go
   * of what it held (`takeUpMadeReadable`), and a pass over a signing
   * plan's merges sent (`followSentMerges`), which starts no read once this
   * has begun. So nothing a plan did before the reset outlives it: the
   * store and the guard are reset after this.
   */
  async halt(): Promise<void> {
    this.halts += 1
    const underWay = [
      ...[...this.sessions.values()].map(session => session.running),
      ...[...this.sessions.values()].map(session => session.sentMergesPass),
      ...[...this.starts.values()].map(start => start.result),
      ...[...this.continues.values()].flatMap(continues => [...continues]),
      ...this.takingUp,
      this.endingLeftOver,
    ].filter((work): work is Promise<unknown> => work !== undefined)
    this.reset()
    await Promise.allSettled(underWay)
  }

  /**
   * The reset `halt` stopped the plans for has erased the wallet's keys,
   * and a stored signed payment needs none to go out: from here no stored
   * plan goes on again, whichever step of the reset fails next. Until the
   * store is known to hold no plan, nothing of one runs, whatever `resume`
   * is called, and the erase the reset makes next is tried again: at every
   * tick, by the next reset and at the next start (`restore`). Once the
   * store holds none, the engine goes on, for a wallet set up since too.
   */
  keysErased(): void {
    this.keysGone = true
    this.keysUnknown = false
  }

  /**
   * The keyring reset of the reset `halt` stopped the plans for threw. The
   * keyring service stores the erased vault before it changes memory, so
   * the keys may be gone from storage while memory still holds them, and a
   * restart would read storage: whether they are gone is read from there
   * when the reset resumes (`plansStayStopped`). While it cannot be read,
   * the stored plans stay stopped, and it is read again at every tick, or
   * settled by the next reset.
   */
  keyringResetFailed(): void {
    this.keysUnknown = true
  }

  /**
   * The reset `halt` stopped the plans for is over, or failed: once no
   * other reset is under way, the engine goes on from what is stored, as
   * at start-up (`restore`, then advancing, if it had): nothing after a
   * reset, and the plans as they are after one that failed, whose signing
   * waits for the user's continue. While the stored plans stay stopped
   * (`plansStayStopped`), it does not go on, and they are settled at the
   * next tick (`settleLater`).
   */
  async resume(): Promise<void> {
    this.halts = Math.max(0, this.halts - 1)
    if (this.halts > 0) return
    const generation = this.generation
    const stopped = await this.plansStayStopped()
    // A reset begun meanwhile decides at its own `resume`.
    if (this.generation !== generation || this.halts > 0) return
    if (stopped) this.settleLater()
    else await this.goOn()
  }

  /** Go on from what is stored, as at start-up: see `resume`. */
  private async goOn(): Promise<void> {
    // What work under way made of the sessions while halted is forgotten,
    // with whatever they took.
    for (const planId of [...this.sessions.keys()]) this.dropSession(planId)
    if (this.restored) {
      try {
        await this.restore()
      } catch (error) {
        this.log('Qbit send plans could not be held again after a reset', error)
      }
    }
    if (this.started) this.kickAll()
  }

  private halted(): boolean {
    return this.halts > 0 || this.keysGone || this.keysUnknown
  }

  /**
   * Whether the stored plans stay stopped: the store holds some, and their
   * keys are gone (`orphanedPlansStored`) or, after a keyring reset that
   * threw, whether they are cannot be read yet. That is read from storage,
   * as a restart reads it, never from memory alone, and an answer that
   * cannot be read is no answer: the plans stay stopped. Keeps `keysGone`
   * and `keysUnknown` so.
   */
  private async plansStayStopped(): Promise<boolean> {
    if (this.storeHoldsNothing()) {
      this.keysGone = false
      this.keysUnknown = false
      return false
    }
    if (this.keysUnknown) {
      const generation = this.generation
      let stored: boolean
      try {
        stored = await this.keyring.hasPersistedVault()
      } catch (error) {
        this.log('Whether a failed wallet reset erased the keys could not be read', error)
        return true
      }
      // A reset begun meanwhile reads it again at its own `resume`.
      if (this.generation !== generation) return true
      this.keysUnknown = false
      if (!stored) this.keysGone = true
    }
    return this.orphanedPlansStored()
  }

  /**
   * Whether the store may hold orphaned plans, which never go on: the keys
   * were erased (`keysErased`), or the wallet keeps none, and the store is
   * not known to hold no plan. Keeps `keysGone` so.
   */
  private orphanedPlansStored(): boolean {
    this.keysGone = !this.storeHoldsNothing() && (this.keysGone || !this.keysKept())
    return this.keysGone
  }

  /**
   * Whether the store is known to hold no plan, readable or not. One that
   * never loaded holds none this worker can read or advance: its plans are
   * judged once it loads, at the next start (`restore`).
   */
  private storeHoldsNothing(): boolean {
    try {
      const unreadable = this.store.unreadable()
      return (
        unreadable.document === undefined &&
        unreadable.plans.length === 0 &&
        this.store.list().length === 0
      )
    } catch (error) {
      return error instanceof QbitSendPlanStoreError && error.code === 'not_initialized'
    }
  }

  /**
   * Whether the wallet keeps its keys. A keyring that cannot tell is taken
   * to keep them: no plan is erased on a guess.
   */
  private keysKept(): boolean {
    try {
      return this.keyring.hasVault()
    } catch {
      return true
    }
  }

  /**
   * Erase every stored plan, readable or not, and, once the store is known
   * to hold none, let go of what each held: the orphaned plans (`keysGone`).
   * A failed erase is logged.
   */
  private async eraseOrphanedPlans(): Promise<void> {
    let held: string[] = []
    try {
      held = this.store.planHolds().map(entry => entry.planId)
    } catch {
      // A store that cannot be read names no hold.
    }
    try {
      await this.store.resetAllData()
    } catch (error) {
      if (!(error instanceof QbitSendPlanStoreError && error.code === 'not_initialized')) {
        this.log('Orphaned Qbit send plans could not be erased', error)
      }
    }
    if (!this.storeHoldsNothing()) return
    await Promise.allSettled(held.map(planId => this.guard.releasePlanOutpoints(planId)))
  }

  /**
   * Settle the stopped plans at the next tick (`settleStopped`). Never while
   * a reset is under way: its `resume` decides, and calls this again if they
   * stay stopped, so that the engine goes on once.
   */
  private settleLater(): void {
    if (this.eraseTimer !== undefined || this.halts > 0) return
    this.eraseTimer = this.timers.setTimeout(() => {
      this.eraseTimer = undefined
      this.settleStopped().catch(error =>
        this.log('Stopped Qbit send plans could not be settled', error)
      )
    }, QBIT_SEND_PLAN_TICK_MS)
  }

  /**
   * At a tick while the stored plans stay stopped: read whether their keys
   * are gone if that is not known, erase them if they are, and go on once
   * nothing keeps them stopped, or try again at the next tick.
   */
  private async settleStopped(): Promise<void> {
    if (!(this.keysGone || this.keysUnknown)) return
    const generation = this.generation
    let stopped = await this.plansStayStopped()
    if (stopped && this.keysGone && this.generation === generation) {
      await this.eraseOrphanedPlans()
      stopped = await this.plansStayStopped()
    }
    // A reset begun meanwhile decides at its own `resume`.
    if (this.generation !== generation || this.halts > 0) return
    if (stopped) this.settleLater()
    else await this.goOn()
  }

  /**
   * Resolves once no advance runs, nor a pass over a signing plan's merges
   * sent (`followSentMerges`), nor an attempt to end what endings left
   * (`endLeftOver`), for a caller that must see the engine settle.
   */
  async idle(): Promise<void> {
    for (;;) {
      const running = [
        ...[...this.sessions.values()].map(session => session.running),
        ...[...this.sessions.values()].map(session => session.sentMergesPass),
        this.endingLeftOver,
      ].filter((promise): promise is Promise<void> => promise !== undefined)
      if (running.length === 0) return
      await Promise.allSettled(running)
    }
  }

  /**
   * For a wallet removal that could not derive its accounts on `chains`:
   * whether anything of a plan is on them, under any account (a stored plan,
   * an entry the store cannot read, a draft, a start or a continue under
   * way), and, when nothing is, a hold on them until the function returned
   * releases it: no plan work begins on them meanwhile (`ticketFor`), and
   * work begun before, a prepare, keeps nothing (`lost`). The check and the
   * hold are one step, nothing awaited between them, so no plan can appear
   * on them from the check until the release. Nothing, and nothing held,
   * when something is on them: what the removal cannot name, it does not end.
   */
  holdNetworksIfIdle(chains: readonly ChainType[]): (() => void) | undefined {
    const held = [...new Set(chains)]
    if (this.anythingOn(new Set(held))) return undefined
    for (const chain of held) this.networkHolds.set(chain, (this.networkHolds.get(chain) ?? 0) + 1)
    let released = false
    return (): void => {
      if (released) return
      released = true
      for (const chain of held) {
        const count = (this.networkHolds.get(chain) ?? 1) - 1
        if (count > 0) this.networkHolds.set(chain, count)
        else this.networkHolds.delete(chain)
      }
    }
  }

  /** Whether anything of a plan is on `chains` now, under any account (see `holdNetworksIfIdle`). */
  private anythingOn(chains: ReadonlySet<ChainType>): boolean {
    try {
      if (this.store.list().some(record => chains.has(record.chain))) return true
      const unreadable = this.store.unreadable()
      // A document that cannot be read may hold a plan on any network.
      if (unreadable.document !== undefined) return true
      if (unreadable.plans.some(plan => this.unreadableOn(plan, chains))) return true
    } catch (error) {
      // A store that never loaded holds no plan; one that cannot be read may hold any.
      if (!(error instanceof QbitSendPlanStoreError && error.code === 'not_initialized'))
        return true
    }
    if ([...this.drafts.values()].some(draft => chains.has(draft.chain))) return true
    const underWay = [...this.starts.keys(), ...this.continues.keys()]
    return underWay.some(account => chains.has(chainOfAccountKey(account)))
  }

  /**
   * Whether `entry`, which the store cannot read, may be a plan on one of
   * `chains`: on the network it names; with no network, on every network
   * when it names no address either, else on the networks its address is a
   * P2MR address of, as the host checks a recipient's address
   * (`QbitSendPlanEngineHost.recipientScript`). Only an account of such a
   * network has that address: a readable plan's account address is the
   * address of the account's key on the plan's network, which the store
   * checks (`qbitSendPlanRecordKeys`), decoding it as a P2MR address the
   * same way.
   */
  private unreadableOn(entry: QbitSendPlanUnreadable, chains: ReadonlySet<ChainType>): boolean {
    if (entry.chain !== undefined) return chains.has(entry.chain)
    const address = entry.address
    if (address === undefined) return true
    return [...chains].some(chain => {
      try {
        this.host.recipientScript(chain, address)
        return true
      } catch {
        return false
      }
    })
  }

  /**
   * A ticket for work on the account of `address` on `chain` beginning now,
   * or nothing while its plans are being ended (`endPlansOf`) or a wallet
   * removal's record names it (`removalRecorded`): no work begins for an
   * account whose wallet is being removed.
   */
  private ticketFor(chain: ChainType, address: string): WorkTicket | undefined {
    if (this.halted() || this.networkHolds.has(chain)) return undefined
    const account = accountKeyOf(chain, address)
    const ending = this.endings.get(account)
    if (ending && ending.underWay > 0) return undefined
    return { generation: this.generation, account, endings: ending?.count ?? 0 }
  }

  /**
   * Whether work begun under `ticket` has lost: the engine was reset since,
   * or the account's plans were ended since or are being ended now. A wallet
   * removal's record that names the account (`removalHeld`) does not make
   * it lose: work begun before the record goes on, held back with the
   * account's plans, until the removal ends them or the record goes.
   */
  private lost(ticket: WorkTicket): boolean {
    if (ticket.generation !== this.generation || this.halted()) return true
    if (this.networkHolds.has(chainOfAccountKey(ticket.account))) return true
    const ending = this.endings.get(ticket.account)
    if (ending === undefined) return false
    const recorded = this.removalHeld.has(ticket.account) ? 1 : 0
    return ending.underWay - recorded > 0 || ending.count !== ticket.endings
  }

  /** Count `work`, a continue of `account`'s plan, as under way until it settles. */
  private trackContinue(account: string, work: Promise<unknown>): void {
    let running = this.continues.get(account)
    if (!running) {
      running = new Set()
      this.continues.set(account, running)
    }
    running.add(work)
    const settled = (): void => {
      const current = this.continues.get(account)
      current?.delete(work)
      if (current?.size === 0) this.continues.delete(account)
    }
    work.then(settled, settled)
  }

  // -- prepare ------------------------------------------------------------

  /**
   * Price a plan for the selected account on the active network and keep it
   * as a draft, which reserves nothing; see `QbitSendPlanPrepareResult`.
   */
  async prepare(params: unknown): Promise<QbitSendPlanPrepareResult> {
    // Before any await: a lock or a wallet's removal while a revision is
    // settled below leaves the read of the outputs keeping nothing.
    const since = this.host.beginOutputsRead()
    const request = readQbitSendPlanRequest(params)
    const chain = this.host.activeChain()
    if (!QBIT_CHAINS.has(chain)) throw new Error('Qbit send plans need a Qbit network')
    const account = this.planAccount()
    const keys = this.accountKeys(account)
    const recipientScript = this.host.recipientScript(chain, request.to)
    const askedMemoOutputs =
      request.memo !== undefined || request.memos !== undefined || !request.revise
        ? this.host.memoOutputs(request.memo, request.memos)
        : undefined
    const address = account.address
    const draftKey = accountKeyOf(chain, address)
    const refusal = (
      reason: Extract<QbitSendPlanPrepareResult, { ok: false }>['reason'],
      maxSendable = 0,
      unconfirmedSatoshis = 0
    ): QbitSendPlanPrepareResult => ({ ok: false, reason, maxSendable, unconfirmedSatoshis })

    // No plan is prepared for an account whose plans are being ended: its
    // wallet is being removed. While a removal's record names it, the
    // refusal says what holds it back.
    const ticket = this.ticketFor(chain, address)
    if (!ticket) {
      const recorded =
        !this.halted() && !this.networkHolds.has(chain) && this.removalHeld.has(draftKey)
      throw new Error(recorded ? QBIT_SEND_PLAN_REMOVAL_UNDER_WAY : QBIT_SEND_PLAN_ACCOUNT_REQUIRED)
    }
    // A plan is being started for the account: the draft being started
    // stays, and this prepare is refused.
    if (this.starts.has(draftKey)) return refusal('plan_open')
    // The account's newest prepare wins: the draft an earlier one left goes.
    const sequence = ++this.prepares
    const previousDraft = this.drafts.get(draftKey)
    if (previousDraft) this.dropDraft(previousDraft)

    if (this.unreadableFor(chain, address)) return refusal('plan_open')
    const existing = this.store.findOpen(chain, address)
    let revised: QbitSendPlanRecord | undefined
    if (request.revise) {
      revised = existing
      if (!revised || revised.id !== request.revise.planId) {
        throw new Error('The Qbit send plan to revise is not open')
      }
      if (paymentMayBeSent(revised)) {
        throw new Error('A Qbit send plan whose payment may be in the network cannot be revised')
      }
      this.assertOffered(revised, request.revise.kind)
      if (
        revised.recipient !== request.to ||
        revised.target !== request.target.kind ||
        (request.target.kind === 'amount' && revised.amount !== request.target.amount)
      ) {
        throw new Error('A revision pays the same recipient the same target')
      }
      revised = await this.settleBeforeRevision(revised)
      // What the lookups found may take the revision off the plan's actions.
      this.assertOffered(revised, request.revise.kind)
      // Never rebuilt while either version of a raised merge may be in the
      // network: a replan can carry one of them, not both.
      if (
        request.revise.kind === 'replan' &&
        mergesOf(revised).some(
          merge =>
            pendingReplaced(merge) !== undefined &&
            (merge.status === 'unknown' || merge.status === 'broadcast')
        )
      ) {
        return refusal('outputs_unavailable')
      }
    } else if (existing && existing.phase !== 'completed') {
      return refusal('plan_open')
    }
    // A revised plan keeps the open plan's memos and replaceability; a
    // request naming others is refused.
    let memoOutputs: P2mrTransactionOutput[]
    let enableRBF: boolean
    if (revised) {
      const kept = qbitSendPlanPaymentTerms(paymentOf(revised).unsignedPsbtHex, revised.change)
      if (askedMemoOutputs && !sameQbitSendPlanOutputs(askedMemoOutputs, kept.memoOutputs)) {
        throw new Error('A revision keeps the memo of the plan it revises')
      }
      if (request.enableRBF !== undefined && request.enableRBF !== kept.enableRBF) {
        throw new Error('A revision keeps the replaceability of the plan it revises')
      }
      memoOutputs = kept.memoOutputs
      enableRBF = kept.enableRBF
    } else {
      memoOutputs = askedMemoOutputs ?? []
      enableRBF = request.enableRBF ?? true
    }
    if (revised && request.revise && request.revise.kind !== 'replan') {
      return this.prepareFeeRaise({
        ticket,
        sequence,
        request,
        kind: request.revise.kind,
        chain,
        account,
        keys,
        recipientScript,
        memoOutputs,
        enableRBF,
        revised,
        refusal,
        since,
      })
    }

    let coins: QbitSendPlanCoin[]
    try {
      coins = await this.host.spendableOutputs(chain, account, revised?.id, since)
    } catch (error) {
      this.log('Qbit send plan could not read the account outputs', error)
      return refusal('outputs_unavailable')
    }
    if (revised) {
      // What the plan holds that it cannot spend again yet: the inputs of
      // merges that were sent, or may have been, and have not confirmed,
      // and of the merges it carries. Their outputs, while unconfirmed, are
      // what the planner reports as funds to wait for; so is an output of a
      // merge the record has not seen confirmed, whatever the listing says,
      // since the revision carries that merge and never spends its output.
      const busy = new Set<string>()
      const unsettled = new Set<string>()
      for (const merge of mergesOf(revised)) {
        if (merge.status !== 'confirmed') unsettled.add(merge.txid)
        const replaced = pendingReplaced(merge)
        if (replaced) unsettled.add(replaced.txid)
        if (merge.status === 'unknown' || merge.status === 'broadcast' || replaced) {
          for (const input of merge.inputs) busy.add(outpointKey(input))
        }
      }
      for (const item of revised.carried ?? []) {
        unsettled.add(item.txid)
        for (const input of item.inputs) busy.add(outpointKey(input))
      }
      coins = coins
        .filter(coin => !busy.has(`${coin.txid.toLowerCase()}:${coin.vout}`))
        .map(coin =>
          unsettled.has(coin.txid.toLowerCase()) && !coin.unconfirmed
            ? { ...coin, unconfirmed: true }
            : coin
        )
    }

    const shape = {
      paymentOutputScriptLengths: [
        recipientScript.length,
        ...memoOutputs.map(output => output.scriptPubKey.length),
      ],
      accountScriptLength: keys.scriptPubKey.length,
      leafScriptLength: keys.leafScript.length,
      controlBlockLength: keys.controlBlock.length,
      feeRate: request.feeRate,
    }
    const everything = (): number => {
      const best = planQbitSend({ ...shape, utxos: coins, target: { kind: 'everything' } })
      return best.ok ? best.payment.amount : best.maxSendable
    }
    if (!revised && request.target.kind === 'amount') {
      const ordinary = selectQbitP2mrSendCoins({
        utxos: coins,
        amount: request.target.amount,
        outputScriptLengths: shape.paymentOutputScriptLengths,
        changeScriptLength: keys.scriptPubKey.length,
        leafScriptLength: keys.leafScript.length,
        controlBlockLength: keys.controlBlock.length,
        feeRate: request.feeRate,
      })
      if (ordinary.ok) {
        const unconfirmed = coins.reduce(
          (total, coin) => total + (coin.unconfirmed ? coin.satoshis : 0),
          0
        )
        return refusal('not_needed', everything(), unconfirmed)
      }
    }
    const plan = planQbitSend({ ...shape, utxos: coins, target: request.target })
    if (!plan.ok) return refusal(plan.reason, plan.maxSendable, plan.unconfirmedSatoshis)
    if (!revised && plan.merges.length === 0) {
      return refusal('not_needed', everything(), plan.unconfirmedSatoshis)
    }

    const built = buildQbitSendPlanSteps({
      plan,
      keys,
      recipientScript,
      memoOutputs,
      paymentSequence: enableRBF ? QBIT_SEND_PLAN_RBF_SEQUENCE : QBIT_SEND_PLAN_FINAL_SEQUENCE,
      feeRate: request.feeRate,
      txidOf: psbt => this.host.txidOf(psbt, chain),
    })
    const steps: QbitSendPlanStepRecord[] = built.map(step => ({
      kind: step.kind,
      txid: step.txid,
      unsignedPsbtHex: step.psbtHex,
      inputs: step.inputs,
      vsize: step.vsize,
      fee: step.fee,
      feeRate: step.feeRate,
      ...(step.outputValue !== undefined ? { outputValue: step.outputValue } : {}),
      status: 'planned' as const,
    }))

    let carried: QbitSendPlanCarriedStep[] = []
    let paidFee = 0
    if (revised) {
      carried = [...(revised.carried ?? [])]
      paidFee = revised.paidFee ?? 0
      for (const merge of mergesOf(revised)) {
        if (merge.status === 'planned') {
          // A replacement not in the network: the version it replaced
          // confirmed (its output is the account's to spend now), or may
          // still confirm, and is carried.
          const replaced = merge.replaces
          if (replaced) paidFee += replaced.fee
          if (replaced && !replaced.confirmed) {
            carried.push({
              txid: replaced.txid,
              inputs: merge.inputs.map(input => ({ ...input })),
              fee: replaced.fee,
              status: 'broadcast',
            })
          }
          continue
        }
        paidFee += merge.fee
        if (merge.status === 'unknown' || merge.status === 'broadcast') {
          carried.push({
            txid: merge.txid,
            inputs: merge.inputs.map(input => ({ ...input })),
            fee: merge.fee,
            status: merge.status,
          })
        }
      }
      if (carried.length > QBIT_SEND_PLAN_MAX_CARRIED) {
        throw new Error('Too many merges of earlier versions of this plan are still unconfirmed')
      }
    }

    const opened = await this.openBatch(account.address, keys, steps, {
      keepFirstChallenge: true,
    })
    const totalFee = steps.reduce((total, step) => total + step.fee, 0)
    const payment = at(steps, steps.length - 1)
    const now = this.now()
    const draftId = randomHex(16)
    const pageChallenge = opened.firstChallenge
      ? { stepTxid: at(steps, 0).txid, risk: opened.firstChallenge }
      : undefined
    const review: QbitSendPlanReview = {
      draftId,
      chain,
      address,
      recipient: request.to,
      target: request.target.kind,
      amount: plan.payment.amount,
      change: plan.payment.change,
      feeRate: request.feeRate,
      totalFee: totalFee + paidFee,
      paidFee,
      merges: plan.merges.map(merge => ({ inputCount: merge.inputs.length, fee: merge.fee })),
      payment: { inputCount: plan.payment.inputCount, fee: plan.payment.fee, txid: payment.txid },
      signatureCount: plan.signatureCount,
      signatureBudget: {
        ...opened.batchBudget,
        ...(opened.firstChallenge ? { restoredFloorRisk: opened.firstChallenge } : {}),
      },
      estimatedSigningSeconds: estimateQbitSendPlanSigningSeconds(
        plan.signatureCount,
        steps.length
      ),
      leftBehindSatoshis: plan.leftBehindSatoshis,
      ...(request.revise ? { revises: request.revise } : {}),
      ...(revised && request.target.kind === 'everything'
        ? { previousAmount: revised.amount }
        : {}),
      expiresAt: this.reviewExpiry(now, opened.firstChallengeAskedAt),
    }
    const draft: PlanDraft = {
      draftId,
      ticket,
      sequence,
      planId: revised?.id ?? randomHex(16),
      chain,
      account: { address, pubkey: keys.pubkey },
      request,
      target: request.target.kind,
      amount: plan.payment.amount,
      change: plan.payment.change,
      feeRate: request.feeRate,
      steps,
      carried,
      paidFee,
      earlierPayments: [],
      revise: revised ? { planId: revised.id, revision: revised.revision } : undefined,
      batch: opened.batch,
      approval: opened.approval,
      pageChallenge,
      restoredFloor: opened.restoredFloor,
      expiresAt: review.expiresAt,
      timer: undefined,
      review,
    }
    if (!this.keepNewDraft(draft)) return refusal('plan_open')
    return { ok: true, review }
  }

  /**
   * The background decides what may be done with a plan, and a page only
   * offers that (`QbitSendPlanView.actions`): a revision the plan does not
   * offer now is a request no page should make, and throws. But a page
   * showing an earlier view may still ask to raise the fee of a payment
   * paused on its fee that no raise can make pay more, or whose fee has been
   * raised as many times as a plan allows: that one goes on to be refused
   * with a reason the page shows (see `prepareFeeRaise`).
   */
  private assertOffered(record: QbitSendPlanRecord, kind: QbitSendPlanRevision['kind']): void {
    const offered = actionsOf(record, this.host.isUnlocked(), slowMergeOf(record, this.now()))
    if (
      !offered.includes(kind) &&
      !(kind === 'raise_payment_fee' && paymentFeeRaiseAsked(record))
    ) {
      throw new Error('The Qbit send plan does not offer this revision now')
    }
  }

  /**
   * Keep a draft prepare made, for start, until it expires; returns false,
   * dropping it, when a plan is being started for the account meanwhile
   * (the draft being started stays). Prepares of one account can overlap,
   * and the newest wins: a draft an earlier prepare left is dropped with its
   * batch and challenge, and when a later prepare's draft is kept already,
   * this one is dropped instead (its review's start finds it expired). A
   * prepare that lost to a reset or to an ending of the account's plans (its
   * wallet was removed meanwhile) keeps nothing, and throws.
   */
  private keepNewDraft(draft: PlanDraft): boolean {
    if (this.lost(draft.ticket)) {
      this.dropDraft(draft)
      throw new Error(QBIT_SEND_PLAN_ACCOUNT_REQUIRED)
    }
    const draftKey = accountKeyOf(draft.chain, draft.account.address)
    if (this.starts.has(draftKey)) {
      this.dropDraft(draft)
      return false
    }
    const kept = this.drafts.get(draftKey)
    if (kept && kept !== draft) {
      if (kept.sequence > draft.sequence) {
        this.dropDraft(draft)
        return true
      }
      this.dropDraft(kept)
    }
    // Dropped when its review expires, with its batch and its challenge.
    draft.timer = this.timers.setTimeout(
      () => {
        if (this.drafts.get(draftKey) === draft) this.dropDraft(draft)
      },
      Math.max(0, draft.expiresAt - this.now())
    )
    this.drafts.set(draftKey, draft)
    return true
  }

  /**
   * When a review made at `now` expires: `QBIT_SEND_PLAN_DRAFT_TTL_MS` on,
   * or, for a review carrying a restored-floor challenge asked for at
   * `challengeAskedAt`, when that challenge expires
   * (`QBIT_RESTORED_FLOOR_CHALLENGE_TTL_MS`, the keyring's own lifetime of
   * one), whichever is first. A review never outlives what it depends on:
   * past the challenge's expiry the page's confirmation of it is refused, so
   * the review, and its draft, end then, and the page reviews again.
   */
  private reviewExpiry(now: number, challengeAskedAt: number | undefined): number {
    const draftEnd = now + QBIT_SEND_PLAN_DRAFT_TTL_MS
    return challengeAskedAt === undefined
      ? draftEnd
      : Math.min(draftEnd, challengeAskedAt + QBIT_RESTORED_FLOOR_CHALLENGE_TTL_MS)
  }

  /**
   * Price a revision that raises an open plan's fee to `request.feeRate`,
   * and keep it as a draft, which reserves nothing; see
   * `QbitSendPlanPrepareResult`. The recipient's outputs stay as they are,
   * and for an amount the amount: the extra fees come out of the change, as
   * the planner prices a payment (`priceQbitSendPlanPayment`), and a change
   * that cannot absorb them refuses the revision (`insufficient_balance`,
   * with the largest amount the revised plan pays). For everything the
   * amount is recomputed, and the review states the one it replaces.
   *
   * `raise_merge_fee` prices every step that has not confirmed again at the
   * new rate, the payment included: each merge in the network is replaced
   * by one spending the same inputs (a new id, so the payment is built again
   * on it), each merge not sent yet is built again, and a merge that
   * confirmed is kept. It is refused while a merge's outcome is unknown, or
   * a merge raised before has not settled with the version it replaced
   * (`outputs_unavailable`: wait), and the rate must be above the plan's
   * and replace every merge in the network by the rule the fee bump applies
   * (`fee_rate_too_low`, with the lowest rate that does).
   * `raise_payment_fee` builds the payment again over the same inputs at
   * the new rate, which must be above the plan's, and keeps every merge.
   * The payment it builds must pay more than every version of it so far,
   * which only a different transaction does: when no rate a page can send
   * makes it (`paymentRaiseRate`: an amount whose payment returns no change
   * already pays as fee everything its inputs hold above the amount) the
   * raise is refused at any rate (`fee_not_raisable`), and a rate too low to
   * raise the fee is refused naming the lowest that does (`fee_rate_too_low`).
   * The payment it replaces is kept as an earlier version of it, and a plan
   * keeping as many as it can is refused any raise more, at any rate
   * (`fee_raise_limit_reached`), before anything else is asked (see
   * `paymentRaiseOf`, which `actionsOf` offers the raise by).
   * Either is refused, as an error, for a plan a replan alone can carry on:
   * one whose raised merge's earlier version confirmed instead.
   */
  private async prepareFeeRaise(context: {
    ticket: WorkTicket
    sequence: number
    request: QbitSendPlanRequest
    kind: 'raise_merge_fee' | 'raise_payment_fee'
    chain: ChainType
    account: Account
    keys: QbitSendPlanAccountKeys
    recipientScript: Uint8Array
    memoOutputs: P2mrTransactionOutput[]
    enableRBF: boolean
    revised: QbitSendPlanRecord
    refusal: (
      reason: Extract<QbitSendPlanPrepareResult, { ok: false }>['reason'],
      maxSendable?: number,
      unconfirmedSatoshis?: number
    ) => QbitSendPlanPrepareResult
    /** What `host.beginOutputsRead` gave when the request began. */
    since: unknown
  }): Promise<QbitSendPlanPrepareResult> {
    const { request, kind, chain, account, keys, recipientScript, memoOutputs, revised, refusal } =
      context
    const merges = mergesOf(revised)
    if (merges.some(isVoid)) {
      throw new Error('The Qbit send plan needs a replan: a merge it replaced confirmed instead')
    }
    const feeRate = request.feeRate
    const shape: QbitSendPlanRevisionShape = {
      paymentOutputScriptLengths: [
        recipientScript.length,
        ...memoOutputs.map(output => output.scriptPubKey.length),
      ],
      accountScriptLength: keys.scriptPubKey.length,
      leafScriptLength: keys.leafScript.length,
      controlBlockLength: keys.controlBlock.length,
    }
    const raisesMerges = kind === 'raise_merge_fee'
    const sent = raisesMerges ? merges.filter(merge => merge.status === 'broadcast') : []
    if (raisesMerges) {
      if (merges.some(merge => merge.status === 'unknown' || pendingReplaced(merge))) {
        return refusal('outputs_unavailable')
      }
      if (sent.length === 0) {
        throw new Error('The Qbit send plan has no merge waiting for confirmation')
      }
    }
    // The lowest rate a page can send at which the payment's fee rises,
    // which `actionsOf` offers the raise on; without one, no raise starts,
    // and the refusal says why.
    const paymentRaiseFound = raisesMerges ? undefined : paymentRaiseOf(revised)
    if (paymentRaiseFound && !paymentRaiseFound.ok) return refusal(paymentRaiseFound.reason)
    const paymentRaise = paymentRaiseFound?.rate
    const tooLow = (): QbitSendPlanPrepareResult => ({
      ok: false,
      reason: 'fee_rate_too_low',
      maxSendable: 0,
      unconfirmedSatoshis: 0,
      minimumFeeRate: paymentRaise ?? lowestQbitSendPlanRaiseRate(shape, sent, revised.feeRate),
    })
    if (
      !(feeRate > revised.feeRate) ||
      sent.some(merge => !qbitSendPlanMergeReplaceable(shape, merge, feeRate))
    ) {
      return tooLow()
    }

    let coins: QbitSendPlanCoin[]
    try {
      coins = await this.host.spendableOutputs(chain, account, revised.id, context.since)
    } catch (error) {
      this.log('Qbit send plan could not read the account outputs', error)
      return refusal('outputs_unavailable')
    }

    // The merges priced again, in plan order, and those kept as they are.
    const rebuilt = raisesMerges ? merges.filter(merge => merge.status !== 'confirmed') : []
    const rebuiltTxids = new Set(rebuilt.map(merge => merge.txid))
    const kept = merges.filter(merge => !rebuiltTxids.has(merge.txid))
    const prices = rebuilt.map(merge => priceQbitSendPlanMerge(shape, merge.inputs, feeRate))
    if (prices.some(price => price.outputValue < QBIT_P2MR_DUST)) {
      return refusal('insufficient_balance')
    }
    const payment = paymentOf(revised)
    const mergeTxids = new Set(merges.map(merge => merge.txid))
    const keptOutputs = kept.map(merge => ({
      txid: merge.txid,
      vout: 0,
      satoshis: merge.outputValue ?? 0,
    }))
    const direct = payment.inputs.filter(input => !mergeTxids.has(input.txid))
    // A raise of the payment's fee builds a version of the payment: over the
    // inputs of the one it replaces, in the same order, so every version
    // spends the same inputs input by input (`earlierPayments`, which the
    // store checks so, and which a version found completes the plan with).
    // A raise of a merge's fee builds a payment on the replacements, whose
    // outputs come first, as the outputs of the merges a plan builds do.
    const paymentCoins = (raisesMerges ? [...keptOutputs, ...direct] : payment.inputs).map(
      input => ({ txid: input.txid, vout: input.vout, satoshis: input.satoshis })
    )
    const inputTotal =
      prices.reduce((total, price) => total + price.outputValue, 0) +
      paymentCoins.reduce((total, coin) => total + coin.satoshis, 0)
    const inputCount = rebuilt.length + paymentCoins.length
    const priced = priceQbitSendPlanPayment(shape, inputTotal, inputCount, request.target, feeRate)
    if (!priced.ok) {
      return refusal(
        request.target.kind === 'everything' ? 'nothing_to_send' : 'insufficient_balance',
        priced.maxSendable
      )
    }
    // A rate above the plan's whose fee rounds to no more than a version of
    // the payment paid raises nothing: at the same fee it builds the very
    // payment that version is, which the plan cannot list twice.
    if (!raisesMerges && !qbitSendPlanPaymentRaises(priced, highestPaymentFee(revised))) {
      return tooLow()
    }

    const plan: QbitSendPlan<QbitSelectableCoin> = {
      ok: true,
      target: request.target.kind,
      merges: rebuilt.map((merge, index) => {
        const price = at(prices, index)
        return {
          inputs: merge.inputs.map(input => ({ ...input })),
          totalInput: merge.inputs.reduce((total, input) => total + input.satoshis, 0),
          vsize: price.vsize,
          fee: price.fee,
          outputValue: price.outputValue,
        }
      }),
      payment: {
        coins: paymentCoins,
        inputCount,
        amount: priced.amount,
        vsize: priced.vsize,
        fee: priced.fee,
        change: priced.change,
        includeChange: priced.includeChange,
        changeDroppedSats: priced.changeDroppedSats,
        maximumTotalFee: priced.maximumTotalFee,
      },
      totalInput: inputTotal,
      totalFee: priced.fee + prices.reduce((total, price) => total + price.fee, 0),
      signatureCount: 0,
      leftBehind: [],
      leftBehindSatoshis: 0,
      unconfirmedSatoshis: 0,
    }
    const built = buildQbitSendPlanSteps({
      plan,
      keys,
      recipientScript,
      memoOutputs,
      paymentSequence: context.enableRBF
        ? QBIT_SEND_PLAN_RBF_SEQUENCE
        : QBIT_SEND_PLAN_FINAL_SEQUENCE,
      feeRate,
      txidOf: psbt => this.host.txidOf(psbt, chain),
    })
    // The steps built again record the raised rate; a merge kept as it is
    // keeps the rate it was built at.
    const stepOf = (step: (typeof built)[number]): QbitSendPlanStepRecord => ({
      kind: step.kind,
      txid: step.txid,
      unsignedPsbtHex: step.psbtHex,
      inputs: step.inputs,
      vsize: step.vsize,
      fee: step.fee,
      feeRate: step.feeRate,
      ...(step.outputValue !== undefined ? { outputValue: step.outputValue } : {}),
      status: 'planned' as const,
    })
    const replacing = new Map<string, QbitSendPlanStepRecord>()
    rebuilt.forEach((merge, index) => {
      const step = stepOf(at(built, index))
      // A merge in the network is replaced: the step keeps the version it
      // replaces until one of the two confirms.
      replacing.set(
        merge.txid,
        merge.status === 'broadcast'
          ? { ...step, replaces: { txid: merge.txid, fee: merge.fee } }
          : step
      )
    })
    const newPayment = stepOf(at(built, built.length - 1))
    const steps: QbitSendPlanStepRecord[] = [
      ...merges.map(merge => replacing.get(merge.txid) ?? merge),
      newPayment,
    ]
    // What the revised plan signs, in the order it signs: the merges not
    // sent yet, then the payment.
    const toSign = steps.filter(step => step.status === 'planned')
    const signatureCount = toSign.reduce((total, step) => total + step.inputs.length, 0)

    const spent = new Set(
      steps.flatMap(step => step.inputs.map(input => `${input.txid}:${input.vout}`))
    )
    const leftBehindSatoshis = coins.reduce(
      (total, coin) =>
        coin.unconfirmed === true || spent.has(`${coin.txid.toLowerCase()}:${coin.vout}`)
          ? total
          : total + coin.satoshis,
      0
    )
    const paidFee =
      (revised.paidFee ?? 0) +
      merges.reduce((total, merge) => total + (merge.status === 'confirmed' ? merge.fee : 0), 0)
    // Every version of the payment whose bytes left the wallet is kept: the
    // new one spends the same inputs, so whichever confirms is the payment.
    // Never more than a plan keeps: a raise of the payment's fee past them
    // was refused above (`paymentRaiseOf`), and a merge's fee is raised only
    // while no version of the payment left the wallet (`actionsOf`).
    const earlierPayments = earlierPaymentsAfterRaise(revised)
    if (earlierPayments.length > QBIT_SEND_PLAN_MAX_EARLIER_PAYMENTS) {
      throw new Error('Too many earlier versions of this Qbit send plan’s payment')
    }

    const opened = await this.openBatch(account.address, keys, toSign, {
      keepFirstChallenge: true,
    })
    const now = this.now()
    const draftId = randomHex(16)
    const review: QbitSendPlanReview = {
      draftId,
      chain,
      address: account.address,
      recipient: request.to,
      target: request.target.kind,
      amount: priced.amount,
      change: priced.change,
      feeRate,
      totalFee: steps.reduce((total, step) => total + step.fee, 0) + (revised.paidFee ?? 0),
      paidFee,
      merges: [...replacing.values()].map(step => ({
        inputCount: step.inputs.length,
        fee: step.fee,
      })),
      payment: { inputCount, fee: priced.fee, txid: newPayment.txid },
      signatureCount,
      signatureBudget: {
        ...opened.batchBudget,
        ...(opened.firstChallenge ? { restoredFloorRisk: opened.firstChallenge } : {}),
      },
      estimatedSigningSeconds: estimateQbitSendPlanSigningSeconds(signatureCount, toSign.length),
      leftBehindSatoshis,
      revises: { planId: revised.id, kind },
      ...(request.target.kind === 'everything' ? { previousAmount: revised.amount } : {}),
      expiresAt: this.reviewExpiry(now, opened.firstChallengeAskedAt),
    }
    // The bookkeeping of the steps the revision keeps goes with them.
    const listed = new Set(steps.map(step => step.txid))
    const keptTimes = (times: Record<string, number>): Record<string, number> =>
      Object.fromEntries(Object.entries(times).filter(([txid]) => listed.has(txid)))
    const draft: PlanDraft = {
      draftId,
      ticket: context.ticket,
      sequence: context.sequence,
      planId: revised.id,
      chain,
      account: { address: account.address, pubkey: keys.pubkey },
      request,
      target: request.target.kind,
      amount: priced.amount,
      change: priced.change,
      feeRate,
      steps,
      carried: [...(revised.carried ?? [])],
      paidFee: revised.paidFee ?? 0,
      earlierPayments,
      extra: {
        mergeBroadcastAt: keptTimes(mergeBroadcastTimes(revised)),
        mergeConfirmedAt: keptTimes(mergeConfirmedTimes(revised)),
        // The payment keeps its inputs: what paid in its place elsewhere is
        // remembered, as it is stored (see `paidElsewhereSeen`).
        ...(kind === 'raise_payment_fee' &&
        revised.extra !== undefined &&
        LAST_PAID_BY in revised.extra
          ? { [LAST_PAID_BY]: revised.extra[LAST_PAID_BY] }
          : {}),
      },
      revise: { planId: revised.id, revision: revised.revision },
      batch: opened.batch,
      approval: opened.approval,
      pageChallenge: opened.firstChallenge
        ? { stepTxid: at(toSign, 0).txid, risk: opened.firstChallenge }
        : undefined,
      restoredFloor: opened.restoredFloor,
      expiresAt: review.expiresAt,
      timer: undefined,
      review,
    }
    if (!this.keepNewDraft(draft)) return refusal('plan_open')
    return { ok: true, review }
  }

  /**
   * Before a revision is planned, every merge of `record` that was sent, or
   * may have been, and has not confirmed, and every merge it carries, is
   * looked up, and what is found is stored: a merge that confirmed since
   * the plan last advanced is the account's output to spend, not a merge
   * to carry. So is the earlier version of a raised merge: found
   * confirmed, it won (see `supersede`). Each is asked afresh, whenever it
   * was last read. Resolves to the record as it is then. A lookup without
   * an answer, or one that misses, leaves the merge as it was.
   *
   * Then the first transaction found spending an input of the payment,
   * other than the payment itself (`inputsSpentElsewhere`, which reads the
   * outspends afresh and stops at the first input spent so), is identified
   * and looked up with no stale answer used (`settlePaymentInputSpender`
   * with `fresh`): a version of the payment found in the network, or a
   * transaction paying the recipient the amount, completes the plan, and
   * the revision is refused; a spend elsewhere means no version of the
   * payment can confirm any more, and the plan pauses `outputs_spent`.
   * What this does not do: an answer the explorer cannot give now does not
   * stop the revision. When that transaction cannot be read now, or pays
   * the recipient but its lookup misses it or goes without an answer now,
   * or when the outspends of a transaction the payment spends from go
   * without an answer (hiding what spends its outputs), the plan is left
   * as it is and the revision is planned all the same; and a transaction
   * spending another input than the first found is not looked at.
   */
  private async settleBeforeRevision(record: QbitSendPlanRecord): Promise<QbitSendPlanRecord> {
    const session = this.session(record.id)
    const sent = [
      ...mergesOf(record).filter(
        merge => merge.status === 'unknown' || merge.status === 'broadcast'
      ),
      ...(record.carried ?? []),
    ]
    for (const { txid, status } of sent) {
      const state = await this.lookup(record, session, txid, { fresh: true })
      if (state === undefined || state === 'gone') continue
      if (state === 'pending' && status === 'broadcast') continue
      // Found pending, a merge is written sent only while it is still stored
      // `unknown`, as `record` had it: one stored confirmed (or anything
      // else) since is left as it is. This read can answer after a pass or
      // the advance stored a later one, or a later read can reach a backend
      // that has not seen the block yet. A reorganisation that takes a
      // confirmed merge back is read by the waiting plan, not here.
      await this.recordFound(record.id, txid, state, state === 'pending' ? { from: status } : {})
    }
    for (const merge of mergesOf(this.store.get(record.id) ?? record)) {
      const replaced = pendingReplaced(merge)
      if (!replaced || merge.status === 'confirmed') continue
      const state = await this.lookup(record, session, replaced.txid, { fresh: true })
      if (state === 'confirmed') await this.supersede(record.id, merge.txid)
    }
    const settled = this.store.get(record.id) ?? record
    if (settled.phase === 'completed' || settled.phase === 'cancelling') return settled
    if (await this.reconcilePaymentVersions(settled, session, { fresh: true })) {
      return this.store.get(record.id) ?? settled
    }
    const spend = await this.inputsSpentElsewhere(settled, session, paymentOf(settled))
    if (
      spend !== undefined &&
      (await this.settlePaymentInputSpender(settled, session, spend, { fresh: true })) ===
        'elsewhere'
    ) {
      await this.pause(record.id, 'outputs_spent')
    }
    return this.store.get(record.id) ?? settled
  }

  /** The selected account, when it can carry a send plan: a P2MR account the wallet signs for itself. */
  private planAccount(): Account {
    const account = this.host.currentAccount()
    if (!account?.p2mr || getAccountCapabilities(account).signMethod !== AccountSignMethod.Local) {
      throw new Error(QBIT_SEND_PLAN_ACCOUNT_REQUIRED)
    }
    return account
  }

  /** The account's single-key spend, checked against what the account records. */
  private accountKeys(account: Account): QbitSendPlanAccountKeys {
    const p2mr = account.p2mr
    if (!p2mr) throw new Error('Qbit send plans need a single-key P2MR account')
    const keys = qbitSendPlanAccountKeys(planPubkeyOf(account))
    const hex = (bytes: Uint8Array): string =>
      [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
    if (
      hex(keys.scriptPubKey) !== p2mr.scriptPubKey.toLowerCase() ||
      hex(keys.leafScript) !== p2mr.leafScript.toLowerCase()
    ) {
      throw new Error('Qbit send plans need a single-key P2MR account')
    }
    return keys
  }

  /**
   * Prepare the budgets of `steps` and open one signature batch over them:
   * the model of a batch approved together (#152), whose one budget the
   * review states. A restored-floor key gets a challenge with every budget
   * prepared; all are released at once but, with `keepFirstChallenge`, the
   * first step's, which the page confirms before start (see `start`). With
   * `continues`, the fresh figures must differ from that approval only by
   * what the plan's own signings took (`assertContinues`), or nothing opens
   * (`QbitSendPlanBudgetChangedError`); once the batch is open, the approval
   * counts what they took as read from the counter.
   */
  private async openBatch(
    address: string,
    keys: QbitSendPlanAccountKeys,
    steps: readonly QbitSendPlanStepRecord[],
    options: { keepFirstChallenge?: boolean; continues?: PlanApproval } = {}
  ): Promise<{
    batch: PlanBatch
    batchBudget: QbitSignatureBudgetImpact
    approval: PlanApproval
    firstChallenge: QbitSignatureBudgetImpact['restoredFloorRisk']
    /** When the first challenge was asked for: the keyring dates its expiry from then on. */
    firstChallengeAskedAt: number | undefined
    restoredFloor: boolean
  }> {
    const challenges: string[] = []
    let firstChallenge: QbitSignatureBudgetImpact['restoredFloorRisk']
    try {
      const prepared = await this.prepareBudgets(
        address,
        keys,
        steps,
        challenges,
        options.keepFirstChallenge === true
      )
      firstChallenge = prepared.firstChallenge
      const { inputs } = prepared
      const taken = options.continues
        ? this.assertContinues(options.continues, steps, inputs)
        : undefined
      const opened = await this.keyring.openP2mrPsbtSigningBatch(address, inputs)
      const entries = new Map<string, { index: number; budget: QbitSignatureBudgetImpact }>()
      steps.forEach((step, index) => {
        entries.set(step.txid, { index, budget: at(inputs, index).approvedBudget })
      })
      let approval: PlanApproval
      if (options.continues && taken !== undefined) {
        // What the plan's signings took is now read from the counter.
        approval = options.continues
        approval.spent = taken
        approval.unreported = 0
      } else {
        approval = approvalOf(steps, inputs)
      }
      return {
        batch: { id: opened.id, entries },
        batchBudget: figuresOf(opened.budget),
        approval,
        firstChallenge,
        firstChallengeAskedAt: prepared.firstChallengeAskedAt,
        restoredFloor: prepared.restoredFloor,
      }
    } catch (error) {
      if (firstChallenge) challenges.push(firstChallenge.challengeId)
      throw error
    } finally {
      if (challenges.length > 0) this.keyring.releaseQbitRestoredFloorSigningChallenges(challenges)
    }
  }

  /**
   * Fresh budgets of `steps`, in order, read from the keyring now: the
   * figures a batch opens under, or that a continue approves. A
   * restored-floor key gets a challenge with each budget; its id goes onto
   * `challenges` for the caller to release, but, with `keepFirstChallenge`,
   * the first step's, which comes back instead (and goes onto `challenges`
   * too when this throws).
   */
  private async prepareBudgets(
    address: string,
    keys: QbitSendPlanAccountKeys,
    steps: readonly QbitSendPlanStepRecord[],
    challenges: string[],
    keepFirstChallenge: boolean
  ): Promise<{
    inputs: { psbt: Psbt; keys: P2mrSigningKey[]; approvedBudget: QbitSignatureBudgetImpact }[]
    firstChallenge: QbitSignatureBudgetImpact['restoredFloorRisk']
    firstChallengeAskedAt: number | undefined
    restoredFloor: boolean
  }> {
    const inputs: {
      psbt: Psbt
      keys: P2mrSigningKey[]
      approvedBudget: QbitSignatureBudgetImpact
    }[] = []
    let firstChallenge: QbitSignatureBudgetImpact['restoredFloorRisk']
    let firstChallengeAskedAt: number | undefined
    let restoredFloor = false
    try {
      for (const [index, step] of steps.entries()) {
        const psbt = qbitSendPlanPsbtFromHex(step.unsignedPsbtHex)
        const signingKeys = qbitSendPlanSigningKeys(psbt, keys)
        const askedAt = this.now()
        const budget = await this.keyring.preflightP2mrPsbtSigning(address, {
          psbt,
          keys: signingKeys,
        })
        const risk = budget.restoredFloorRisk
        if (risk) {
          restoredFloor = true
          if (index === 0 && keepFirstChallenge) {
            firstChallenge = risk
            firstChallengeAskedAt = askedAt
          } else challenges.push(risk.challengeId)
        }
        inputs.push({ psbt, keys: signingKeys, approvedBudget: figuresOf(budget) })
      }
    } catch (error) {
      if (firstChallenge) challenges.push(firstChallenge.challengeId)
      throw error
    }
    return { inputs, firstChallenge, firstChallengeAskedAt, restoredFloor }
  }

  /**
   * Whether fresh budgets of `steps` continue `approval`, so that the plan
   * carries on signing without the user approving again; returns the
   * counter units the plan's own signings took since the approval, as the
   * counter shows them. The rule, exactly:
   *
   * - What was approved: every step left signs the inputs it was approved
   *   for (`required + cached` as approved), under the same limit.
   * - What the plan took since: the key's counter moved by the plan's own
   *   signings and by nothing else, that is by `spent`, the units they
   *   reported taking, plus at most one unit for each signing cut short
   *   with an input in flight (`unreported`), whose unit may have been
   *   taken with no signature made. A signing the keyring stopped before
   *   its next input adds nothing, so a single signature of another
   *   request after it is found. Every fresh budget reads that same
   *   counter.
   * - What it still needs: each step's fresh `required`. The key's
   *   signature cache keeps its 16 most recent signatures, and signing a
   *   transaction again from its first input evicts them before it reaches
   *   them, so a transaction whose signing was cut short after more than
   *   16 inputs needs all its signatures again. Only the plan's own
   *   signatures change what the cache serves without moving the counter
   *   past that bound.
   *
   * Anything else (a signature of another request, another limit, other
   * inputs, a step the approval does not list) throws
   * `QbitSendPlanBudgetChangedError`: the plan pauses, and the user's
   * continue approves the figures it reads then (`readApproval`).
   */
  private assertContinues(
    approval: PlanApproval,
    steps: readonly QbitSendPlanStepRecord[],
    inputs: readonly { approvedBudget: QbitSignatureBudgetImpact }[]
  ): number {
    const counter = at(inputs, 0).approvedBudget.remainingBefore
    steps.forEach((step, index) => {
      const approved = approval.entries.get(step.txid)
      const fresh = at(inputs, index).approvedBudget
      if (
        !approved ||
        fresh.limit !== approval.limit ||
        fresh.required + fresh.cached !== approved.required + approved.cached ||
        fresh.remainingBefore !== counter ||
        fresh.remainingAfter !== fresh.remainingBefore - fresh.required
      ) {
        throw new QbitSendPlanBudgetChangedError()
      }
    })
    const taken = approval.remainingBefore - counter
    if (taken < approval.spent || taken > approval.spent + approval.unreported) {
      throw new QbitSendPlanBudgetChangedError()
    }
    return taken
  }

  private dropDraft(draft: PlanDraft): void {
    const key = accountKeyOf(draft.chain, draft.account.address)
    if (this.drafts.get(key) === draft) this.drafts.delete(key)
    this.timers.clearTimeout(draft.timer)
    this.keyring.releaseP2mrPsbtSigningBatches([draft.batch.id])
    if (draft.pageChallenge) {
      this.keyring.releaseQbitRestoredFloorSigningChallenges([draft.pageChallenge.risk.challengeId])
    }
  }

  private findDraft(draftId: unknown): PlanDraft | undefined {
    if (typeof draftId !== 'string') return undefined
    return [...this.drafts.values()].find(draft => draft.draftId === draftId)
  }

  // -- start --------------------------------------------------------------

  /**
   * Start the reviewed plan `draftId`; see `QbitSendPlanStartResult`. Its
   * holds and its record are one coupled change: a hold refused writes
   * nothing (`outputs_changed`), and a write that fails releases the holds;
   * a replan swaps the holds and the record (see `startRevision`). A plan
   * whose review carried a restored-floor risk starts only once the page
   * confirmed that challenge: its first signature is made under it, and
   * start waits for that signing's checks, undoing the start and throwing
   * the keyring's coded error (`QBIT_RESTORED_FLOOR_CONFIRMATION_REQUIRED`)
   * when they refuse it. It waits no longer than the plan's first advance:
   * a plan that stops before that signature with the challenge still held
   * (it pauses, the plan is cancelled, the wallet is on another network, or
   * a wallet removal's record came to name the account and holds the plan
   * back) is started all the same, and resolves as it is then, its holds
   * those of the stored record; one whose challenge went before that
   * signature could check it (a lock, the draft's expiry) is undone
   * (`draft_expired`, see `begin`). An advance that only made way for a
   * continue writing the plan (another page's, which then finds nothing to
   * continue) is not that advance: the continue's end advances the plan
   * again. A plan of an ordinary key starts whatever happens to its draft
   * meanwhile.
   *
   * One start runs at a time for an account (a double click, two wallet
   * pages): a second start of the same draft while the first runs gets the
   * first's outcome, and a start of another draft is refused (`plan_open`).
   * Neither touches anything of the start under way.
   */
  start(draftId: unknown): Promise<QbitSendPlanStartResult> {
    // A start of this draft under way answers for it, whatever became of
    // the draft since (begin takes it out of the drafts kept, and a lock or
    // its expiry may drop it).
    for (const running of this.starts.values()) {
      if (running.draftId === draftId) return running.result
    }
    const draft = this.findDraft(draftId)
    if (!draft) return this.startDraft(undefined)
    const key = accountKeyOf(draft.chain, draft.account.address)
    // Another draft's start runs for the account.
    if (this.starts.has(key)) return Promise.resolve({ ok: false, reason: 'plan_open' })
    const result = this.startDraft(draft)
    const entry = { draftId: draft.draftId, result }
    this.starts.set(key, entry)
    const settled = (): void => {
      if (this.starts.get(key) === entry) this.starts.delete(key)
    }
    result.then(settled, settled)
    return result
  }

  private async startDraft(draft: PlanDraft | undefined): Promise<QbitSendPlanStartResult> {
    // No plan begins for an account a wallet removal's record names, a
    // draft made before the record included (`removalRecorded`).
    if (
      !draft ||
      this.now() > draft.expiresAt ||
      this.lost(draft.ticket) ||
      this.removalHeld.has(accountKeyOf(draft.chain, draft.account.address))
    ) {
      if (draft) this.dropDraft(draft)
      return { ok: false, reason: 'draft_expired' }
    }
    if (!this.host.isUnlocked()) return { ok: false, reason: 'locked' }
    const account = this.host.currentAccount()
    if (
      this.host.activeChain() !== draft.chain ||
      account?.address !== draft.account.address ||
      planPubkeyOf(account) !== draft.account.pubkey
    ) {
      this.dropDraft(draft)
      return { ok: false, reason: 'draft_expired' }
    }
    // The request the draft was made from, checked again on this network.
    readQbitSendPlanRequest(draft.request)
    this.host.recipientScript(draft.chain, draft.request.to)
    if (this.unreadableFor(draft.chain, draft.account.address)) {
      return { ok: false, reason: 'plan_open' }
    }
    const existing = this.store.findOpen(draft.chain, draft.account.address)
    if (draft.revise) {
      if (!existing || existing.id !== draft.revise.planId) {
        this.dropDraft(draft)
        return { ok: false, reason: 'draft_expired' }
      }
      if (existing.revision !== draft.revise.revision || paymentMayBeSent(existing)) {
        this.dropDraft(draft)
        return { ok: false, reason: 'draft_expired' }
      }
      try {
        this.assertOffered(existing, draft.request.revise?.kind ?? 'replan')
      } catch (error) {
        this.dropDraft(draft)
        throw error
      }
      return this.startRevision(draft, existing)
    }
    if (existing && existing.phase !== 'completed') return { ok: false, reason: 'plan_open' }

    const record = this.draftRecord(draft)
    const outpoints = qbitSendPlanOutpoints(record)
    let hold: QbitSendPlanHold
    try {
      hold = await this.guard.holdOutpointsForPlan({
        planId: draft.planId,
        chain: draft.chain,
        address: draft.account.address,
        outpoints,
      })
    } catch (error) {
      if (error instanceof QbitSendPlanHoldConflictError) {
        this.dropDraft(draft)
        return { ok: false, reason: 'outputs_changed' }
      }
      throw error
    }
    if (this.lost(draft.ticket)) {
      // A reset, or an ending of the account's plans, came while the hold
      // was taken: nothing is written, and the hold goes.
      this.dropDraft(draft)
      if (!this.store.get(draft.planId)) await this.guard.releasePlanOutpoints(draft.planId)
      return { ok: false, reason: 'draft_expired' }
    }
    let written: QbitSendPlanRecord | undefined
    const session = this.session(draft.planId)
    session.starting = true
    try {
      if (!existing || (await this.removeCompleted(existing.id))) {
        written = await this.store.put(record, null)
      }
    } catch (error) {
      session.starting = false
      // What this start took for a plan it could not store; never what a
      // stored plan holds.
      if (!this.store.get(draft.planId)) await this.guard.releasePlanOutpoints(draft.planId)
      if (error instanceof QbitSendPlanStoreError) {
        if (error.code === 'account_has_open_plan' || error.code === 'unreadable_document') {
          return { ok: false, reason: 'plan_open' }
        }
      }
      throw error
    }
    if (!written) {
      // The plan under `existing`'s id is open: never the case for a plan
      // that completed, which stays completed until it goes.
      session.starting = false
      await this.guard.releasePlanOutpoints(draft.planId)
      return { ok: false, reason: 'plan_open' }
    }
    return this.begin(draft, written, hold)
  }

  /** The record a draft starts as. */
  private draftRecord(draft: PlanDraft): QbitSendPlanRecordInput {
    return {
      id: draft.planId,
      chain: draft.chain,
      account: { ...draft.account },
      recipient: draft.request.to,
      target: draft.target,
      amount: draft.amount,
      change: draft.change,
      feeRate: draft.feeRate,
      totalFee: draft.steps.reduce((total, step) => total + step.fee, 0),
      steps: draft.steps,
      ...(draft.carried.length > 0 ? { carried: draft.carried } : {}),
      ...(draft.paidFee > 0 ? { paidFee: draft.paidFee } : {}),
      ...(draft.earlierPayments.length > 0 ? { earlierPayments: draft.earlierPayments } : {}),
      ...(draft.extra ? { extra: draft.extra } : {}),
      phase: 'signing',
    }
  }

  /**
   * Remove completed plan `planId`, which a new plan of its account
   * replaces, and what it still holds, at the revision stored when it is
   * removed: a page's read or the timer may have written it since the start
   * read it (its payment found confirmed), and a removal decided on that
   * read would meet a newer revision. Resolves to whether nothing is stored
   * under `planId` any more: false only for a plan that is not completed.
   */
  private async removeCompleted(planId: string): Promise<boolean> {
    let open = false
    await this.mutate(planId, current => {
      open = current.phase !== 'completed'
      return open ? undefined : 'delete'
    })
    return !open
  }

  /**
   * Swap a revised plan in: the holds first grow to the old and the new
   * outpoints together (a conflict refuses the start with nothing changed),
   * then the record is written under the revision the review read (a
   * refusal takes the holds back to what the plan stored then needs, and
   * the plan carries on at once). The holds narrow to the new plan's once
   * its first signing has passed its checks, or at once when the review
   * carried no restored-floor challenge. A start whose first signature is
   * refused for that challenge writes the old plan back instead (see
   * `undoRevision`). So whatever fails, the stored record is the old plan or
   * the new one, held in full, and a restart in between restores the holds
   * from whichever is stored. A start that loses to a change of the plan
   * since the review (another page's cancel, or the plan's own advance)
   * answers `draft_expired` and leaves the plan holding what its stored
   * record needs: a cancelled plan's, or nothing once the cancel removed it
   * (see `begin` for a cancel that lands after the write).
   */
  private async startRevision(
    draft: PlanDraft,
    existing: QbitSendPlanRecord
  ): Promise<QbitSendPlanStartResult> {
    const session = this.session(existing.id)
    const record = this.draftRecord(draft)
    const oldHolds = desiredHolds(existing)
    // What the new plan needs held: a fee raise keeps merges that confirmed,
    // whose inputs the plan let go of then and never holds again.
    const newHolds = desiredHolds(record as QbitSendPlanRecord)
    const newOutpoints = qbitSendPlanOutpoints(record).filter(outpoint =>
      newHolds.has(outpointKey(outpoint))
    )
    const union = new Map<string, QbitOutpoint>()
    for (const outpoint of qbitSendPlanOutpoints(existing)) {
      if (oldHolds.has(outpointKey(outpoint))) union.set(outpointKey(outpoint), outpoint)
    }
    for (const outpoint of newOutpoints) union.set(outpointKey(outpoint), outpoint)
    const entry = (outpoints: Iterable<QbitOutpoint>): QbitSendPlanOutpoints => ({
      planId: existing.id,
      chain: existing.chain,
      address: existing.account.address,
      outpoints: [...outpoints],
    })
    // Whether the stored plan is still the one the review read: a change in
    // between (another page's cancel, or the plan's own advance) wins over
    // this start.
    const unchanged = (): boolean => this.store.get(existing.id)?.revision === existing.revision
    let hold: QbitSendPlanHold
    try {
      try {
        hold = await this.guard.replacePlanOutpoints(entry(union.values()))
      } catch (error) {
        // A plan holding nothing any more takes its hold afresh, unless it
        // changed meanwhile: a cancel may have let go of it for good, and a
        // reset or an ending of the account's plans takes it.
        if (!(error instanceof QbitSendPlanHeldError) || error.reason !== 'inactive') throw error
        if (!unchanged() || this.lost(draft.ticket)) throw error
        hold = await this.guard.holdOutpointsForPlan(entry(union.values()))
      }
    } catch (error) {
      // The guard changed nothing: a refused hold keeps what the plan held.
      if (!unchanged() || this.lost(draft.ticket)) {
        this.dropDraft(draft)
        return { ok: false, reason: 'draft_expired' }
      }
      if (error instanceof QbitSendPlanHoldConflictError) {
        this.dropDraft(draft)
        return { ok: false, reason: 'outputs_changed' }
      }
      throw error
    }
    if (this.lost(draft.ticket)) {
      // A reset, or an ending of the account's plans, came while the holds
      // grew: nothing is written, and the plan holds what its stored record
      // needs, for that ending to end it.
      this.dropDraft(draft)
      await this.holdOnlyWhatIsStored(existing.id)
      return { ok: false, reason: 'draft_expired' }
    }
    const before: PlanSessionState = {
      authorised: session.authorised,
      approval: session.approval,
      approvalDue: session.approvalDue,
      pageChallenge: session.pageChallenge,
      restoredFloor: session.restoredFloor,
      signedMerges: session.signedMerges,
      reached: session.reached,
      notSent: session.notSent,
      adopted: session.adopted,
      restoreConflict: session.restoreConflict,
    }
    session.hold = hold
    this.stopSigning(session)
    session.starting = true
    let written: QbitSendPlanRecord
    try {
      written = await this.store.put(record, existing.revision)
    } catch (error) {
      session.starting = false
      // The holds go back to what the plan stored now needs: a cancel or the
      // plan's own advance may have written it since the review read it, and
      // a cancel may have removed it, which leaves nothing to hold.
      await this.holdOnlyWhatIsStored(existing.id)
      // The plan the revision would have replaced carries on as it is: a
      // signing the swap stopped opens a batch again, under its approval.
      if (this.store.get(existing.id)) {
        void this.advance(existing.id)
        this.ensureTimer()
      }
      if (isStoreConflict(error)) {
        this.dropDraft(draft)
        return { ok: false, reason: 'draft_expired' }
      }
      throw error
    }
    // The revised plan signs every step it lists from its first input, a
    // merge the replaced plan signed under the same id included: its bytes
    // and the progress shown for it go with that plan.
    session.signedMerges = new Map()
    session.reached = new Map()
    session.notSent = new Map()
    const revision: PlanRevisionStart = { replaced: existing, before, held: [...union.values()] }
    if (!draft.pageChallenge) await this.narrowRevisionHolds(written.id, revision)
    return this.begin(draft, written, hold, revision)
  }

  /**
   * A revision's start has settled on the new plan: let go of what the old
   * plan held that the stored record no longer lists. Releasing only, so
   * nothing is taken again that the plan has let go of since.
   */
  private async narrowRevisionHolds(planId: string, revision: PlanRevisionStart): Promise<void> {
    const current = this.store.get(planId)
    if (!current) return
    const listed = new Set(qbitSendPlanOutpoints(current).map(outpointKey))
    const release = revision.held.filter(outpoint => !listed.has(outpointKey(outpoint)))
    if (release.length === 0) return
    try {
      await this.guard.releasePlanOutpoints(planId, release)
    } catch (error) {
      // The holds stay a superset of what the stored record needs.
      this.log('Qbit send plan could not narrow its holds after a revision', error)
    }
  }

  /**
   * Make plan `planId`'s holds exactly what its stored record needs now
   * (`desiredHolds`), or nothing once no record is stored: after a start
   * that took holds for itself and then lost to a change of the plan.
   * Never throws: a failure is logged, and the holds stay a superset of what
   * the stored record needs.
   */
  private async holdOnlyWhatIsStored(planId: string): Promise<void> {
    try {
      const current = this.store.get(planId)
      const desired = current ? desiredHolds(current) : new Set<string>()
      if (!current || desired.size === 0) {
        await this.guard.releasePlanOutpoints(planId)
        const session = this.sessions.get(planId)
        if (session) session.hold = undefined
        return
      }
      await this.guard.replacePlanOutpoints({
        planId,
        chain: current.chain,
        address: current.account.address,
        outpoints: qbitSendPlanOutpoints(current).filter(outpoint =>
          desired.has(outpointKey(outpoint))
        ),
      })
    } catch (error) {
      this.log('Qbit send plan could not hold only what the stored plan needs', error)
    }
  }

  /**
   * The draft's plan is stored and held: authorise its signing in this
   * session and set it going. A draft let go of while the start wrote the
   * plan (a lock, or its expiry) released its batch: an ordinary key's plan
   * opens a batch of its own for its first signature, under the same
   * approval.
   *
   * A review that carried a restored-floor challenge starts only once the
   * page's confirmation of it has been checked: by the keyring, as the
   * plan's first signature is made under it. When that challenge is gone
   * before the check (the draft was let go of while the start wrote the
   * plan, or the first advance ended after a lock cleared it or a signing
   * stopped short released it), nothing can check it any more: the start is
   * undone, nothing of it signed or sent, and answers `draft_expired`; the
   * page reviews again and confirms the new review's challenge. A first
   * advance that ends with the challenge still held (another network, a
   * pause, or a wallet removal's record that came to name the account
   * while the start held its outpoints, for which `run` returns at once,
   * the plan waiting until the record goes: `removalRecorded`) leaves the
   * plan started, its first signature still to be made under that
   * challenge. An undo writes back, or removes, only the very record the
   * start wrote: when anything else changed the plan since
   * (another page's cancel, during the first signature), that stands,
   * nothing of the session is restored, and the start answers
   * `draft_expired` (see `undoRevision` and `undoStart`).
   *
   * Known and left so: once a start has returned with the challenge still
   * held and a later lock clears it before the first signature, or the
   * service worker restarts between the start's write and that signature,
   * the engine confirms the first signature's challenge itself once the
   * plan goes on (after the unlock, or the user's Continue). The decision
   * recorded on #188 is that the risk is acknowledged once, at the review,
   * and that the engine confirms later challenges itself in a session the
   * user started or continued; the wallet's own review confirms the
   * challenge before it starts, and Continue shows the recipient and the
   * amount again. A page that started without confirming is the wallet's
   * own page, inside the UI port's trust boundary, so a stored flag for
   * these cases would guard only against that page, at the cost of another
   * stored state and a pause that offers only cancel.
   */
  private async begin(
    draft: PlanDraft,
    written: QbitSendPlanRecord,
    hold: QbitSendPlanHold,
    revision?: PlanRevisionStart
  ): Promise<QbitSendPlanStartResult> {
    if (this.lost(draft.ticket)) {
      return this.loseStart(draft, written.id, revision, written.revision)
    }
    const key = accountKeyOf(draft.chain, draft.account.address)
    const kept = this.drafts.get(key) === draft
    if (kept) this.drafts.delete(key)
    this.timers.clearTimeout(draft.timer)
    const stored = this.store.get(written.id)
    if (!stored || stored.phase === 'cancelling') {
      // Another page's cancel landed after the start wrote the plan and
      // before it was handed over: the cancel stands. Nothing of the start
      // was signed; its draft goes with its batch and challenge, and the
      // plan holds what the cancelled plan needs, or nothing once it is gone.
      const stale = this.sessions.get(written.id)
      if (stale) stale.starting = false
      this.dropDraft(draft)
      await this.holdOnlyWhatIsStored(written.id)
      if (stored) {
        void this.advance(written.id)
        this.ensureTimer()
      }
      return { ok: false, reason: 'draft_expired' }
    }
    const session = this.session(written.id)
    session.hold = hold
    session.adopted = true
    session.restoreConflict = false
    if (draft.pageChallenge && !kept) {
      session.starting = false
      await this.undoUncheckedStart(draft, written.id, revision, written.revision)
      return { ok: false, reason: 'draft_expired' }
    }
    session.authorised = true
    if (session.batch && session.batch.id !== draft.batch.id) {
      this.keyring.releaseP2mrPsbtSigningBatches([session.batch.id])
    }
    session.batch = kept ? draft.batch : undefined
    session.approval = draft.approval
    session.approvalDue = false
    session.pageChallenge = kept ? draft.pageChallenge : undefined
    session.pageChallengeGone = false
    session.restoredFloor = draft.restoredFloor
    session.starting = false
    this.changed(written)
    let firstChecks: Promise<boolean> | undefined
    if (session.pageChallenge) {
      firstChecks = new Promise<boolean>((resolve, reject) => {
        session.firstSigning = { resolve, reject }
      })
    }
    void this.advance(written.id)
    this.ensureTimer()
    if (firstChecks) {
      let passed: boolean
      try {
        passed = await firstChecks
      } catch (error) {
        const ours = revision
          ? await this.undoRevision(draft, written.id, revision, written.revision)
          : await this.undoStart(draft, written.id, written.revision)
        // Something else changed the plan since this start wrote it (a
        // cancel): that stands, and the start answers as one that lost.
        if (!ours || this.lost(draft.ticket)) return { ok: false, reason: 'draft_expired' }
        throw error
      }
      // A reset, or an ending of the account's plans (its wallet was
      // removed), came while the first signature was awaited: that ending
      // stopped the signing and ends the plan with the account's others,
      // and nothing waits for an undo of this start.
      if (this.lost(draft.ticket)) {
        session.undoing = false
        return { ok: false, reason: 'draft_expired' }
      }
      if (!passed && session.pageChallengeGone && this.store.get(written.id)) {
        await this.undoUncheckedStart(draft, written.id, revision, written.revision)
        return { ok: false, reason: 'draft_expired' }
      }
      if (revision) await this.narrowRevisionHolds(written.id, revision)
    }
    const current = this.store.get(written.id) ?? written
    return { ok: true, plan: this.viewOf(current) }
  }

  /**
   * A start that lost to a reset or to an ending of the account's plans (a
   * wallet removal) after it wrote the plan, before handing it over: nothing
   * of it is authorised or signed, and its draft goes. A new plan is
   * removed as an undone start's is (`removeUndone`); a revision stays as
   * written, unauthorised and holding what that record needs, for the
   * ending to end it with the account's other plans (see `endPlansOf`).
   */
  private async loseStart(
    draft: PlanDraft,
    planId: string,
    revision: PlanRevisionStart | undefined,
    wrote: number
  ): Promise<QbitSendPlanStartResult> {
    const session = this.session(planId)
    session.starting = false
    session.authorised = false
    this.dropDraft(draft)
    if (revision) {
      await this.holdOnlyWhatIsStored(planId)
    } else {
      session.removing = wrote
      await this.removeUndone(planId)
    }
    return { ok: false, reason: 'draft_expired' }
  }

  /**
   * Undo a start whose page confirmation can no longer be checked (see
   * `begin`): as `undoStart` or `undoRevision` do for a refused one, but the
   * draft goes too, its batch and challenge released, since its challenge
   * is gone. `wrote` is the revision the start wrote.
   */
  private async undoUncheckedStart(
    draft: PlanDraft,
    planId: string,
    revision: PlanRevisionStart | undefined,
    wrote: number
  ): Promise<void> {
    if (revision) await this.undoRevision(draft, planId, revision, wrote, { keepDraft: false })
    else await this.undoStart(draft, planId, wrote, { keepDraft: false })
  }

  /**
   * The page had not confirmed the restored-floor challenge its review
   * carried: nothing was signed or sent, so the start of a new plan is
   * undone and the draft kept, for the page to confirm and start again.
   * The next start writes the plan under an id of its own: pages heard of
   * this one's revisions, which a plan written afresh under the same id
   * would start again below. With `keepDraft` false the draft goes as well,
   * and its batch with it. Never throws, so the start reports the keyring's
   * refusal: a record that cannot be deleted now is deleted by a later
   * advance (`removeUndone`), and until then the account's plan is open,
   * unauthorised, and holds what it held.
   *
   * Only the very record the start wrote goes: revision `wrote`, which
   * nothing but the start has written, the plan doing nothing more while
   * its start undoes itself (`PlanSession.undoing`). When anything else
   * changed the plan since (a cancel), that stands: nothing is removed, the
   * draft goes, the plan holds what is stored, and this resolves to false;
   * otherwise to true.
   */
  private async undoStart(
    draft: PlanDraft,
    planId: string,
    wrote: number,
    { keepDraft = true }: { keepDraft?: boolean } = {}
  ): Promise<boolean> {
    const session = this.session(planId)
    // The draft's batch stays the draft's while the draft is kept, for the
    // next start; any other batch of the plan goes.
    if (keepDraft && session.batch?.id === draft.batch.id) session.batch = undefined
    this.stopSigning(session)
    session.authorised = false
    session.firstSigning = undefined
    if (this.store.get(planId)?.revision !== wrote) {
      this.dropDraft(draft)
      await this.letChangedPlanStand(planId, session)
      return false
    }
    session.removing = wrote
    if (keepDraft) {
      draft.planId = randomHex(16)
      this.keepDraft(draft)
    } else {
      this.dropDraft(draft)
    }
    return this.removeUndone(planId)
  }

  /**
   * An undo of plan `planId`'s start found the plan changed since the start
   * wrote it, by something other than the start (a cancel, an ending of the
   * account's plans): that stands. The undo is given up, the plan holds
   * what its stored record needs, or nothing once none is stored, and goes
   * on from there.
   */
  private async letChangedPlanStand(planId: string, session: PlanSession): Promise<void> {
    session.removing = undefined
    session.undoing = false
    await this.holdOnlyWhatIsStored(planId)
    if (this.store.get(planId)) {
      void this.advance(planId)
      this.ensureTimer()
    }
  }

  /**
   * Delete plan `planId`, whose start was undone, at the revision that start
   * wrote (`PlanSession.removing`), then let go of what it holds: never the
   * other way round, so a stored plan keeps its holds. Only that very record
   * goes: one anything else changed since (a cancel, an ending of the
   * account's plans) stands, and the removal is given up
   * (`letChangedPlanStand`), resolving to false. A delete that fails
   * otherwise leaves both for the next advance, which tries again, and
   * resolves to true, as does a removal done. Never throws.
   */
  private async removeUndone(planId: string): Promise<boolean> {
    const session = this.session(planId)
    const wrote = session.removing
    try {
      const record = this.store.get(planId)
      if (record) {
        if (record.revision !== wrote) {
          await this.letChangedPlanStand(planId, session)
          return false
        }
        try {
          await this.store.delete(planId, record.revision)
        } catch (error) {
          if (!isStoreConflict(error)) throw error
          // Written meanwhile, or deleted: what is stored now decides.
          if (this.store.get(planId)) {
            await this.letChangedPlanStand(planId, session)
            return false
          }
        }
        this.forget(planId, record.revision)
      }
      await this.guard.releasePlanOutpoints(planId)
      this.dropSession(planId)
      return true
    } catch (error) {
      this.log('Qbit send plan could not remove a plan whose start was undone', error)
      return true
    }
  }

  /**
   * The page had not confirmed the restored-floor challenge a revision's
   * review carried: nothing of the revision was signed or sent, so the plan
   * it replaced is written back as it was (a new revision of the same
   * content), its holds narrow back to what that plan needs, the session
   * is as it was before the swap, and the draft is kept, under the revision
   * written back, for the page to confirm and start again; with `keepDraft`
   * false the draft goes instead, and its batch with it. When the old plan
   * cannot be written back the new one stays stored and unauthorised, its
   * holds narrowed to what it needs: it pauses `interrupted` until the user
   * continues.
   *
   * The old plan is written back only over the very record the start wrote:
   * revision `wrote`, which nothing but the start has written, the plan
   * doing nothing more while its start undoes itself (`PlanSession.undoing`),
   * and the write itself is refused over any newer one. When anything else
   * changed the plan since (a cancel, an ending of the account's plans),
   * that stands: nothing is written back and nothing of the session is
   * restored, its signing still unauthorised; the draft goes, the plan holds
   * what is stored and goes on from there, and this resolves to false;
   * otherwise to true.
   */
  private async undoRevision(
    draft: PlanDraft,
    planId: string,
    revision: PlanRevisionStart,
    wrote: number,
    { keepDraft = true }: { keepDraft?: boolean } = {}
  ): Promise<boolean> {
    const session = this.session(planId)
    session.undoing = true
    // The draft's batch stays the draft's while the draft is kept, for the
    // next start; any other batch of the plan goes.
    if (keepDraft && session.batch?.id === draft.batch.id) session.batch = undefined
    this.stopSigning(session)
    session.authorised = false
    session.firstSigning = undefined
    let restored: QbitSendPlanRecord | undefined
    let replacement: QbitSendPlanRecord | undefined
    const current = this.store.get(planId)
    if (current?.revision !== wrote) {
      this.dropDraft(draft)
      await this.letChangedPlanStand(planId, session)
      return false
    }
    try {
      restored = await this.store.put(revision.replaced, wrote)
      replacement = current
    } catch (error) {
      if (isStoreConflict(error)) {
        this.dropDraft(draft)
        await this.letChangedPlanStand(planId, session)
        return false
      }
      this.log('Qbit send plan could not write back the plan a revision replaced', error)
    }
    if (restored) {
      Object.assign(session, revision.before)
      try {
        await this.syncHolds(restored, replacement)
      } catch (error) {
        this.log('Qbit send plan could not narrow its holds after undoing a revision', error)
      }
      this.changed(restored)
      if (keepDraft) {
        draft.revise = { planId, revision: restored.revision }
        this.keepDraft(draft)
      } else {
        this.dropDraft(draft)
      }
    } else {
      this.dropDraft(draft)
      // No undo is possible any more: the stored plan holds what it needs.
      await this.narrowRevisionHolds(planId, revision)
    }
    session.undoing = false
    void this.advance(planId)
    this.ensureTimer()
    return true
  }

  /**
   * Keep `draft` after a start that was undone: the page confirms the same
   * challenge and starts the same draft again, until the draft expires. A
   * draft whose start lost to a reset or to an ending of the account's
   * plans goes instead.
   */
  private keepDraft(draft: PlanDraft): void {
    if (this.lost(draft.ticket)) {
      this.dropDraft(draft)
      return
    }
    const key = accountKeyOf(draft.chain, draft.account.address)
    this.drafts.set(key, draft)
    draft.timer = this.timers.setTimeout(
      () => {
        if (this.drafts.get(key) === draft) this.dropDraft(draft)
      },
      Math.max(0, draft.expiresAt - this.now())
    )
  }

  // -- page actions ---------------------------------------------------------

  /**
   * The selected account's plan on the active network, or what cannot be
   * read of it; nudges the engine. Nothing while the wallet is being reset
   * (`halt`).
   */
  async view(): Promise<QbitSendPlanView | null> {
    if (this.halted()) return null
    const chain = this.host.activeChain()
    const account = this.host.currentAccount()
    if (!account) return null
    const unreadable = this.unreadableFor(chain, account.address)
    if (unreadable) return this.unreadableView(unreadable, chain, account.address)
    const record = this.store.findOpen(chain, account.address)
    if (!record) return null
    const session = this.session(record.id)
    if (!session.adopted) await this.adopt(record.id)
    void this.advance(record.id)
    const current = this.store.get(record.id)
    return current ? this.viewOf(current) : null
  }

  /**
   * Re-authorise signing for this session and carry on with the plan as
   * confirmed. The plan is advanced by nothing while the resumed record is
   * written (`PlanSession.continuing`), and its signing is authorised
   * before anything advances it again, so no advance in between (a page's
   * read, the timer, a rerun) finds it signing unauthorised and pauses it.
   *
   * The continue approves the signatures the plan may still need as they
   * stand: their figures are read at its next advance, before anything else
   * (`readApproval`), whatever it resumes into, signing or waiting for its
   * merges or sending its payment. Every signing later in the session
   * continues them, as after a start, so a signature another request makes
   * with the key after them waits for the user's next continue.
   *
   * A continue that loses to a reset or to an ending of the account's plans
   * (a wallet removal) authorises nothing, and throws: what it wrote is that
   * ending's to end, which waits for it (see `endPlansOf`).
   *
   * Only the user at the unlocked wallet authorises signing. The UI port
   * carries no proof of the password, so a page left open on a locked
   * wallet, or any other caller, could otherwise approve a plan whose record
   * changed on disk, for the owner's next unlock to sign it unseen: a
   * continue while the wallet is locked is refused before anything is read
   * or written, whatever the plan paused for, and none is offered then
   * (`actionsOf`). A continue made while unlocked whose figures a lock kept
   * from being read has them read after the unlock (`readApproval`).
   *
   * The continue approves the plan the page shows, never only the one
   * stored: `termsDigest` is the digest of the terms of the view the page
   * shows (`QbitSendPlanView.termsDigest`), and anything but a digest is
   * refused before anything is read (`readQbitSendPlanTermsDigest`). The
   * store is plain extension storage, so after a restart it may hold
   * another record under the plan's id, at any revision, while a page
   * still shows the plan as it was. Unless the plan stored states exactly
   * the terms shown (`termsDigestOf`), when the call arrives and again in
   * the write that resumes it, the continue is refused
   * (`QbitSendPlanNotAsShownError`) before anything is authorised, written,
   * held or signed, and the page reads the plan again.
   */
  async continue(planId: unknown, termsDigest: unknown): Promise<QbitSendPlanView> {
    const shown = readQbitSendPlanTermsDigest(termsDigest)
    const record = this.ownPlan(planId)
    if (!this.host.isUnlocked()) {
      throw new Error('The Qbit send plan cannot continue while the wallet is locked')
    }
    if (this.termsDigestOf(record) !== shown) throw new QbitSendPlanNotAsShownError()
    const ticket = this.ticketFor(record.chain, record.account.address)
    if (!ticket) throw new Error('The Qbit send plan is not open')
    const work = this.continuePlan(record, ticket, shown)
    this.trackContinue(ticket.account, work)
    return work
  }

  private async continuePlan(
    record: QbitSendPlanRecord,
    ticket: WorkTicket,
    shown: string
  ): Promise<QbitSendPlanView> {
    const session = this.session(record.id)
    if (!session.adopted) await this.adopt(record.id)
    if (this.lost(ticket)) throw new Error('The Qbit send plan is not open')
    let resumed = false
    let lost = false
    let notAsShown = false
    let outcome: Awaited<ReturnType<QbitSendPlanEngine['mutate']>>
    session.continuing += 1
    try {
      outcome = await this.mutate(record.id, current => {
        resumed = false
        notAsShown = false
        // Offered only while the wallet is unlocked: a lock since the call
        // refuses it, as a continue while locked is.
        if (!actionsOf(current, this.host.isUnlocked()).includes('continue')) return undefined
        // What the page shows is what is resumed, or nothing is.
        notAsShown = this.termsDigestOf(current) !== shown
        if (notAsShown) return undefined
        resumed = true
        const reason = pauseReasonOf(current)
        const next: QbitSendPlanRecordInput = { ...current, phase: resumedPhase(current) }
        delete next.pause
        if (reason === 'payment_refused' || reason === 'payment_fee_too_low') {
          next.phase = 'sending'
        }
        return next
      })
      // Resumed only when the resumed record was written, and for an
      // account whose plans stand.
      if (outcome.record === undefined) resumed = false
      if (this.lost(ticket)) {
        lost = true
        resumed = false
      }
      if (resumed) {
        session.authorised = true
        // The user's continue approves the signatures left to make, as they
        // stand: the figures are read before the plan does anything else,
        // and a batch opens for them when a signature is due.
        if (session.batch) this.keyring.releaseP2mrPsbtSigningBatches([session.batch.id])
        session.batch = undefined
        session.approval = undefined
        session.approvalDue = true
        session.notSent.clear()
      }
    } finally {
      session.continuing -= 1
      // Whatever became of this continue, the plan is advanced once none is
      // writing it: an advance that made way for continues (see `run`) may
      // owe a start its first signing.
      if (session.continuing === 0) void this.advance(record.id)
    }
    if (lost) throw new Error('The Qbit send plan is not open')
    if (notAsShown) throw new QbitSendPlanNotAsShownError()
    if (!resumed) throw new Error('The Qbit send plan cannot continue now')
    this.ensureTimer()
    const current = outcome.record ?? this.store.get(record.id)
    if (!current) throw new Error('The Qbit send plan is not open')
    return this.viewOf(current)
  }

  /**
   * Cancel the plan before its payment may be in the network: signing
   * stops, the stored signed payment goes, and everything settled is let go
   * of (the inputs of merges never sent; inputs and outputs of merges sent,
   * which simply stay in the account as fewer, larger outputs). A merge
   * whose outcome is unknown keeps its inputs held, and the plan stays
   * `cancelling`, until a lookup finds it or proves it absent, or the
   * backstop (`QBIT_SEND_PLAN_CANCEL_BACKSTOP_MS`) passes; then the record
   * goes. Resolves to the plan as it is now, or null once nothing is left
   * of it. A plan whose payment may be in the network, or a version of whose
   * payment may still confirm (`paymentVersionMayConfirm`), is not
   * cancelled: it comes back as it was, nothing of it changed, its holds
   * included; but one that failed the checks of what its transactions are
   * is, whatever its payment's state, under the same rules, since nothing
   * else ends it (`cancellable`). An unreadable stored
   * plan is dropped from storage, the one entry its account was shown (an
   * entry naming only part of an account is shown to every account it could
   * be the plan of, with no plan of its own, and goes alone; a document of
   * another version, shown to every account, goes whole): what it held
   * cannot be read, so it held nothing.
   * An entry that only the one dropped made unreadable reads as its plan
   * again, and is taken up as a restart takes up a stored plan
   * (`takeUpMadeReadable`).
   */
  async cancel(planId: unknown): Promise<QbitSendPlanView | null> {
    if (this.halted()) throw new Error('The Qbit send plan is not open')
    const chain = this.host.activeChain()
    const account = this.host.currentAccount()
    const unreadable = account ? this.unreadableFor(chain, account.address) : undefined
    if (unreadable && account) {
      const view = this.unreadableView(unreadable, chain, account.address)
      if (planId === view.id) {
        // The entry shown to this account and nothing else, an entry naming
        // only part of an account included; a document of another version is
        // shown to every account, and goes whole.
        await this.discardUnreadable(
          'key' in unreadable ? { key: unreadable.key } : { document: true }
        )
        this.host.announce(view.id, view.revision + 1)
        return null
      }
    }
    const record = this.ownPlan(planId)
    const session = this.session(record.id)
    // Counted before anything is awaited: from here no merge leaves until
    // this cancel has written the plan (see `PlanSession.cancels`).
    session.cancels += 1
    try {
      if (!session.adopted) await this.adopt(record.id)
      if (!cancellable(record)) return this.viewOf(record)
      this.stopSigning(session)
      session.authorised = false
      const outcome = await this.mutate(record.id, current => {
        if (!cancellable(current) || current.phase === 'cancelling') return undefined
        const unknown =
          mergesOf(current).some(merge => merge.status === 'unknown') ||
          (current.carried ?? []).some(item => item.status === 'unknown')
        if (!unknown) return 'delete'
        const payment = paymentOf(current)
        const next = withStep(current, payment.txid, step => stepWithStatus(step, 'planned'))
        next.phase = 'cancelling'
        // A plan that failed its checks keeps saying so while it cancels.
        if (!failedItsChecks(current)) delete next.pause
        return withExtra(next, { cancelledAt: this.now() })
      })
      session.authorised = false
      if (outcome.deleted) return null
      this.ensureTimer()
      void this.advance(record.id)
      const current = outcome.record ?? outcome.unchanged ?? this.store.get(record.id)
      return current ? this.viewOf(current) : null
    } finally {
      session.cancels -= 1
    }
  }

  /**
   * A wallet was removed: end every plan of the accounts that belonged to
   * it alone (those it signed for and no wallet that stays signs for),
   * `accounts` naming each by network and address, as a cancel ends one,
   * whether or not it is the selected account's. Its drafts go; signing
   * stops and is no longer authorised; and nothing more is signed or
   * broadcast for it. A plan before its payment may be in the network is
   * cancelled: its record goes with its stored signed payment and its holds,
   * unless a merge's outcome is unknown, when it cancels (`cancelling`)
   * until that merge is found or proven absent, holding only that merge's
   * inputs, and nothing of it is signed or sent meanwhile. A plan whose
   * payment may already be in the network, a version of whose payment may
   * still confirm (`paymentVersionMayConfirm`), or that completed, cannot be
   * un-sent: its record and its holds go all the same, there being no
   * wallet left to follow it for, and it is named in `mayHaveBeenSent`. An
   * entry the store cannot read, filed under one of the accounts or naming
   * only an address that is one of theirs (`accountOfEntry`), goes too (a
   * document of another version, which may hold any account's plan, stays,
   * and so does an entry naming no address); an entry that only such an
   * entry made unreadable reads as its plan again, and is ended here when it
   * is one of the accounts', and goes on, held again, when it is not
   * (`takeUpMadeReadable`).
   *
   * Never throws, and a storage write refused on the way stops none of it:
   * an entry that cannot be dropped, or a plan whose ending cannot be
   * written, is logged and left as it was, and every other entry and plan
   * is ended all the same. What is left is named in `notEnded`
   * (`QbitSendPlanEnding`) and held back: the accounts it is of stay being
   * ended, so nothing of it is signed, broadcast or advanced, no work
   * begins for them, and an entry of theirs made readable is held again but
   * goes no further. It is ended again, by these rules, at every kick of
   * the engine (each tick, the timer running while anything is left; each
   * unlock; the end of a reset), until nothing of the accounts is left, its
   * holds going with it (`endLeftOver`); what is left is logged again only
   * when it changes, and a plan such an attempt ends whose payment may be
   * in the network is logged as the removal logs one. What the removal left
   * is told to every wallet page once, by the wallet as the removal
   * completes (`QbitSendPlansNotEndedNotice`).
   *
   * The holding back outlives a restart through the removal's record, which
   * the wallet writes to disk before it removes anything, naming the
   * accounts it ends (`removalRecorded`), and hands back to the engine as it
   * starts (`restoreRemovals`). Until the record is forgotten on disk, the
   * accounts it names are held back as left-overs are, whatever the store
   * holds: nothing of their plans is signed, broadcast or advanced, and no
   * work begins for them. With `removal`, the id of the record of the
   * removal that has removed the wallet, the record is forgotten once
   * nothing of its accounts is left, nor anything the store cannot tell the
   * account of that may be one of theirs (which an account it may be the
   * plan of, with no plan of its own, is shown, for the user to drop:
   * `unreadableFor`), here when nothing is, else by the attempt that ends
   * the last of it; one storage refuses to forget is tried again at later
   * kicks, spaced out, its accounts held back meanwhile (`settleRemovals`).
   * A record read as the background starts is judged
   * from the keyring (`QbitSendPlanEngineHost.judgeRemoval`) once it can
   * be: its wallet gone, its accounts' plans are ended by these rules, and
   * the record then forgotten; its wallet still there, the record is
   * forgotten, nothing ended. Until then nothing of them is ended. As no
   * work begins for an account while a record names it, a plan stored under
   * such an account was made before that record was written, by the wallet
   * removed or by work begun before; ending it never ends a plan of a
   * wallet added since, the same wallet added again included.
   *
   * Work under way for the accounts settles first, and none begins until
   * this resolves (see `lost`): a prepare keeps no draft; a start answers
   * `draft_expired`, its hold let go of, and a new plan it wrote removed
   * (`loseStart`); a continue authorises nothing and throws. A revision or
   * a continue that wrote the plan leaves it to be ended here with the
   * others, and an advance broadcasts nothing more for them (`mayBroadcast`).
   * So when this resolves, no plan of the accounts is stored, held,
   * authorised or about to be written, beyond what a cancel keeps: the
   * inputs of a merge of unknown outcome, until it is found or proven
   * absent; and beyond what a refused write left, held back as above.
   */
  async endPlansOf(
    accounts: readonly { chain: ChainType; address: string }[],
    removal?: string
  ): Promise<QbitSendPlanEnding> {
    const record = removal === undefined ? undefined : this.removals.get(removal)
    const owned = new Set(accounts.map(item => accountKeyOf(item.chain, item.address)))
    for (const account of owned) {
      const ending = this.endings.get(account) ?? { count: 0, underWay: 0 }
      ending.count += 1
      ending.underWay += 1
      this.endings.set(account, ending)
    }
    let outcome: { ended: string[]; mayHaveBeenSent: string[] } = { ended: [], mayHaveBeenSent: [] }
    let notEnded: QbitSendPlanEnding['notEnded']
    try {
      for (const draft of [...this.drafts.values()]) {
        if (owned.has(accountKeyOf(draft.chain, draft.account.address))) this.dropDraft(draft)
      }
      // Nothing of the accounts signs any more, whatever it awaits now.
      this.stopSigningOf(owned)
      await this.settleWorkOf(owned)
      outcome = await this.endStoredPlansOf(owned)
    } finally {
      // What is left is read and held back with nothing awaited between,
      // so no account is let go of while something of it is stored.
      const left = this.leftOf(owned)
      notEnded = left.notEnded
      for (const account of owned) {
        const ending = this.endings.get(account)
        if (ending) ending.underWay -= 1
        this.holdBack(account, left.accounts.has(account))
      }
      // What is left now is what the removal reports (`notEnded`): a later
      // attempt logs only a change of it.
      this.endingsLeftNoted = this.leftKey(this.leftOf(this.endingsLeft).notEnded)
      // The wallet is gone: from here its record's accounts are ended with
      // what endings left, until nothing of them is (`endLeftOver`).
      if (record) record.wallet = 'removed'
    }
    // Its record is forgotten at once when nothing of its accounts is left;
    // otherwise, or when storage refuses, at a later kick.
    if (removal !== undefined && record) {
      await this.settleRemovals([[removal, record]])
      this.ensureTimer()
    }
    return notEnded ? { ...outcome, notEnded } : outcome
  }

  /**
   * What is left now of the plans of `accounts` that an ending did not end,
   * as `endPlansOf` reports it (`QbitSendPlanEnding.notEnded`); undefined
   * when nothing is.
   */
  notEndedOf(
    accounts: readonly { chain: ChainType; address: string }[]
  ): QbitSendPlanEnding['notEnded'] {
    return this.leftOf(new Set(accounts.map(item => accountKeyOf(item.chain, item.address))))
      .notEnded
  }

  /** Stop the signing of every stored plan of the `owned` accounts, and authorise none. */
  private stopSigningOf(owned: ReadonlySet<string>): void {
    let records: QbitSendPlanRecord[]
    try {
      records = this.store.list()
    } catch {
      return
    }
    for (const record of records) {
      if (!owned.has(accountKeyOf(record.chain, record.account.address))) continue
      const session = this.sessions.get(record.id)
      if (!session) continue
      this.stopSigning(session)
      session.authorised = false
    }
  }

  /**
   * Resolves once no start and no continue of the `owned` accounts is under
   * way: none begins while their plans are being ended (`ticketFor`).
   */
  private async settleWorkOf(owned: ReadonlySet<string>): Promise<void> {
    for (;;) {
      const work: Promise<unknown>[] = []
      for (const [account, start] of this.starts) {
        if (owned.has(account)) work.push(start.result)
      }
      for (const [account, continues] of this.continues) {
        if (owned.has(account)) work.push(...continues)
      }
      if (work.length === 0) return
      await Promise.allSettled(work)
    }
  }

  /**
   * End every stored plan of the `owned` accounts, as `endPlansOf` says.
   * Their entries the store cannot read (`accountOfEntry`) go first, the
   * store read again after each: dropping one can make another readable,
   * and one of the accounts made readable so is among the plans read once
   * none of their entries is left unreadable, and is ended with them. An
   * entry that cannot be dropped, or a plan that cannot be ended, is logged
   * to `log` and stops nothing: what is left is read afterwards (`leftOf`).
   */
  private async endStoredPlansOf(
    owned: ReadonlySet<string>,
    log: (message: string, error?: unknown) => void = this.log
  ): Promise<{ ended: string[]; mayHaveBeenSent: string[] }> {
    const ended: string[] = []
    const mayHaveBeenSent: string[] = []
    let records: QbitSendPlanRecord[]
    try {
      const tried = new Set<string>()
      for (;;) {
        const entry = this.store
          .unreadable()
          .plans.find(item => accountOfEntry(item, owned) !== undefined && !tried.has(item.key))
        if (!entry) break
        tried.add(entry.key)
        try {
          await this.discardUnreadable({ key: entry.key })
          this.host.announce(
            entry.id ?? QBIT_SEND_PLAN_UNREADABLE_ID,
            QBIT_SEND_PLAN_VIEW_REVISION_STRIDE
          )
        } catch (error) {
          // It stays as it was: unreadable, holding nothing.
          log('An entry of a removed wallet the store cannot read could not be dropped', error)
        }
      }
      records = this.store.list()
    } catch (error) {
      log('Qbit send plans of a removed wallet could not be read', error)
      return { ended, mayHaveBeenSent }
    }
    for (const record of records) {
      if (!owned.has(accountKeyOf(record.chain, record.account.address))) continue
      try {
        const session = this.session(record.id)
        this.stopSigning(session)
        session.authorised = false
        let sent = false
        const outcome = await this.mutate(record.id, current => {
          sent =
            current.phase === 'completed' ||
            paymentMayBeSent(current) ||
            paymentVersionMayConfirm(current)
          if (sent) return 'delete'
          if (current.phase === 'cancelling') return undefined
          const unknown =
            mergesOf(current).some(merge => merge.status === 'unknown') ||
            (current.carried ?? []).some(item => item.status === 'unknown')
          if (!unknown) return 'delete'
          const next = withStep(current, paymentOf(current).txid, step =>
            stepWithStatus(step, 'planned')
          )
          next.phase = 'cancelling'
          if (!failedItsChecks(current)) delete next.pause
          return withExtra(next, { cancelledAt: this.now() })
        })
        // Whatever the mutation found, no signing resumes for the plan.
        const left = this.sessions.get(record.id)
        if (left) left.authorised = false
        ended.push(record.id)
        if (sent) mayHaveBeenSent.push(record.id)
        if (!outcome.deleted) {
          void this.advance(record.id)
          this.ensureTimer()
        }
      } catch (error) {
        log('A Qbit send plan of a removed wallet could not be ended', error)
      }
    }
    return { ended, mayHaveBeenSent }
  }

  /**
   * What an ending leaves of the plans of `accounts` now: each readable
   * plan of theirs that is not cancelling (one cancelling is ended, waiting
   * only for a merge's outcome), and each entry the store cannot read that
   * is one of theirs, filed under it or naming only its address
   * (`accountOfEntry`); all of them, when the store cannot be read.
   */
  private leftOf(accounts: ReadonlySet<string>): {
    accounts: Set<string>
    notEnded?: QbitSendPlanEnding['notEnded']
  } {
    const left = new Set<string>()
    if (accounts.size === 0) return { accounts: left }
    const plans: string[] = []
    const unreadable: string[] = []
    try {
      for (const record of this.store.list()) {
        const account = accountKeyOf(record.chain, record.account.address)
        if (record.phase === 'cancelling' || !accounts.has(account)) continue
        left.add(account)
        plans.push(record.id)
      }
      for (const entry of this.store.unreadable().plans) {
        const account = accountOfEntry(entry, accounts)
        if (account === undefined) continue
        left.add(account)
        unreadable.push(entry.id ?? QBIT_SEND_PLAN_UNREADABLE_ID)
      }
    } catch {
      return {
        accounts: new Set(accounts),
        notEnded: { plans: [], unreadable: [], storeUnavailable: true },
      }
    }
    return left.size === 0
      ? { accounts: left }
      : { accounts: left, notEnded: { plans, unreadable } }
  }

  /**
   * Whether the store may hold a plan of one of `accounts` that it cannot
   * tell the account of: a document this version cannot read, which may
   * hold any account's plan; an entry naming no address, of no network or
   * of a network one of them is on (what `couldBePlanOf` asks of an entry
   * with no address), which only the user can drop, from the page of such
   * an account (`unreadableFor`); or the
   * store cannot be read. An entry naming an address is one account's at
   * most (`accountOfEntry`): one of theirs is ended with their plans and
   * counted as left until it goes (`leftOf`), and another account's is not
   * theirs. A removal's record outlives what counts (`settleRemovals`).
   */
  private unattributableFor(accounts: ReadonlySet<string>): boolean {
    try {
      const unreadable = this.store.unreadable()
      if (unreadable.document !== undefined) return true
      const chains = new Set([...accounts].map(chainOfAccountKey))
      return unreadable.plans.some(
        entry =>
          entry.address === undefined && (entry.chain === undefined || chains.has(entry.chain))
      )
    } catch {
      return true
    }
  }

  /**
   * Hold `account`'s ending under way for what an ending `left` of it, or,
   * once nothing of it is left, let go of that hold (see `endingsLeft`).
   */
  private holdBack(account: string, left: boolean): void {
    const ending = this.endings.get(account)
    if (!ending) return
    if (left && !this.endingsLeft.has(account)) {
      this.endingsLeft.add(account)
      ending.underWay += 1
      this.ensureTimer()
    } else if (!left && this.endingsLeft.delete(account)) {
      ending.underWay -= 1
    }
  }

  /** `notEnded` as a key that tells two of them apart, or '' when nothing is left. */
  private leftKey(notEnded: QbitSendPlanEnding['notEnded']): string {
    if (!notEnded) return ''
    return JSON.stringify([
      [...notEnded.plans].sort(),
      [...notEnded.unreadable].sort(),
      notEnded.storeUnavailable === true,
    ])
  }

  /**
   * End again what endings left (`endPlansOf`), as they end it, unless an
   * attempt is under way or the wallet is being reset; run at every kick
   * (`kickAll`), and a reset waits for it (`halt`). The removal records not
   * judged yet are judged first, when they can be (`judgeRemovals`), and
   * the accounts of each whose wallet is gone are ended with the left-overs.
   * An account found with nothing left is let go of; one with something
   * left stays held back for the next kick, the timer running. Then each
   * record whose wallet is known is forgotten when it can be
   * (`settleRemovals`). A refusal is not logged on its own: what is left is
   * logged when it changes, with a refusal of this attempt, and so is the
   * end of it; and a plan ended whose payment may be in the network is
   * logged as the removal logs one.
   */
  private endLeftOver(): void {
    if (this.endingLeftOver !== undefined || this.halted()) return
    this.judgeRemovals()
    const accounts = new Set(this.endingsLeft)
    for (const record of this.removals.values()) {
      if (record.wallet === 'removed') for (const account of record.accounts) accounts.add(account)
    }
    if (accounts.size === 0 && !this.removalsToSettle()) return
    let refusal: unknown
    this.endingLeftOver = (async (): Promise<void> => {
      if (accounts.size > 0) {
        const { mayHaveBeenSent } = await this.endStoredPlansOf(accounts, (_message, error) => {
          refusal ??= error
        })
        const left = this.leftOf(accounts)
        for (const account of accounts) this.holdBack(account, left.accounts.has(account))
        if (mayHaveBeenSent.length > 0) {
          this.log(qbitSendPlansMayHavePaidNote(mayHaveBeenSent.length))
        }
        const now = this.leftOf(this.endingsLeft).notEnded
        const key = this.leftKey(now)
        if (key !== this.endingsLeftNoted) {
          this.endingsLeftNoted = key
          if (now) this.log(qbitSendPlansNotEndedNote(now), refusal)
          else this.log(QBIT_SEND_PLANS_ENDED_NOW_NOTE)
        }
      }
      await this.settleRemovals([...this.removals])
    })()
      .catch((error: unknown) => {
        this.log('What a removed wallet left of its Qbit send plans could not be ended', error)
      })
      .finally(() => {
        this.endingLeftOver = undefined
        this.ensureTimer()
      })
  }

  /**
   * A wallet removal has stored its record on disk, under `id`, naming
   * `accounts`, the accounts whose plans it ends, before it removes
   * anything: from here until the record is forgotten on disk, they are
   * held back as endings' left-overs are, and no work begins for them (see
   * `endPlansOf`): no prepare, start or continue. Work begun before goes on
   * and is answered as it ends (a start, a revision or a continue under
   * way), its plan held back with the others, until the removal ends them
   * (`endPlansOf`, which work still under way then loses to) or the record
   * goes and they advance again (`lost`).
   * What became of the wallet is told by `endPlansOf` with `id` (removed)
   * or by `removalUndone` (it stays); until then nothing of the accounts is
   * ended, and the record is judged only as the host allows
   * (`QbitSendPlanEngineHost.judgeRemoval`).
   */
  removalRecorded(id: string, accounts: readonly { chain: ChainType; address: string }[]): void {
    const record: RemovalRecord = {
      accounts: new Set(accounts.map(item => accountKeyOf(item.chain, item.address))),
    }
    this.removals.set(id, record)
    for (const account of record.accounts) this.holdForRemovals(account)
  }

  /**
   * The removal that stored record `id` failed before it removed anything:
   * its wallet stays, and the record is forgotten, nothing of its accounts
   * ended. They stay held back until storage took that, tried now, and
   * again at every kick while storage refuses. Never rejects.
   */
  async removalUndone(id: string): Promise<void> {
    const record = this.removals.get(id)
    if (!record) return
    record.wallet = 'stays'
    await this.settleRemovals([[id, record]])
    this.ensureTimer()
  }

  /**
   * The wallet removal records the background found stored as it started,
   * each by its id and the accounts it names, and every account that a
   * stored record this version cannot read names (`unreadable`), handed to
   * the engine before anything of a plan advances: each account is held
   * back until the record naming it is forgotten on disk. A record is
   * judged and settled as `endPlansOf` says. The accounts a record this
   * version cannot read names stay held back while the background runs, and
   * nothing of them is ended: what that record means is not known here.
   * What the engine kept of earlier records goes.
   */
  restoreRemovals(stored: {
    records: readonly {
      id: string
      accounts: readonly { chain: ChainType; address: string }[]
    }[]
    unreadable: readonly { chain: ChainType; address: string }[]
  }): void {
    const touched = new Set([...this.removalHeld])
    this.removals.clear()
    this.removalsRefused.clear()
    this.removalsUnreadable = new Set(
      stored.unreadable.map(item => accountKeyOf(item.chain, item.address))
    )
    for (const record of stored.records) {
      this.removals.set(record.id, {
        accounts: new Set(record.accounts.map(item => accountKeyOf(item.chain, item.address))),
      })
    }
    for (const record of this.removals.values()) {
      for (const account of record.accounts) touched.add(account)
    }
    for (const account of this.removalsUnreadable) touched.add(account)
    for (const account of touched) this.holdForRemovals(account)
  }

  /**
   * Judge each removal record whose wallet is not known yet, as the host
   * judges it from the keyring now (`QbitSendPlanEngineHost.judgeRemoval`):
   * its wallet gone, or there still; one no longer stored goes, its
   * accounts let go of. One the host cannot judge now waits.
   */
  private judgeRemovals(): void {
    const released = new Set<string>()
    for (const [id, record] of [...this.removals]) {
      if (record.wallet !== undefined) continue
      const verdict = this.host.judgeRemoval(id)
      if (verdict === 'removed' || verdict === 'stays') {
        record.wallet = verdict
      } else if (verdict === 'forgotten') {
        this.removals.delete(id)
        for (const account of record.accounts) {
          this.holdForRemovals(account)
          if (!this.removalHeld.has(account)) released.add(account)
        }
      }
    }
    this.advanceAccounts(released)
  }

  /**
   * Forget on disk each of the removal records `entries` names whose
   * wallet is known: one whose wallet stays at once, and one whose wallet is
   * gone once nothing of its accounts is left (`leftOf`) and the store holds
   * nothing it cannot tell the account of that may be the plan of one of
   * them (`unattributableFor`). Once storage has taken it, its accounts are
   * let go of, unless another record names them, and their plans advance
   * again. One storage refuses to forget stays, holding its accounts back,
   * and is tried again at a later kick: one whose wallet stays, which holds
   * back a wallet in use, at every kick (each tick, each unlock); one whose
   * wallet is gone at the kick its next try is due, the tries spaced out
   * (`qbitSendPlanRetrySpacing`: 15 seconds after its first refusal, then
   * twice as long each time, every 8 minutes at most), and at each unlock
   * (`onUnlock`). A try is one write of the forget's own, after which the
   * preferences' storage adapter saves the whole store once more on its own
   * (see `PreferenceService.forgetQbitSendPlanRemoval`); only the first
   * refusal in a row of each is logged here. Never rejects.
   */
  private async settleRemovals(
    entries: readonly (readonly [string, RemovalRecord])[]
  ): Promise<void> {
    const released = new Set<string>()
    for (const [id, record] of entries) {
      if (record.wallet === undefined || this.removals.get(id) !== record) continue
      if (
        record.wallet === 'removed' &&
        (this.leftOf(record.accounts).accounts.size > 0 || this.unattributableFor(record.accounts))
      ) {
        continue
      }
      const refused = this.removalsRefused.get(id)
      if (refused && this.now() < refused.retryAt) continue
      try {
        await this.host.forgetRemoval(id)
      } catch (error) {
        const refusals = (refused?.refusals ?? 0) + 1
        const spacing = record.wallet === 'stays' ? 0 : qbitSendPlanRetrySpacing(refusals)
        this.removalsRefused.set(id, { refusals, retryAt: this.now() + spacing })
        if (refusals === 1) this.log(QBIT_SEND_PLAN_REMOVAL_KEPT_NOTE, error)
        continue
      }
      this.removalsRefused.delete(id)
      // Another settling, or a judgement that found it no longer stored,
      // let go of it meanwhile.
      if (this.removals.get(id) !== record) continue
      this.removals.delete(id)
      for (const account of record.accounts) {
        this.holdForRemovals(account)
        if (!this.removalHeld.has(account)) released.add(account)
      }
    }
    this.advanceAccounts(released)
  }

  /**
   * Hold `account` back while a removal record names it, one ending more
   * under way, as `holdBack` holds an ending's left-overs; once none does,
   * let go of that hold (see `removalHeld`).
   */
  private holdForRemovals(account: string): void {
    const named =
      this.removalsUnreadable.has(account) ||
      [...this.removals.values()].some(record => record.accounts.has(account))
    if (named && !this.removalHeld.has(account)) {
      const ending = this.endings.get(account) ?? { count: 0, underWay: 0 }
      ending.underWay += 1
      this.endings.set(account, ending)
      this.removalHeld.add(account)
    } else if (!named && this.removalHeld.delete(account)) {
      const ending = this.endings.get(account)
      if (ending) ending.underWay -= 1
    }
  }

  /**
   * Whether a removal record whose wallet is known waits to be settled
   * (`settleRemovals`): the timer runs while one does (`ensureTimer`).
   */
  private removalsToSettle(): boolean {
    return [...this.removals.values()].some(record => record.wallet !== undefined)
  }

  /** Advance the stored plans of `accounts` on the active network, which a hold let go of. */
  private advanceAccounts(accounts: ReadonlySet<string>): void {
    if (accounts.size === 0 || !this.started || this.halted()) return
    let plans: QbitSendPlanRecord[]
    try {
      plans = this.store.list()
    } catch {
      return
    }
    const chain = this.host.activeChain()
    for (const record of plans) {
      if (record.chain !== chain) continue
      if (accounts.has(accountKeyOf(record.chain, record.account.address))) {
        void this.advance(record.id)
      }
    }
    this.ensureTimer()
  }

  /** Remove a completed plan. */
  async dismiss(planId: unknown): Promise<void> {
    if (this.halted()) throw new Error('The Qbit send plan is not open')
    const record = this.ownPlan(planId)
    let refused = false
    await this.mutate(record.id, current => {
      refused = false
      if (current.phase !== 'completed') {
        refused = true
        return undefined
      }
      return 'delete'
    })
    // A dismissed plan keeps the timer running no longer; one reopened
    // meanwhile is refused, as it is (see `reopenCompleted`).
    this.ensureTimer()
    if (refused) throw new Error('Only a completed Qbit send plan can be dismissed')
  }

  /** The stored plan `planId`, when it is the selected account's on the active network; throws otherwise. */
  private ownPlan(planId: unknown): QbitSendPlanRecord {
    const record = typeof planId === 'string' ? this.store.get(planId) : undefined
    const account = this.host.currentAccount()
    if (
      !record ||
      !account ||
      record.chain !== this.host.activeChain() ||
      record.account.address !== account.address
    ) {
      throw new Error('The Qbit send plan is not open')
    }
    return record
  }

  // -- unreadable plans -----------------------------------------------------

  /**
   * Drop what the store cannot read (`QbitSendPlanStore.discardUnreadable`),
   * and take up every plan that dropping it made readable
   * (`takeUpMadeReadable`). Every discard of the engine goes through here.
   * Resolves to how many entries went.
   */
  private async discardUnreadable(target: { key: string } | { document: true }): Promise<number> {
    const { dropped, madeReadable } = await this.store.discardUnreadable(target)
    if (madeReadable.length > 0) {
      await this.takeUpMadeReadable(madeReadable.map(record => record.id))
    }
    return dropped
  }

  /**
   * Take up plans `planIds`, which a discard made readable, as a restart
   * takes up the stored plans, and no further. Each held nothing while it
   * could not be read: before anything else its outputs are held again
   * through the guard's restore, under `restore`'s conflict rule
   * (`keepRestoration`), so it pauses `outputs_spent` when something else
   * holds them or spent them. Its session authorises no signing: nothing of
   * it is signed until a continue made while unlocked, its first advance or
   * read adopts it (`adopt`), and a payment it stored signed goes out by the
   * rules every plan's does. Every page hears of it, at a revision above
   * any view of it shown before: the stand-in it was shown as, or a view
   * from before a restart, its record's revision being stored. And it
   * advances as a plan found at start-up does, unless its account's plans
   * are being ended, whose ending ends it (`endStoredPlansOf`).
   *
   * Nothing is held or advanced while the wallet is being reset: `resume`
   * holds again what is stored once the reset is over. A reset that begins
   * while this holds waits for it (`halt`), and it lets go of what it held.
   * A failure is logged, the discard standing: such a plan takes its hold
   * at its first advance (`ensureHold`).
   */
  private takeUpMadeReadable(planIds: readonly string[]): Promise<void> {
    const work = this.holdMadeReadable(planIds).catch((error: unknown) => {
      this.log('Qbit send plans made readable could not be held again', error)
    })
    this.takingUp.add(work)
    void work.then(() => this.takingUp.delete(work))
    return work
  }

  /** The work of `takeUpMadeReadable`. */
  private async holdMadeReadable(planIds: readonly string[]): Promise<void> {
    if (this.halted()) return
    const generation = this.generation
    const ids = new Set(planIds)
    // Read and handed to the guard in one step, as `restore` does: a write
    // of these plans that lands later lets go of holds after these are taken.
    const holds = this.store.planHolds().filter(entry => ids.has(entry.planId))
    if (holds.length === 0) return
    const restoration = await this.guard.restorePlanHolds(holds)
    if (this.halted()) {
      for (const entry of holds) {
        await this.guard.releasePlanOutpoints(entry.planId, entry.outpoints)
      }
      return
    }
    if (generation !== this.generation) return
    // A plan deleted meanwhile let go of its hold after this took it.
    const stored = (planId: string): boolean => this.store.get(planId) !== undefined
    this.keepRestoration({
      ...restoration,
      holds: new Map([...restoration.holds].filter(([planId]) => stored(planId))),
      conflicts: restoration.conflicts.filter(({ planId }) => stored(planId)),
    })
    const chain = this.host.activeChain()
    for (const { planId } of holds) {
      const record = this.store.get(planId)
      if (!record) continue
      this.host.announce(planId, (record.revision + 1) * QBIT_SEND_PLAN_VIEW_REVISION_STRIDE)
      const ending = this.endings.get(accountKeyOf(record.chain, record.account.address))
      if (this.started && record.chain === chain && !(ending && ending.underWay > 0)) {
        void this.advance(planId)
      }
    }
    this.ensureTimer()
  }

  /**
   * What the store cannot read for `address` on `chain`: an entry filed
   * under that account; else what may be the account's plan though it does
   * not name the account: the whole document (another version), which may
   * hold any account's plan, or an entry naming only part of an account that
   * could be this one (`couldBePlanOf`: naming nothing of an account, only
   * this network, or only this address). An account with a readable plan of
   * its own is shown such an entry only once that plan is gone (`findOpen`:
   * a completed one once dismissed), its plan shown meanwhile. The account
   * is shown it in place of a plan, and its cancel drops it (`cancel`);
   * until then no plan is prepared or started for the account
   * (`plan_open`). A wallet removal's record waits for it to go when it
   * could be the plan of one of the record's accounts (`unattributableFor`).
   */
  private unreadableFor(
    chain: ChainType,
    address: string
  ): QbitSendPlanUnreadable | { document: true } | undefined {
    const unreadable = this.store.unreadable()
    if (unreadable.document) return { document: true }
    const own = unreadable.plans.find(plan => plan.chain === chain && plan.address === address)
    if (own) return own
    if (this.store.findOpen(chain, address)) return undefined
    return unreadable.plans.find(plan => couldBePlanOf(plan, chain, address))
  }

  /**
   * A stored plan this version cannot read, as its account is shown it:
   * paused `unreadable`, with only `cancel`, which drops it from storage.
   * Its outputs are not held, since what it would hold cannot be read. It
   * names this run of the background, as every view does, and states no
   * terms (`QbitSendPlanView.termsDigest`).
   */
  private unreadableView(
    unreadable: QbitSendPlanUnreadable | { document: true },
    chain: ChainType,
    address: string
  ): QbitSendPlanView {
    const id = 'id' in unreadable && unreadable.id ? unreadable.id : QBIT_SEND_PLAN_UNREADABLE_ID
    return {
      id,
      chain,
      address,
      recipient: '',
      target: 'amount',
      amount: 0,
      change: 0,
      feeRate: 0,
      totalFee: 0,
      steps: [],
      sent: false,
      phase: 'paused',
      pause: { reason: 'unreadable' },
      actions: ['cancel'],
      signaturesDone: 0,
      signaturesTotal: 0,
      paymentTxid: '',
      createdAt: 0,
      updatedAt: 0,
      revision: 1,
      backgroundId: this.backgroundId,
    }
  }

  // -- the loop -------------------------------------------------------------

  /**
   * Advance plan `planId` as far as it can go now. One runs per plan at a
   * time; a call while one runs makes it run once more when it ends. None
   * runs while the wallet is being reset (`halt`).
   */
  advance(planId: string): Promise<void> {
    if (this.halted()) return Promise.resolve()
    const session = this.session(planId)
    if (session.running) {
      session.rerun = true
      return session.running
    }
    const running = (async (): Promise<void> => {
      let madeWay = false
      try {
        do {
          session.rerun = false
          madeWay = await this.run(planId)
        } while (session.rerun)
      } finally {
        session.running = undefined
        // A start waiting on this plan's first signing waits no longer: the
        // advance that would have made it is over. One that only made way
        // for a continue writing the plan is not that advance: the
        // continue's end advances the plan again (see `continue`).
        if (!madeWay) this.firstSigningFailed(session, undefined)
        this.settleSession(planId)
        this.ensureTimer()
      }
    })()
    session.running = running
    return running
  }

  private kickAll(): void {
    if (this.halted()) return
    this.endLeftOver()
    let plans: QbitSendPlanRecord[]
    try {
      plans = this.store.list()
    } catch {
      return
    }
    const chain = this.host.activeChain()
    for (const record of plans) {
      if (record.chain === chain) void this.advance(record.id)
    }
    this.ensureTimer()
  }

  /**
   * Keep the timer running while a plan is signing, waiting, sending or
   * cancelling, or is paused while its payment may be in the network (see
   * `reconcilePayment`) or a version of it that left the wallet without a
   * verdict may still confirm (`paymentVersionMayConfirm`, see
   * `stepPaused`), and stop it once none is. A tick advances such a plan as
   * a page's read does, so with every page closed it completes once a
   * version is found, or forgets the versions once none can confirm. A plan
   * that failed the checks of what its transactions are keeps no timer for
   * its versions: nothing completes it from its record. A completed plan
   * whose named transaction has not confirmed (its payment step is not
   * `confirmed`) keeps the timer running too, as a waiting plan does: a
   * page's read, an unlock or another plan's tick is not enough, since with
   * every page closed it must still name what replaced that transaction, or
   * reopen when nothing pays the recipient (see `stepCompleted`); once that
   * transaction has confirmed, or the plan is dismissed, it keeps the timer
   * no longer. It runs as well while an ending left something
   * (`endLeftOver`).
   */
  private ensureTimer(): void {
    if (!this.started || this.halted()) return
    let active: boolean
    try {
      active = this.store
        .list()
        .some(
          record =>
            ['signing', 'waiting', 'sending', 'cancelling'].includes(record.phase) ||
            (record.phase === 'paused' &&
              (paymentMayBeSent(record) ||
                (paymentVersionMayConfirm(record) && !failedItsChecks(record)))) ||
            (record.phase === 'completed' && paymentOf(record).status !== 'confirmed')
        )
    } catch {
      return
    }
    if (!active && this.endingsLeft.size === 0 && !this.removalsToSettle()) {
      if (this.timer !== undefined) this.timers.clearTimeout(this.timer)
      this.timer = undefined
      return
    }
    if (this.timer !== undefined) return
    this.timer = this.timers.setTimeout(() => {
      this.timer = undefined
      this.kickAll()
    }, QBIT_SEND_PLAN_TICK_MS)
  }

  /**
   * One pass of `advance`. Resolves to whether it stopped only to make way
   * for a continue that is writing the plan (`PlanSession.continuing`).
   */
  private async run(planId: string): Promise<boolean> {
    const generation = this.generation
    for (let iteration = 0; iteration < QBIT_SEND_PLAN_MAX_ITERATIONS; iteration++) {
      if (this.generation !== generation) return false
      const record = this.store.get(planId)
      if (!record) return false
      // Held back until the ending that left it ends it (`endingsLeft`), and
      // while a wallet removal's record names its account (`removalHeld`).
      const account = accountKeyOf(record.chain, record.account.address)
      if (this.endingsLeft.has(account) || this.removalHeld.has(account)) return false
      if (record.chain !== this.host.activeChain()) {
        // A continue's figures are read on the plan's network only: the key
        // may sign on another before the plan is back (see `onUnlock`).
        const left = this.sessions.get(planId)
        if (left) left.approvalDue = false
        return false
      }
      const session = this.session(planId)
      if (session.removing !== undefined) {
        await this.removeUndone(planId)
        return false
      }
      if (session.undoing || session.starting) return false
      if (session.continuing > 0) return true
      let outcome: StepOutcome
      try {
        if (session.ticks >= QBIT_SEND_PLAN_VIEW_REVISION_STRIDE / 2) {
          // Never reached in practice, since writes come far more often;
          // a write keeps the view's revision within its stride.
          await this.mutate(planId, current => ({ ...current }))
          continue
        }
        if (!session.adopted) {
          await this.adopt(planId)
          continue
        }
        if (session.restoreConflict) {
          await this.pause(planId, 'outputs_spent')
          session.restoreConflict = false
          continue
        }
        // What a continue approved is read before the plan does anything
        // else, and so before it can sign.
        if (session.approvalDue && session.authorised && this.host.isUnlocked()) {
          await this.readApproval(record, session)
          continue
        }
        await this.ensureHold(record, session)
        outcome = await this.step(record, session)
      } catch (error) {
        if (isStoreConflict(error)) continue
        this.log('Qbit send plan advance failed', error)
        return false
      }
      if (outcome === 'idle') return false
    }
    return false
  }

  private async step(record: QbitSendPlanRecord, session: PlanSession): Promise<StepOutcome> {
    // A payment that may be in the network is looked up whatever the plan
    // is doing: sending looks it up itself, and a completed plan's is the
    // completion's to follow.
    if (
      paymentMayBeSent(record) &&
      record.phase !== 'sending' &&
      record.phase !== 'completed' &&
      (await this.reconcilePayment(record, session))
    ) {
      return 'again'
    }
    switch (record.phase) {
      case 'signing':
        return this.stepSigning(record, session)
      case 'waiting':
        return this.stepWaiting(record, session)
      case 'sending':
        return this.stepSending(record, session)
      case 'paused':
        return this.stepPaused(record, session)
      case 'cancelling':
        return this.stepCancelling(record, session)
      case 'completed':
        return this.stepCompleted(record, session)
    }
  }

  /**
   * The plan's hold, which a restart restores and every spend presents. A
   * plan without one (never restored) takes it again, and pauses
   * `outputs_spent` when something else holds its outputs now.
   */
  private async ensureHold(record: QbitSendPlanRecord, session: PlanSession): Promise<void> {
    if (session.hold !== undefined || record.phase === 'completed') return
    const desired = desiredHolds(record)
    if (desired.size === 0) return
    const outpoints = qbitSendPlanOutpoints(record).filter(outpoint =>
      desired.has(outpointKey(outpoint))
    )
    const unique = [
      ...new Map(outpoints.map(outpoint => [outpointKey(outpoint), outpoint])).values(),
    ]
    try {
      session.hold = await this.guard.holdOutpointsForPlan({
        planId: record.id,
        chain: record.chain,
        address: record.account.address,
        outpoints: unique,
      })
    } catch (error) {
      if (!(error instanceof QbitSendPlanHoldConflictError)) throw error
      session.restoreConflict = true
      throw error
    }
  }

  /**
   * The first time this session touches a stored plan: write it once, so
   * its view's revision passes any shown before a restart, and decide what
   * a restart left: a plan that needs a signature waits for continue
   * (paused `interrupted`), and the holds narrow to what it needs now.
   */
  private async adopt(planId: string): Promise<void> {
    const session = this.session(planId)
    // A plan a start is writing is the start's to hand over (see `begin`).
    if (session.adopted || session.starting) return
    const outcome = await this.mutate(planId, record => {
      const next: QbitSendPlanRecordInput = { ...record }
      // A restart lost every signed merge, so a merge or payment not signed
      // into the record needs a signature; one whose outcome is unknown is
      // looked up first and signed again only once proven absent.
      const signingWanted =
        record.phase === 'signing' ||
        (record.phase === 'paused' && record.pause?.reason === 'locked') ||
        ((record.phase === 'waiting' || record.phase === 'sending') &&
          (paymentOf(record).status === 'planned' ||
            mergesOf(record).some(merge => merge.status === 'planned')))
      if (!session.authorised && signingWanted) {
        next.phase = 'paused'
        next.pause = { reason: 'interrupted', at: this.now() }
      }
      return next
    })
    session.adopted = outcome.record !== undefined || outcome.deleted === true
  }

  // -- signing ------------------------------------------------------------

  /**
   * Whether a signature may be made now: the wallet is unlocked and this
   * session is authorised to sign. Otherwise the plan pauses, `locked` or
   * `interrupted`, and the auto-lock is held while it may.
   */
  private async maySign(record: QbitSendPlanRecord, session: PlanSession): Promise<boolean> {
    // A run that a reset, a removal or a deletion left behind, resumed from
    // an await, signs nothing, writes nothing and holds nothing: the session
    // that authorised it is no longer the plan's.
    if (!this.sessionStands(record.id, session)) return false
    if (this.undoAwaited(session)) return false
    if (!this.host.isUnlocked()) {
      await this.pause(record.id, 'locked')
      return false
    }
    if (!session.authorised) {
      await this.pause(record.id, 'interrupted')
      return false
    }
    this.beginAutoLockHold(record, session)
    return true
  }

  private async stepSigning(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<StepOutcome> {
    // Only merges proven absent (`planned`) are signed or sent here. One
    // whose broadcast had no verdict does not hold up the others: it is
    // looked up while the plan waits, and is never sent blindly again. A
    // merge signed already goes out again without a key. The merges sent
    // are looked up while a signature is made too (`followSentMerges`), so
    // one that confirmed shows so before the signing ends.
    const now = this.now()
    if (!paymentMayBeSent(record) && mergesOf(record).some(isVoid)) {
      await this.pause(record.id, 'merge_refused')
      return 'again'
    }
    let waitingForResend = false
    for (const [index, merge] of mergesOf(record).entries()) {
      if (merge.status !== 'planned') continue
      const notSent = session.notSent.get(merge.txid)
      if (notSent && notSent.nextAt > now) {
        waitingForResend = true
        continue
      }
      let rawtx = session.signedMerges.get(merge.txid)
      if (rawtx === undefined) {
        // A replacement is signed only while the version it replaces has
        // not confirmed instead: those signatures would be void.
        if (await this.reconcileReplaced(record, session, merge)) return 'again'
        if (!(await this.maySign(record, session))) return 'again'
        rawtx = await this.followSentMerges(record.id, session, () =>
          this.signMerge(record, session, index)
        )
        if (rawtx === undefined) return 'again'
      }
      await this.sendMerge(record.id, session, merge.txid, rawtx)
      return 'again'
    }
    if (waitingForResend) {
      // Nothing is signed or sent until a resend is due: the merges sent
      // meanwhile are looked up as during a signature, once the pass the
      // last signature left under way, if any, has ended, by a pass of the
      // session's own, which every other lookup waits for.
      while (session.sentMergesPass) await session.sentMergesPass
      await this.runSentMergesPass(record.id, session, () =>
        this.sentMergesPassMayRun(record.id, session)
      )
      return 'idle'
    }
    const payment = paymentOf(record)
    if (payment.status === 'planned') {
      if (!(await this.maySign(record, session))) return 'again'
      const signed = await this.followSentMerges(record.id, session, () =>
        this.signPayment(record, session)
      )
      if (signed === undefined) return 'again'
      await this.mutate(record.id, current => {
        if (current.phase !== 'signing' || paymentOf(current).status !== 'planned') return undefined
        const next = withStep(current, payment.txid, step => stepWithStatus(step, 'signed', signed))
        next.phase = 'waiting'
        return next
      })
      this.endSigningSegment(session)
      return 'again'
    }
    await this.mutate(record.id, current =>
      current.phase === 'signing' ? { ...current, phase: resumedPhase(current) } : undefined
    )
    this.endSigningSegment(session)
    return 'again'
  }

  /**
   * Run `signing`, and look up the merges the plan has sent while it runs:
   * a pass of `reconcileSentMerges` a tick (`QBIT_SEND_PLAN_TICK_MS`) after
   * the session's last such pass ended, at once when none has, and then a
   * tick after each pass ends, as a waiting plan is advanced. A merge of 106
   * inputs takes about as many seconds to sign, and the advance that signs
   * it does nothing else meanwhile, so lookups made only between signatures
   * would leave a merge that confirmed shown as sent for that long. The
   * passes run beside the signature and nothing waits for them before it,
   * so they neither slow nor stall it. One pass at most a tick, across the
   * signatures, and `lookup`'s own limit of one request per merge a tick,
   * keep the explorer's load what every other phase makes; a merge sent just
   * before a signature is not looked up as it begins. One pass runs at a
   * time (`PlanSession.sentMergesPass`): a signature that begins while the
   * last one's pass is still under way starts its own a tick after that one
   * ends. No pass runs while a start awaits its first signing or undoes
   * itself (`sentMergesPassMayRun`).
   *
   * Resolves as `signing` does, at once: nothing waits for a pass between
   * the keyring's signature and what is done with it, so a merge is written
   * ahead and sent (`sendMerge`), and the payment's signed bytes stored,
   * while a pass may still be under way, and no restart in between can lose
   * the signature to a slow lookup. A pass's write landing in between is
   * safe: it changes only the status of a merge sent earlier, forward (the
   * merge just signed was `planned` when the pass read the plan, and is not
   * among those it looks up), and every write after a signature is a
   * `mutate` decided against the record as stored then, so neither write
   * discards the other. A pass stops before its next lookup once the signing
   * has ended, so it outlives the signature by one lookup at most; every
   * other lookup of the plan waits for it to end first (`lookup`), and a
   * read out when the pass reaches a merge is the pass's read too
   * (`readLifecycle`): no answer it reads lands after one read later, in
   * `lookup`'s record or in the store. A lock, a cancel, a reset or a
   * removal meanwhile is decided as without the pass: a pass decides a write
   * only while the plan is signing in this session (`reconcileSentMerges`).
   *
   * A reset's `halt`, and `idle`, wait for the pass under way as for an
   * advance (`runSentMergesPass`), never for a signature: what is left of it,
   * at most its current read and the write it makes from that, since it
   * starts no read once its signature has ended or a reset has begun
   * (`sentMergesPassMayRun`). A pass waits for nothing that waits for them:
   * it reads through `readLifecycle`, never `lookup`, and writes through
   * `recordFound`.
   */
  private async followSentMerges<T>(
    planId: string,
    session: PlanSession,
    signing: () => Promise<T>
  ): Promise<T> {
    let signingRuns = true
    let timer: unknown
    const going = (): boolean => signingRuns && this.sentMergesPassMayRun(planId, session)
    const follow = (): void => {
      timer = undefined
      if (!signingRuns || !this.sessionStands(planId, session)) return
      const under = session.sentMergesPass
      if (under) {
        void under.then(arm)
        return
      }
      void this.runSentMergesPass(planId, session, going, () => {
        session.sentMergesReadAt = this.now()
        arm()
      })
    }
    const arm = (): void => {
      if (!signingRuns) return
      const last = session.sentMergesReadAt
      const wait = last === undefined ? 0 : last + QBIT_SEND_PLAN_TICK_MS - this.now()
      if (wait > 0) timer = this.timers.setTimeout(follow, wait)
      else follow()
    }
    arm()
    try {
      return await signing()
    } finally {
      signingRuns = false
      if (timer !== undefined) this.timers.clearTimeout(timer)
    }
  }

  /**
   * Run a pass of `reconcileSentMerges` as `session`'s pass under way
   * (`PlanSession.sentMergesPass`), which every other lookup of the plan
   * waits for (`lookup`), as `halt` and `idle` do; then `ended`. One at a
   * time: the caller starts it only when none is under way. Never rejects:
   * a pass that fails is logged, and changes nothing more.
   */
  private runSentMergesPass(
    planId: string,
    session: PlanSession,
    going: () => boolean,
    ended?: () => void
  ): Promise<void> {
    const pass: Promise<void> = this.reconcileSentMerges(planId, session, going)
      .catch(error => this.log('Qbit send plan could not look up its merges while signing', error))
      .finally(() => {
        if (session.sentMergesPass === pass) session.sentMergesPass = undefined
        ended?.()
      })
    session.sentMergesPass = pass
    return pass
  }

  /**
   * Whether a pass over the merges sent may look up or write for plan
   * `planId` under `session`: the session is still the plan's, and no start
   * awaits its first signing (`PlanSession.firstSigning`) or undoes itself
   * (`PlanSession.undoing`). Such a start undoes only the very record it
   * wrote, which nothing else may write meanwhile (see `undoStart`,
   * `undoRevision`).
   */
  private sentMergesPassMayRun(planId: string, session: PlanSession): boolean {
    return (
      this.sessionStands(planId, session) && session.firstSigning === undefined && !session.undoing
    )
  }

  /**
   * Look up each merge of signing plan `planId` that was sent
   * (`broadcast`) or whose broadcast had no verdict (`unknown`), in turn
   * while `going` holds and no lookup waits for this pass to end
   * (`PlanSession.sentMergesPassWaiters`: the pass then makes way after the
   * read under way), through `lookup`'s read (`readLifecycle`: the passes
   * are what `lookup` waits for), and store what the signing may:
   * a merge found confirmed is `confirmed`, and one with no verdict found
   * in the network is `broadcast`. Each is written only while the plan is
   * still signing in this session, with no start awaiting its first signing
   * or undoing itself (`sentMergesPassMayRun`), and the merge still stands
   * as it was read (`recordFound` writes it at once, nothing awaited after
   * that check), so an answer that comes after the plan moved on (another
   * phase, a cancel, a reset or a removal, a replaced merge, a newer
   * finding) changes nothing, and none takes a merge back from `confirmed`.
   * A write that meets a newer revision is decided again by `recordFound`
   * from the same answer, and a merge found pending is written only while
   * it is still stored `unknown` as the pass read it (`from`): one stored
   * confirmed meanwhile, by a revision's prepare begun before the plan
   * signed (no revision is offered while it signs, and every other lookup
   * waits for the pass to end, see `lookup`), stays so. The pass makes no
   * read of a merge beside the prepare's either (`readLifecycle`): it waits
   * for the reads of it out when it reaches the merge to land, each acted on
   * by the prepare as it lands, and takes the answer of the one begun last.
   *
   * Nothing else is decided here. A lookup without an answer, or one that
   * misses the merge, changes nothing, and neither does a merge found
   * pending that the plan shows as sent already. A merge proven absent,
   * one whose replaced version confirmed instead, or a reorganisation that
   * took a confirmed one out, is settled once the plan waits or pauses, as
   * before: a merge proven absent while the plan signs would go back to
   * `planned`, and the signing would sign or send it again in the middle of
   * its batch. The payment is sent only once every merge has confirmed, read
   * again just before (`stepSending`), whatever this shows.
   */
  private async reconcileSentMerges(
    planId: string,
    session: PlanSession,
    going: () => boolean
  ): Promise<void> {
    const record = this.store.get(planId)
    if (!record || record.phase !== 'signing') return
    for (const merge of mergesOf(record)) {
      if (merge.status !== 'broadcast' && merge.status !== 'unknown') continue
      if (!going() || session.sentMergesPassWaiters > 0) return
      const state = await this.readLifecycle(record, session, merge.txid, { joining: true })
      if (state !== 'confirmed' && state !== 'pending') continue
      if (!this.sentMergesPassMayRun(planId, session)) return
      const current = this.store.get(planId)
      if (current?.phase !== 'signing') return
      const step = current.steps.find(item => item.txid === merge.txid)
      if (!step || step.kind !== 'merge' || isVoid(step)) continue
      const found =
        state === 'confirmed'
          ? step.status === 'broadcast' || step.status === 'unknown'
          : step.status === 'unknown'
      if (found) {
        await this.recordFound(
          planId,
          merge.txid,
          state,
          state === 'pending' ? { from: step.status } : {}
        )
      }
    }
  }

  /** Sign merge `index`; its raw bytes, or nothing when the plan paused or moved on. */
  private async signMerge(
    record: QbitSendPlanRecord,
    session: PlanSession,
    index: number
  ): Promise<string | undefined> {
    const signed = await this.signStep(record, session, index)
    if (!signed) return undefined
    session.signedMerges.set(at(record.steps, index).txid, signed.rawtx)
    return signed.rawtx
  }

  /** Sign the payment; its finalized PSBT, or nothing when the plan paused or moved on. */
  private async signPayment(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<string | undefined> {
    const signed = await this.signStep(record, session, record.steps.length - 1)
    return signed?.finalizedHex
  }

  /**
   * Sign step `index` of `record` through the keyring, under the plan's
   * signature batch, after checking its stored PSBT is the step's
   * transaction, priced as the wallet prices one (`checkQbitSendPlanStepPsbt`),
   * and that the plan's hold admits its inputs. Resolves to the finalized
   * PSBT and raw bytes, or to nothing when it did not sign: the plan then
   * paused (`unreadable` when the stored step fails that check, which leaves
   * only a cancel; `locked` on a lock; `interrupted` for anything else), was
   * cancelled, or, for a start whose restored-floor confirmation is
   * missing, is undone by `start`. Whatever it awaits before the
   * signature (the overlap check, a batch reopened, a challenge) is
   * followed by `assertSigningStands`, so a cancel, a lock, a revision's
   * swap, a reset or another network in between stops it before the
   * keyring takes a unit.
   *
   * Restored-floor keys. The page confirms one challenge, for the plan's
   * first signature, before start: that is the user's acknowledgement of
   * the risk, made once for the whole plan they reviewed, as the recovery
   * migration's review is acknowledged once and its screen then confirms
   * each plan's challenge in turn. The engine confirms the challenge of
   * each later signature itself, and only then: for a transaction that is a
   * step of the stored plan the user confirmed, in a session authorised by
   * start or continue (never after a restart without continue, never while
   * locked), one challenge at a time, issued immediately before its
   * signature and released when that signing fails or stops. Signing still
   * goes through the batch's approved figures: a budget that no longer
   * matches pauses the plan, and nothing re-approves different figures.
   */
  private async signStep(
    record: QbitSendPlanRecord,
    session: PlanSession,
    index: number
  ): Promise<{ finalizedHex: string; rawtx: string } | undefined> {
    const step = at(record.steps, index)
    const address = record.account.address
    const keys = qbitSendPlanAccountKeys(record.account.pubkey)
    const txidOf = (psbt: Psbt): string => this.host.txidOf(psbt, record.chain)
    let psbt: Psbt
    try {
      psbt = qbitSendPlanPsbtFromHex(step.unsignedPsbtHex)
      checkQbitSendPlanStepPsbt(psbt, qbitSendPlanStepExpectation(record, step), keys, txidOf)
    } catch (error) {
      // The stored step is not the transaction its record states, or not
      // priced as the wallet prices one: the record is no plan this wallet
      // made, so nothing of it is signed, and it waits for its cancel.
      this.firstSigningFailed(session, undefined)
      await this.pause(record.id, 'unreadable', errorDetail(error))
      return undefined
    }
    // Registered before anything is awaited: from here on a cancel, a lock,
    // a revision's swap or a reset stops this signing wherever it waits.
    const locksBefore = this.host.lockCount()
    const stop = new AbortController()
    session.stop = stop
    let challenge: PageChallenge['risk'] | undefined
    let ownChallenge: string | undefined
    // Whether `challenge` is the one the page confirmed.
    let fromPage = false
    // The approval this signing counts against, even when a revision has
    // replaced the session's by the time it ends.
    let approval: PlanApproval | undefined
    // The keyring's last report of this signing: what it took so far.
    let progress: { signed: number; cached: number } | undefined
    try {
      // A signing that cannot go on (a cancel, a lock, a revision's swap, a
      // reset, another network) reads nothing: refused here, before any
      // lookup, as after every await below.
      this.assertSigningStands(record, session, step, stop, locksBefore)
      const own = qbitSendPlanOwnOutputs(record, keys)
      // Before the plan's first signature, and the first after a revision or
      // a restart: every input still to be signed that this session has not
      // checked, in one pass (`checkPlanInputs`).
      if (await this.checkPlanInputs(record, session, stop, keys, own)) {
        this.assertSigningStands(record, session, step, stop, locksBefore)
      }
      // Every input it spends, read and checked against its funding
      // transaction first (`host.checkSpendInputs`); an output of one of this
      // plan's own merges against that merge as the record holds it, never
      // read. The overlap check, the batch and the keyring, which takes a
      // unit only after that, come after it, and so does
      // `assertSigningStands`. The inputs are checked as outputs of the
      // account the plan was started for (`record.account`), which it signs
      // for whichever account is selected, as it always has: unlike a send
      // signed from a page, it does not stop when another account is
      // selected.
      await this.host.checkSpendInputs(
        record.chain,
        address,
        step.inputs.map(input => ({ ...input, scriptPk: bytesToHex(keys.scriptPubKey) })),
        own,
        stop.signal
      )
      this.assertSigningStands(record, session, step, stop, locksBefore)
      const held = desiredHolds(record)
      const presented = step.inputs.every(input => held.has(outpointKey(input)))
        ? session.hold
        : undefined
      await this.guard.assertNoOverlap(
        record.chain,
        step.inputs.map(input => ({ txid: input.txid, vout: input.vout })),
        step.txid,
        presented,
        presented ? replacementOf(step) : undefined
      )
      this.assertSigningStands(record, session, step, stop, locksBefore)
      if (!session.batch?.entries.has(step.txid)) {
        await this.reopenBatch(record, session, stop.signal)
        this.assertSigningStands(record, session, step, stop, locksBefore)
      }
      const batch = session.batch
      const entry = batch?.entries.get(step.txid)
      if (!batch || !entry) throw new Error('The signature batch lost this transaction')
      approval = session.approval
      const signingKeys = qbitSendPlanSigningKeys(psbt, keys)
      if (session.pageChallenge && session.pageChallenge.stepTxid === step.txid) {
        challenge = session.pageChallenge.risk
        fromPage = true
        session.pageChallenge = undefined
      } else if (session.restoredFloor) {
        const fresh = await this.keyring.preflightP2mrPsbtSigning(address, {
          psbt,
          keys: signingKeys,
        })
        if (fresh.restoredFloorRisk) {
          ownChallenge = fresh.restoredFloorRisk.challengeId
          this.assertSigningStands(record, session, step, stop, locksBefore)
          await this.keyring.confirmQbitRestoredFloorSigning(ownChallenge)
          challenge = fresh.restoredFloorRisk
        }
      }
      this.assertSigningStands(record, session, step, stop, locksBefore)
      const result = await this.keyring.signP2mrPsbtWithCounter(
        address,
        { psbt, keys: signingKeys },
        { ...entry.budget, ...(challenge ? { restoredFloorRisk: challenge } : {}) },
        { id: batch.id, index: entry.index },
        {
          onProgress: (signed, total, cached) => {
            progress = { signed, cached }
            // The wallet left the plan's network: the signing stops before
            // its next signature, and goes on when the network is back.
            if (this.host.activeChain() !== record.chain) stop.abort()
            if (signed === 0) this.firstSigningPassed(session)
            session.signing = { step: index, signed, total }
            session.reached.set(step.txid, Math.max(session.reached.get(step.txid) ?? 0, signed))
            this.refreshView(record.id)
          },
          signal: stop.signal,
        }
      )
      ownChallenge = undefined
      // Every input this signing signed anew took a unit.
      progress = undefined
      if (approval) approval.spent += result.counterResults.filter(item => !item.cached).length
      session.reached.set(step.txid, step.inputs.length)
      session.signing = undefined
      await this.host.afterSigning(address).catch(() => undefined)
      const { finalized, rawtx } = qbitSendPlanSignedTransaction(result.psbt)
      if (txidOf(finalized) !== step.txid) throw new Error('Signed transaction is another one')
      this.firstSigningPassed(session)
      return { finalizedHex: qbitSendPlanPsbtHex(finalized), rawtx }
    } catch (error) {
      session.signing = undefined
      if (progress && approval) {
        // Cut short: the inputs it reported signing anew took their units.
        // The input in flight may have taken one more, unless the keyring
        // stopped the signing before that input (its abort, checked before
        // an input's unit is taken).
        approval.spent += progress.signed - progress.cached
        if (errorCode(error) !== QBIT_SIGNING_ABORTED_CODE) approval.unreported += 1
      }
      if (ownChallenge) this.keyring.releaseQbitRestoredFloorSigningChallenges([ownChallenge])
      const locked = this.host.lockCount() !== locksBefore || !this.host.isUnlocked()
      if (
        session.firstSigning &&
        errorCode(error) === QBIT_RESTORED_FLOOR_CONFIRMATION_REQUIRED_CODE &&
        challenge !== undefined &&
        ownChallenge === undefined
      ) {
        // The page did not confirm the plan's challenge: nothing is signed
        // under any other, and `start` undoes itself.
        session.authorised = false
        session.undoing = true
        this.firstSigningFailed(session, error)
        return undefined
      }
      // The page's challenge, unspent, is let go of as well: one is live at
      // a time, and a later signature gets a fresh one.
      if (challenge && !ownChallenge) {
        this.keyring.releaseQbitRestoredFloorSigningChallenges([challenge.challengeId])
        if (fromPage) session.pageChallengeGone = true
      }
      // The start waiting on this first signing undoes itself: nothing is
      // written for it here, a pause included.
      if (this.undoAwaited(session)) return undefined
      this.firstSigningFailed(session, undefined)
      if (stop.signal.aborted && !locked) {
        // Stopped by a cancel or a revision's swap, which decided what
        // becomes of the plan; on another network, where the plan waits
        // (see `settleSession`); or found with nothing more to sign here
        // (`assertSigningStands`), which the next advance reads again.
        return undefined
      }
      if (locked || errorCode(error) === ErrorCodes.WALLET_LOCKED_DURING_SIGNING) {
        await this.pause(record.id, 'locked')
      } else {
        // An input that failed its check pauses the plan with that cause,
        // which the plan's screen names in full; the technical detail is the
        // check's own account of it.
        const inputCheck = inputCheckPauseOf(error)
        if (inputCheck) {
          // The inputs of the transaction it failed on are checked again by
          // the next pass, should a continue or a replan sign one of them:
          // what passed the pass and then failed its step's own check is not
          // taken as checked.
          forgetCheckedInputs(session, errorCause(error))
          await this.pause(record.id, inputCheck, errorDetail(errorCause(error)))
        } else {
          await this.pause(record.id, 'interrupted', errorDetail(error))
        }
      }
      return undefined
    } finally {
      if (session.stop === stop) session.stop = undefined
      this.refreshView(record.id)
    }
  }

  /**
   * One pass, before the plan signs any of them, over the inputs it has not
   * checked in this session: every input of every step still to be signed
   * (a void merge never is) that spends no output of the plan's own merges
   * (`own`), read and
   * checked (`host.checkSpendInputs`) under the signing's stop signal,
   * riding out the explorer's server errors as each step's check does. So
   * an input that fails pauses the plan, naming its cause, before its first
   * signature, and before the first of a revision (a replan or a fee raise)
   * or after a restart for the inputs those bring in, instead of after the
   * merges before it were signed and sent. Done in the first step's signing
   * rather than when the plan is prepared: a review can be prepared again
   * and again before one is started, the pass needs the plan's stop signal
   * (a cancel, a lock or a reset ends it), and it runs once for what the
   * plan will sign. Its deadline grows with the lookups it may make (see
   * `QbitSendPlanEngineHost.checkSpendInputs`). Resolves to whether it read
   * anything; rejects as the check does.
   */
  private async checkPlanInputs(
    record: QbitSendPlanRecord,
    session: PlanSession,
    stop: AbortController,
    keys: { scriptPubKey: Uint8Array },
    own: ReadonlyMap<string, readonly { value: number; script: string }[]>
  ): Promise<boolean> {
    const scriptPk = bytesToHex(keys.scriptPubKey)
    const pending = new Map<
      string,
      { txid: string; vout: number; satoshis: number; scriptPk: string }
    >()
    for (const item of record.steps) {
      // Only what will be signed: a void merge (its replaced version
      // confirmed instead) is never signed (`assertSigningStands`).
      if (item.status !== 'planned' || isVoid(item)) continue
      for (const input of item.inputs) {
        const key = outpointKey(input)
        if (own.has(input.txid.toLowerCase()) || session.checkedInputs.has(key)) continue
        pending.set(key, { ...input, scriptPk })
      }
    }
    if (pending.size === 0) return false
    const inputs = [...pending.values()]
    await this.host.checkSpendInputs(record.chain, record.account.address, inputs, own, stop.signal)
    for (const key of pending.keys()) session.checkedInputs.add(key)
    return true
  }

  /**
   * Throws, stopping the signing of `step` (`stop`), unless it may still
   * sign: nothing stopped it (a cancel, a lock, a revision's swap and a
   * reset each abort `stop`), no lock came since it began (`locksBefore`)
   * and the wallet is unlocked, this session still carries the plan and is
   * authorised to sign it, the wallet is on the plan's network, and the
   * stored plan is signing and still has `step` to sign.
   */
  private assertSigningStands(
    record: QbitSendPlanRecord,
    session: PlanSession,
    step: QbitSendPlanStepRecord,
    stop: AbortController,
    locksBefore: number
  ): void {
    const stored = this.store.get(record.id)
    const current = stored?.steps.find(item => item.txid === step.txid)
    if (
      stop.signal.aborted ||
      this.host.lockCount() !== locksBefore ||
      !this.host.isUnlocked() ||
      !session.authorised ||
      this.sessions.get(record.id) !== session ||
      this.host.activeChain() !== record.chain ||
      stored?.phase !== 'signing' ||
      current?.status !== 'planned' ||
      isVoid(current)
    ) {
      stop.abort()
      throw new Error('Signing stopped')
    }
  }

  /**
   * Open a batch for the steps left to sign, after a lock closed the last
   * one, or for the signing a continue authorised. It opens only to
   * continue the figures the user approved in this session, by a start or
   * a continue (read first when a continue's are due, see `readApproval`):
   * the fresh figures must continue them exactly (`assertContinues`). The
   * engine never approves figures by itself: in a session that holds none
   * nothing opens (`QbitSendPlanNotApprovedError`), and the plan pauses for
   * the user's continue, whether or not a lock came in between. A signing
   * stopped (`signal`) while the batch opened leaves the session alone and
   * closes the batch again.
   */
  private async reopenBatch(
    record: QbitSendPlanRecord,
    session: PlanSession,
    signal: AbortSignal
  ): Promise<void> {
    if (session.batch) this.keyring.releaseP2mrPsbtSigningBatches([session.batch.id])
    session.batch = undefined
    const keys = qbitSendPlanAccountKeys(record.account.pubkey)
    const steps = record.steps.filter(step =>
      step.kind === 'payment'
        ? step.status === 'planned'
        : (step.status === 'planned' || step.status === 'unknown') &&
          !isVoid(step) &&
          !session.signedMerges.has(step.txid)
    )
    if (steps.length === 0) return
    if (session.approvalDue) await this.readApproval(record, session)
    const approval = session.approval
    if (!approval) throw new QbitSendPlanNotApprovedError()
    const opened = await this.openBatch(record.account.address, keys, steps, {
      continues: approval,
    })
    // The signing stopped while the batch opened: the batch goes, and the
    // session stays as whatever stopped it left it (a revision's start may
    // have given it a batch of its own meanwhile).
    if (signal.aborted) {
      this.keyring.releaseP2mrPsbtSigningBatches([opened.batch.id])
      throw new Error('Signing stopped')
    }
    session.batch = opened.batch
    session.approval = opened.approval
    session.restoredFloor = session.restoredFloor || opened.restoredFloor
  }

  /**
   * Read the figures a continue approved (`PlanSession.approvalDue`): fresh
   * budgets of every transaction of `record` that may still need a
   * signature, each merge that has not confirmed (and is not void) and the
   * payment while it is unsigned, whatever the plan resumed into. They are
   * the session's approval as a start's review is: every batch opened later
   * in the session continues them exactly (`assertContinues`), so once they
   * are read, a signature another request makes with the key, a lock or
   * not, waits for the user's next continue. A merge that had confirmed when
   * they were read is no part of them: should a reorganisation take it out
   * for good, signing it again waits for a continue, as for a merge a fee
   * raise kept. With nothing left that may need a signature the session
   * holds no approval, and a signature needed later waits for a continue
   * too.
   *
   * Read only while the wallet is unlocked, at the plan's first advance
   * after the continue or, when a lock came first, after the unlock: before
   * the plan does anything else, and so before it signs. A lock
   * while they are read leaves them due for the unlock; any other refusal
   * leaves the session without an approval (logged), and the plan pauses
   * at its next signature. A start or a continue that came while they were
   * read wins over them.
   */
  private async readApproval(record: QbitSendPlanRecord, session: PlanSession): Promise<void> {
    const steps = record.steps.filter(step =>
      step.kind === 'payment'
        ? step.status === 'planned'
        : step.status !== 'confirmed' && !isVoid(step)
    )
    if (steps.length === 0) {
      session.approval = undefined
      session.approvalDue = false
      return
    }
    const locksBefore = this.host.lockCount()
    const keys = qbitSendPlanAccountKeys(record.account.pubkey)
    const challenges: string[] = []
    // Whether this read still answers for the session: no start, continue
    // or reset since, and no lock in between.
    const current = (): boolean =>
      session.approvalDue &&
      this.sessions.get(record.id) === session &&
      this.host.lockCount() === locksBefore &&
      this.host.isUnlocked()
    try {
      const prepared = await this.prepareBudgets(
        record.account.address,
        keys,
        steps,
        challenges,
        false
      )
      if (!current()) return
      session.approval = approvalOf(steps, prepared.inputs)
      session.restoredFloor = session.restoredFloor || prepared.restoredFloor
      session.approvalDue = false
    } catch (error) {
      if (!current()) return
      session.approval = undefined
      session.approvalDue = false
      this.log('Qbit send plan could not read the signature figures a continue approved', error)
    } finally {
      if (challenges.length > 0) this.keyring.releaseQbitRestoredFloorSigningChallenges(challenges)
    }
  }

  private firstSigningPassed(session: PlanSession): void {
    const first = session.firstSigning
    session.firstSigning = undefined
    first?.resolve(true)
  }

  /** The start waiting on its first signing learns how it ended: refused with `error`, or let go. */
  private firstSigningFailed(session: PlanSession, error: unknown): void {
    const first = session.firstSigning
    session.firstSigning = undefined
    if (!first) return
    if (error === undefined) first.resolve(false)
    else first.reject(error)
  }

  /**
   * Whether a start waits on this plan's first signing while the page's
   * challenge for it is gone (`PlanSession.pageChallengeGone`): nothing can
   * check that challenge any more, so the start undoes itself (see
   * `begin`). Its first signing then ends here, its authorisation withdrawn,
   * and nothing more is done or written for the plan (`PlanSession.undoing`)
   * until the undo has decided: the undo writes back, or removes, only the
   * very record the start wrote.
   */
  private undoAwaited(session: PlanSession): boolean {
    if (!session.firstSigning || !session.pageChallengeGone) return false
    session.authorised = false
    session.undoing = true
    this.firstSigningFailed(session, undefined)
    return true
  }

  private beginAutoLockHold(record: QbitSendPlanRecord, session: PlanSession): void {
    if (session.releaseAutoLock) return
    // Nothing would release a hold taken for a session dropped already.
    if (!this.sessionStands(record.id, session)) return
    const merges = mergesOf(record).filter(
      merge => merge.status === 'planned' && !isVoid(merge) && !session.signedMerges.has(merge.txid)
    )
    const payment = paymentOf(record)
    const transactions = merges.length + (payment.status === 'planned' ? 1 : 0)
    const signatures =
      merges.reduce((total, merge) => total + merge.inputs.length, 0) +
      (payment.status === 'planned' ? payment.inputs.length : 0)
    session.releaseAutoLock = this.host.holdAutoLock(
      estimateQbitSendPlanSigningSeconds(signatures, transactions) * 1000
    )
  }

  private endAutoLockHold(session: PlanSession): void {
    const release = session.releaseAutoLock
    session.releaseAutoLock = undefined
    release?.()
  }

  /** Whether `session` is still plan `planId`'s, and no reset is under way. */
  private sessionStands(planId: string, session: PlanSession): boolean {
    return !this.halted() && this.sessions.get(planId) === session
  }

  /**
   * Let go of plan `planId`'s session, if it has one: its signing stops and
   * its batch and its hold on the auto-lock go with it, so that nothing a
   * dropped session took is left without anything to release it.
   */
  private dropSession(planId: string): void {
    const session = this.sessions.get(planId)
    if (session) {
      session.stop?.abort()
      this.endSigningSegment(session)
    }
    this.sessions.delete(planId)
  }

  /** The plan's signing is over for now: its batch and its hold on the auto-lock go. */
  private endSigningSegment(session: PlanSession): void {
    this.endAutoLockHold(session)
    if (session.batch) this.keyring.releaseP2mrPsbtSigningBatches([session.batch.id])
    session.batch = undefined
  }

  private stopSigning(session: PlanSession): void {
    session.stop?.abort()
    this.endSigningSegment(session)
  }

  // -- broadcasts -----------------------------------------------------------

  /**
   * Send merge `txid` under the write-ahead rule, and apply the verdict. A
   * merge proven not sent is sent again, the same bytes, a tick later, up to
   * `QBIT_SEND_PLAN_MERGE_SEND_ATTEMPTS` times; then the plan pauses,
   * `outputs_spent` when the refusal says its inputs are gone or taken and
   * `merge_refused` otherwise.
   */
  private async sendMerge(
    planId: string,
    session: PlanSession,
    txid: string,
    rawtx: string
  ): Promise<void> {
    const result = await this.dispatch(planId, session, txid, rawtx)
    if (result === undefined) return
    if (result.success) {
      session.notSent.delete(txid)
      return
    }
    if (result.outcome !== 'not_sent' || result.reason === 'chain_changed') return
    // A replacement the network refuses may be refused because the version
    // it replaces confirmed: that is looked up afresh, and the plan then
    // stops at once (see `supersede`).
    const record = this.store.get(planId)
    const step = record?.steps.find(item => item.txid === txid)
    const replacing = step !== undefined && pendingReplaced(step) !== undefined
    if (record && step && replacing) {
      if (await this.reconcileReplaced(record, session, step, { fresh: true })) return
    }
    const attempts = (session.notSent.get(txid)?.attempts ?? 0) + 1
    if (attempts < QBIT_SEND_PLAN_MERGE_SEND_ATTEMPTS) {
      session.notSent.set(txid, { attempts, nextAt: this.now() + QBIT_SEND_PLAN_TICK_MS })
      return
    }
    session.notSent.delete(txid)
    const detail = refusalDetail(result)
    // A replacement whose earlier version is still in the network is the
    // plan's own conflict, not a spend from outside: the plan needs a
    // replan, which carries that version. Refused without a reason, what
    // spends the merge's inputs on the explorer tells a spend from outside.
    let reason: QbitSendPlanPauseReason = 'merge_refused'
    if (!replacing) {
      if (refusalHasReason(result)) {
        if (INPUTS_GONE_REASON.test(result.detail ?? '')) {
          reason = 'outputs_spent'
          // The node's reason proves no spend elsewhere: a version of the
          // payment that may still confirm is let go of only once the
          // explorer shows an input of the merge spent by another
          // transaction, so the merge, and every version spending its
          // output, can never confirm.
          if (
            record &&
            step &&
            dispatchedVersionMayConfirm(record) &&
            (await this.inputsSpentElsewhere(record, session, step))
          ) {
            await this.forgetPaymentVersions(planId)
          }
        }
      } else if (record && step && (await this.inputsSpentElsewhere(record, session, step))) {
        reason = 'outputs_spent'
        // The merge can never confirm, so no version of the payment, each
        // spending its output, can either.
        await this.forgetPaymentVersions(planId)
      }
    }
    await this.pause(planId, reason, detail)
  }

  /**
   * The write-ahead broadcast of step `txid`: stored `unknown` first, then
   * dispatched through the wallet's broadcast path under the plan's hold,
   * then the verdict stored. Accepted (by the response or a lookup) is
   * `broadcast`; proven not sent goes back to `planned` (merge) or `signed`
   * (payment); anything else stays `unknown`. Resolves to the verdict, or to
   * nothing when the step is no longer one to send.
   *
   * The payment records what became of its bytes (`QbitSendPlanDispatch`):
   * `unknown` from the write ahead on, until this broadcast's verdict proves
   * it not sent; then `refused`, unless an earlier broadcast of it ended
   * without a verdict, which a later refusal does not undo.
   */
  private async dispatch(
    planId: string,
    session: PlanSession,
    txid: string,
    rawtx: string
  ): Promise<QbitBroadcastResult | undefined> {
    const hold = session.hold
    if (!hold) return undefined
    let sendable = false
    // What the payment's earlier broadcasts left, before this one.
    let before: QbitSendPlanStepRecord['dispatch']
    const ahead = await this.mutate(planId, record => {
      sendable = false
      const step = record.steps.find(item => item.txid === txid)
      if (!step || !this.mayBroadcast(planId, session, record, step)) return undefined
      if (step.status === 'confirmed' || step.status === 'broadcast') return undefined
      if (record.phase !== 'signing' && record.phase !== 'waiting' && record.phase !== 'sending') {
        return undefined
      }
      sendable = true
      // A step found `unknown` had a broadcast that ended without a verdict.
      before = step.status === 'unknown' ? 'unknown' : step.dispatch
      const marked = step.kind !== 'payment' || step.dispatch === 'unknown'
      if (step.status === 'unknown' && marked) return undefined
      return withStep(record, txid, item => {
        const next = stepWithStatus(item, 'unknown')
        if (item.kind === 'payment') next.dispatch = 'unknown'
        return next
      })
    })
    const record = ahead.record ?? ahead.unchanged
    if (!sendable || !record) return undefined
    const step = record.steps.find(item => item.txid === txid)
    if (!step) return undefined
    // Checked again as the bytes are about to leave, against the plan as
    // stored now and the cancels begun since: what stopped the plan while
    // its step was written ahead leaves the step `unknown`, which whatever
    // ends the plan treats as possibly sent and settles by lookup. A cancel
    // counts from before it awaits anything (`PlanSession.cancels`), since
    // its own write may still be in flight here.
    let stored: QbitSendPlanRecord | undefined
    try {
      stored = this.store.get(planId)
    } catch {
      stored = undefined
    }
    if (!stored || stored.phase === 'cancelling') return undefined
    if (!this.mayBroadcast(planId, session, stored, step)) return undefined
    const held = desiredHolds(record)
    const presented = step.inputs.every(input => held.has(outpointKey(input))) ? hold : undefined
    this.noteSeen(session, txid)
    let result: QbitBroadcastResult
    try {
      const replacement = presented ? replacementOf(step) : undefined
      result = await this.host.broadcast({
        chain: record.chain,
        rawtx,
        txid,
        hold: presented,
        ...(replacement ? { replaces: replacement } : {}),
      })
    } catch (error) {
      // The broadcast path reports every outcome as a verdict; a throw may
      // come after the bytes left, so it is unknown.
      this.log('Qbit send plan broadcast failed unexpectedly', error)
      return { success: false, outcome: 'unknown', reason: 'unexpected' }
    }
    if (result.success) {
      // Over the `unknown` written ahead only: a merge found confirmed
      // meanwhile stays so (`recordFound`).
      await this.recordFound(planId, txid, 'pending', { from: 'unknown' })
    } else if (result.outcome === 'not_sent') {
      await this.mutate(planId, current => {
        const step = current.steps.find(item => item.txid === txid)
        if (!step || step.status !== 'unknown') return undefined
        return withStep(current, txid, item => {
          const next = stepWithStatus(item, item.kind === 'merge' ? 'planned' : 'signed')
          if (item.kind === 'payment') next.dispatch = before === 'unknown' ? 'unknown' : 'refused'
          return next
        })
      })
    }
    return result
  }

  /**
   * Whether an advance of plan `planId` under `session` may still broadcast
   * `step` of `record`: no reset is under way (`halt`), the session is still
   * the plan's (a delete, an undone start and a reset each let go of it), no
   * ending of the account's plans is under way (`endPlansOf`), and, for a
   * merge, no cancel of the plan (`PlanSession.cancels`). A payment needs no
   * such check: a cancel is not made once the payment is written ahead
   * (`cancellable`), and the payment is not written ahead once a cancel has
   * written the plan, `cancelling` or gone.
   */
  private mayBroadcast(
    planId: string,
    session: PlanSession,
    record: QbitSendPlanRecord,
    step: QbitSendPlanStepRecord
  ): boolean {
    if (this.halted() || this.sessions.get(planId) !== session) return false
    if (step.kind === 'merge' && session.cancels > 0) return false
    const ending = this.endings.get(accountKeyOf(record.chain, record.account.address))
    return ending === undefined || ending.underWay === 0
  }

  /**
   * Store what a lookup or an accepted broadcast found of step or carried
   * merge `txid`. A payment found is the plan completed: its signed bytes go.
   * With `from`, a step is written only while it is stored with that status,
   * checked against the record each write is decided on, a retry's too.
   * Every caller that can find a merge pending names the status it decided
   * on (`unknown`, or `confirmed` for a waiting plan's recheck of a
   * reorganisation), so an answer written against a newer revision takes no
   * merge back from `confirmed` stored since. A carried merge found
   * confirmed is let go of, and a payment found confirmed is the payment
   * for good (below), whoever writes later.
   */
  private async recordFound(
    planId: string,
    txid: string,
    state: 'pending' | 'confirmed',
    { from }: { from?: QbitSendPlanStepRecord['status'] } = {}
  ): Promise<void> {
    const session = this.session(planId)
    this.noteSeen(session, txid)
    await this.mutate(planId, record => {
      const carried = (record.carried ?? []).find(item => item.txid === txid)
      if (carried) {
        if (state === 'confirmed') {
          return { ...record, carried: (record.carried ?? []).filter(item => item.txid !== txid) }
        }
        if (carried.status === 'broadcast') return undefined
        return {
          ...record,
          carried: (record.carried ?? []).map(item =>
            item.txid === txid ? { ...item, status: 'broadcast' as const } : item
          ),
        }
      }
      const step = record.steps.find(item => item.txid === txid)
      if (!step || isVoid(step)) return undefined
      if (from !== undefined && step.status !== from) return undefined
      const status = state === 'confirmed' ? 'confirmed' : 'broadcast'
      if (step.kind === 'payment') {
        // Completed, a payment found as it stands changes nothing, and one
        // confirmed is the payment for good, as every other writer has it
        // (`completeWithFound`, `completeWithVersion`, `completeWithPaidBy`):
        // a late answer `pending` (a prepare's lookup can answer after a
        // tick found it confirmed) does not take it back.
        if (
          record.phase === 'completed' &&
          (step.status === status || step.status === 'confirmed')
        ) {
          return undefined
        }
        if (record.phase === 'cancelling') return undefined
        const next: QbitSendPlanRecordInput = withStep(record, txid, item => {
          const sent: QbitSendPlanStepRecord = { ...item, status }
          delete sent.signedPsbtHex
          return sent
        })
        next.phase = 'completed'
        delete next.pause
        if (status !== 'confirmed') return next
        // Confirmed, it is the payment for good, as `completeWithFound` has
        // it: no other version can confirm, so none is kept; what paid in its
        // place elsewhere is let go of (see `paidElsewhereSeen`) and named no
        // more. A plan completed with such a transaction meanwhile (a
        // prepare's lookup can answer after a tick named one) would otherwise
        // show it as the payment that confirmed.
        delete next.earlierPayments
        delete next.paidBy
        return withLastPaidBy(next, undefined)
      }
      if (step.status === status) return undefined
      let next = withStep(record, txid, item => {
        const found = stepWithStatus(item, status)
        // Confirmed, the replacement won: the version it replaced can never
        // confirm now.
        if (status === 'confirmed') delete found.replaces
        return found
      })
      const times = mergeBroadcastTimes(record)
      if (times[txid] === undefined) {
        next = withExtra(next, { mergeBroadcastAt: { ...times, [txid]: this.now() } })
      }
      const confirmedOnce = mergeConfirmedTimes(record)
      if (status === 'confirmed' && confirmedOnce[txid] === undefined) {
        next = withExtra(next, { mergeConfirmedAt: { ...confirmedOnce, [txid]: this.now() } })
      }
      return next
    })
  }

  /**
   * Look step `merge` up and store what is found; resolves to whether that
   * changed anything. Found pending or confirmed, it is recorded so. Missed,
   * it counts as absent only once a run of misses has lasted
   * `QBIT_RECENT_SPEND_GONE_GRACE_MS` (`provenAbsent`): then it is sent
   * again from the bytes in memory, or, without them, signed again when this
   * session may sign; otherwise the plan pauses, `locked` in a session
   * authorised to sign (the unlock signs on, as after any lock) and
   * `interrupted` in one that is not (continue signs on).
   */
  private async reconcileStep(
    record: QbitSendPlanRecord,
    session: PlanSession,
    step: QbitSendPlanStepRecord
  ): Promise<boolean> {
    const state = await this.lookup(record, session, step.txid)
    if (state === undefined) return false
    if (state !== 'gone') {
      const wanted = state === 'confirmed' ? 'confirmed' : 'broadcast'
      if (step.status === wanted) return false
      // Over the status read only, `confirmed` too for a reorganisation:
      // one stored since is decided again at the next advance.
      await this.recordFound(
        record.id,
        step.txid,
        state,
        state === 'pending' ? { from: step.status } : {}
      )
      return true
    }
    if (!this.provenAbsent(session, step.txid)) return false
    // Proven absent: the merge is `planned` again. It goes out again from
    // the bytes in memory, or, without them, is signed again (the same
    // inputs and outputs, so the same id) when this session may sign; the
    // plan pauses otherwise.
    const rawtx = record.phase === 'cancelling' ? undefined : session.signedMerges.get(step.txid)
    await this.mutate(record.id, current => {
      const item = current.steps.find(candidate => candidate.txid === step.txid)
      if (!item || item.status === 'planned') return undefined
      const next = withStep(current, step.txid, candidate => stepWithStatus(candidate, 'planned'))
      if (rawtx === undefined && (current.phase === 'waiting' || current.phase === 'sending')) {
        if (session.authorised && this.host.isUnlocked()) {
          next.phase = 'signing'
        } else {
          // Locked in a session authorised to sign, it goes on after the
          // unlock (see `stepPaused`); otherwise it waits for continue.
          next.phase = 'paused'
          next.pause = { reason: session.authorised ? 'locked' : 'interrupted', at: this.now() }
        }
      }
      return next
    })
    if (rawtx !== undefined) await this.sendMerge(record.id, session, step.txid, rawtx)
    return true
  }

  /**
   * Where `txid` stands on `record`'s network, or nothing without an
   * answer. A transaction found is seen now, which ends any run of misses;
   * a miss starts one or extends it (see `provenAbsent`).
   *
   * The explorer is asked about `txid` at most once every
   * `QBIT_SEND_PLAN_TICK_MS`, whatever advances the plan (the timer, a
   * page's read, an unlock): a read within that time of the last one is
   * answered with what that one found, which the plan has already acted
   * on. Pages read every few seconds, and every page reads, so this is what
   * bounds the explorer's load. A lifecycle read takes at most two requests,
   * an outspends read one (see `spendersOf`) and a spender's read one (see
   * `readSpender`), each made at most once a tick too. Of a plan of n merges, r
   * of them replacing an earlier version, c carried merges and e earlier
   * versions of its payment, each of the n + r + 1 + c + e transactions is
   * read at most once and each merge's outspends at most once. Besides, a
   * replacement the network refuses has the version it replaces read once
   * more (`fresh`), and a step refused without a reason (or a merge refused
   * for spent inputs while a version of the payment may still confirm), one
   * such step a tick before the plan pauses or waits again, has at most 8
   * merges read once more (`missingInputsReason`) and the outspends of each
   * transaction whose outputs it spends read once more, afresh, at most
   * 106; and a
   * transaction found spending an input of the payment that the plan does
   * not list, the first found, is read at most once a tick and not again
   * once a read answered listing that input (`identifySpender`), and looked
   * up at most once a tick (`settlePaymentInputSpender`).
   * Paused while a version of its payment may still confirm, a plan reads
   * the outspends of the payment's other parents too, each at most once
   * (`paymentInputSpender`), at most 106 - n; and immediately before each
   * dispatch of the payment every merge is read afresh once more
   * (`stepSending`), a round that went without an answer waiting a tick. So
   * a plan makes at most 2(n + r + 1 + c + e) + 2n + 2r + 16 + 212 + 3
   * requests in any 15 s however often it is read, one dispatch of the
   * payment included: 249 for four merges, and 1,537 (about 102 a second)
   * for the largest plan, 106 merges replacing 106, carrying 212 and keeping
   * 16 earlier versions of its payment. Paused `outputs_spent` after a
   * transaction made elsewhere paid in the payment's place, its own payment
   * unable to go, a plan whose entry of that transaction cannot be read
   * (`lastPaidByOf`) reads what spends its payment's inputs as a completed
   * plan does (`readPaymentInputs`, below): at most 106 + 318 more. A
   * revision's prepare asks afresh too, for the merges it settles, the
   * versions of the payment and what spends the payment's inputs: the
   * user's request, once per review.
   *
   * A completed plan whose named transaction has not confirmed (see
   * `stepCompleted`), which the timer advances as well, looks up the
   * transaction it names, its own payment beside a `paidBy`, and each of the
   * e earlier versions of its payment it keeps, each at most once: 2(2 + e)
   * requests. While the named one is proven absent (`settleCompleted`), it
   * reads the outspends of each transaction whose outputs the payment
   * spends, at most once each and at most 8 per advance, 106 at most, and
   * reads and looks up each spender found, at most once each, one per input
   * at most: 3 · 106. It reads nothing of what spends its merges' inputs.
   * So it makes at most 2(2 + e) + 106 + 318 requests in any 15 s however
   * often it is read: 428 without earlier versions, and 460 (about 31 a
   * second) with 16 earlier versions; and none once that transaction has
   * confirmed. Reopened, it is a paused plan, and the bound above holds.
   *
   * A pass over the merges sent that is under way (see `followSentMerges`)
   * ends first: whatever it reads, and writes from what it read, lands
   * before this reads, so no answer read earlier lands after one read later.
   * It starts no further read while a lookup waits for it
   * (`PlanSession.sentMergesPassWaiters`), so every lookup waits for one
   * read at most, the one under way, and the write made from it. Two kinds
   * of lookup can find a pass under way: the advance's own, made only once
   * a signature has ended (the pass then stops before its next read anyway);
   * and, outside the advance, a revision's prepare (`settleBeforeRevision`
   * and what it reads after), refused while the plan signs (`assertOffered`)
   * but able to reach a lookup once the plan has begun signing since. The
   * other way round, a pass that begins while this lookup's read is out
   * waits for nothing here, and makes no read of the transaction beside it:
   * that read is the pass's too (`readLifecycle`).
   */
  private async lookup(
    record: QbitSendPlanRecord,
    session: PlanSession,
    txid: string,
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<'confirmed' | 'pending' | 'gone' | undefined> {
    if (session.sentMergesPass) {
      session.sentMergesPassWaiters += 1
      try {
        while (session.sentMergesPass) await session.sentMergesPass
      } finally {
        session.sentMergesPassWaiters -= 1
      }
    }
    return this.readLifecycle(record, session, txid, { fresh })
  }

  /**
   * `lookup`'s read itself, which a pass over the merges sent makes without
   * waiting for itself (`joining`).
   *
   * Every request made is one of `session`'s reads of `txid` that are out
   * (`PlanSession.reading`) until it lands. A pass's read (`joining`) makes
   * no request beside them: the reads of `txid` out when it is asked are
   * the pass's too, and it waits for every one of them to land and takes
   * the answer of the one begun last, so that none read earlier lands after
   * the answer the pass acts on. Only a revision's prepare begun before the
   * plan signed can have one out then: the advance's own lookups end before
   * it starts a pass, and a lookup asked while a pass is under way waits for
   * it (see `lookup`). A lookup makes its own request, as before. The throttle (`PlanSession.lookups`) and the runs of misses are
   * as before, each read noted once whoever takes its answer, and a pass
   * that takes the answer of reads out makes no request.
   */
  private async readLifecycle(
    record: QbitSendPlanRecord,
    session: PlanSession,
    txid: string,
    { fresh = false, joining = false }: { fresh?: boolean; joining?: boolean } = {}
  ): Promise<'confirmed' | 'pending' | 'gone' | undefined> {
    const known = session.lookups.get(txid)
    if (!fresh && known && this.now() - known.at < QBIT_SEND_PLAN_TICK_MS) return known.state
    const out = joining ? session.reading.get(txid) : undefined
    if (out !== undefined) {
      const answers = await Promise.all([...out])
      return answers[answers.length - 1]
    }
    return this.requestLifecycle(record, session, txid)
  }

  /**
   * Ask the explorer where `txid` stands, as one of `session`'s reads of it
   * that are out (`PlanSession.reading`) until the answer lands; then,
   * before anyone who asked hears it, the read is no longer out and its
   * answer is the last read of `txid` (`PlanSession.lookups`), unless one
   * begun later has landed already, with the run of misses noted. Never
   * rejects: a read that fails has no answer.
   */
  private requestLifecycle(
    record: QbitSendPlanRecord,
    session: PlanSession,
    txid: string
  ): Promise<'confirmed' | 'pending' | 'gone' | undefined> {
    const at = this.now()
    const asked = (async (): Promise<'confirmed' | 'pending' | 'gone' | undefined> => {
      try {
        return await this.host.lifecycle(record.chain, txid)
      } catch {
        return undefined
      }
    })()
    const out = session.reading.get(txid) ?? new Set()
    const read = asked.then(state => {
      out.delete(read)
      if (out.size === 0) session.reading.delete(txid)
      const last = session.lookups.get(txid)
      if (last === undefined || last.at <= at) session.lookups.set(txid, { at, state })
      if (state === 'gone') this.noteMiss(session, txid, at)
      else if (state !== undefined) this.noteSeen(session, txid)
      return state
    })
    out.add(read)
    session.reading.set(txid, out)
    return read
  }

  /** `txid` was dispatched or found in the network now: any run of misses is over. */
  private noteSeen(session: PlanSession, txid: string): void {
    session.seen.set(txid, this.now())
    session.missed.delete(txid)
  }

  /**
   * A lookup of `txid` read at `at` missed it: the first miss of a run, or
   * the latest. A read that began no later than the transaction was last
   * dispatched or found may predate it, and joins no run.
   */
  private noteMiss(session: PlanSession, txid: string, at: number): void {
    const seenAt = session.seen.get(txid)
    if (seenAt !== undefined && at <= seenAt) return
    const run = session.missed.get(txid)
    if (run) run.last = Math.max(run.last, at)
    else session.missed.set(txid, { since: at, last: at })
  }

  /**
   * What spends each output of `txid`, or nothing without an answer: an
   * outspends read, at most once every `QBIT_SEND_PLAN_TICK_MS` as for
   * `lookup`.
   */
  private async spendersOf(
    record: QbitSendPlanRecord,
    session: PlanSession,
    txid: string,
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<(string | undefined)[] | undefined> {
    const known = session.outspends.get(txid)
    if (!fresh && known && this.now() - known.at < QBIT_SEND_PLAN_TICK_MS) return known.spenders
    let spenders: (string | undefined)[] | undefined
    const at = this.now()
    try {
      spenders = await this.host.spenders(record.chain, txid)
    } catch {
      spenders = undefined
    }
    session.outspends.set(txid, { at, spenders })
    return spenders
  }

  /**
   * Whether `txid`, which a lookup just reported gone, is proven absent.
   * The rule, exactly: since `txid` was last dispatched or found in the
   * network, the lookups that answered have all missed it (a run of
   * misses: a lookup without an answer neither ends the run nor extends
   * it, and an answer given again within `QBIT_SEND_PLAN_TICK_MS`, see
   * `lookup`, is no new miss), and the latest miss was read at least
   * `QBIT_RECENT_SPEND_GONE_GRACE_MS` after the first. So the grace counts
   * from the first miss of the run, never from when `txid` was last seen,
   * and a single miss proves nothing however long ago that was: a paused
   * plan looks up no merge that has confirmed, so its last sighting can be
   * old when a transient miss comes. The grace is the send guard's for a
   * recent spend reported gone: the explorer's index can lag the node, and
   * one miss can be a transient one. Runs are this session's: a restart
   * starts each again.
   */
  private provenAbsent(session: PlanSession, txid: string): boolean {
    const run = session.missed.get(txid)
    return run !== undefined && run.last - run.since >= QBIT_RECENT_SPEND_GONE_GRACE_MS
  }

  // -- waiting --------------------------------------------------------------

  private async stepWaiting(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<StepOutcome> {
    this.endAutoLockHold(session)
    const merges = mergesOf(record)
    // Every merge that has not confirmed, and, a few at a time, those that
    // have (a reorganisation can take one out again).
    const confirmed = merges.filter(merge => merge.status === 'confirmed')
    const recheck = new Set<string>()
    for (
      let count = 0;
      count < Math.min(QBIT_SEND_PLAN_CONFIRMED_LOOKUPS_PER_ADVANCE, confirmed.length);
      count++
    ) {
      recheck.add(at(confirmed, (session.confirmedCursor + count) % confirmed.length).txid)
    }
    session.confirmedCursor += recheck.size
    // One pass settles every merge; each change is written against the
    // newest record, so the pass reads the plan again only once it ends.
    let changed = false
    if (!paymentMayBeSent(record) && merges.some(isVoid)) {
      await this.pause(record.id, 'merge_refused')
      return 'again'
    }
    for (const merge of merges) {
      if (merge.status === 'confirmed' && !recheck.has(merge.txid)) continue
      if (merge.status === 'planned') {
        // Proven absent and waiting for its bytes again.
        const rawtx = session.signedMerges.get(merge.txid)
        if (rawtx !== undefined) {
          const notSent = session.notSent.get(merge.txid)
          if (notSent && notSent.nextAt > this.now()) continue
          await this.sendMerge(record.id, session, merge.txid, rawtx)
          changed = true
          continue
        }
        if (session.authorised && this.host.isUnlocked()) {
          await this.mutate(record.id, current =>
            current.phase === 'waiting' ? { ...current, phase: 'signing' } : undefined
          )
        } else {
          // Locked in a session authorised to sign: the unlock signs on.
          await this.pause(record.id, session.authorised ? 'locked' : 'interrupted')
        }
        return 'again'
      }
      if (await this.reconcileStep(record, session, merge)) changed = true
      else if (await this.reconcileReplaced(record, session, merge)) changed = true
    }
    if (await this.reconcileCarried(record, session)) changed = true
    if (changed) return 'again'
    const spend = await this.outputsSpentElsewhere(record, session)
    if (spend !== undefined) {
      // A merge's output is an input of the payment: what spends it is
      // identified before the plan pauses (`settlePaymentInputSpender`).
      const settled = await this.settlePaymentInputSpender(record, session, spend)
      if (settled === undefined) return 'idle'
      if (settled === 'elsewhere') await this.pause(record.id, 'outputs_spent')
      return 'again'
    }
    const current = this.store.get(record.id)
    if (current && current.revision === record.revision) this.refreshView(record.id)
    const paymentNotSent = session.notSent.get(paymentOf(record).txid)
    if (paymentNotSent && paymentNotSent.nextAt > this.now()) return 'idle'
    if (merges.every(merge => merge.status === 'confirmed')) {
      await this.mutate(record.id, latest =>
        latest.phase === 'waiting' && mergesOf(latest).every(merge => merge.status === 'confirmed')
          ? { ...latest, phase: 'sending' }
          : undefined
      )
      return 'again'
    }
    return 'idle'
  }

  /**
   * Settle carried merges: confirmed or proven absent, they go, and their
   * inputs with them; one proven absent takes its fee off `paidFee`
   * (`withoutAbsentCarried`). Resolves to whether anything changed.
   */
  private async reconcileCarried(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<boolean> {
    let changed = false
    for (const item of record.carried ?? []) {
      const state = await this.lookup(record, session, item.txid)
      if (state === undefined) continue
      if (state !== 'gone') {
        if (state === 'confirmed' || item.status !== 'broadcast') {
          await this.recordFound(record.id, item.txid, state)
          changed = true
        }
        continue
      }
      if (!this.provenAbsent(session, item.txid)) continue
      await this.mutate(record.id, current =>
        (current.carried ?? []).some(candidate => candidate.txid === item.txid)
          ? withoutAbsentCarried(current, item.txid)
          : undefined
      )
      changed = true
    }
    return changed
  }

  /**
   * What the explorer shows spending an input of `record`'s payment, when it
   * is not the payment itself, read as a waiting plan reads its merges'
   * outspends: at most `QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE` of the
   * transactions whose outputs the payment spends per advance, in turn, each
   * at most once a tick (`spendersOf`). Every version of the payment spends
   * the same inputs, so a spender that is an earlier version comes back too,
   * for `settlePaymentInputSpender` to complete the plan with.
   */
  private async paymentInputSpender(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<PaymentInputSpend | undefined> {
    const payment = paymentOf(record)
    const vouts = new Map<string, number[]>()
    for (const input of payment.inputs) {
      vouts.set(input.txid, [...(vouts.get(input.txid) ?? []), input.vout])
    }
    const parents = [...vouts.keys()]
    const count = Math.min(QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE, parents.length)
    for (let index = 0; index < count; index++) {
      const parent = at(parents, (session.paymentInputsCursor + index) % parents.length)
      const spenders = await this.spendersOf(record, session, parent)
      if (spenders === undefined) continue
      for (const vout of vouts.get(parent) ?? []) {
        const spender = spenders[vout]
        if (spender !== undefined && spender !== payment.txid) {
          return { spender, outpoint: outpointKey({ txid: parent, vout }) }
        }
      }
    }
    session.paymentInputsCursor += count
    return undefined
  }

  /** What the explorer shows spending an output of a merge, when it is not the plan's payment. */
  private async outputsSpentElsewhere(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<PaymentInputSpend | undefined> {
    const sent = mergesOf(record).filter(
      merge => merge.status === 'broadcast' || merge.status === 'confirmed'
    )
    const payment = paymentOf(record).txid
    const count = Math.min(QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE, sent.length)
    for (let index = 0; index < count; index++) {
      const merge = at(sent, (session.outspendsCursor + index) % sent.length)
      const spender = (await this.spendersOf(record, session, merge.txid))?.[0]
      if (spender !== undefined && spender !== payment) {
        return { spender, outpoint: outpointKey(mergeOutput(merge)) }
      }
    }
    session.outspendsCursor += count
    return undefined
  }

  // -- sending --------------------------------------------------------------

  private async stepSending(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<StepOutcome> {
    this.endAutoLockHold(session)
    const payment = paymentOf(record)
    if (!paymentMayBeSent(record) && mergesOf(record).some(isVoid)) {
      await this.pause(record.id, 'merge_refused')
      return 'again'
    }
    if (payment.status === 'planned' || payment.signedPsbtHex === undefined) {
      await this.pause(record.id, 'interrupted')
      return 'again'
    }
    if (payment.status === 'unknown') {
      // A lost answer is looked up, never rebuilt; the same bytes go again
      // only once the payment is proven absent.
      const state = await this.lookup(record, session, payment.txid)
      if (state === undefined) return 'idle'
      if (state !== 'gone') {
        await this.recordFound(record.id, payment.txid, state)
        return 'again'
      }
      if (!this.provenAbsent(session, payment.txid)) return 'idle'
    }
    // Every merge the payment spends has confirmed, read from the explorer
    // afresh immediately before the payment goes, once for each dispatch:
    // nothing goes to the recipient before that, and a read of this tick may
    // predate a reorganisation. A round without an answer waits a tick
    // before the next (`PlanSession.mergesUnreadAt`).
    const unread = session.mergesUnreadAt
    if (unread !== undefined && this.now() - unread < QBIT_SEND_PLAN_TICK_MS) return 'idle'
    session.mergesUnreadAt = undefined
    for (const merge of mergesOf(record)) {
      const state = await this.lookup(record, session, merge.txid, { fresh: true })
      if (state === undefined) {
        session.mergesUnreadAt = this.now()
        return 'idle'
      }
      if (state === 'confirmed') continue
      await this.mutate(record.id, current => {
        if (current.phase !== 'sending') return undefined
        const next = withStep(current, merge.txid, item =>
          stepWithStatus(item, state === 'pending' ? 'broadcast' : 'unknown')
        )
        next.phase = 'waiting'
        return next
      })
      return 'again'
    }
    // A version of the payment that may be in the network (its broadcast had
    // no verdict) is looked up before another goes: found, it is the payment.
    if (await this.reconcilePaymentVersions(record, session)) return 'again'
    // Checked again immediately before it goes, as the store checks every
    // record it reads or writes: the stored payment pays exactly what the
    // record shows (the recipient on the plan's network, the amount, the
    // change to the account, nothing else of value), and its signed bytes
    // are that very transaction. One that is not is no plan this wallet
    // made: nothing of it goes, and it waits for its cancel.
    let rawtx: string
    try {
      rawtx = qbitSendPlanStoredPayment(record).rawtx
    } catch (error) {
      await this.pause(record.id, 'unreadable', errorDetail(error))
      return 'again'
    }
    const result = await this.dispatch(record.id, session, payment.txid, rawtx)
    if (result === undefined || result.success || result.outcome !== 'not_sent') return 'again'
    if (result.reason === 'chain_changed') return 'idle'
    const detail = result.detail ?? ''
    let reason: QbitSendPlanPauseReason | 'waiting' | 'completed' = 'payment_refused'
    let unexplained = false
    if (!refusalHasReason(result)) {
      // Refused without a reason: a merge it spends that is no longer
      // confirmed, or an input something else spends, is what the explorer
      // can still show; anything else may be a fee refusal as well.
      reason = await this.missingInputsReason(record, session)
      unexplained = reason === 'payment_refused'
    } else if (ANCESTOR_REASON.test(detail)) {
      reason = 'waiting'
    } else if (FEE_REASON.test(detail)) {
      reason = 'payment_fee_too_low'
    } else if (INPUTS_GONE_REASON.test(detail)) {
      reason = await this.missingInputsReason(record, session)
    }
    if (reason === 'completed') return 'again'
    if (reason === 'waiting') {
      session.notSent.set(payment.txid, {
        attempts: (session.notSent.get(payment.txid)?.attempts ?? 0) + 1,
        nextAt: this.now() + QBIT_SEND_PLAN_TICK_MS,
      })
      await this.mutate(record.id, current =>
        current.phase === 'sending' ? { ...current, phase: 'waiting' } : undefined
      )
    } else {
      await this.pause(record.id, reason, refusalDetail(result), { unexplained })
    }
    return 'again'
  }

  /**
   * The payment was refused for missing inputs, or without a reason: back
   * to waiting when a merge it spends is no longer confirmed, `outputs_spent`
   * when something else spends one of its inputs, and `payment_refused`
   * otherwise, stopping at the first answer that decides. The refusal is
   * news the send's own reads, at most a tick old, cannot speak for, but
   * only for the merges a reorganisation can have taken out since: those
   * in the newest blocks. So the merges seen confirmed last are read
   * afresh, at most `QBIT_SEND_PLAN_CONFIRMED_LOOKUPS_PER_ADVANCE`, and the
   * rest reuse the reads this send made before it went (a deeper
   * reorganisation shows on the next send, which reads every merge first).
   * Then each transaction whose outputs the payment spends has its outspends
   * read once, afresh (`inputsSpentElsewhere`), and what spends an input is
   * identified (`settlePaymentInputSpender`): `completed` when it is the
   * plan's payment going through.
   */
  private async missingInputsReason(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<QbitSendPlanPauseReason | 'waiting' | 'completed'> {
    const merges = mergesOf(record)
    const confirmedAt = mergeConfirmedTimes(record)
    const seenAt = (merge: QbitSendPlanStepRecord): number =>
      confirmedAt[merge.txid] ?? Number.MAX_SAFE_INTEGER
    const newest = [...merges]
      .sort((a, b) => seenAt(b) - seenAt(a))
      .slice(0, QBIT_SEND_PLAN_CONFIRMED_LOOKUPS_PER_ADVANCE)
    const afresh = new Set(newest.map(merge => merge.txid))
    for (const merge of [...newest, ...merges.filter(merge => !afresh.has(merge.txid))]) {
      const state = await this.lookup(record, session, merge.txid, {
        fresh: afresh.has(merge.txid),
      })
      if (state !== 'confirmed') return 'waiting'
    }
    // What spends an input is identified: the payment going through by any
    // version of it completes the plan, and a spend the explorer cannot
    // tell yet is decided on a later send.
    const spend = await this.inputsSpentElsewhere(record, session, paymentOf(record))
    if (spend === undefined) return 'payment_refused'
    const settled = await this.settlePaymentInputSpender(record, session, spend)
    if (settled === 'completed') return 'completed'
    return settled === 'elsewhere' ? 'outputs_spent' : 'waiting'
  }

  /**
   * What the explorer shows spending an input of `step` other than the step
   * itself (or, for a raised merge, the version it replaces), and that
   * input, or nothing when no input is spent so: the outspends of each
   * transaction whose outputs it spends, read once, stopping at the first
   * input spent elsewhere. Each read is made afresh, after the refusal it
   * explains: one made before (the waiting plan reads its merges' outspends)
   * cannot show a spend since.
   */
  private async inputsSpentElsewhere(
    record: QbitSendPlanRecord,
    session: PlanSession,
    step: QbitSendPlanStepRecord
  ): Promise<PaymentInputSpend | undefined> {
    const own = new Set([step.txid, ...(step.replaces ? [step.replaces.txid] : [])])
    const vouts = new Map<string, number[]>()
    for (const input of step.inputs) {
      vouts.set(input.txid, [...(vouts.get(input.txid) ?? []), input.vout])
    }
    for (const [txid, spent] of vouts) {
      const spenders = await this.spendersOf(record, session, txid, { fresh: true })
      if (spenders === undefined) continue
      for (const vout of spent) {
        const spender = spenders[vout]
        if (spender !== undefined && !own.has(spender)) {
          return { spender, outpoint: outpointKey({ txid, vout }) }
        }
      }
    }
    return undefined
  }

  /**
   * What `spender`, a transaction the explorer shows spending the inputs of
   * `record`'s payment in `spent` (each as `outpointKey` writes it), is to
   * the plan: a version of its payment (the payment itself, or an earlier
   * version), a transaction paying the recipient the amount of the payment
   * or of an earlier version (the payment sent by other means), or a spend
   * elsewhere. Nothing when the explorer cannot tell. A spender is read at
   * most once a tick, whatever asks for it, and not again once a read
   * answered (`readSpender`), unless that read is forgotten (below); with
   * `fresh`, again now when the last read went without an answer.
   *
   * The read must list every input in `spent` among the spender's inputs:
   * one that does not contradicts the outspends that named it, and tells
   * nothing, as a read without an answer, and it is forgotten as one: the
   * spender is read again a tick later, and at once with `fresh`. That is a
   * check of the explorer's answers against each other, at no extra
   * request, not a proof: no signature of a spender is checked, so an
   * explorer that serves a whole transaction it made up, spending those
   * inputs, is believed, as is its word on whether that transaction is
   * confirmed.
   */
  private async identifySpender(
    record: QbitSendPlanRecord,
    session: PlanSession,
    spender: string,
    spent: readonly string[],
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<SpenderIdentity | undefined> {
    if (spender === paymentOf(record).txid) return { kind: 'payment' }
    const version = (record.earlierPayments ?? []).find(item => item.txid === spender)
    if (version) return { kind: 'version', version }
    const read = await this.readSpender(record, session, spender, { fresh })
    if (read === undefined) return undefined
    const inputs = new Set(read.inputs.map(outpointKey))
    if (!spent.every(key => inputs.has(key))) {
      session.spenderReads.set(spender, { at: this.now(), read: undefined })
      return undefined
    }
    const recipient = bytesToHex(qbitSendPlanAddressScript(record.chain, record.recipient))
    const amounts = new Set([
      record.amount,
      ...(record.earlierPayments ?? []).map(item => item.amount),
    ])
    const paid = read.outputs.find(
      output => output.script.toLowerCase() === recipient && amounts.has(output.value)
    )
    if (paid)
      return { kind: 'recipient', paidBy: { txid: spender, amount: paid.value, fee: read.fee } }
    return { kind: 'elsewhere' }
  }

  /**
   * The inputs, the outputs and the fee of `spender` as the explorer reports
   * them, or nothing without an answer. Read at most once every
   * `QBIT_SEND_PLAN_TICK_MS`, as `lookup` reads; a read that answered is
   * kept for the session, since what a transaction spends and pays never
   * changes, unless it does not list an input the spender was found
   * spending (`identifySpender` forgets it then, as a read without an
   * answer). With `fresh`, one that went without an answer is not reused.
   */
  private async readSpender(
    record: QbitSendPlanRecord,
    session: PlanSession,
    spender: string,
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<QbitSendPlanSpenderRead | undefined> {
    const known = session.spenderReads.get(spender)
    if (
      known &&
      (known.read !== undefined || (!fresh && this.now() - known.at < QBIT_SEND_PLAN_TICK_MS))
    ) {
      return known.read
    }
    const at = this.now()
    let read: QbitSendPlanSpenderRead | undefined
    try {
      read = await this.host.transaction(record.chain, spender)
    } catch {
      read = undefined
    }
    session.spenderReads.set(spender, { at, read })
    return read
  }

  /**
   * Settle a spend of an input of `record`'s payment by `spender`, which the
   * explorer shows: identified before the plan pauses `outputs_spent`, and
   * before a revision is planned. A version of the payment, or a transaction
   * paying the recipient the amount, is the plan's payment having gone
   * through: once the explorer finds it, the plan completes with it, and
   * nothing is revised. Anything else spends an input every version of the
   * payment spends, so none of them can confirm any more: the plan forgets
   * them (`forgetPaymentVersions`), and a replan may be offered, unless a
   * transaction made elsewhere ever paid in the payment's place (see
   * `paymentVersionMayConfirm`). Resolves to `completed`, `elsewhere`, or
   * nothing when the explorer cannot tell yet. The spender is identified
   * (`identifySpender`) and looked up (`lookup`) at most once a tick each,
   * however often a page reads the plan. With `fresh`, the user's request
   * before a revision (`settleBeforeRevision`), no stale answer is used:
   * the lookup is asked now, and so is the read unless one already
   * answered (what a transaction pays never changes), so a miss, or a read
   * or lookup without an answer, from up to a tick before decides nothing.
   * That is all `fresh` does: an answer the explorer cannot give now still
   * resolves to nothing, which does not stop the revision. A spender that
   * cannot be read now, or that pays the recipient but is missed or not
   * answered by its lookup now, leaves the plan as it is, and the revision
   * goes ahead beside it. The plan it completes with is watched as every
   * completed plan is, so one found pending that disappears is settled
   * again (see `stepCompleted`).
   *
   * `spend` names the spender and the input the explorer showed it
   * spending: a read of the spender that does not list that input tells
   * nothing (see `identifySpender`).
   */
  private async settlePaymentInputSpender(
    record: QbitSendPlanRecord,
    session: PlanSession,
    { spender, outpoint }: PaymentInputSpend,
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<'completed' | 'elsewhere' | undefined> {
    const identity = await this.identifySpender(record, session, spender, [outpoint], { fresh })
    if (!identity) return undefined
    if (identity.kind === 'elsewhere') {
      await this.forgetPaymentVersions(record.id)
      return 'elsewhere'
    }
    const state = await this.lookup(record, session, spender, { fresh })
    if (state !== 'pending' && state !== 'confirmed') return undefined
    await this.completeWithSpender(record.id, spender, identity, state)
    return 'completed'
  }

  /**
   * Complete plan `planId` with `spender`, found `state`, which spends an
   * input of its payment and is `identity` to it: the payment itself, a
   * version of it, or a transaction made elsewhere that pays the recipient
   * the amount. With `from`, as a completed plan naming `from` switches to
   * it (see `settleCompleted`). Resolves to whether the plan was written.
   */
  private async completeWithSpender(
    planId: string,
    spender: string,
    identity: Exclude<SpenderIdentity, { kind: 'elsewhere' }>,
    state: 'pending' | 'confirmed',
    from?: string
  ): Promise<boolean> {
    if (identity.kind === 'version') {
      return this.completeWithVersion(planId, identity.version, state, from)
    }
    if (identity.kind === 'recipient') {
      return this.completeWithPaidBy(planId, identity.paidBy, state, from)
    }
    if (from !== undefined) return this.completeWithFound(planId, spender, state, from)
    const before = this.store.get(planId)?.revision
    await this.recordFound(planId, spender, state)
    return this.store.get(planId)?.revision !== before
  }

  /**
   * Look up the versions of `record`'s payment that may be in the network
   * though the plan does not count them as sent (`paymentVersionMayConfirm`):
   * found, the plan completes with the one found. Resolves to whether that
   * changed the plan: a plan that failed its checks is not completed (see
   * `mutate`), and its advance does not go round again on it.
   */
  private async reconcilePaymentVersions(
    record: QbitSendPlanRecord,
    session: PlanSession,
    { fresh = false }: { fresh?: boolean } = {}
  ): Promise<boolean> {
    const payment = paymentOf(record)
    const candidates: { txid: string; version?: QbitSendPlanPaymentVersion }[] = []
    if (payment.dispatch === 'unknown' && !paymentMayBeSent(record)) {
      candidates.push({ txid: payment.txid })
    }
    for (const version of record.earlierPayments ?? []) {
      if (version.dispatch === 'unknown') candidates.push({ txid: version.txid, version })
    }
    for (const candidate of candidates) {
      const state = await this.lookup(record, session, candidate.txid, { fresh })
      if (state !== 'pending' && state !== 'confirmed') continue
      const before = this.store.get(record.id)?.revision
      if (candidate.version) await this.completeWithVersion(record.id, candidate.version, state)
      else await this.recordFound(record.id, candidate.txid, state)
      return this.store.get(record.id)?.revision !== before
    }
    return false
  }

  /**
   * Version `version` of the payment was found in the network: the plan is
   * complete with it. The record becomes that version's (its id, PSBT, fee,
   * rate, amount and change), and every other version whose bytes left the
   * wallet is kept, the replaced payment included, until the one found has
   * confirmed: they spend the same inputs, and one of them may confirm
   * instead (see `stepCompleted`). A payment found confirmed is the payment
   * for good: nothing switches it. With `from`, the transaction a completed
   * plan named when this was decided (`completedNameOf`), the plan switches
   * only while it is completed and names that still. Resolves to whether
   * the plan was written.
   */
  private async completeWithVersion(
    planId: string,
    version: QbitSendPlanPaymentVersion,
    state: 'pending' | 'confirmed',
    from?: string
  ): Promise<boolean> {
    const outcome = await this.mutate(planId, current => {
      const listed = (current.earlierPayments ?? []).some(item => item.txid === version.txid)
      if (!listed) return undefined
      if (current.phase === 'completed' && paymentOf(current).status === 'confirmed') {
        return undefined
      }
      if (
        from !== undefined &&
        (current.phase !== 'completed' || this.completedNameOf(current) !== from)
      ) {
        return undefined
      }
      const replaced = paymentVersionOf(current)
      const others = [
        ...(current.earlierPayments ?? []).filter(item => item.txid !== version.txid),
        ...(replaced ? [replaced] : []),
      ]
      const merges = mergesOf(current)
      const paid: QbitSendPlanStepRecord = {
        kind: 'payment',
        txid: version.txid,
        unsignedPsbtHex: version.unsignedPsbtHex,
        inputs: paymentOf(current).inputs,
        vsize: version.vsize,
        fee: version.fee,
        feeRate: version.feeRate,
        status: state === 'confirmed' ? 'confirmed' : 'broadcast',
        dispatch: version.dispatch,
      }
      const next: QbitSendPlanRecordInput = {
        ...current,
        amount: version.amount,
        change: version.change,
        feeRate: version.feeRate,
        totalFee: merges.reduce((total, merge) => total + merge.fee, 0) + version.fee,
        steps: [...merges, paid],
        phase: 'completed',
      }
      if (state === 'confirmed' || others.length === 0) delete next.earlierPayments
      else next.earlierPayments = others
      delete next.pause
      delete next.paidBy
      // Confirmed, it is the payment for good, and what paid in its place
      // elsewhere is let go of. Found pending, it can be evicted and free
      // its inputs again: what paid in its place elsewhere, the plan names
      // no longer but remembers (see `paidElsewhereSeen`).
      if (state === 'confirmed') return withLastPaidBy(next, undefined)
      return current.paidBy !== undefined ? withLastPaidBy(next, current.paidBy) : next
    })
    return outcome.record !== undefined
  }

  /**
   * A transaction that is no version of the payment spends its inputs and
   * pays the recipient the amount (`paidBy`): the plan is complete with it,
   * nothing more is sent, and the stored signed payment goes. The payment
   * stays the plan's payment, listed once: once its bytes left the wallet it
   * may still confirm instead, and the plan looks it up, with the earlier
   * versions it keeps, until one of them has confirmed (see `stepCompleted`).
   * A payment found confirmed is the payment for good: a completion that
   * comes after that changes nothing. With `from`, as for
   * `completeWithVersion`, a completed plan switches to `paidBy` only while
   * it names `from` still. Resolves to whether the plan was written.
   *
   * Found pending, it is remembered as the last transaction made elsewhere
   * that paid in the payment's place, whatever the plan names later (see
   * `paidElsewhereSeen`); confirmed, it is the payment for good, and that
   * is let go of.
   */
  private async completeWithPaidBy(
    planId: string,
    paidBy: QbitSendPlanPaidBy,
    state: 'pending' | 'confirmed',
    from?: string
  ): Promise<boolean> {
    const outcome = await this.mutate(planId, current => {
      if (current.phase === 'cancelling') return undefined
      if (current.phase === 'completed' && paymentOf(current).status === 'confirmed') {
        return undefined
      }
      if (current.phase === 'completed' && current.paidBy?.txid === paidBy.txid) return undefined
      if (
        from !== undefined &&
        (current.phase !== 'completed' || this.completedNameOf(current) !== from)
      ) {
        return undefined
      }
      const next = withStep(current, paymentOf(current).txid, item => {
        const sent: QbitSendPlanStepRecord = {
          ...item,
          status: state === 'confirmed' ? 'confirmed' : 'broadcast',
        }
        delete sent.signedPsbtHex
        return sent
      })
      next.phase = 'completed'
      next.paidBy = { ...paidBy }
      if (state === 'confirmed') delete next.earlierPayments
      delete next.pause
      return withLastPaidBy(next, state === 'confirmed' ? undefined : paidBy)
    })
    return outcome.record !== undefined
  }

  /**
   * An input every version of the payment spends is spent elsewhere, so
   * none of them can confirm: the plan stops counting them. A completed
   * plan is not changed here: one whose named transaction is gone settles
   * what spends its payment's inputs itself (`settleCompleted`), and
   * forgets the versions as it reopens.
   */
  private async forgetPaymentVersions(planId: string): Promise<void> {
    await this.mutate(planId, current => {
      if (!paymentDispatched(current) || current.phase === 'completed') return undefined
      const next = withStep(current, paymentOf(current).txid, item => {
        const forgotten = { ...item }
        delete forgotten.dispatch
        return forgotten
      })
      delete next.earlierPayments
      return next
    })
  }

  /**
   * Look the payment of `record` up, which may be in the network, and store
   * what is found; resolves to whether that changed the plan. Found pending
   * or confirmed, the plan is complete, whatever it was doing or paused
   * for. A paused plan offers nothing while its payment may be in the
   * network (see `actionsOf`), so once a run of misses of the payment has
   * lasted the grace period (`provenAbsent`) it is not sent: it is `signed`
   * again, and the pause offers what it offers for a payment never sent. A
   * plan signing or waiting leaves a missed payment to `stepSending`, which
   * sends the same bytes again once every merge has confirmed.
   */
  private async reconcilePayment(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<boolean> {
    const payment = paymentOf(record)
    const state = await this.lookup(record, session, payment.txid)
    if (state === undefined) return false
    if (state !== 'gone') {
      const before = this.store.get(record.id)?.revision
      await this.recordFound(record.id, payment.txid, state)
      return this.store.get(record.id)?.revision !== before
    }
    if (record.phase !== 'paused' || payment.status !== 'unknown') return false
    if (!this.provenAbsent(session, payment.txid)) return false
    const outcome = await this.mutate(record.id, current => {
      const item = paymentOf(current)
      if (current.phase !== 'paused' || item.txid !== payment.txid || item.status !== 'unknown') {
        return undefined
      }
      return withStep(current, payment.txid, step => stepWithStatus(step, 'signed'))
    })
    return outcome.record !== undefined
  }

  // -- paused, cancelling, completed -----------------------------------------

  private async stepPaused(record: QbitSendPlanRecord, session: PlanSession): Promise<StepOutcome> {
    this.endAutoLockHold(session)
    const reason = pauseReasonOf(record)
    if (reason === 'locked' && session.authorised && this.host.isUnlocked()) {
      await this.mutate(record.id, current => {
        if (pauseReasonOf(current) !== 'locked') return undefined
        const next: QbitSendPlanRecordInput = { ...current, phase: resumedPhase(current) }
        delete next.pause
        return next
      })
      return 'again'
    }
    // A version of the payment that may be in the network, though the plan
    // does not count it as sent, completes the plan once it is found.
    if (await this.reconcilePaymentVersions(record, session)) return 'again'
    // Its own payment unable to go any more (`paymentCannotGo`), after a
    // transaction made elsewhere paid in the payment's place, the plan is
    // completed naming the last such transaction again: the state those
    // facts have, which offers no second payment, can be dismissed, and from
    // which the rule decides (see `reopenCompleted`). With an entry it cannot
    // read, it names nothing, and reads what spends the payment's inputs
    // itself.
    if (
      paymentCannotGo(reason) &&
      paidElsewhereSeen(record) &&
      !dispatchedVersionMayConfirm(record) &&
      !paymentMayBeSent(record) &&
      !failedItsChecks(record)
    ) {
      if (lastPaidByOf(record) !== undefined) {
        if (await this.completeWithLastPaidBy(record.id)) return 'again'
      } else if (await this.letGoOnceEveryInputIsSpent(record, session)) return 'again'
    }
    // While one may still confirm, what spends an input of the payment is
    // identified, as for a waiting plan's merges: a version, or a
    // transaction paying the recipient the amount, completes the plan;
    // anything else means no version can confirm any more, and the plan
    // forgets them and pauses `outputs_spent`, offering a replan and a
    // cancel again (`settlePaymentInputSpender`), unless a transaction made
    // elsewhere ever paid in the payment's place (see
    // `paymentVersionMayConfirm`). It goes round again only on a change: a
    // spend it cannot judge yet is read again at a later advance.
    if (paymentVersionMayConfirm(record) && !paymentMayBeSent(record) && !failedItsChecks(record)) {
      const spend = await this.paymentInputSpender(record, session)
      if (spend !== undefined) {
        const settled = await this.settlePaymentInputSpender(record, session, spend)
        if (settled === 'elsewhere') await this.pause(record.id, 'outputs_spent')
        if (settled !== undefined && this.store.get(record.id)?.revision !== record.revision) {
          return 'again'
        }
      }
    }
    // The steps keep their state current while the plan waits for the user,
    // a raised merge's earlier version included.
    for (const merge of mergesOf(record)) {
      if (merge.status === 'unknown' || merge.status === 'broadcast') {
        const state = await this.lookup(record, session, merge.txid)
        if (state !== undefined && state !== 'gone') {
          const wanted = state === 'confirmed' ? 'confirmed' : 'broadcast'
          if (merge.status !== wanted) {
            await this.recordFound(
              record.id,
              merge.txid,
              state,
              state === 'pending' ? { from: merge.status } : {}
            )
            continue
          }
        }
      }
      await this.reconcileReplaced(record, session, merge)
    }
    await this.reconcileCarried(record, session)
    return 'idle'
  }

  /**
   * Settle the earlier version `merge` replaces, while either may confirm.
   * Found confirmed, it won, and the replacement is void (see `supersede`);
   * proven absent (a run of misses lasted the grace period), the
   * replacement is the only version left: the step forgets the one it
   * replaced, and the guard what that one's broadcast recorded, so the
   * replacement goes out as the merge itself. Found pending, or without an
   * answer, nothing changes. Resolves to whether the plan changed.
   */
  private async reconcileReplaced(
    record: QbitSendPlanRecord,
    session: PlanSession,
    merge: QbitSendPlanStepRecord,
    options: { fresh?: boolean } = {}
  ): Promise<boolean> {
    const replaced = pendingReplaced(merge)
    if (!replaced || merge.status === 'confirmed') return false
    const state = await this.lookup(record, session, replaced.txid, options)
    if (state === undefined || state === 'pending') return false
    if (state === 'confirmed') return this.supersede(record.id, merge.txid)
    if (!this.provenAbsent(session, replaced.txid)) return false
    const outcome = await this.mutate(record.id, current => {
      const step = current.steps.find(item => item.txid === merge.txid)
      if (!step || pendingReplaced(step)?.txid !== replaced.txid) return undefined
      return withStep(current, merge.txid, item => {
        const next = { ...item }
        delete next.replaces
        return next
      })
    })
    if (!outcome.record) return false
    await this.guard.forgetProvenAbsentBroadcast(record.chain, replaced.txid).catch(() => false)
    return true
  }

  /**
   * The earlier version a replacement replaces confirmed instead. The
   * replacement can never be in the network now: it becomes void (`planned`,
   * never signed or sent), the payment signed against it is void too and
   * its bytes go, and the plan pauses `merge_refused`, offering a replan,
   * which spends that version's output; the plan holds it until then. A
   * cancelling plan only stops waiting on the replacement. Resolves to
   * whether the plan changed.
   */
  private async supersede(planId: string, stepTxid: string): Promise<boolean> {
    const session = this.session(planId)
    const outcome = await this.mutate(planId, current => {
      const step = current.steps.find(item => item.txid === stepTxid)
      const replaced = step ? pendingReplaced(step) : undefined
      if (!step || !replaced || step.status === 'confirmed' || current.phase === 'completed') {
        return undefined
      }
      let next: QbitSendPlanRecordInput = withStep(current, stepTxid, item => ({
        ...stepWithStatus(item, 'planned'),
        replaces: { txid: replaced.txid, fee: replaced.fee, confirmed: true },
      }))
      if (current.phase === 'cancelling' || paymentMayBeSent(current)) return next
      next = withStep(next, paymentOf(current).txid, item => stepWithStatus(item, 'planned'))
      next.phase = 'paused'
      next.pause = {
        reason: 'merge_refused',
        at: this.now(),
        detail: 'An earlier version of a merge confirmed instead of its replacement',
      }
      return next
    })
    session.signedMerges.delete(stepTxid)
    this.stopSigning(session)
    // A challenge the page confirmed for the replacement can never be used.
    if (session.pageChallenge?.stepTxid === stepTxid) {
      this.keyring.releaseQbitRestoredFloorSigningChallenges([
        session.pageChallenge.risk.challengeId,
      ])
      session.pageChallenge = undefined
    }
    return outcome.record !== undefined
  }

  private async stepCancelling(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<StepOutcome> {
    this.endAutoLockHold(session)
    const unknown = [
      ...mergesOf(record).filter(merge => merge.status === 'unknown'),
      ...(record.carried ?? []).filter(item => item.status === 'unknown'),
    ]
    const since = cancelledAt(record) ?? record.updatedAt
    if (unknown.length === 0 || this.now() - since >= QBIT_SEND_PLAN_CANCEL_BACKSTOP_MS) {
      await this.mutate(record.id, current =>
        current.phase === 'cancelling' ? 'delete' : undefined
      )
      return 'again'
    }
    let changed = false
    for (const item of unknown) {
      const state = await this.lookup(record, session, item.txid)
      if (state === undefined) continue
      if (state !== 'gone') {
        await this.recordFound(
          record.id,
          item.txid,
          state,
          state === 'pending' ? { from: item.status } : {}
        )
        changed = true
        continue
      }
      if (!this.provenAbsent(session, item.txid)) continue
      await this.mutate(record.id, current => {
        if ((current.carried ?? []).some(candidate => candidate.txid === item.txid)) {
          return withoutAbsentCarried(current, item.txid)
        }
        const step = current.steps.find(candidate => candidate.txid === item.txid)
        if (!step || step.status !== 'unknown') return undefined
        return withStep(current, item.txid, candidate => stepWithStatus(candidate, 'planned'))
      })
      changed = true
    }
    return changed ? 'again' : 'idle'
  }

  /**
   * A completed plan is watched until the transaction it names has
   * confirmed, and makes no request once it has (its payment step is
   * `confirmed`). Until then `ensureTimer` keeps the timer running for it,
   * and it looks up the transaction it names (`completedNameOf`: `paidBy`'s,
   * or else its payment's), its own payment too when it names another and
   * the payment's bytes left the wallet, and the earlier versions of the
   * payment it keeps, each at most once a tick (`lookup`). Every version
   * spends the same inputs, and whatever paid the recipient in their place
   * spent one of them, so the one found confirmed is named, for good, with
   * its fee, and the plan then holds nothing (`desiredHolds`).
   *
   * Nothing about the plan changes, and no outspends are read for it,
   * while the transaction it names is found pending, a lookup of it has no
   * answer, or it is reported gone and not proven absent (`provenAbsent`:
   * the grace counts from the first miss of a run, a transaction found again
   * ends its run, and runs are this session's, so after a restart one miss
   * proves nothing again). Once it is proven absent:
   * - a version of the payment found pending is named in its place: the
   *   plan's own payment, when the plan names a transaction that is no
   *   version of it (`paidBy`), or an earlier version. That is the one rule
   *   for the plan's own payment beside such a transaction: it is named once
   *   found confirmed, or once found pending with that transaction proven
   *   absent, and never while that transaction is found pending or is not
   *   proven absent;
   * - otherwise what spends the payment's inputs decides
   *   (`settleCompleted`): a transaction paying the recipient is named, with
   *   its fee, and when nothing that pays the recipient spends them, the plan
   *   reopens as paused (`reopenCompleted`).
   *
   * Nothing found pending is named for good: whatever the plan names next is
   * watched by these same rules, and if it disappears in turn, the plan
   * settles again.
   */
  private async stepCompleted(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<StepOutcome> {
    this.endSigningSegment(session)
    session.authorised = false
    const payment = paymentOf(record)
    if (payment.status !== 'broadcast') return 'idle'
    const named = this.completedNameOf(record)
    const own = record.paidBy && payment.dispatch !== undefined ? payment.txid : undefined
    const namedState = await this.lookup(record, session, named)
    if (namedState === 'confirmed') {
      return (await this.completeWithFound(record.id, named, 'confirmed')) ? 'again' : 'idle'
    }
    const ownState = own === undefined ? undefined : await this.lookup(record, session, own)
    if (own !== undefined && ownState === 'confirmed') {
      return (await this.completeWithFound(record.id, own, 'confirmed')) ? 'again' : 'idle'
    }
    // Every version spends the same inputs: one that confirms instead of the
    // one the plan completed with is the payment.
    const versions: { version: QbitSendPlanPaymentVersion; state: string | undefined }[] = []
    for (const version of record.earlierPayments ?? []) {
      const state = await this.lookup(record, session, version.txid)
      if (state === 'confirmed') {
        return (await this.completeWithVersion(record.id, version, 'confirmed')) ? 'again' : 'idle'
      }
      versions.push({ version, state })
    }
    if (namedState !== 'gone' || !this.provenAbsent(session, named)) return 'idle'
    if (own !== undefined && ownState === 'pending') {
      return (await this.completeWithFound(record.id, own, 'pending', named)) ? 'again' : 'idle'
    }
    for (const { version, state } of versions) {
      if (state !== 'pending') continue
      return (await this.completeWithVersion(record.id, version, 'pending', named))
        ? 'again'
        : 'idle'
    }
    return this.settleCompleted(record, session, named)
  }

  /** What completed plan `record` names as having paid the recipient: `paidBy`, or else its payment. */
  private completedNameOf(record: QbitSendPlanRecord): string {
    return record.paidBy?.txid ?? paymentOf(record).txid
  }

  /**
   * Transaction `txid` of completed plan `planId`, the one it names or its
   * own payment beside a `paidBy`, was found `state`. Confirmed, it is named
   * for good: the payment step is `confirmed`, no other version can be
   * (`earlierPayments` go), and the plan holds nothing. Its own payment
   * found pending is named in place of a `paidBy` proven absent (see
   * `stepCompleted`). With `from`, the transaction the plan named when this
   * was decided, only while it names that still. Resolves to whether the
   * plan was written.
   */
  private async completeWithFound(
    planId: string,
    txid: string,
    state: 'pending' | 'confirmed',
    from?: string
  ): Promise<boolean> {
    const outcome = await this.mutate(planId, current => {
      if (current.phase !== 'completed' || paymentOf(current).status !== 'broadcast') {
        return undefined
      }
      if (from !== undefined && this.completedNameOf(current) !== from) return undefined
      const isPaidBy = current.paidBy?.txid === txid
      if (!isPaidBy && paymentOf(current).txid !== txid) return undefined
      // Found pending, what the plan names already stays as it is.
      if (state === 'pending' && this.completedNameOf(current) === txid) return undefined
      const next = withStep(current, paymentOf(current).txid, item => ({
        ...item,
        status: state === 'confirmed' ? 'confirmed' : 'broadcast',
      }))
      // Confirmed, it is the payment for good: no other version can be.
      if (state === 'confirmed') delete next.earlierPayments
      if (!isPaidBy) delete next.paidBy
      // Confirmed, nothing is watched any more, and what paid in its place
      // elsewhere is let go of. Its own payment found only pending can be
      // evicted: what paid in its place elsewhere, the plan names no longer
      // but remembers (see `paidElsewhereSeen`).
      if (state === 'confirmed') return withLastPaidBy(next, undefined)
      return !isPaidBy && current.paidBy !== undefined ? withLastPaidBy(next, current.paidBy) : next
    })
    return outcome.record !== undefined
  }

  /**
   * Completed plan `record` names `named`, which is proven absent, and no
   * version of its payment was found pending: what spends the payment's
   * inputs decides, as read in the current run of misses of `named`
   * (`readPaymentInputs`): a read from before it may predate what replaced
   * `named`.
   *
   * - A spender found pending or confirmed that is a version of the payment,
   *   or that pays the recipient the amount, is named, with its fee.
   * - A plan that no transaction made elsewhere ever completed
   *   (`paidElsewhereSeen`) reopens paused: `outputs_spent` once an input is
   *   spent by a transaction paying someone else, found pending or confirmed
   *   (the engine's standard for the versions it sent), and with its inputs
   *   unspent otherwise (see `reopenCompleted`).
   * - One that such a transaction ever completed reopens with its inputs
   *   unspent when nothing spends any, keeping that; reopens `outputs_spent`
   *   and lets it go only once every input is spent by a transaction found
   *   confirmed (the rule, see `reopenCompleted`); and otherwise stays
   *   completed, named by
   *   the last such transaction (renamed to it from its own payment or a
   *   version, `completeWithLastPaidBy`), which offers no second payment and
   *   can be dismissed.
   * - Anything the explorer cannot tell (a read without an answer, a parent
   *   not read yet in this run, a spender not identified or not found pending
   *   or confirmed) changes nothing yet; the next advance goes on. So does
   *   the output of one of its merges the explorer no longer holds, until
   *   the explorer answers for it again: the known limit stated at
   *   `readPaymentInputs`.
   */
  private async settleCompleted(
    record: QbitSendPlanRecord,
    session: PlanSession,
    named: string
  ): Promise<StepOutcome> {
    const run = session.missed.get(named)
    if (run === undefined) return 'idle'
    const read = await this.readPaymentInputs(record, session, run.since)
    if (read === undefined) return 'idle'
    if ('found' in read) {
      const { spender, identity, state } = read.found
      const written = await this.completeWithSpender(record.id, spender, identity, state, named)
      return written ? 'again' : 'idle'
    }
    const reason = read.elsewhere.size > 0 ? 'outputs_spent' : 'interrupted'
    if (
      reason === 'outputs_spent' &&
      paidElsewhereSeen(record) &&
      read.confirmed.size < paymentOf(record).inputs.length
    ) {
      if (record.paidBy !== undefined) return 'idle'
      return (await this.completeWithLastPaidBy(record.id, named)) ? 'again' : 'idle'
    }
    return (await this.reopenCompleted(record, named, reason)) ? 'again' : 'idle'
  }

  /**
   * What spends `record`'s payment's inputs, read as a completed plan whose
   * named transaction is gone reads it: per advance, the outspends of at
   * most `QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE` of the transactions whose
   * outputs the payment spends, in turn, each at most once a tick
   * (`spendersOf`), and each spender found identified (`identifySpender`)
   * and looked up (`lookup`) at most once a tick. Only a read with an answer
   * made from `since` counts, and only for an input whose output it has an
   * entry for: a shorter answer leaves that input undecided.
   *
   * Known limit: an input that is the output of one of the plan's own
   * merges the record does not show confirmed, which the explorer no longer
   * holds, goes without an answer until the explorer answers for it again
   * (the merge relayed again), and stays undecided meanwhile, as any input
   * the explorer cannot read: the plan changes nothing. A plan completed
   * while a merge it spends from was unconfirmed therefore stays completed,
   * naming what it names, with dismiss, while that merge is dropped, even
   * once it can never confirm; and a paused plan whose entry of what paid
   * in the payment's place cannot be read stays paused meanwhile
   * (`letGoOnceEveryInputIsSpent`). Once the explorer answers, the plan
   * settles as for any input. Deciding that a dropped merge can never
   * confirm needs every transaction spending its inputs identified, pending
   * ones too, and a rule for this wallet's own later sends, which may spend
   * those inputs: not judged here.
   *
   * Resolves to the first spender found pending or confirmed that is a
   * version of the payment or pays the recipient the amount (`found`); or,
   * once every input is read so and every spender identified and found
   * pending or confirmed, the inputs spent by transactions paying someone
   * else (`elsewhere`) and those of them spent by ones found confirmed
   * (`confirmed`); or nothing while the explorer cannot tell.
   */
  private async readPaymentInputs(
    record: QbitSendPlanRecord,
    session: PlanSession,
    since: number
  ): Promise<
    | {
        found: {
          spender: string
          identity: Exclude<SpenderIdentity, { kind: 'elsewhere' }>
          state: 'pending' | 'confirmed'
        }
      }
    | { elsewhere: Set<string>; confirmed: Set<string> }
    | undefined
  > {
    const payment = paymentOf(record)
    const parents = [...new Set(payment.inputs.map(input => input.txid))]
    const count = Math.min(QBIT_SEND_PLAN_OUTSPENDS_PER_ADVANCE, parents.length)
    for (let index = 0; index < count; index++) {
      const parent = at(parents, (session.paymentInputsCursor + index) % parents.length)
      await this.spendersOf(record, session, parent)
    }
    session.paymentInputsCursor += count
    // By spender, the payment's inputs it spends, as the latest read of each
    // shows them.
    let undecided = false
    const spent = new Map<string, Set<string>>()
    const elsewhere = new Set<string>()
    const confirmed = new Set<string>()
    for (const input of payment.inputs) {
      const known = session.outspends.get(input.txid)
      // Not answered since `since`, or answered without an entry for its
      // output: what spends it is not known, whatever the transaction it
      // comes from, one of the plan's own merges the explorer no longer
      // holds included (see above).
      if (
        known?.spenders === undefined ||
        known.at < since ||
        input.vout >= known.spenders.length
      ) {
        undecided = true
        continue
      }
      const spender = known.spenders[input.vout]
      if (spender === undefined) continue
      const inputs = spent.get(spender) ?? new Set<string>()
      inputs.add(outpointKey(input))
      spent.set(spender, inputs)
    }
    for (const [spender, inputs] of spent) {
      const identity = await this.identifySpender(record, session, spender, [...inputs])
      const state = identity ? await this.lookup(record, session, spender) : undefined
      if (!identity || (state !== 'pending' && state !== 'confirmed')) {
        undecided = true
        continue
      }
      if (identity.kind !== 'elsewhere') return { found: { spender, identity, state } }
      for (const key of inputs) {
        elsewhere.add(key)
        if (state === 'confirmed') confirmed.add(key)
      }
    }
    return undecided ? undefined : { elsewhere, confirmed }
  }

  /**
   * Paused plan `record`, its own payment unable to go any more, keeps that
   * a transaction made elsewhere paid in the payment's place, but no entry
   * of it that it can read (`lastPaidByOf`): it names nothing from it, and
   * reads what spends the payment's inputs as a completed plan does
   * (`readPaymentInputs`), every answered read counting. A version or a
   * transaction paying the recipient found there is named; once every input
   * is spent by a transaction found confirmed, the rule lets the state go,
   * and the plan offers a replan and a cancel again (see `reopenCompleted`).
   * An input it cannot read, the output of one of its merges the explorer no
   * longer holds included, keeps it paused until the explorer answers for
   * it again (the known limit stated at `readPaymentInputs`). Resolves to
   * whether the plan was written.
   */
  private async letGoOnceEveryInputIsSpent(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Promise<boolean> {
    const read = await this.readPaymentInputs(record, session, 0)
    if (read === undefined) return false
    if ('found' in read) {
      const { spender, identity, state } = read.found
      return this.completeWithSpender(record.id, spender, identity, state)
    }
    if (read.confirmed.size < paymentOf(record).inputs.length) return false
    const outcome = await this.mutate(record.id, current =>
      current.phase === 'paused' &&
      paymentCannotGo(pauseReasonOf(current)) &&
      current.extra !== undefined &&
      LAST_PAID_BY in current.extra &&
      lastPaidByOf(current) === undefined
        ? withLastPaidBy(current, undefined)
        : undefined
    )
    return outcome.record !== undefined
  }

  /**
   * Name the last transaction made elsewhere that paid the recipient in the
   * payment's place (`lastPaidByOf`) as what paid it: the plan is completed
   * with it (`paidBy`), its payment's bytes going, and holds what a
   * completed plan holds (`desiredHolds`). Made when the plan's own payment
   * can no longer confirm, so that the plan offers no second payment and can
   * be dismissed:
   * - with `from`, from a completed plan naming `from`, its own payment or a
   *   version, proven absent, the same reads having found an input spent
   *   elsewhere (see `settleCompleted`);
   * - without, from a plan paused because its own payment cannot go any more
   *   (`paymentCannotGo`), that payment forgotten or void, so that it cannot
   *   be sent again (see `stepPaused`).
   * The name starts a new grace (`renamed`): leaving the state again needs
   * that transaction missed for the whole grace and every input read anew.
   * Resolves to whether the plan was written.
   */
  private async completeWithLastPaidBy(planId: string, from?: string): Promise<boolean> {
    const outcome = await this.mutate(planId, current => {
      if (from !== undefined) {
        if (current.phase !== 'completed' || paymentOf(current).status !== 'broadcast') {
          return undefined
        }
        if (current.paidBy !== undefined || this.completedNameOf(current) !== from) return undefined
      } else if (
        current.phase !== 'paused' ||
        !paymentCannotGo(pauseReasonOf(current)) ||
        failedItsChecks(current) ||
        paymentMayBeSent(current) ||
        dispatchedVersionMayConfirm(current)
      ) {
        return undefined
      }
      const last = lastPaidByOf(current)
      if (last === undefined) return undefined
      const next = withStep(current, paymentOf(current).txid, item => {
        const named: QbitSendPlanStepRecord = { ...item, status: 'broadcast' }
        delete named.signedPsbtHex
        return named
      })
      next.phase = 'completed'
      next.paidBy = last
      delete next.pause
      return next
    })
    const named = outcome.record?.paidBy?.txid
    if (named === undefined) return false
    this.renamed(this.session(planId), named)
    return true
  }

  /**
   * `txid` is named anew by a plan that did not find it: misses read before
   * now prove nothing of it, and its grace starts again (see `provenAbsent`).
   */
  private renamed(session: PlanSession, txid: string): void {
    session.missed.delete(txid)
    session.seen.set(txid, this.now())
  }

  /**
   * Reopen completed plan `record` as paused: the transaction it names,
   * `named`, is proven absent, and nothing that spends the payment's inputs
   * pays the recipient (see `settleCompleted`). It reopens in a paused
   * state the plan screen already shows, its payment `planned` again (its
   * signed bytes went at completion) and no `paidBy`:
   * - `outputs_spent`, when a transaction paying someone else spends an
   *   input: every version of the payment spends that input too, so none
   *   can confirm, and they are forgotten (no `dispatch`, no
   *   `earlierPayments`), as `forgetPaymentVersions` forgets them; a replan
   *   and a cancel are offered (`actionsOf`).
   * - `interrupted`, when nothing spends any input: the transaction it named
   *   was accepted by the network once, so a node may still hold it and it
   *   may still confirm (guarantee 7: proven absent from the explorer is not
   *   proven never to confirm). The plan's own payment it named is recorded
   *   so, its `dispatch` `unknown`; a transaction made elsewhere that it
   *   named is remembered (`paidElsewhereSeen`); the earlier versions stay.
   *   Either way the plan counts it as one that may still confirm
   *   (`paymentVersionMayConfirm`): it says that the payment may still go
   *   through, and offers only Continue, which signs and sends its own
   *   payment again (`actionsOf`).
   * Nothing is signed or sent by the reopening: the session is not
   * authorised (`stepCompleted`), a paused plan sends nothing by itself
   * (`stepPaused`), and the next signature or broadcast waits for the user's
   * Continue, or a replan they review.
   *
   * The recipient is paid by exactly one transaction across it (guarantee
   * 1). Reopened with its inputs unspent, the plan sends only its own
   * payment again, whose inputs every version spends; every transaction
   * that paid in the payment's place spends one of them too; so at most one
   * of all of them confirms, and while one may, neither a replan nor a
   * cancel is offered, and the inputs stay held.
   *
   * A plan that a transaction made elsewhere ever completed
   * (`paidElsewhereSeen`) offers a replan or a cancel again only once every
   * input of its payment is spent by a transaction found confirmed: every
   * transaction that paid in the payment's place spends at least one input
   * of the payment, so once each input is spent by a confirmed transaction
   * none of them can confirm, and a confirmed one among those spenders that
   * pays the recipient is named before anything is judged. Until then such
   * a plan is completed, naming the last transaction made elsewhere, with
   * dismiss, or paused with Continue only, or naming its own payment or a
   * version found pending; it remembers that across a restart, a raise of
   * the payment's fee, every reopening with the inputs unspent and every
   * naming. A spender found only pending can be evicted, and whoever signed
   * a transaction made elsewhere can send it again: so only a confirmed one
   * counts here. An input that is the output of one of its merges the
   * explorer no longer holds is not read so until the explorer answers for
   * it again, and keeps the plan as it is meanwhile (the known limit stated
   * at `readPaymentInputs`).
   *
   * What that costs the user: a plan completed naming a transaction made
   * elsewhere that can no longer confirm (undone by a confirmed spend of
   * some, not all, of the payment's inputs) says the payment is made, and
   * holds the payment's inputs, so the rule can then be met only by spends
   * made elsewhere: it stays so until the user dismisses it. Meanwhile the
   * timer keeps reading for it, about ten requests a tick (see `lookup`).
   *
   * A plan that none ever completed judges its own payment and versions by
   * the engine's standard for what it sent (`inputsSpentElsewhere`,
   * `forgetPaymentVersions`): one of their inputs spent by another
   * transaction, found pending or confirmed. Its residual, the engine's for
   * everything it sends: a version forgotten on a spender only pending comes
   * back if that spender is evicted and a node that still holds its bytes
   * relays it again; the wallet never sends a forgotten version again, but a
   * replan the user made meanwhile, from other outputs, would pay as well.
   *
   * The write is made only while the plan is completed, names `named`, and
   * the transaction it names has not confirmed: a dismiss, a removal's
   * ending, or a switch made since wins, and the plan stays as that left
   * it. What the paused plan holds that the completed one let go of (the
   * inputs of a merge or of a carried merge that has not confirmed) is held
   * again before the write, as a restart holds a stored plan
   * (`restorePlanHolds`, whose conflicts pause the plan `outputs_spent` at
   * its next advance); a write that is not made takes the holds back to what
   * is stored (`holdOnlyWhatIsStored`). Resolves to whether it reopened.
   */
  private async reopenCompleted(
    record: QbitSendPlanRecord,
    named: string,
    reason: 'outputs_spent' | 'interrupted'
  ): Promise<boolean> {
    const reopened = (current: QbitSendPlanRecord): QbitSendPlanRecordInput | undefined => {
      if (current.phase !== 'completed' || paymentOf(current).status !== 'broadcast') {
        return undefined
      }
      if (this.completedNameOf(current) !== named) return undefined
      const next = withStep(current, paymentOf(current).txid, item => {
        const step = stepWithStatus(item, 'planned')
        if (reason === 'outputs_spent') delete step.dispatch
        else if (current.paidBy === undefined) step.dispatch = 'unknown'
        return step
      })
      next.phase = 'paused'
      next.pause = { reason, at: this.now() }
      delete next.paidBy
      // Forgotten in the very write, so that no view of the reopened plan
      // offers to send a version again that cannot confirm.
      if (reason === 'outputs_spent') delete next.earlierPayments
      // Reopened with its inputs unspent, a plan that a transaction made
      // elsewhere completed remembers it (written from what it named, as for
      // a plan completed before that was kept); reopened `outputs_spent`, the
      // rule has let it go (see `settleCompleted`).
      if (reason === 'outputs_spent') return withLastPaidBy(next, undefined)
      return current.paidBy !== undefined ? withLastPaidBy(next, current.paidBy) : next
    }
    const candidate = reopened(record)
    if (!candidate) return false
    const regained = await this.holdForReopening(record, candidate)
    let written = false
    try {
      written = (await this.mutate(record.id, reopened)).record !== undefined
    } finally {
      // Whatever became of the write, a refused one included, the holds go
      // back to what is stored.
      if (!written && regained) await this.holdOnlyWhatIsStored(record.id)
    }
    return written
  }

  /**
   * Hold what completed plan `record`, about to reopen as `reopened`, needs
   * held then and holds no longer (see `reopenCompleted`), through the
   * guard's restore of a plan's hold, which adds to the hold the plan has.
   * A plan holding nothing takes its hold at its first advance once paused
   * (`ensureHold`). Resolves to whether anything was asked for.
   */
  private async holdForReopening(
    record: QbitSendPlanRecord,
    reopened: QbitSendPlanRecordInput
  ): Promise<boolean> {
    const session = this.session(record.id)
    const desired = desiredHolds(reopened as QbitSendPlanRecord)
    const held = desiredHolds(record)
    if (session.hold === undefined || [...desired].every(key => held.has(key))) return false
    try {
      const restoration = await this.guard.restorePlanHolds([
        {
          planId: record.id,
          chain: record.chain,
          address: record.account.address,
          outpoints: qbitSendPlanOutpoints(reopened).filter(outpoint =>
            desired.has(outpointKey(outpoint))
          ),
        },
      ])
      this.keepRestoration(restoration)
    } catch (error) {
      this.log('Qbit send plan could not hold again what it reopens with', error)
    }
    return true
  }

  // -- state ----------------------------------------------------------------

  private detailOf(detail: string | undefined): { detail?: string } {
    return detail ? { detail: detail.slice(0, 1000) } : {}
  }

  /** Pause plan `planId` for `reason`, unless it is past pausing; signing stops. */
  private async pause(
    planId: string,
    reason: QbitSendPlanPauseReason,
    detail?: string,
    { unexplained = false }: { unexplained?: boolean } = {}
  ): Promise<void> {
    const session = this.session(planId)
    await this.mutate(planId, record => {
      if (record.phase === 'completed' || record.phase === 'cancelling') return undefined
      if (record.phase === 'paused' && record.pause?.reason === reason) return undefined
      return {
        ...record,
        phase: 'paused',
        pause: {
          reason,
          at: this.now(),
          ...this.detailOf(detail),
          ...(unexplained ? { unexplained: true as const } : {}),
        },
      }
    })
    // A lock closes every signature batch too; the approval the next batch
    // must continue stays.
    this.endSigningSegment(session)
  }

  /**
   * Read plan `planId`, decide its next state with `change`, and write it
   * under the revision read: a write that finds a newer revision reads
   * again and decides again, so what `change` decided is never applied over
   * a state it did not see. `change` returns the next record, 'delete', or
   * nothing to leave the plan as it is. The holds follow every write.
   *
   * A plan that failed the checks of what its transactions are stays so
   * until its deletion (see `failedItsChecks`): a write that would take it
   * out of that state is not made, and the plan is left as it is, whatever
   * asked for it (a pause for another reason, a replaced merge found
   * confirmed, its payment found, a resume). Every write of a started plan
   * passes here but a revision's swap and its undoing, which need a
   * revision the plan offers, and such a plan offers none (`actionsOf`); so
   * no path shows it with its figures or moves it to a phase that signs or
   * sends, and its cancel keeps the pause while it cancels.
   */
  private async mutate(
    planId: string,
    change: (record: QbitSendPlanRecord) => QbitSendPlanRecordInput | 'delete' | undefined
  ): Promise<{ record?: QbitSendPlanRecord; deleted?: boolean; unchanged?: QbitSendPlanRecord }> {
    for (let attempt = 0; attempt < QBIT_SEND_PLAN_MUTATE_ATTEMPTS; attempt++) {
      const record = this.store.get(planId)
      if (!record) return {}
      const next = change(record)
      if (next === undefined) return { unchanged: record }
      if (next !== 'delete' && failedItsChecks(record) && !failedItsChecks(next)) {
        return { unchanged: record }
      }
      try {
        if (next === 'delete') {
          await this.store.delete(planId, record.revision)
          await this.guard.releasePlanOutpoints(planId)
          this.forget(planId, record.revision)
          return { deleted: true }
        }
        const written = await this.store.put(next, record.revision)
        const completedNow = written.phase === 'completed' && record.phase !== 'completed'
        try {
          await this.syncHolds(written, record)
          this.changed(written)
        } finally {
          // The plan is completed once stored: the wallet hears of it after
          // the holds followed the write and the pages heard of it, whether
          // or not those failed, so neither keeps the notice back and
          // nothing the wallet does on it (a lock) comes between them.
          if (completedNow) this.host.completed(written.id)
        }
        return { record: written }
      } catch (error) {
        if (error instanceof QbitSendPlanStoreError && error.code === 'stale_revision') continue
        if (error instanceof QbitSendPlanStoreError && error.code === 'not_found') return {}
        throw error
      }
    }
    throw new QbitSendPlanStoreError('stale_revision')
  }

  /**
   * Let go of whatever `record` held, or `previous` (the record it was
   * written over) did, that `record` no longer needs. Releasing is all the
   * holds ever do after a start: nothing is added to them but by a start or
   * a replan, under their own conflict checks.
   */
  private async syncHolds(
    record: QbitSendPlanRecord,
    previous?: QbitSendPlanRecord
  ): Promise<void> {
    const desired = desiredHolds(record)
    const candidates = [
      ...qbitSendPlanOutpoints(record),
      ...(previous ? qbitSendPlanOutpoints(previous) : []),
    ]
    const release = [
      ...new Map(
        candidates
          .filter(outpoint => !desired.has(outpointKey(outpoint)))
          .map(outpoint => [outpointKey(outpoint), outpoint])
      ).values(),
    ]
    if (release.length > 0) await this.guard.releasePlanOutpoints(record.id, release)
    if (desired.size === 0) this.session(record.id).hold = undefined
  }

  /** A plan deleted at `revision`: its session goes, and every page hears of it. */
  private forget(planId: string, revision: number): void {
    const session = this.sessions.get(planId)
    if (session) this.firstSigningFailed(session, undefined)
    this.dropSession(planId)
    this.host.announce(planId, (revision + 1) * QBIT_SEND_PLAN_VIEW_REVISION_STRIDE)
  }

  /** After a write: the view changed, so every page hears of it. */
  private changed(record: QbitSendPlanRecord): void {
    const view = this.viewOf(record)
    this.host.announce(record.id, view.revision)
  }

  /** Recompute plan `planId`'s view, and tell the pages when it changed without a write. */
  private refreshView(planId: string): void {
    let record: QbitSendPlanRecord | undefined
    try {
      record = this.store.get(planId)
    } catch {
      return
    }
    if (!record) return
    const session = this.session(planId)
    const before = session.ticks
    const beforeRevision = session.tickRevision
    const view = this.viewOf(record)
    if (session.ticks !== before || session.tickRevision !== beforeRevision) {
      this.host.announce(planId, view.revision)
    }
  }

  /**
   * An advance ended: a plan that is not signing holds the auto-lock no
   * longer, and neither does one on a network the wallet has left, whose
   * signing stopped before its next signature. That one's batch closes as
   * well, so when the wallet is back on its network (the timer advances it
   * within a tick, a page's read at once) it opens one for what is left,
   * under its approval (see `assertContinues`), and signs on.
   */
  private settleSession(planId: string): void {
    const session = this.sessions.get(planId)
    if (!session) return
    let record: QbitSendPlanRecord | undefined
    try {
      record = this.store.get(planId)
    } catch {
      return
    }
    if (!record) {
      this.dropSession(planId)
      return
    }
    if (record.chain !== this.host.activeChain()) this.endSigningSegment(session)
    else if (record.phase !== 'signing') this.endAutoLockHold(session)
    this.refreshView(planId)
  }

  private session(planId: string): PlanSession {
    let session = this.sessions.get(planId)
    if (!session) {
      session = newSession()
      this.sessions.set(planId, session)
    }
    return session
  }

  /**
   * What a plan that failed the checks of what its transactions are shows
   * (see `failedItsChecks`): the stand-in of a plan the store cannot read
   * (`unreadableView`), under the plan's own id, with cancel, when `actions`
   * offers it, while it is paused, and nothing while it cancels.
   */
  private standInOf(
    record: QbitSendPlanRecord,
    actions: readonly QbitSendPlanAction[]
  ): Omit<QbitSendPlanView, 'revision'> {
    const { revision: _revision, ...standIn } = this.unreadableView(
      { id: record.id } as QbitSendPlanUnreadable,
      record.chain,
      record.account.address
    )
    return {
      ...standIn,
      actions: record.phase === 'paused' ? actions.filter(item => item === 'cancel') : [],
    }
  }

  /**
   * The plan as the UI shows it. Its `revision` is the record's revision
   * times `QBIT_SEND_PLAN_VIEW_REVISION_STRIDE` plus the changes shown
   * since that revision was written, so it grows with every visible change,
   * signing progress included, and never goes down: each write passes every
   * view shown before it, and a restart, which forgets the changes shown,
   * writes every plan once before showing it (see `adopt`). That holds
   * within one run of the background, which every view names
   * (`backgroundId`): a record replaced on disk is read by the next run at
   * whatever revision it was stored. The view of a plan whose terms it
   * shows carries their digest (`termsDigestOf`), which a continue names.
   */
  viewOf(record: QbitSendPlanRecord): QbitSendPlanView {
    const session = this.session(record.id)
    if (session.tickRevision !== record.revision) {
      session.tickRevision = record.revision
      session.ticks = 0
      session.lastViewKey = undefined
    }
    const shown = this.shownOf(record, session)
    const key = JSON.stringify(shown)
    if (session.lastViewKey !== undefined && session.lastViewKey !== key) session.ticks += 1
    session.lastViewKey = key
    return {
      ...shown,
      backgroundId: this.backgroundId,
      ...(failedItsChecks(record) ? {} : { termsDigest: qbitSendPlanTermsDigest(shown) }),
      revision: record.revision * QBIT_SEND_PLAN_VIEW_REVISION_STRIDE + session.ticks,
    }
  }

  /**
   * The digest of the terms `record`'s view states (`QbitSendPlanView.termsDigest`),
   * computed as `viewOf` computes it, keeping nothing; none for a plan
   * whose view states none (`failedItsChecks`). The terms never depend on
   * the session.
   */
  private termsDigestOf(record: QbitSendPlanRecord): string | undefined {
    if (failedItsChecks(record)) return undefined
    const session = this.sessions.get(record.id) ?? newSession()
    return qbitSendPlanTermsDigest(this.shownOf(record, session))
  }

  /**
   * What `viewOf` shows of `record`, but for its revision and the marks it
   * adds: computed from the record and `session`, keeping nothing.
   */
  private shownOf(
    record: QbitSendPlanRecord,
    session: PlanSession
  ): Omit<QbitSendPlanView, 'revision'> {
    const now = this.now()
    // A void replacement is shown as the earlier version that confirmed
    // instead: that is the transaction in the chain.
    // A plan completed by a transaction that is no version of its payment
    // shows that transaction as its payment, and what it paid.
    const paidBy = record.phase === 'completed' ? record.paidBy : undefined
    const payment = paymentOf(record)
    const steps: QbitSendPlanStepView[] = record.steps.map(step =>
      isVoid(step) && step.replaces
        ? {
            kind: step.kind,
            txid: step.replaces.txid,
            inputCount: step.inputs.length,
            fee: step.replaces.fee,
            status: 'confirmed',
          }
        : {
            kind: step.kind,
            txid: step === payment && paidBy ? paidBy.txid : step.txid,
            inputCount: step.inputs.length,
            fee: step === payment && paidBy ? paidBy.fee : step.fee,
            status: step.status,
          }
    )
    const signaturesTotal = record.steps.reduce((total, step) => total + step.inputs.length, 0)
    const signing =
      session.signing && record.phase === 'signing' ? { ...session.signing } : undefined
    // Each input once: every input of a transaction signed, sent, or shown
    // as the version that confirmed instead, and of one not signed yet, the
    // furthest a signing of it reached in this session. A transaction signed
    // again after a lock cut its signing short adds nothing until the new
    // signing passes where the last one stopped, so the count never goes
    // back while the session lasts.
    const signaturesDone = record.steps.reduce(
      (total, step) =>
        step.status !== 'planned' || session.signedMerges.has(step.txid) || isVoid(step)
          ? total + step.inputs.length
          : total + Math.min(step.inputs.length, session.reached.get(step.txid) ?? 0),
      0
    )
    const actions = actionsOf(record, this.host.isUnlocked(), slowMergeOf(record, now))
    // Said only with the raise it invites (`QbitSendPlanView.slowMerge`).
    const slowMerge = actions.includes('raise_merge_fee')
    // Said only while the payment paused on its fee, of the raise that is not
    // offered for it then (`QbitSendPlanView.paymentFeeRaiseLimitReached`).
    const raiseLimitReached = paymentFeeRaiseAsked(record) && paymentRaiseLimitReached(record)
    const reason = pauseReasonOf(record)
    const detail = record.pause?.detail
    // Said while a version of the payment may still confirm, which is why
    // neither a cancel nor a replan is offered (`actionsOf`); a completed
    // plan has been paid, whatever version that was.
    const paymentMayConfirm = record.phase !== 'completed' && paymentVersionMayConfirm(record)
    const body: Omit<QbitSendPlanView, 'revision'> = {
      id: record.id,
      chain: record.chain,
      address: record.account.address,
      recipient: record.recipient,
      target: record.target,
      amount: paidBy ? paidBy.amount : record.amount,
      change: record.change,
      feeRate: record.feeRate,
      totalFee: record.totalFee + (record.paidFee ?? 0) + (paidBy ? paidBy.fee - payment.fee : 0),
      steps,
      sent: sentAnything(record),
      ...(paymentMayConfirm ? { paymentMayConfirm: true } : {}),
      phase: record.phase,
      ...(reason ? { pause: { reason, ...(detail ? { detail } : {}) } } : {}),
      actions,
      ...(signing ? { signing } : {}),
      signaturesDone,
      signaturesTotal,
      ...(slowMerge ? { slowMerge: true } : {}),
      ...(raiseLimitReached ? { paymentFeeRaiseLimitReached: true } : {}),
      paymentTxid: paidBy ? paidBy.txid : payment.txid,
      // The listed payment is not the plan's own signed payment exactly when
      // another transaction paid in its place (`paidBy`, set by
      // `completeWithPaidBy` and `completeWithLastPaidBy`); a payment found
      // or confirmed as one of the plan's own versions (`recordFound`,
      // `completeWithVersion`) leaves it unset.
      ...(paidBy ? { paidElsewhere: true } : {}),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
    // A plan that failed the checks of what its transactions are shows none
    // of what it states, while it is paused and while it cancels: it is shown
    // as a plan the store cannot read is (`unreadableView`), cancel the only
    // thing offered before it cancels, and nothing while it does.
    return failedItsChecks(record) ? this.standInOf(record, actions) : body
  }
}
