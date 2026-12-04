import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BUS_EVENTS, BUS_METHODS } from '@qbit/wallet-shared'

import {
  AUTO_LOCK_SIGNING_GRACE_MS,
  AUTO_LOCK_SIGNING_HANDOFF_MS,
  WalletController,
} from '../src/controllers/wallet'
import { contactBookService, preferenceService } from '../src/services'
import type { QbitSendPlanEngineHost } from '../src/services/qbitSendPlanEngine'
import { bgEventBus } from '../src/utils/eventBus'

// The auto-lock while a send plan signs (#188): the plan's signing holds an
// auto-lock that falls due for its own ceiling, AUTO_LOCK_SIGNING_GRACE_MS
// plus twice its expected signing time past the deadline, which an end armed
// earlier for an ordinary signing must not cut short. While the wallet is
// unlocked, it locks no sooner than a minute (AUTO_LOCK_SIGNING_HANDOFF_MS)
// after the plan's hold ends past the deadline or less than a minute before
// it, or after the plan completes: the user sees the result before the
// wallet locks. The keyring is a
// stand-in for what the lock and the unlock read; the rest of the background
// is the real one.

const keyring = vi.hoisted(() => {
  const state = { isUnlocked: true }
  return {
    state,
    service: {
      keyrings: [],
      memStore: { getState: () => ({ isUnlocked: state.isUnlocked }) },
      hasVault: () => true,
      syncQbitHdPath: async () => false,
      setLocked: async () => {
        state.isUnlocked = false
        return { isUnlocked: false }
      },
      submitPassword: async (
        _password: string,
        options?: { beforeUnlock?: () => Promise<void> }
      ) => {
        await options?.beforeUnlock?.()
        state.isUnlocked = true
        return { isUnlocked: true }
      },
    },
  }
})

vi.mock('../src/services', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/services')>()),
  keyringService: keyring.service,
}))

class DiskAdapter {
  disk = new Map<string, string>()

  async createPersistentProxy<T extends object>(name: string, template: T): Promise<T> {
    return { ...template, ...(await this.get(name)) }
  }

  async get(key: string): Promise<any> {
    const raw = this.disk.get(key)
    return raw === undefined ? undefined : JSON.parse(raw)
  }

  async set(key: string, value: any): Promise<void> {
    this.disk.set(key, JSON.stringify(value))
  }
}

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
const MINUTES = 60_000
const DEFAULT_LOCK_MS = 30 * MINUTES
const GRACE_MS = AUTO_LOCK_SIGNING_GRACE_MS
/** A plan expected to sign for five minutes: its ceiling is twenty minutes past the deadline. */
const PLAN_SIGNING_MS = 5 * MINUTES
const PLAN_CEILING_MS = GRACE_MS + 2 * PLAN_SIGNING_MS

let wallet: WalletController
/** When each auto-lock was reported, by the wall clock. */
let autoLocks: number[]
const recordAutoLock = ({ method }: { method: string }) => {
  if (method === BUS_METHODS.AUTO_LOCKED) autoLocks.push(Date.now())
}

beforeEach(async () => {
  vi.useFakeTimers()
  await preferenceService.init({ storage: new DiskAdapter() as any, logger })
  keyring.state.isUnlocked = true
  autoLocks = []
  bgEventBus.addEventListener(BUS_EVENTS.broadcastToUI, recordAutoLock)
  wallet = new WalletController({ now: () => Date.now() })
  vi.spyOn(contactBookService, 'listAlias').mockReturnValue([{} as any])
  // What unlocking reads besides the keyring, none of it under test here.
  vi.spyOn(wallet, 'getCurrentKeyring').mockResolvedValue(undefined as any)
  ;(wallet as any).kickPendingQbitRestoreFloorScan = () => undefined
})

