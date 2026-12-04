import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChainType } from '@qbit/wallet-types'

import { AUTO_LOCK_SIGNING_HANDOFF_MS } from '../src/controllers/wallet'
import { preferenceService } from '../src/services'
import {
  QBIT_SEND_PLAN_TICK_MS,
  type QbitSendPlanEngineHost,
} from '../src/services/qbitSendPlanEngine'
import {
  CHAIN,
  T0,
  World,
  account,
  newPlanGuard,
  watchPlanAnnouncements,
  wirePlanKeyring,
} from './qbit-send-plan-engine-harness'

// A send plan tells the wallet when it is stored completed, once, as its
// payment goes out (`QbitSendPlanEngineHost.completed`), and the wallet's
// auto-lock then locks no sooner than a minute after that while the wallet
// is unlocked: the user sees the payment sent before the wallet locks. The
// engine and the wallet controller are the real ones.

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
  world.assertGuarantees()
  if (world.wallet) world.engine.reset()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** What the plans call of the wallet, the wallet's own. */
const plansHost = () => (world.engine as unknown as { host: QbitSendPlanEngineHost }).host

describe('a send plan’s completion and the auto-lock', () => {
  it('tells the wallet once, as the plan is stored completed, and the auto-lock waits a minute after it', async () => {
    world.fund(150, 100_000)
    await world.open()
    const completed = vi.spyOn(plansHost(), 'completed')
    await world.startPlan({ target: { kind: 'amount', amount: 12_000_000 } })
    expect(await world.plan()).toMatchObject({ phase: 'waiting' })
    expect(completed).not.toHaveBeenCalled()

    // The merge confirms, and the payment goes out at the next tick, five
    // seconds before the auto-lock falls due.
    world.mine()
    const wallet = world.wallet as unknown as { autoLockDueAt: number | undefined }
    wallet.autoLockDueAt = Date.now() + QBIT_SEND_PLAN_TICK_MS + 5_000
    await world.tick()
    const plan = await world.plan()
    expect(plan).toMatchObject({ phase: 'completed' })
    expect(completed).toHaveBeenCalledTimes(1)
    expect(completed).toHaveBeenCalledWith(plan!.id)
    const completedAt = Date.now()

    // Past the deadline, inside the minute: held.
    vi.setSystemTime(completedAt + 5_000)
    await expect(world.wallet.lockIfAutoLockOverdue()).resolves.toBe(false)
    vi.setSystemTime(completedAt + AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    await expect(world.wallet.lockIfAutoLockOverdue()).resolves.toBe(false)
    expect(lockState.isUnlocked).toBe(true)
    // The minute is over: it locks.
    vi.setSystemTime(completedAt + AUTO_LOCK_SIGNING_HANDOFF_MS)
    await expect(world.wallet.lockIfAutoLockOverdue()).resolves.toBe(true)
    expect(lockState.isUnlocked).toBe(false)

    // The payment confirms: the plan is written again, completed as it was,
    // and the wallet is not told again.
    await world.unlock()
    world.mine()
    await world.tick()
    expect((await world.plan())!.steps.map(step => step.status)).toEqual(['confirmed', 'confirmed'])
    expect(completed).toHaveBeenCalledTimes(1)
  })

  it('tells the wallet even when the holds fail to follow the completed write', async () => {
    world.fund(150, 100_000)
    await world.open()
    const completed = vi.spyOn(plansHost(), 'completed')
    await world.startPlan({ target: { kind: 'amount', amount: 12_000_000 } })
    const engine = world.engine as unknown as {
      syncHolds(record: { phase: string }, previous?: unknown): Promise<void>
    }
    const syncHolds = engine.syncHolds.bind(engine)
    let failed = false
    vi.spyOn(engine, 'syncHolds').mockImplementation(async (record, previous) => {
      if (record.phase === 'completed' && !failed) {
        failed = true
        throw new Error('holds unavailable')
      }
      return syncHolds(record, previous)
    })

    world.mine()
    await world.tick()
    expect(failed).toBe(true)
    expect(world.storedPlans()[0]).toMatchObject({ phase: 'completed' })
    expect(completed).toHaveBeenCalledTimes(1)
    expect(completed).toHaveBeenCalledWith(world.storedPlanId())
  })

  it('tells the wallet only once the completed write’s holds followed it and its change was announced', async () => {
    world.fund(150, 100_000)
    await world.open()
    await world.startPlan({ target: { kind: 'amount', amount: 12_000_000 } })
    const engine = world.engine as unknown as {
      syncHolds(record: { phase: string }, previous?: unknown): Promise<void>
      changed(record: { phase: string }): void
      onLock(): void
    }
    // What happens around the completed write, in order.
    const order: string[] = []
    const syncHolds = engine.syncHolds.bind(engine)
    vi.spyOn(engine, 'syncHolds').mockImplementation(async (record, previous) => {
      await syncHolds(record, previous)
      if (record.phase === 'completed') order.push('holds followed')
    })
    const changed = engine.changed.bind(engine)
    vi.spyOn(engine, 'changed').mockImplementation(record => {
      changed(record)
      if (record.phase === 'completed') order.push('change announced')
    })
    const onLock = engine.onLock.bind(engine)
    vi.spyOn(engine, 'onLock').mockImplementation(() => {
      order.push('plans told of the lock')
      onLock()
    })
    // A host whose answer to the completion is to lock the wallet: the lock
    // reaches the plans at once (`lockWallet` tells them before it waits).
    let locking: Promise<void> | undefined
    vi.spyOn(plansHost(), 'completed').mockImplementation(() => {
      order.push('completed')
      locking = world.wallet.lockWallet()
    })

    world.mine()
    await world.tick()
    await locking
    expect(world.storedPlans()[0]).toMatchObject({ phase: 'completed' })
    expect(order).toEqual([
      'holds followed',
      'change announced',
      'completed',
      'plans told of the lock',
    ])
    expect(lockState.isUnlocked).toBe(false)
  })
})
