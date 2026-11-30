import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChainType } from '@qbit/wallet-types'

import { preferenceService } from '../src/services'
import {
  QBIT_SEND_PLAN_TICK_MS,
  type QbitSendPlanEngineHost,
} from '../src/services/qbitSendPlanEngine'
import qbitSendPlanStore from '../src/services/qbitSendPlanStore'
import {
  CHAIN,
  T0,
  World,
  account,
  newPlanGuard,
  nodeRejection,
  watchPlanAnnouncements,
  wirePlanKeyring,
} from './qbit-send-plan-engine-harness'

// A plan signs and sends its merges one after another, and a merge of 106
// inputs takes about as many seconds to sign. A merge sent earlier can
// confirm meanwhile: the plan's screen counts the merges that have
// confirmed ("Combining your funds", N of M confirmed), so the plan looks
// up the merges it has sent while it is still signing, and shows one that
// confirmed without waiting for its signing to end.

const lockState = vi.hoisted(() => ({ isUnlocked: true }))
const guardHolder = vi.hoisted(() => ({ guard: undefined as unknown as object }))
vi.mock('../src/services', async () => {
  const { QbitSendGuardService } = await import('../src/services/qbitSendGuards')
  guardHolder.guard = new QbitSendGuardService()
  const guard = new Proxy(
    {},
    {
      get: (_target, property) => {
        const value = (guardHolder.guard as Record<PropertyKey, unknown>)[property]
        return typeof value === 'function' ? value.bind(guardHolder.guard) : value
      },
    }
  )
  return {
    keyringService: {
      keyrings: [],
      memStore: { getState: () => lockState },
      hasVault: vi.fn(() => true),
      setLocked: vi.fn(),
      preflightP2mrPsbtSigning: vi.fn(),
      openP2mrPsbtSigningBatch: vi.fn(),
      releaseP2mrPsbtSigningBatches: vi.fn(),
      signP2mrPsbtWithCounter: vi.fn(),
      confirmQbitRestoredFloorSigning: vi.fn(),
      releaseQbitRestoredFloorSigningChallenges: vi.fn(),
      getQbitRecoveryState: vi.fn(async () => undefined),
      submitPassword: vi.fn(),
      syncQbitHdPath: vi.fn(async () => false),
    },
    preferenceService: {
      getCurrentAccount: vi.fn(),
      getAddressFlag: vi.fn(() => 0),
      getChainType: vi.fn(() => ChainType.QBIT_REGTEST),
      getAutoLockTimeId: vi.fn(() => 3),
      getInitAlianNameStatus: vi.fn(() => true),
      getLockOnComputerLock: vi.fn(() => true),
      getLockOnWindowsClosed: vi.fn(() => true),
    },
    qbitSendGuardService: guard,
    sessionService: { broadcastEvent: vi.fn() },
    contactBookService: { listAlias: vi.fn(() => []) },
    permissionService: {},
  }
})
vi.mock('../src/services/approval', () => ({ default: {} }))

let world: World

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  vi.clearAllMocks()
  lockState.isUnlocked = true
  vi.mocked(preferenceService.getCurrentAccount).mockReturnValue(account as never)
  vi.mocked(preferenceService.getChainType).mockReturnValue(CHAIN)
  newPlanGuard(guardHolder)
  world = new World(lockState, () => newPlanGuard(guardHolder))
  wirePlanKeyring(world)
  watchPlanAnnouncements(() => world)
})

afterEach(() => {
  world.keyring.beforeInput = undefined
  world.assertGuarantees()
  if (world.wallet) world.engine.reset()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const VALUE = 1_000_000
/** 221 of 300 outputs of a million: two merges of 106, then a payment of 11 inputs. */
const TWO_MERGES_AMOUNT = 219_400_000
/** Of 400 outputs of a million: three merges of 106, then the payment. */
const THREE_MERGES_AMOUNT = 327_000_000

/** The keyring's `signing`-th signing waits before input `input` until `release` is called. */
function gateSigning(
  signing: number,
  input: number
): { reached: Promise<void>; release: () => void } {
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => (release = resolve))
  let arrived: () => void = () => undefined
  const reached = new Promise<void>(resolve => (arrived = resolve))
  let signings = 0
  world.keyring.beforeInput = async (_txid, index) => {
    if (index === 0) signings += 1
    if (signings === signing && index === input) {
      arrived()
      await gate
    }
  }
  return { reached, release }
}

/** The stored plan, as the store keeps it. */
function stored() {
  const plan = world.storedPlans()[0]
  if (!plan) throw new Error('no stored plan')
  return plan as unknown as {
    id: string
    phase: string
    steps: { txid: string; kind: string; status: string }[]
  }
}

/** The stored plan's revision. */
function storedRevision(): number {
  return qbitSendPlanStore.get(stored().id)!.revision
}

/** What the plans read through, the wallet's own. */
const plansHost = () => (world.engine as unknown as { host: QbitSendPlanEngineHost }).host

/** Counts the plans' lookups of each transaction from now on. */
function lookupsOf(host: QbitSendPlanEngineHost): (txid: string) => number {
  const lifecycle = vi.isMockFunction(host.lifecycle)
    ? vi.mocked(host.lifecycle)
    : vi.spyOn(host, 'lifecycle')
  return txid => lifecycle.mock.calls.filter(([, read]) => read === txid).length
}

/** Whether the stored plan's signing in this session was stopped. */
function signingStopped(): boolean {
  const sessions = (
    world.engine as unknown as { sessions: Map<string, { stop?: AbortController }> }
  ).sessions
  return sessions.get(stored().id)?.stop?.signal.aborted !== false
}

/** Lets whatever the explorer answered run to its end. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await new Promise(resolve => setTimeout(resolve, 0))
}

/** The plan as a page reads it, without waiting for the engine to settle. */
async function shown() {
  const view = await world.wallet.getQbitSendPlan()
  if (!view) throw new Error('no plan shown')
  return view
}

/**
 * A plan of two merges, its first signed and sent, and the signing of its
 * second held at input 30 (`release` lets it go on).
 */
async function secondMergeSigning() {
  world.fund(300, VALUE)
  await world.open()
  const gate = gateSigning(2, 30)
  const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
  const started = await world.wallet.startQbitSendPlan(review.draftId)
  if (!started.ok) throw new Error(`start refused: ${started.reason}`)
  await gate.reached
  const [first, second, payment] = stored().steps
  expect(stored().phase).toBe('signing')
  expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])
  return { review, gate, first: first!, second: second!, payment: payment! }
}