afterEach(() => {
  bgEventBus.removeEventListener(BUS_EVENTS.broadcastToUI, recordAutoLock)
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A page's signing call, until `finish` ends it with signed bytes. */
function pageSigning(page = 'popup:1') {
  const signing = (wallet as any).beginLocalSigning(page)
  return {
    finish: async () => {
      ;(wallet as any).endLocalSigning(signing, true)
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

/** A send plan's signing, holding the auto-lock as the engine does, until `release` ends it. */
function planSigning(): () => void {
  return (wallet as any).holdAutoLockForQbitSendPlan(PLAN_SIGNING_MS)
}

/** A send plan completes: the engine tells the controller through its host, as it does once the plan is stored completed. */
function planCompletes(planId = 'plan-1'): void {
  ;(
    wallet as unknown as { qbitSendPlans: { host: QbitSendPlanEngineHost } }
  ).qbitSendPlans.host.completed(planId)
}

/** What the auto-lock keeps of the send plans' minute, and the timer that ends every minute owed. */
function plansMinute(): { owed: number; timer: unknown } {
  const internals = wallet as unknown as {
    autoLockHoldPages: Map<unknown, number>
    autoLockMinutesTimer: unknown
  }
  return {
    owed: [...internals.autoLockHoldPages.keys()].filter(key => typeof key === 'symbol').length,
    timer: internals.autoLockMinutesTimer,
  }
}

describe('the auto-lock while a send plan signs', () => {
  it('holds for the plan’s ceiling when a page’s signing held the auto-lock first', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    // The deadline passes while the page signs: held for the ordinary ten minutes.
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + 2 * MINUTES)
    expect(wallet.isUnlocked()).toBe(true)
    planSigning()
    await page.finish()

    await vi.advanceTimersByTimeAsync(GRACE_MS)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(PLAN_CEILING_MS - GRACE_MS - 2 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('holds for the plan’s ceiling when a page is owed its minute as the deadline passes', async () => {
    await wallet.setLastActiveTime()
    // A page's signing ends just before the deadline: it is owed the minute
    // after it, and the end of that wait is armed.
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 30_000)
    await page.finish()
    planSigning()

    await vi.advanceTimersByTimeAsync(30_000 + GRACE_MS + AUTO_LOCK_SIGNING_HANDOFF_MS)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(PLAN_CEILING_MS - GRACE_MS - AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('keeps the plan’s ceiling when a page signs after the plan held the auto-lock', async () => {
    await wallet.setLastActiveTime()
    planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(MINUTES)
    await page.finish()

    await vi.advanceTimersByTimeAsync(PLAN_CEILING_MS - 2 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('never holds past the plan’s ceiling, whatever the wall clock does', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS)
    planSigning()
    await page.finish()
    vi.setSystemTime(Date.now() - 60 * MINUTES)
    // A second plan signing would move the end only for its own ceiling.
    await vi.advanceTimersByTimeAsync(PLAN_CEILING_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('waits one more minute once the plan’s signing ends past the deadline and the page’s minute, then locks', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    const release = planSigning()
    await page.finish()
    await vi.advanceTimersByTimeAsync(2 * MINUTES)
    expect(wallet.isUnlocked()).toBe(true)
    release()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
  })

  it('holds a page’s signing that outlives the plan’s no longer than an ordinary signing’s hold', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    const release = planSigning()
    // The deadline passes while both sign: held for the plan's ceiling.
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + 2 * MINUTES)
    expect(wallet.isUnlocked()).toBe(true)
    // The plan's signing ends; the page's goes on, held as an ordinary
    // signing is: ten minutes past the deadline.
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(GRACE_MS - 2 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    await page.finish()
  })

  it('bounds that hold from when it was armed, whatever the wall clock does', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + 2 * MINUTES)
    release()
    await vi.advanceTimersByTimeAsync(0)
    // The wall clock goes back an hour: the page's signing gains nothing.
    vi.setSystemTime(Date.now() - 60 * MINUTES)
    await vi.advanceTimersByTimeAsync(GRACE_MS - 2 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    await page.finish()
  })

  it('still locks at once on the lock button, a computer lock and the last window closing', async () => {
    for (const lock of [
      () => wallet.lockWallet(),
      () => wallet.lockOnSystemEvent('computer-locked'),
      () => wallet.lockOnSystemEvent('windows-closed'),
    ]) {
      keyring.state.isUnlocked = true
      await wallet.setLastActiveTime()
      const page = pageSigning()
      await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
      const release = planSigning()
      await page.finish()
      await lock()
      expect(wallet.isUnlocked()).toBe(false)
      release()
    }
  })
})

describe('the minute after a send plan', () => {
  /** The plan's signing held the auto-lock past its deadline, and ends one minute past it. */
  async function planSigningEndsOverdue(): Promise<void> {
    await wallet.setLastActiveTime()
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    expect(wallet.isUnlocked()).toBe(true)
    release()
    await vi.advanceTimersByTimeAsync(0)
  }

  it('waits one more minute once the plan’s signing ends past the deadline, then locks', async () => {
    await planSigningEndsOverdue()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toHaveLength(1)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
  })

  it('waits the minute when the plan’s signing ends while a page’s signing past its own limit still runs', async () => {
    await wallet.setLastActiveTime()
    const page = pageSigning()
    const release = planSigning()
    // Past the ordinary limit: only the plan's signing holds the auto-lock.
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + GRACE_MS + MINUTES)
    expect(wallet.isUnlocked()).toBe(true)
    release()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    await page.finish()
    expect(autoLocks).toHaveLength(1)
  })

  /** The plan's signing ends `beforeDeadline` before the auto-lock deadline; resolves to that deadline. */
  async function planSigningEndsBeforeDeadline(beforeDeadline: number): Promise<number> {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - beforeDeadline)
    release()
    await vi.advanceTimersByTimeAsync(0)
    return deadline
  }

  it('waits the minute when the plan’s signing ends thirty seconds before the deadline', async () => {
    await planSigningEndsBeforeDeadline(30_000)
    const endedAt = Date.now()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 30_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([endedAt + AUTO_LOCK_SIGNING_HANDOFF_MS])
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
  })

  it('locks a minute after a completion just past the deadline, when the plan’s signing ended thirty seconds before it', async () => {
    const deadline = await planSigningEndsBeforeDeadline(30_000)
    await vi.advanceTimersByTimeAsync(40_000)
    expect(wallet.isUnlocked()).toBe(true)
    expect(Date.now()).toBe(deadline + 10_000)
    planCompletes()
    const completedAt = Date.now()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([completedAt + AUTO_LOCK_SIGNING_HANDOFF_MS])
  })

  it('owes nothing when the plan’s signing ends five minutes before the deadline', async () => {
    const deadline = await planSigningEndsBeforeDeadline(5 * MINUTES)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(5 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline])
  })

  it('starts the time over on a screen action before the deadline, and nothing of the minute locks later', async () => {
    await planSigningEndsBeforeDeadline(30_000)
    await vi.advanceTimersByTimeAsync(10_000)
    await wallet.setLastActiveTime()
    const actedAt = Date.now()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([actedAt + DEFAULT_LOCK_MS])
  })

  it('neither extends the minute nor locks early on a screen action past the deadline, when the plan’s signing ended before it', async () => {
    await planSigningEndsBeforeDeadline(30_000)
    const endedAt = Date.now()
    await vi.advanceTimersByTimeAsync(40_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 40_000 - 1)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([endedAt + AUTO_LOCK_SIGNING_HANDOFF_MS])
  })

  it('does not stretch that minute when the wall clock moves back past the deadline', async () => {
    await planSigningEndsBeforeDeadline(30_000)
    const endedAt = Date.now()
    await vi.advanceTimersByTimeAsync(35_000)
    vi.setSystemTime(Date.now() - 60 * MINUTES)
    await vi.advanceTimersByTimeAsync(5_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 40_000)
    expect(wallet.isUnlocked()).toBe(false)
    // Reported by the moved clock: a minute after the signing ended.
    expect(autoLocks).toEqual([endedAt + AUTO_LOCK_SIGNING_HANDOFF_MS - 60 * MINUTES])
  })

  it('locks a minute after the plan completes, not at a deadline five seconds after it', async () => {
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 5_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toHaveLength(1)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
  })

  it('leaves a deadline minutes away as it is', async () => {
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 3 * MINUTES)
    planCompletes()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(3 * MINUTES - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('moves the end of the minute after the plan’s signing to a minute after its completion', async () => {
    await planSigningEndsOverdue()
    // The merges had confirmed: the payment goes out twenty seconds later.
    await vi.advanceTimersByTimeAsync(20_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('never adds the minutes of several plans up: it locks a minute after the latest', async () => {
    await planSigningEndsOverdue()
    await vi.advanceTimersByTimeAsync(10_000)
    planCompletes('plan-1')
    await vi.advanceTimersByTimeAsync(10_000)
    planCompletes('plan-2')
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toHaveLength(1)
  })

  it('does not bring back an overdue auto-lock that nothing held', async () => {
    await wallet.setLastActiveTime()
    // The computer slept past the deadline: the timer has not run yet.
    vi.setSystemTime(Date.now() + DEFAULT_LOCK_MS + MINUTES)
    planCompletes()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await expect(wallet.lockIfAutoLockOverdue()).resolves.toBe(true)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('neither extends the minute past the deadline nor locks early on a screen action in it', async () => {
    await planSigningEndsOverdue()
    await vi.advanceTimersByTimeAsync(30_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(30_000 - 1)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)

    // The minute after a completion, once its deadline has passed.
    keyring.state.isUnlocked = true
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(15_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 15_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('starts the time over on a screen action before the deadline, as ever', async () => {
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(2_000)
    await wallet.setLastActiveTime()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  it('locks at once on the lock button, a computer lock and the last window closing, and no minute outlives the lock', async () => {
    for (const lock of [
      () => wallet.lockWallet(),
      () => wallet.lockOnSystemEvent('computer-locked'),
      () => wallet.lockOnSystemEvent('windows-closed'),
    ]) {
      autoLocks = []
      await wallet.unlock('password')
      await planSigningEndsOverdue()
      await vi.advanceTimersByTimeAsync(10_000)
      planCompletes()
      expect(plansMinute().owed).toBe(1)
      await lock()
      expect(wallet.isUnlocked()).toBe(false)
      expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
      // No timer of the minute locks, or reports an auto-lock, later.
      await vi.advanceTimersByTimeAsync(2 * AUTO_LOCK_SIGNING_HANDOFF_MS)
      expect(autoLocks).toEqual([])

      // The next session has its own deadline: the minute armed before the
      // lock does not end it early.
      await wallet.unlock('password')
      expect(wallet.isUnlocked()).toBe(true)
      const unlockedAt = Date.now()
      await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 1)
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(wallet.isUnlocked()).toBe(false)
      expect(autoLocks).toEqual([unlockedAt + DEFAULT_LOCK_MS])
    }
  })

  it('does nothing of an earlier session when the wallet locked and unlocked between the minute and its end', async () => {
    await planSigningEndsOverdue()
    await vi.advanceTimersByTimeAsync(20_000)
    await wallet.lockWallet()
    await wallet.unlock('password')
    const unlockedAt = Date.now()
    // The minute would have ended forty seconds later.
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(autoLocks).toEqual([unlockedAt + DEFAULT_LOCK_MS])
  })

  it('arms nothing when the wallet is locked as the plan completes or its signing ends', async () => {
    await wallet.setLastActiveTime()
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    await wallet.lockWallet()
    const timers = vi.getTimerCount()
    release()
    planCompletes()
    expect(vi.getTimerCount()).toBe(timers)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })

    // Nothing is carried into the next session.
    await wallet.unlock('password')
    const unlockedAt = Date.now()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS)
    expect(autoLocks).toEqual([unlockedAt + DEFAULT_LOCK_MS])
  })

  it('owes nothing for a plan that a wallet removal ends, and a reset clears the minute', async () => {
    await wallet.setLastActiveTime()
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    // The removal ends the removed wallet's plans, their holds with them.
    ;(wallet as any).removalUnderWay = Promise.resolve()
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(wallet.isUnlocked()).toBe(false)
    ;(wallet as any).removalUnderWay = undefined

    keyring.state.isUnlocked = true
    await planSigningEndsOverdue()
    expect(plansMinute().owed).toBe(1)
    ;(wallet as any).dropWalletCaches()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(2 * AUTO_LOCK_SIGNING_HANDOFF_MS)
    expect(autoLocks).toHaveLength(1)
  })

  it('does not stretch the minute when the wall clock moves back in it, even when a closing page settles the auto-lock again', async () => {
    await planSigningEndsOverdue()
    await vi.advanceTimersByTimeAsync(20_000)
    vi.setSystemTime(Date.now() - 60 * MINUTES)
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(10_000)
    // A popup closes: the auto-lock is worked out again from the wall clock.
    ;(wallet as any).stopLocalSigningsOf('popup:9')
    await vi.advanceTimersByTimeAsync(30_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
  })

  // The bound: no minute moves the latest time the wallet locks, which is
  // AUTO_LOCK_SIGNING_GRACE_MS past the deadline, or the plan's ceiling when
  // a plan's signing held the auto-lock.
  it('never locks later than AUTO_LOCK_SIGNING_GRACE_MS past the deadline, however many plans complete', async () => {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    // A completion every fifty seconds, each inside the minute of the one before.
    while (wallet.isUnlocked() && Date.now() < deadline + 2 * GRACE_MS) {
      planCompletes()
      await vi.advanceTimersByTimeAsync(50_000)
    }
    expect(autoLocks).toEqual([deadline + GRACE_MS])
  })

  it('never locks later than the plan’s ceiling when its signing ends inside the last minute before it', async () => {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + PLAN_CEILING_MS - 20_000)
    expect(wallet.isUnlocked()).toBe(true)
    release()
    await vi.advanceTimersByTimeAsync(10_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS)
    expect(autoLocks).toEqual([deadline + PLAN_CEILING_MS])
  })

  it('locks within that bound when the wall clock moves back in the minute after a completion', async () => {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    planCompletes()
    await vi.advanceTimersByTimeAsync(10_000)
    vi.setSystemTime(Date.now() - 60 * MINUTES)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 10_000)
    expect(wallet.isUnlocked()).toBe(false)
    // Reported by the moved clock, the lock came a minute after the completion.
    expect(autoLocks).toEqual([deadline + AUTO_LOCK_SIGNING_HANDOFF_MS - 5_000 - 60 * MINUTES])
  })

  it('owes nothing, and arms nothing, for a plan that a wallet reset ends or completes', async () => {
    // A reset halts the plans first: their holds end then.
    ;(wallet as any).qbitSendPlansHaltedForReset = true
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    planCompletes()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(autoLocks).toEqual([deadline])

    keyring.state.isUnlocked = true
    await wallet.setLastActiveTime()
    const release = planSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + MINUTES)
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(wallet.isUnlocked()).toBe(false)
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
  })

  it('owes nothing, and arms nothing, when the keyring locked by itself as the plan completes', async () => {
    await wallet.setLastActiveTime()
    // A page's signing runs, so nothing would settle the auto-lock again yet.
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 5_000)
    // The keyring locks without lockWallet (as after an address-type change
    // it cannot roll back): the auto-lock's deadline is still set.
    keyring.state.isUnlocked = false
    const timers = vi.getTimerCount()
    planCompletes()
    expect(plansMinute()).toEqual({ owed: 0, timer: undefined })
    expect(vi.getTimerCount()).toBe(timers)
    await page.finish()
  })

  it('keeps the send plans’ minute when a screen action sets a sooner deadline', async () => {
    // Every time offered is longer than the minute; a 30-second auto-lock
    // time, as offered up to 1.0.9, stands in for one that is not.
    const SHORT_LOCK_MS = 30_000
    vi.spyOn(wallet as any, 'autoLockTimeMs').mockReturnValue(SHORT_LOCK_MS)
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(SHORT_LOCK_MS - 20_000)
    planCompletes()
    const completedAt = Date.now()
    // A click 5 s later, before the deadline: its 30 s would end before the minute.
    await vi.advanceTimersByTimeAsync(5_000)
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 5_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(autoLocks).toEqual([completedAt + AUTO_LOCK_SIGNING_HANDOFF_MS])
  })
})

describe('a wall clock moved back before the deadline while a minute is owed', () => {
  /** What owes the minute thirty seconds before the deadline; started with the session. */
  type Owing = () => () => Promise<void>
  const planCompletion: Owing = () => async () => planCompletes()
  const planHoldEnding: Owing = () => {
    const release = planSigning()
    return async () => {
      release()
      await vi.advanceTimersByTimeAsync(0)
    }
  }
  const pageMinute: Owing = () => pageSigning('popup:1').finish

  /**
   * The trace the verify found, by real time from the deadline D: the minute
   * is owed at D-30 s, ending at D+30 s; the wall clock goes back by `back`
   * at D-20 s; another page closes at D-15 s, and the auto-lock is worked out
   * again from the wall clock. Resolves to D by the wall clock before it
   * moved.
   */
  async function minuteOwedThenClockBack(owing: Owing, back: number): Promise<number> {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const owe = owing()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 30_000)
    await owe()
    await vi.advanceTimersByTimeAsync(10_000)
    vi.setSystemTime(Date.now() - back)
    await vi.advanceTimersByTimeAsync(5_000)
    await wallet.onUiPortDisconnected('popup:9')
    return deadline
  }

  /** It locks at D+30 s by real time, reported by the moved wall clock. */
  async function locksThirtySecondsPastTheDeadline(deadline: number, back: number) {
    await vi.advanceTimersByTimeAsync(45_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + 30_000 - back])
  }

  it.each([
    ['an hour', 60 * MINUTES],
    ['five minutes', 5 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'locks a minute after a plan completes thirty seconds before the deadline, the clock moved back by %s',
    async (_name, back) => {
      const deadline = await minuteOwedThenClockBack(planCompletion, back)
      await locksThirtySecondsPastTheDeadline(deadline, back)
    }
  )

  it.each([
    ['an hour', 60 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'locks a minute after a plan’s hold ends thirty seconds before the deadline, the clock moved back by %s',
    async (_name, back) => {
      const deadline = await minuteOwedThenClockBack(planHoldEnding, back)
      await locksThirtySecondsPastTheDeadline(deadline, back)
    }
  )

  // A page's minute: the base locked about thirty minutes late here too (the
  // deadline's marker, re-armed from the wall clock, and the auto-lock's
  // timer with it); this test fails on the base as well.
  it.each([
    ['an hour', 60 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'locks a minute after a page’s signing ends thirty seconds before the deadline, the clock moved back by %s',
    async (_name, back) => {
      const deadline = await minuteOwedThenClockBack(pageMinute, back)
      await locksThirtySecondsPastTheDeadline(deadline, back)
    }
  )

  it('is locked by a screen action at D+45 s, which starts no new session', async () => {
    const back = 60 * MINUTES
    const deadline = await minuteOwedThenClockBack(planCompletion, back)
    await vi.advanceTimersByTimeAsync(60_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + 30_000 - back])
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS)
    expect(autoLocks).toHaveLength(1)
  })

  it('neither extends nor starts a new session on a screen action at D+10 s', async () => {
    const back = 60 * MINUTES
    const deadline = await minuteOwedThenClockBack(planCompletion, back)
    await vi.advanceTimersByTimeAsync(25_000)
    await wallet.setLastActiveTime()
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(20_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + 30_000 - back])
  })

  it('locks at the deadline when the wall clock moved back and nothing is owed any more', async () => {
    // The page that was owed the minute closes after the clock moved back:
    // the deadline stands, by its marker. The base locked about thirty
    // minutes late here; this test fails on the base as well.
    const back = 60 * MINUTES
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const page = pageSigning('popup:1')
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 30_000)
    await page.finish()
    await vi.advanceTimersByTimeAsync(10_000)
    vi.setSystemTime(Date.now() - back)
    await vi.advanceTimersByTimeAsync(5_000)
    await wallet.onUiPortDisconnected('popup:1')
    await vi.advanceTimersByTimeAsync(15_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(autoLocks).toEqual([deadline - back])
  })

  it('locks at the deadline when the wall clock moved back and a signing ends with no minute owed', async () => {
    // Nothing is owed: only the deadline's marker, armed with the deadline,
    // knows it, as the signing's end arms the auto-lock's timer again from
    // the moved wall clock. The base locked 1710 s late here; this test
    // fails on the base as well.
    const back = 60 * MINUTES
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const page = pageSigning('popup:1')
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS - 2 * MINUTES)
    vi.setSystemTime(Date.now() - back)
    await vi.advanceTimersByTimeAsync(30_000)
    await page.finish()
    await vi.advanceTimersByTimeAsync(90_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(autoLocks).toEqual([deadline - back])
  })

  it('ends a carried minute by its timer when the wall clock moves back after the carry', async () => {
    // Every time offered is longer than the minute; a 30-second auto-lock
    // time stands in for one that is not, so a screen action carries it.
    const SHORT_LOCK_MS = 30_000
    vi.spyOn(wallet as any, 'autoLockTimeMs').mockReturnValue(SHORT_LOCK_MS)
    await wallet.setLastActiveTime()
    await vi.advanceTimersByTimeAsync(SHORT_LOCK_MS - 20_000)
    planCompletes()
    const completedAt = Date.now()
    await vi.advanceTimersByTimeAsync(5_000)
    await wallet.setLastActiveTime()
    const back = 60 * MINUTES
    await vi.advanceTimersByTimeAsync(5_000)
    vi.setSystemTime(Date.now() - back)
    await vi.advanceTimersByTimeAsync(5_000)
    // A popup closes: the auto-lock is worked out again from the moved clock.
    await wallet.onUiPortDisconnected('popup:9')
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 15_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(autoLocks).toEqual([completedAt + AUTO_LOCK_SIGNING_HANDOFF_MS - back])
  })

  // The verify's D3: the wall clock moved back in a minute owed made that
  // minute's end look later than the deadline a screen action starts; the
  // action carried it, and with a signing in flight the carried minute's
  // timer marked the new deadline passed minutes early, so the wallet locked
  // at D+140 s whatever the user did. A minute never has more than
  // AUTO_LOCK_SIGNING_HANDOFF_MS left, so such a minute is dropped.
  it.each([
    [
      'a plan completes; 5-minute setting, clock back 5 minutes',
      planCompletion,
      3,
      5 * MINUTES,
      5 * MINUTES,
    ],
    [
      'a page’s signing ends; 5-minute setting, clock back 5 minutes',
      pageMinute,
      3,
      5 * MINUTES,
      5 * MINUTES,
    ],
    [
      'a plan completes; 30-minute setting, clock back an hour',
      planCompletion,
      5,
      DEFAULT_LOCK_MS,
      60 * MINUTES,
    ],
  ])(
    'starts the time over on each screen action after the clock moved back in a minute owed, with a signing in flight: %s',
    async (_name, owing, timeId, lockMs, back) => {
      await wallet.setAutoLockTimeId(timeId)
      const owe = owing()
      await vi.advanceTimersByTimeAsync(lockMs - 30_000)
      await owe()
      await vi.advanceTimersByTimeAsync(10_000)
      vi.setSystemTime(Date.now() - back)
      await vi.advanceTimersByTimeAsync(5_000)
      const signing = pageSigning('popup:3')
      await vi.advanceTimersByTimeAsync(5_000)
      await wallet.setLastActiveTime()
      await vi.advanceTimersByTimeAsync(90_000)
      expect(wallet.isUnlocked()).toBe(true)
      await wallet.setLastActiveTime()
      const actedAt = Date.now()
      await signing.finish()
      await vi.advanceTimersByTimeAsync(lockMs - 1)
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(autoLocks).toEqual([actedAt + lockMs])
    }
  )
})

// Codex on #261: the ordinary signing's limit, AUTO_LOCK_SIGNING_GRACE_MS
// past the deadline, runs out by a timer armed with the hold, and it locked
// once no plan's signing held, though the send plans' minute owed in its last
// minute was within the plan's ceiling: that minute got a few seconds.
describe('the send plans’ minute across the ordinary signing’s limit', () => {
  /**
   * A plan's signing, expected to sign for `estimatedSigningMs`, held the
   * auto-lock from before its deadline, and its hold ends `before` the
   * ordinary limit (ten seconds by default). Resolves to the deadline.
   */
  async function planHoldEndsBeforeTheLimit(
    before = 10_000,
    estimatedSigningMs = PLAN_SIGNING_MS
  ): Promise<number> {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const release = (wallet as any).holdAutoLockForQbitSendPlan(estimatedSigningMs)
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + GRACE_MS - before)
    expect(wallet.isUnlocked()).toBe(true)
    release()
    await vi.advanceTimersByTimeAsync(0)
    return deadline
  }

  it('locks a minute after the plan’s hold ends ten seconds before the limit, not at the limit', async () => {
    const deadline = await planHoldEndsBeforeTheLimit()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + GRACE_MS + 50_000])
  })

  it('locks a minute after the plan completes in that minute, past the limit', async () => {
    const deadline = await planHoldEndsBeforeTheLimit()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(wallet.isUnlocked()).toBe(true)
    planCompletes()
    await vi.advanceTimersByTimeAsync(AUTO_LOCK_SIGNING_HANDOFF_MS - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + GRACE_MS + 80_000])
  })

  it('still locks at the limit when a page’s signing ends ten seconds before it, with no plan', async () => {
    await wallet.setLastActiveTime()
    const deadline = Date.now() + DEFAULT_LOCK_MS
    const page = pageSigning()
    await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + GRACE_MS - 10_000)
    expect(wallet.isUnlocked()).toBe(true)
    await page.finish()
    await vi.advanceTimersByTimeAsync(10_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + GRACE_MS])
  })

  it('locks at the plan’s ceiling when it falls in that minute', async () => {
    // Expected to sign for fifteen seconds: its ceiling is thirty seconds
    // past the ordinary limit.
    const deadline = await planHoldEndsBeforeTheLimit(10_000, 15_000)
    await vi.advanceTimersByTimeAsync(40_000 - 1)
    expect(wallet.isUnlocked()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    expect(wallet.isUnlocked()).toBe(false)
    expect(autoLocks).toEqual([deadline + GRACE_MS + 30_000])
  })

  // A page's signing that starts in the minute holds nothing past the limit,
  // and its own minute, owed past it, ends no later; the minutes' shared
  // timer runs a minute after it, so only the plans' minute's own timer ends
  // that minute when the wall clock moved back.
  it.each([
    ['an hour', 60 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'ends that minute by its own timer when a page’s signing ends in it past the limit, the clock moved back by %s',
    async (_name, back) => {
      const deadline = await planHoldEndsBeforeTheLimit()
      await vi.advanceTimersByTimeAsync(5_000)
      const page = pageSigning()
      await vi.advanceTimersByTimeAsync(10_000)
      vi.setSystemTime(Date.now() - back)
      await vi.advanceTimersByTimeAsync(5_000)
      // At D+10 min 10 s: the auto-lock is worked out again from the moved clock.
      await page.finish()
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(40_000 - 1)
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(wallet.isUnlocked()).toBe(false)
      expect(autoLocks).toEqual([deadline + GRACE_MS + 50_000 - back])
    }
  )

  // The same past the limit, where only a plan's signing held: the base
  // locked thirty seconds late with the clock moved back, at the end of the
  // page's minute; this test fails on the base as well.
  it.each([
    ['ten minutes', 10 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'ends the minute after a plan’s hold ending past the limit by its own timer when a page’s minute is owed after it, the clock moved back by %s',
    async (_name, back) => {
      await wallet.setLastActiveTime()
      const deadline = Date.now() + DEFAULT_LOCK_MS
      const release = planSigning()
      await vi.advanceTimersByTimeAsync(DEFAULT_LOCK_MS + 13 * MINUTES)
      const page = pageSigning()
      await vi.advanceTimersByTimeAsync(MINUTES)
      // At D+14 min the plan's hold ends; its minute ends at D+15 min.
      release()
      await vi.advanceTimersByTimeAsync(10_000)
      vi.setSystemTime(Date.now() - back)
      await vi.advanceTimersByTimeAsync(20_000)
      await page.finish()
      await vi.advanceTimersByTimeAsync(30_000 - 1)
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(wallet.isUnlocked()).toBe(false)
      expect(autoLocks).toEqual([deadline + 15 * MINUTES - back])
    }
  )

  // The plans' minute ended before the limit, but stays recorded until the
  // minutes' shared timer runs out, a minute after a page's minute owed
  // later: only a minute still running holds past the limit.
  it.each([
    ['an hour', 60 * MINUTES],
    ['nothing (the control)', 0],
  ])(
    'still locks at the limit when the plans’ minute ended before it and a page’s minute runs on, the clock moved back by %s',
    async (_name, back) => {
      const deadline = await planHoldEndsBeforeTheLimit(70_000)
      await vi.advanceTimersByTimeAsync(10_000)
      const page = pageSigning()
      await vi.advanceTimersByTimeAsync(30_000)
      await page.finish()
      await vi.advanceTimersByTimeAsync(10_000)
      vi.setSystemTime(Date.now() - back)
      await vi.advanceTimersByTimeAsync(5_000)
      // At D+9 min 45 s: a popup closes, and the auto-lock is worked out
      // again from the moved clock.
      await wallet.onUiPortDisconnected('popup:9')
      await vi.advanceTimersByTimeAsync(15_000 - 1)
      expect(wallet.isUnlocked()).toBe(true)
      await vi.advanceTimersByTimeAsync(1)
      expect(wallet.isUnlocked()).toBe(false)
      expect(autoLocks).toEqual([deadline + GRACE_MS - back])
    }
  )
})