/** A gate: `wait` resolves once `open` is called. */
function opening(): { wait: Promise<void>; open: () => void } {
  let open: () => void = () => undefined
  const wait = new Promise<void>(resolve => (open = resolve))
  return { wait, open }
}

/**
 * The keyring's signings wait at each point, `[signing, input]` as for
 * `gateSigning`, until that point's `release` is called.
 */
function gateSignings(
  points: readonly (readonly [number, number])[]
): { reached: Promise<void>; release: () => void }[] {
  const gates = points.map(() => ({ arrived: opening(), gate: opening() }))
  let signings = 0
  world.keyring.beforeInput = async (_txid, index) => {
    if (index === 0) signings += 1
    const point = points.findIndex(([signing, input]) => signing === signings && input === index)
    if (point < 0) return
    gates[point]!.arrived.open()
    await gates[point]!.gate.wait
  }
  return gates.map(({ arrived, gate }) => ({ reached: arrived.wait, release: gate.open }))
}

/**
 * From now on the plans' first lookup waits, and answers `state` once
 * `answer` is called; every other lookup reads the explorer. `read` lists
 * every transaction looked up, in order.
 */
function holdFirstLookup(state: 'confirmed' | 'pending' = 'pending') {
  const host = plansHost()
  const lookUp = host.lifecycle.bind(host)
  const answered = opening()
  const read: string[] = []
  vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) => {
    read.push(txid)
    if (read.length > 1) return lookUp(chain, txid)
    await answered.wait
    return state
  })
  return { read, answer: answered.open }
}

/** The stored plan's session in the engine, as a start or an undo leaves it. */
function sessionOf(planId: string) {
  const sessions = (
    world.engine as unknown as {
      sessions: Map<
        string,
        {
          firstSigning: { resolve: () => void; reject: () => void } | undefined
          undoing: boolean
          lookups: Map<string, { at: number; state: string | undefined }>
        }
      >
    }
  ).sessions
  const session = sessions.get(planId)
  if (!session) throw new Error('no session')
  return session
}

/**
 * A lookup of `txid` for the stored plan made from outside its advance, as
 * a revision's prepare makes them: afresh, whenever it was last read.
 */
function lookUpOutside(txid: string): Promise<string | undefined> {
  const engine = world.engine as unknown as {
    lookup(
      record: unknown,
      session: unknown,
      txid: string,
      options: { fresh: boolean }
    ): Promise<string | undefined>
  }
  const planId = stored().id
  return engine.lookup(qbitSendPlanStore.get(planId), sessionOf(planId), txid, { fresh: true })
}

/**
 * What a revision's prepare does first (`settleBeforeRevision`), from the
 * stored plan as it is now: each merge sent, or that may have been, looked
 * up afresh, and what is found stored.
 */
function settleOutside(): Promise<unknown> {
  const engine = world.engine as unknown as {
    settleBeforeRevision(record: unknown): Promise<unknown>
  }
  return engine.settleBeforeRevision(qbitSendPlanStore.get(stored().id))
}

/** Each status step `txid` is stored with from now on, as the store takes it. */
function statusesStored(txid: string): string[] {
  const put = qbitSendPlanStore.put.bind(qbitSendPlanStore)
  const statuses: string[] = []
  let last = qbitSendPlanStore.get(stored().id)?.steps.find(step => step.txid === txid)?.status
  vi.spyOn(qbitSendPlanStore, 'put').mockImplementation(async (record, readRevision) => {
    const written = await put(record, readRevision)
    const status = written.steps.find(step => step.txid === txid)?.status
    if (status !== undefined && status !== last) statuses.push(status)
    last = status
    return written
  })
  return statuses
}

/**
 * A plan of two merges whose first merge reached the explorer with its
 * broadcast's answer lost (`unknown`), and the signing of its second held
 * at input 30 (`release` lets it go on).
 */
async function unknownFirstMergeSigning() {
  world.fund(300, VALUE)
  await world.open()
  const host = plansHost()
  const send = host.broadcast.bind(host)
  let broadcasts = 0
  vi.spyOn(host, 'broadcast').mockImplementation(async request => {
    const result = await send(request)
    if (broadcasts++ === 0) throw new Error('the answer was lost')
    return result
  })
  const gate = gateSigning(2, 30)
  const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
  const started = await world.wallet.startQbitSendPlan(review.draftId)
  if (!started.ok) throw new Error(`start refused: ${started.reason}`)
  await gate.reached
  await flush()
  expect(stored().phase).toBe('signing')
  expect(world.storedStatuses()).toEqual(['unknown', 'planned', 'planned'])
  return { review, gate, first: stored().steps[0]! }
}

/**
 * From now on, the first write that stores merge `txid` sent over `unknown`
 * meets a newer revision: just before it lands, a block confirms the merge
 * and another writer reads it so, afresh, and stores it confirmed; the
 * write is then decided again on that record. `statuses` lists each status `txid` is stored with from now
 * on; `phase` is the plan’s phase in the write that met it.
 */
function confirmBeforeSentWrite(txid: string): { statuses: string[]; phase?: string } {
  const put = qbitSendPlanStore.put.bind(qbitSendPlanStore)
  const met: { statuses: string[]; phase?: string } = { statuses: [] }
  let last: string | undefined = qbitSendPlanStore
    .get(stored().id)
    ?.steps.find(step => step.txid === txid)?.status
  const note = (written: { steps: { txid: string; status: string }[] }): void => {
    const status = written.steps.find(step => step.txid === txid)?.status
    if (status !== undefined && status !== last) met.statuses.push(status)
    last = status
  }
  vi.spyOn(qbitSendPlanStore, 'put').mockImplementation(async (record, readRevision) => {
    const current = qbitSendPlanStore.get(stored().id)
    const before = current?.steps.find(step => step.txid === txid)?.status
    const after = record.steps.find(step => step.txid === txid)?.status
    if (met.phase === undefined && current && before === 'unknown' && after === 'broadcast') {
      met.phase = record.phase
      world.mine([txid])
      const engine = world.engine as unknown as {
        readLifecycle(
          record: unknown,
          session: unknown,
          txid: string,
          options: unknown
        ): Promise<string | undefined>
      }
      expect(
        await engine.readLifecycle(current, sessionOf(current.id), txid, { fresh: true })
      ).toBe('confirmed')
      note(
        await put(
          {
            ...current,
            steps: current.steps.map(step =>
              step.txid === txid ? { ...step, status: 'confirmed' as const } : step
            ),
          },
          current.revision
        )
      )
    }
    const written = await put(record, readRevision)
    note(written)
    return written
  })
  return met
}

/** Blocks confirm what is in the mempool until the plan completes. */
async function confirmUntilCompleted(): Promise<void> {
  for (let round = 0; round < 12 && stored().phase !== 'completed'; round++) {
    world.mine()
    await world.tick()
    await world.plan()
  }
  expect(stored().phase).toBe('completed')
}

describe('a send plan’s merges looked up while it signs', () => {
  it('shows a merge that confirmed while the next merge is still being signed', async () => {
    const { review, gate, first, second } = await secondMergeSigning()

    world.mine([first.txid])
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })

    // Within a lookup interval, and with the second merge still signing.
    await vi.waitFor(async () => {
      const view = await shown()
      expect(view.phase).toBe('signing')
      expect(view.steps.map(step => step.status)).toEqual(['confirmed', 'planned', 'planned'])
    })
    expect(stored().phase).toBe('signing')
    expect(world.keyring.signed).not.toContain(second.txid)

    gate.release()
    await world.settle()
    expect(world.keyring.signed.filter(txid => txid === second.txid)).toHaveLength(1)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('shows the merges that confirmed while the payment is being signed', async () => {
    world.fund(300, VALUE)
    await world.open()
    const gate = gateSigning(3, 5)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    expect(world.storedStatuses()).toEqual(['broadcast', 'broadcast', 'planned'])

    world.mine()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })

    await vi.waitFor(async () => {
      const view = await shown()
      expect(view.phase).toBe('signing')
      expect(view.steps.map(step => step.status)).toEqual(['confirmed', 'confirmed', 'planned'])
    })
    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('looks the merges up while a refused merge waits to be sent again', async () => {
    const { review, gate, first, second } = await secondMergeSigning()
    // A tick into the second merge's signing the first merge is looked up;
    // five seconds later its signing ends and its broadcast is refused (not
    // sent): it goes again a tick later, from the bytes it has.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await world.tick(5_000, { settle: false })
    world.refuse.set(second.txid, nodeRejection('mempool min fee not met'))
    gate.release()
    await vi.waitFor(() => expect(world.pushed).toContain(second.txid))
    await world.settle()
    expect(stored().phase).toBe('signing')
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    world.mine([first.txid])
    // The first merge's last lookup is a tick old; the resend is not due.
    await world.tick(10_000)
    const view = await world.plan()
    expect(view).toMatchObject({ phase: 'signing' })
    expect(view!.steps.map(step => step.status)).toEqual(['confirmed', 'planned', 'planned'])
    expect(world.pushed.filter(txid => txid === second.txid)).toHaveLength(1)

    world.refuse.delete(second.txid)
    await world.tick()
    expect(world.pushed.filter(txid => txid === second.txid)).toHaveLength(2)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('finds a merge whose broadcast had no verdict while it signs, and never sends it again', async () => {
    world.fund(300, VALUE)
    await world.open()
    const host = plansHost()
    const send = host.broadcast.bind(host)
    let broadcasts = 0
    vi.spyOn(host, 'broadcast').mockImplementation(async request => {
      const result = await send(request)
      // The first merge reaches the explorer, and its answer is lost.
      if (broadcasts++ === 0) throw new Error('the answer was lost')
      return result
    })
    const gate = gateSigning(2, 30)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const first = stored().steps[0]!

    expect(world.storedStatuses()).toEqual(['unknown', 'planned', 'planned'])
    // Seen in the network a tick later: sent, as far as the plan can tell.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(async () => {
      const view = await shown()
      expect(view.phase).toBe('signing')
      expect(view.steps.map(step => step.status)).toEqual(['broadcast', 'planned', 'planned'])
    })
    world.mine([first.txid])
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(async () => {
      const view = await shown()
      expect(view.phase).toBe('signing')
      expect(view.steps.map(step => step.status)).toEqual(['confirmed', 'planned', 'planned'])
    })

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    expect(world.pushed.filter(txid => txid === first.txid)).toHaveLength(1)
    world.assertRecipientGuarantees(review.amount)
  })

  it('keeps a merge whose broadcast had no verdict as it is while the explorer misses it', async () => {
    world.fund(300, VALUE)
    await world.open()
    const host = plansHost()
    const send = host.broadcast.bind(host)
    let broadcasts = 0
    vi.spyOn(host, 'broadcast').mockImplementation(async request => {
      // The first merge's bytes never leave, and nothing says so.
      if (broadcasts++ === 0) throw new Error('no answer')
      return send(request)
    })
    const lookups = lookupsOf(host)
    const gate = gateSigning(2, 30)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const first = stored().steps[0]!

    for (let round = 1; round <= 3; round++) {
      await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
      await vi.waitFor(() => expect(lookups(first.txid)).toBe(round))
      // However often the page reads, one lookup a tick.
      for (let read = 0; read < 5; read++) await shown()
      await flush()
      expect(lookups(first.txid)).toBe(round)
      expect(stored().phase).toBe('signing')
      expect(world.storedStatuses()).toEqual(['unknown', 'planned', 'planned'])
    }
    expect(world.pushed).not.toContain(first.txid)
    expect(signingStopped()).toBe(false)

    gate.release()
    await world.settle()
    // Signed on to the payment; the waiting plan settles the merge, as before.
    expect(stored().phase).toBe('waiting')
    expect(world.storedStatuses()).toEqual(['unknown', 'broadcast', 'signed'])
    expect(world.pushed).not.toContain(first.txid)
  })
})

describe('a waiting send plan’s merges', () => {
  it('shows a merge that confirmed within a lookup interval, the screen open all along', async () => {
    world.fund(300, VALUE)
    await world.open()
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await world.settle()
    const [first] = stored().steps
    expect(stored().phase).toBe('waiting')

    world.mine([first!.txid])
    // A page reads every few seconds; each merge is looked up at most once
    // a tick, so a read within the tick shows what the last lookup found.
    await world.tick(5_000)
    expect((await world.plan())!.steps.map(step => step.status)).toEqual([
      'broadcast',
      'broadcast',
      'signed',
    ])
    await world.tick(10_000)
    expect((await world.plan())!.steps.map(step => step.status)).toEqual([
      'confirmed',
      'broadcast',
      'signed',
    ])
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a lookup made while a send plan signs, and what came after it', () => {
  it('changes nothing on a lookup that fails, and signs on', async () => {
    const { review, gate, first, second } = await secondMergeSigning()
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    const lifecycle = vi.spyOn(host, 'lifecycle').mockRejectedValue(new Error('explorer down'))
    const lookups = lookupsOf(host)
    const revision = storedRevision()

    world.mine([first.txid])
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(lookups(first.txid)).toBe(1))
    await flush()
    expect(storedRevision()).toBe(revision)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])
    expect(signingStopped()).toBe(false)

    // A miss changes nothing either.
    lifecycle.mockResolvedValue('gone')
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(lookups(first.txid)).toBe(2))
    await flush()
    expect(storedRevision()).toBe(revision)
    expect(signingStopped()).toBe(false)

    // Answered again, at the next tick.
    lifecycle.mockImplementation(lookUp)
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(async () => {
      const view = await shown()
      expect(view.phase).toBe('signing')
      expect(view.steps.map(step => step.status)).toEqual(['confirmed', 'planned', 'planned'])
    })
    gate.release()
    await world.settle()
    expect(world.keyring.signed.filter(txid => txid === second.txid)).toHaveLength(1)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('lets no later lookup start before one read earlier has landed, across a lock', async () => {
    const { review, gate, first } = await secondMergeSigning()
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    let answer: () => void = () => undefined
    const held = new Promise<'pending'>(resolve => (answer = () => resolve('pending')))
    const read: string[] = []
    vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) => {
      read.push(txid)
      // Read before the merge confirmed, and answered late.
      if (read.length === 1) return held
      return lookUp(chain, txid)
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(read).toEqual([first.txid]))

    world.mine([first.txid])
    await world.wallet.lockWallet()
    gate.release()
    await vi.waitFor(() => expect(stored().phase).toBe('paused'))
    // The paused plan looks its merges up, but not before that read lands.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await shown()
    await flush()
    expect(read).toEqual([first.txid])
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    answer()
    await world.settle()
    // The late answer wrote nothing; the read after it found the merge confirmed.
    expect(read).toEqual([first.txid, first.txid])
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    await world.tick()
    expect(world.storedStatuses()[0]).toBe('confirmed')

    await world.unlock()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('does not take a merge back with an answer read before the plan found it confirmed', async () => {
    const { review, gate, first } = await secondMergeSigning()
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    let answer: () => void = () => undefined
    const held = new Promise<'pending'>(resolve => (answer = () => resolve('pending')))
    let reads = 0
    vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) =>
      reads++ === 0 ? held : lookUp(chain, txid)
    )
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(reads).toBe(1))

    // The merge confirms, and the plan stores that before the earlier read
    // answers.
    world.mine([first.txid])
    const current = qbitSendPlanStore.get(stored().id)!
    await qbitSendPlanStore.put(
      {
        ...current,
        steps: current.steps.map(step =>
          step.txid === first.txid ? { ...step, status: 'confirmed' as const } : step
        ),
      },
      current.revision
    )
    const revision = storedRevision()
    answer()
    await flush()
    expect(storedRevision()).toBe(revision)
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('writes nothing with an answer that comes after a reset dropped the signing', async () => {
    const { first, gate } = await secondMergeSigning()
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    let answer: () => void = () => undefined
    const read: string[] = []
    vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) => {
      read.push(txid)
      if (read.length > 1) return lookUp(chain, txid)
      // The dropped session's read: it says confirmed, which nothing else
      // will (the merge stays unconfirmed).
      return new Promise<'confirmed'>(resolve => (answer = () => resolve('confirmed')))
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(read).toEqual([first.txid]))

    // The answer comes after the reset, with the plan still stored signing.
    world.engine.reset()
    answer()
    await flush()
    expect(stored().phase).toBe('signing')
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])
    gate.release()
    await flush()
    await world.settle()
    // The plan goes on in a session of its own, which reads the merge as
    // it is; the dropped session's answer wrote nothing.
    expect(read.length).toBeGreaterThan(1)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])
    await world.tick()
    expect(world.storedStatuses()[0]).toBe('broadcast')
  })
})

describe('a signature ended while a lookup made beside it is still out', () => {
  it('writes the merge ahead and sends it without waiting for that lookup', async () => {
    const { review, gate, first, second } = await secondMergeSigning()
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    gate.release()
    await vi.waitFor(() => expect(world.pushed).toContain(second.txid))
    await vi.waitFor(() => expect(world.storedStatuses()[1]).toBe('broadcast'))
    // The lookup is still out.
    expect(held.read).toEqual([first.txid])

    held.answer()
    await world.settle()
    expect(world.keyring.signed.filter(txid => txid === second.txid)).toHaveLength(1)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('stores the payment signed and moves on without waiting for that lookup', async () => {
    world.fund(300, VALUE)
    await world.open()
    const gate = gateSigning(3, 5)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const [first, , payment] = stored().steps
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first!.txid]))

    gate.release()
    await vi.waitFor(() => expect(stored().phase).toBe('waiting'))
    expect(world.storedStatuses()).toEqual(['broadcast', 'broadcast', 'signed'])
    // The waiting plan's own lookups wait for the one still out.
    await flush()
    expect(held.read).toEqual([first!.txid])

    held.answer()
    await world.settle()
    expect(held.read.length).toBeGreaterThan(1)
    expect(world.keyring.signed.filter(txid => txid === payment!.txid)).toHaveLength(1)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('keeps the payment’s signature over a restart while that lookup is still out', async () => {
    world.fund(300, VALUE)
    await world.open()
    const gate = gateSigning(3, 5)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const [first, , payment] = stored().steps
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first!.txid]))
    gate.release()
    await vi.waitFor(() => expect(world.storedStatuses()[2]).toBe('signed'))

    // The service worker goes away with the lookup still out.
    world.keyring.beforeInput = undefined
    await world.restart()
    expect(stored().phase).toBe('waiting')
    world.mine()
    await world.tick()
    await world.plan()
    expect(stored().phase).toBe('completed')
    // Signed once: the signature was stored before the restart.
    expect(world.keyring.signed.filter(txid => txid === payment!.txid)).toHaveLength(1)
    world.assertRecipientGuarantees(review.amount)
  })

  it('keeps a merge sent over a restart while that lookup is still out, and never signs it again', async () => {
    world.fund(300, VALUE)
    await world.open()
    const [secondGate, paymentGate] = gateSignings([
      [2, 30],
      [3, 5],
    ])
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await secondGate!.reached
    const [first, second, payment] = stored().steps
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first!.txid]))
    secondGate!.release()
    // The second merge is sent, and recorded so, and the payment's signing
    // has begun, all with the lookup still out.
    await paymentGate!.reached
    expect(world.pushed).toContain(second!.txid)
    expect(world.storedStatuses()).toEqual(['broadcast', 'broadcast', 'planned'])
    expect(held.read).toEqual([first!.txid])

    // The service worker goes away: a merge recorded as sent is never
    // signed again, which is what the plan guarantees once a merge's
    // broadcast is recorded; only the payment, signed in part, is signed
    // again after the user's continue.
    world.keyring.beforeInput = undefined
    await world.restart()
    expect(stored().phase).toBe('paused')
    await world.unlock()
    const plan = stored()
    await world.wallet.continueQbitSendPlan(plan.id, world.shownTerms(plan.id))
    await world.settle()
    expect(world.storedStatuses()).toEqual(['broadcast', 'broadcast', 'signed'])
    expect(world.keyring.signed.filter(txid => txid === second!.txid)).toHaveLength(1)
    expect(world.keyring.signed.filter(txid => txid === payment!.txid)).toHaveLength(1)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a pass’s guards, each on its own', () => {
  it('reads nothing while a merge waits to be sent again until the pass left under way has ended', async () => {
    const { review, gate, first, second } = await secondMergeSigning()
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // The second merge's signature ends with that lookup out, and its
    // broadcast is refused (not sent): the plan waits to send it again.
    world.refuse.set(second.txid, nodeRejection('mempool min fee not met'))
    gate.release()
    await vi.waitFor(() => expect(world.pushed).toContain(second.txid))
    await flush()
    expect(stored().phase).toBe('signing')
    expect(held.read).toEqual([first.txid])

    held.answer()
    await world.settle()
    world.refuse.delete(second.txid)
    await world.tick()
    expect(world.pushed.filter(txid => txid === second.txid)).toHaveLength(2)
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('writes nothing with an answer that lands after the plan stopped signing in the same session', async () => {
    const { review, gate, first } = await secondMergeSigning()
    // A read that says confirmed, which the explorer will not say again
    // (the merge stays unconfirmed).
    const held = holdFirstLookup('confirmed')
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // A lock pauses the plan; the session stands.
    await world.wallet.lockWallet()
    gate.release()
    await vi.waitFor(() => expect(stored().phase).toBe('paused'))
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    held.answer()
    await world.settle()
    // The paused plan read the merge itself, after that answer landed.
    expect(held.read.length).toBeGreaterThan(1)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    await world.unlock()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('starts no lookup of a pass once its signature has ended', async () => {
    world.fund(400, VALUE)
    await world.open()
    const [thirdGate, paymentGate] = gateSignings([
      [3, 30],
      [4, 5],
    ])
    const review = await world.review({ target: { kind: 'amount', amount: THREE_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await thirdGate!.reached
    const [first, second, third] = stored().steps
    expect(stored().steps.map(step => step.kind)).toEqual(['merge', 'merge', 'merge', 'payment'])
    expect(world.storedStatuses()).toEqual(['broadcast', 'broadcast', 'planned', 'planned'])
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first!.txid]))

    // The third merge's signature ends, and the payment's begins, before
    // that pass's first lookup answers.
    thirdGate!.release()
    await paymentGate!.reached
    held.answer()
    await flush()
    expect(held.read).toEqual([first!.txid])

    // The payment's signature starts a pass of its own a tick after that one ended.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() =>
      expect(held.read).toEqual([first!.txid, first!.txid, second!.txid, third!.txid])
    )
    paymentGate!.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('starts no lookup of a pass once a reset dropped its session', async () => {
    world.fund(300, VALUE)
    await world.open()
    const gate = gateSigning(3, 5)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const [first, second] = stored().steps
    world.mine([first!.txid])
    const lookups = lookupsOf(plansHost())
    const engine = world.engine as unknown as {
      recordFound: (...args: unknown[]) => Promise<void>
    }
    const recordFound = engine.recordFound.bind(engine)
    let resets = 0
    vi.spyOn(engine, 'recordFound').mockImplementation(async (...args: unknown[]) => {
      await recordFound(...args)
      // The session goes as the pass's first write lands, the payment's
      // signature still under way.
      if (resets++ === 0) world.engine.reset()
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(resets).toBe(1))
    await flush()
    expect(world.storedStatuses()).toEqual(['confirmed', 'broadcast', 'planned'])
    expect(lookups(first!.txid)).toBe(1)
    expect(lookups(second!.txid)).toBe(0)
    gate.release()
    await flush()
  })

  it('runs no pass while a start awaits its first signing or undoes itself', async () => {
    const { review, gate, first } = await secondMergeSigning()
    const session = sessionOf(stored().id)
    const lookups = lookupsOf(plansHost())
    world.mine([first.txid])

    // As a start that confirmed a challenge on its page leaves the session
    // until its first signing has passed the keyring's checks...
    session.firstSigning = { resolve: () => undefined, reject: () => undefined }
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await flush()
    expect(lookups(first.txid)).toBe(0)
    // ...and as it leaves it while it undoes itself.
    session.firstSigning = undefined
    session.undoing = true
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await flush()
    expect(lookups(first.txid)).toBe(0)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    session.undoing = false
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() =>
      expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    )
    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('writes nothing from a pass under way once a start awaits its first signing', async () => {
    const { review, gate, first } = await secondMergeSigning()
    const session = sessionOf(stored().id)
    world.mine([first.txid])
    const held = holdFirstLookup('confirmed')
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))
    const revision = storedRevision()

    session.firstSigning = { resolve: () => undefined, reject: () => undefined }
    held.answer()
    await flush()
    expect(storedRevision()).toBe(revision)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    session.firstSigning = undefined
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() =>
      expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    )
    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a pass, and what waits for the plans to settle', () => {
  it('lets a reset’s halt resolve only once a pass whose write was under way has ended', async () => {
    const { first, gate } = await secondMergeSigning()
    world.mine([first.txid])
    // The store takes the pass's write only once `release` is called.
    const put = qbitSendPlanStore.put.bind(qbitSendPlanStore)
    const reached = opening()
    const release = opening()
    let puts = 0
    const held: { phase?: string | undefined; first?: string | undefined } = {}
    vi.spyOn(qbitSendPlanStore, 'put').mockImplementation(async (record, readRevision) => {
      if (puts++ === 0) {
        held.phase = record.phase
        held.first = record.steps[0]?.status
        reached.open()
        await release.wait
      }
      return put(record, readRevision)
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await reached.wait
    // The pass is writing the first merge confirmed, the plan signing.
    expect(held).toEqual({ phase: 'signing', first: 'confirmed' })

    let halted = false
    const halting = world.engine.halt().then(() => {
      halted = true
    })
    gate.release()
    await flush()
    expect(halted).toBe(false)

    release.open()
    await halting
    // Nothing of the pass runs or writes once halt resolved.
    const writes = puts
    const announced = world.events.length
    const lookups = lookupsOf(plansHost())
    await flush()
    expect(puts).toBe(writes)
    expect(world.events.length).toBe(announced)
    expect(lookups(first.txid)).toBe(0)
  })

  it('lets idle resolve only once a pass under way has ended, its write landed', async () => {
    const { first, gate } = await secondMergeSigning()
    world.mine([first.txid])
    const held = holdFirstLookup('confirmed')
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // The wallet moves to another network: the signing stops before its
    // next signature, and the advance ends.
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    gate.release()
    let settled = false
    const settling = world.engine.idle().then(() => {
      settled = true
    })
    await flush()
    expect(settled).toBe(false)
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    held.answer()
    await settling
    // What the pass found was written before idle resolved, and nothing after.
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    const revision = storedRevision()
    const announced = world.events.length
    await flush()
    expect(storedRevision()).toBe(revision)
    expect(world.events.length).toBe(announced)
    expect(held.read).toEqual([first.txid])
  })

  it('makes a lookup from outside the advance wait for the pass of a plan waiting to resend a merge, and keeps the later answer', async () => {
    const { review, gate, first, second } = await secondMergeSigning()
    // The second merge's broadcast is refused (not sent): the plan waits to
    // send it again, and its pass reads the first merge before it confirmed.
    world.refuse.set(second.txid, nodeRejection('mempool min fee not met'))
    const held = holdFirstLookup('pending')
    gate.release()
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))
    expect(world.pushed).toContain(second.txid)
    expect(stored().phase).toBe('signing')

    // The merge confirms, and a lookup from outside the advance asks.
    world.mine([first.txid])
    const outside = lookUpOutside(first.txid)
    await flush()
    expect(held.read).toEqual([first.txid])

    held.answer()
    expect(await outside).toBe('confirmed')
    expect(held.read).toEqual([first.txid, first.txid])
    // The answer read later is the one kept.
    expect(sessionOf(stored().id).lookups.get(first.txid)?.state).toBe('confirmed')

    await world.settle()
    world.refuse.delete(second.txid)
    await world.tick()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('makes a pass stop before its next read while a lookup waits for it', async () => {
    world.fund(300, VALUE)
    await world.open()
    const gate = gateSigning(3, 5)
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await gate.reached
    const [first, second] = stored().steps
    const held = holdFirstLookup()
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(held.read).toEqual([first!.txid]))

    // A lookup from outside the advance waits for the pass, which would
    // read the second merge next.
    const outside = lookUpOutside(second!.txid)
    await flush()
    held.answer()
    await outside
    // It waited for the read under way only: the pass read nothing more.
    expect(held.read).toEqual([first!.txid, second!.txid])

    // The payment's signature starts a pass of its own a tick later.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() =>
      expect(held.read).toEqual([first!.txid, second!.txid, first!.txid, second!.txid])
    )
    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a read of a transaction already out when another is asked for', () => {
  it('lets a pass make no read of its own of a merge a revision’s prepare is reading, so that read’s answer takes no merge back', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const statuses = statusesStored(first.txid)
    // What a revision's prepare begun before the plan signed does (one
    // begun now would be refused; the reads are the same): it settles the
    // merges from the plan as stored (the merge `unknown`), reading the
    // merge before it confirmed, and that answer comes late.
    const held = holdFirstLookup('pending')
    const settling = settleOutside()
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // The merge confirms, and a tick later the signing's pass looks it up.
    world.mine([first.txid])
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await flush()
    held.answer()
    await settling
    await flush()
    // One read of the merge was out, and both took its answer: the merge is
    // stored `broadcast`, and nothing took it back from `confirmed`.
    expect(statuses).toEqual(['broadcast'])
    expect(held.read).toEqual([first.txid])
    expect(sessionOf(stored().id).lookups.get(first.txid)?.state).toBe('pending')

    // The next pass reads it again: confirmed.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() =>
      expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    )
    expect(statuses).toEqual(['broadcast', 'confirmed'])
    expect(held.read).toEqual([first.txid, first.txid])
    expect(sessionOf(stored().id).lookups.get(first.txid)?.state).toBe('confirmed')

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    expect(statuses).toEqual(['broadcast', 'confirmed'])
    world.assertRecipientGuarantees(review.amount)
  })

  it('makes a pass wait for every read of a merge out when it reaches it, and take the answer of the one begun last', async () => {
    const { review, gate, first } = await secondMergeSigning()
    await flush()
    const statuses = statusesStored(first.txid)
    // Each lookup reads the explorer when it is made; the first two answer
    // only once released.
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    const released = [opening(), opening()]
    const read: string[] = []
    const answered: string[] = []
    vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) => {
      const index = read.push(txid) - 1
      const state = await lookUp(chain, txid)
      answered.push(state)
      if (index < released.length) await released[index]!.wait
      return state
    })
    // Two lookups from outside the advance, as two revisions' prepares
    // begun before the plan signed make them: one reads the merge before it
    // confirmed, the other after.
    const earlier = lookUpOutside(first.txid)
    await vi.waitFor(() => expect(answered).toEqual(['pending']))
    world.mine([first.txid])
    const later = lookUpOutside(first.txid)
    await vi.waitFor(() => expect(answered).toEqual(['pending', 'confirmed']))

    // A tick later the signing's pass reaches the merge, and the read begun
    // last answers first: the pass waits for the other to land too.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await flush()
    released[1]!.open()
    expect(await later).toBe('confirmed')
    await flush()
    expect(world.storedStatuses()).toEqual(['broadcast', 'planned', 'planned'])

    released[0]!.open()
    expect(await earlier).toBe('pending')
    await vi.waitFor(() =>
      expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    )
    // The pass made no read of its own, and took the answer read last.
    expect(read).toEqual([first.txid, first.txid])
    expect(statuses).toEqual(['confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a revision’s prepare that finds a merge pending after it was stored confirmed', () => {
  it('writes nothing over a merge stored confirmed since the prepare read the plan, whatever the order of the reads', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const statuses = statusesStored(first.txid)
    // The prepare reads the plan (the merge `unknown`) and the merge, and
    // that read answers `pending` late.
    const held = holdFirstLookup('pending')
    const settling = settleOutside()
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // Meanwhile the merge is stored confirmed, as anything that found it so
    // would store it.
    world.mine([first.txid])
    const current = qbitSendPlanStore.get(stored().id)!
    await qbitSendPlanStore.put(
      {
        ...current,
        steps: current.steps.map(step =>
          step.txid === first.txid ? { ...step, status: 'confirmed' as const } : step
        ),
      },
      current.revision
    )
    const revision = storedRevision()
    held.answer()
    await settling
    await flush()
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(storedRevision()).toBe(revision)
    expect(statuses).toEqual(['confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('writes nothing over a merge whose write as confirmed was still being stored when the prepare’s answer landed', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const statuses = statusesStored(first.txid)
    const held = holdFirstLookup('pending')
    const settling = settleOutside()
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // The merge is being stored confirmed, the storage write held, when the
    // prepare’s answer lands: the prepare decides its write on the record
    // as stored before, and again once that write has landed.
    world.mine([first.txid])
    const set = world.storage.set.bind(world.storage)
    const reached = opening()
    const release = opening()
    let sets = 0
    vi.spyOn(world.storage, 'set').mockImplementation(async (key, value) => {
      if (sets++ === 0) {
        reached.open()
        await release.wait
      }
      return set(key, value)
    })
    const current = qbitSendPlanStore.get(stored().id)!
    const confirming = qbitSendPlanStore.put(
      {
        ...current,
        steps: current.steps.map(step =>
          step.txid === first.txid ? { ...step, status: 'confirmed' as const } : step
        ),
      },
      current.revision
    )
    await reached.wait
    held.answer()
    await flush()
    release.open()
    await confirming
    await settling
    await flush()
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(storedRevision()).toBe(current.revision + 1)
    expect(statuses).toEqual(['confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('still stores a merge confirmed when the prepare finds it so after it was stored sent since', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const statuses = statusesStored(first.txid)
    const held = holdFirstLookup('confirmed')
    const settling = settleOutside()
    await vi.waitFor(() => expect(held.read).toEqual([first.txid]))

    // Meanwhile the merge is stored sent; then it confirms, and the
    // prepare’s answer says so.
    const current = qbitSendPlanStore.get(stored().id)!
    await qbitSendPlanStore.put(
      {
        ...current,
        steps: current.steps.map(step =>
          step.txid === first.txid ? { ...step, status: 'broadcast' as const } : step
        ),
      },
      current.revision
    )
    world.mine([first.txid])
    held.answer()
    await settling
    await flush()
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(statuses).toEqual(['broadcast', 'confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('writes nothing over a merge a pass stored confirmed when the prepare’s later read answers pending', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const statuses = statusesStored(first.txid)
    world.mine([first.txid])
    // The pass reads the merge confirmed, its answer held; the read after it
    // reaches an explorer backend that has not seen the block yet: pending.
    const host = plansHost()
    const lookUp = host.lifecycle.bind(host)
    const passRead = opening()
    const read: string[] = []
    vi.spyOn(host, 'lifecycle').mockImplementation(async (chain, txid) => {
      read.push(txid)
      if (read.length === 1) {
        await passRead.wait
        return 'confirmed'
      }
      if (read.length === 2) return 'pending'
      return lookUp(chain, txid)
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(read).toEqual([first.txid]))

    // The prepare reads the plan (the merge `unknown`); its lookup waits for
    // the pass, which stores the merge confirmed, and then reads it.
    const settling = settleOutside()
    await flush()
    passRead.open()
    await settling
    await flush()
    expect(read).toEqual([first.txid, first.txid])
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(statuses).toEqual(['confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })

  it('lets a waiting plan keep a merge it found confirmed when a prepare’s read begun earlier answers pending', async () => {
    world.fund(300, VALUE)
    await world.open()
    const host = plansHost()
    const send = host.broadcast.bind(host)
    let broadcasts = 0
    vi.spyOn(host, 'broadcast').mockImplementation(async request => {
      const result = await send(request)
      if (broadcasts++ === 0) throw new Error('the answer was lost')
      return result
    })
    // The explorer gives no lookup an answer while the plan signs.
    const lookUp = host.lifecycle.bind(host)
    const lifecycle = vi.spyOn(host, 'lifecycle').mockRejectedValue(new Error('no answer'))
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await world.settle()
    expect(stored().phase).toBe('waiting')
    expect(world.storedStatuses()).toEqual(['unknown', 'broadcast', 'signed'])
    const first = stored().steps[0]!.txid
    const statuses = statusesStored(first)

    // A prepare reads the plan (the merge `unknown`) and the merge, before
    // it confirmed; that read answers late.
    const released = opening()
    let held = true
    lifecycle.mockImplementation(async (chain, txid) => {
      if (txid === first && held) {
        held = false
        const state = await lookUp(chain, txid)
        await released.wait
        return state
      }
      return lookUp(chain, txid)
    })
    await world.tick(QBIT_SEND_PLAN_TICK_MS - 1_000, { settle: false })
    const settling = settleOutside()
    await flush()
    // The merge confirms, and the waiting plan finds it so, its read begun a
    // second after the prepare's.
    world.mine([first])
    await world.tick(1_000)
    expect(world.storedStatuses()[0]).toBe('confirmed')
    released.open()
    await settling
    await flush()
    expect(world.storedStatuses()[0]).toBe('confirmed')
    // The page reads the plan within the tick: the waiting plan rechecks the
    // merges that confirmed, a few at a time.
    await world.plan()
    await world.plan()
    expect(statuses).toEqual(['confirmed'])

    await confirmUntilCompleted()
    world.assertRecipientGuarantees(review.amount)
  })
})

describe('a merge found pending, its write decided again on a newer revision', () => {
  it('a pass stores nothing over a merge stored confirmed while its write was on its way', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const met = confirmBeforeSentWrite(first.txid)
    // A tick later the pass looks the merge up: in the network, not yet in
    // a block.
    await world.tick(QBIT_SEND_PLAN_TICK_MS, { settle: false })
    await vi.waitFor(() => expect(met.phase).toBe('signing'))
    await flush()
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(met.statuses).toEqual(['confirmed'])

    gate.release()
    await world.settle()
    await confirmUntilCompleted()
    expect(met.statuses).toEqual(['confirmed'])
    world.assertRecipientGuarantees(review.amount)
  })

  it('a broadcast accepted stores nothing over its merge stored confirmed meanwhile', async () => {
    const { review, gate, second } = await secondMergeSigning()
    const met = confirmBeforeSentWrite(second.txid)
    gate.release()
    await vi.waitFor(() => expect(met.phase).toBe('signing'))
    await world.settle()
    expect(world.storedStatuses().slice(0, 2)).toEqual(['broadcast', 'confirmed'])
    expect(met.statuses).toEqual(['unknown', 'confirmed'])

    await confirmUntilCompleted()
    expect(met.statuses).toEqual(['unknown', 'confirmed'])
    world.assertRecipientGuarantees(review.amount)
  })

  it('a paused plan stores nothing over a merge stored confirmed while its write was on its way', async () => {
    const { review, gate, first } = await unknownFirstMergeSigning()
    const met = confirmBeforeSentWrite(first.txid)
    await world.wallet.lockWallet()
    gate.release()
    await vi.waitFor(() => expect(met.phase).toBe('paused'))
    await world.settle()
    expect(stored().phase).toBe('paused')
    expect(world.storedStatuses()).toEqual(['confirmed', 'planned', 'planned'])
    expect(met.statuses).toEqual(['confirmed'])

    await world.unlock()
    await confirmUntilCompleted()
    expect(met.statuses).toEqual(['confirmed'])
    world.assertRecipientGuarantees(review.amount)
  })

  it('a waiting plan stores nothing over a merge stored confirmed while its write was on its way', async () => {
    world.fund(300, VALUE)
    await world.open()
    const host = plansHost()
    const send = host.broadcast.bind(host)
    let broadcasts = 0
    vi.spyOn(host, 'broadcast').mockImplementation(async request => {
      const result = await send(request)
      if (broadcasts++ === 0) throw new Error('the answer was lost')
      return result
    })
    // The explorer gives no lookup an answer while the plan signs.
    const lifecycle = vi.spyOn(host, 'lifecycle').mockRejectedValue(new Error('no answer'))
    const review = await world.review({ target: { kind: 'amount', amount: TWO_MERGES_AMOUNT } })
    const started = await world.wallet.startQbitSendPlan(review.draftId)
    if (!started.ok) throw new Error(`start refused: ${started.reason}`)
    await world.settle()
    expect(stored().phase).toBe('waiting')
    expect(world.storedStatuses()).toEqual(['unknown', 'broadcast', 'signed'])
    const first = stored().steps[0]!.txid
    const met = confirmBeforeSentWrite(first)

    lifecycle.mockRestore()
    await world.tick()
    expect(met.phase).toBe('waiting')
    expect(world.storedStatuses()[0]).toBe('confirmed')
    expect(met.statuses).toEqual(['confirmed'])

    await confirmUntilCompleted()
    expect(met.statuses).toEqual(['confirmed'])
    world.assertRecipientGuarantees(review.amount)
  })

  it('a cancelling plan stores nothing over a merge stored confirmed while its write was on its way', async () => {
    const { gate, first } = await unknownFirstMergeSigning()
    const met = confirmBeforeSentWrite(first.txid)
    await world.wallet.cancelQbitSendPlan(stored().id)
    gate.release()
    await vi.waitFor(() => expect(met.phase).toBe('cancelling'))
    await world.settle()
    expect(met.statuses).toEqual(['confirmed'])
  })
})
