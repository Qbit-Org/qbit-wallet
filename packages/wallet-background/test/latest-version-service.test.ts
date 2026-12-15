import { describe, expect, it, vi } from 'vitest'

import type { LatestVersionCheckRecord } from '@qbit/preference-service'

import {
  LATEST_VERSION_CHECK_INTERVAL_MS,
  LATEST_VERSION_CHECK_JITTER_MS,
  LATEST_VERSION_FIRST_CHECK_DELAY_MS,
  LATEST_VERSION_FIRST_CHECK_JITTER_MS,
  LATEST_VERSION_RETRY_DELAYS_MS,
  LatestVersionService,
  type LatestVersionStore,
} from '../src/services/latestVersion'
import type { LatestVersionFetch } from '../src/utils/latest-version-fetch'

const SECOND = 1_000
const HOUR = 60 * 60 * SECOND
const DAY = 24 * HOUR
const START = Date.UTC(2026, 11, 14, 12)

/** A clock and timers the test runs by hand. */
class ManualTime {
  now = START
  private next = 1
  private readonly pending = new Map<number, { at: number; callback: () => void }>()

  timers = {
    setTimeout: (callback: () => void, ms: number): unknown => {
      const handle = this.next++
      this.pending.set(handle, { at: this.now + ms, callback })
      return handle
    },
    clearTimeout: (handle: unknown): void => {
      this.pending.delete(handle as number)
    },
  }

  /** When the earliest timer is due, if one is set. */
  get nextAt(): number | undefined {
    const ats = [...this.pending.values()].map(timer => timer.at)
    return ats.length ? Math.min(...ats) : undefined
  }

  get size(): number {
    return this.pending.size
  }

  async advance(ms: number): Promise<void> {
    const end = this.now + ms
    for (;;) {
      const due = [...this.pending.entries()]
        .filter(([, timer]) => timer.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      this.pending.delete(due[0])
      this.now = due[1].at
      due[1].callback()
      await flush()
    }
    this.now = end
    await flush()
  }
}

/** Lets every promise chain started so far run to its end. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
}

/** Storage as the preferences keep the record: copies in, copies out. */
class MemoryStore implements LatestVersionStore {
  record: LatestVersionCheckRecord | undefined
  writes: LatestVersionCheckRecord[] = []
  failWrites = false

  constructor(record?: LatestVersionCheckRecord) {
    this.record = record ? { ...record } : undefined
  }

  get = (): LatestVersionCheckRecord | undefined => (this.record ? { ...this.record } : undefined)

  set = async (record: LatestVersionCheckRecord): Promise<void> => {
    if (this.failWrites) throw new Error('storage refused')
    this.writes.push({ ...record })
    this.record = { ...record }
  }
}

function document(version: string): Response {
  return new Response(JSON.stringify({ schema: 1, extension: { version } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

const notFound = () =>
  new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } })

/** A fetch whose answers the test chooses, one per request, holding a request when told to. */
function scriptedFetch() {
  const answers: Array<() => Promise<Response>> = []
  const requests: Array<{ url: string; init: RequestInit | undefined }> = []
  const fetch = vi.fn<LatestVersionFetch>(async (url, init) => {
    requests.push({ url, init })
    const answer = answers.shift()
    return answer ? answer() : notFound()
  })
  return {
    fetch,
    requests,
    answer: (response: () => Response) => answers.push(async () => response()),
    /** The next request waits until `release` answers it; it ignores the abort. */
    hold: () => {
      let release!: (response: Response) => void
      answers.push(() => new Promise<Response>(resolve => (release = resolve)))
      return { release: (response: Response) => release(response) }
    },
  }
}

function setup({
  record,
  installed = '1.0.13',
  random = () => 0,
}: { record?: LatestVersionCheckRecord; installed?: string; random?: () => number } = {}) {
  const time = new ManualTime()
  const store = new MemoryStore(record)
  const net = scriptedFetch()
  const logger = { info: vi.fn() }
  const installedVersion = { value: installed }
  const make = () =>
    new LatestVersionService({
      store,
      installedVersion: () => installedVersion.value,
      fetch: net.fetch,
      now: () => time.now,
      random,
      timers: time.timers,
      logger,
    })
  const service = make()
  const changes: unknown[] = []
  service.on('changed', status => changes.push(status))
  return { time, store, net, logger, installedVersion, service, make, changes }
}

describe('LatestVersionService', () => {
  describe('first check', () => {
    it('goes 30 to 60 seconds after start-up, not before, and sends one request', async () => {
      const { time, net, service } = setup({ random: () => 0.5 })
      service.start()

      const firstAt =
        START + LATEST_VERSION_FIRST_CHECK_DELAY_MS + LATEST_VERSION_FIRST_CHECK_JITTER_MS / 2
      expect(time.nextAt).toBe(firstAt)
      await time.advance(firstAt - START - 1)
      expect(net.fetch).not.toHaveBeenCalled()
      await time.advance(1)
      expect(net.fetch).toHaveBeenCalledOnce()
      expect(net.requests[0]!.url).toBe('https://qbit.org/wallet/version.json')
    })

    it.each([
      ['the lowest jitter', () => 0, LATEST_VERSION_FIRST_CHECK_DELAY_MS],
      ['the highest jitter', () => 0.999999, 60 * SECOND - 1],
      ['a random source that is out of range', () => 7, LATEST_VERSION_FIRST_CHECK_DELAY_MS],
      ['a random source that is not a number', () => NaN, LATEST_VERSION_FIRST_CHECK_DELAY_MS],
    ])('stays within the first minute with %s', (_label, random, delay) => {
      const { time, service } = setup({ random })
      service.start()
      expect(time.nextAt).toBe(START + delay)
    })

    it('starts once, however often it is started', async () => {
      const { time, net, service } = setup()
      service.start()
      service.start()
      expect(time.size).toBe(1)
      await time.advance(DAY)
      // The first check and the three retries of the first day after its 404s.
      expect(net.fetch).toHaveBeenCalledTimes(4)
    })
  })

  describe('answers', () => {
    it('offers a newer version, stores the answer, and says so once', async () => {
      const { time, net, store, service, changes } = setup()
      expect(service.getStatus()).toEqual({ latestVersion: null, updateAvailable: false })
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)

      expect(service.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: true })
      expect(store.record).toEqual({
        attemptedAt: START + LATEST_VERSION_FIRST_CHECK_DELAY_MS,
        failures: 0,
        version: '1.0.14',
        answeredAt: START + LATEST_VERSION_FIRST_CHECK_DELAY_MS,
      })
      expect(changes).toEqual([{ latestVersion: '1.0.14', updateAvailable: true }])
    })

    it.each([
      ['the same version', '1.0.13', '1.0.13'],
      ['an older version', '1.0.12', '1.0.13'],
      ['an installed version of four parts', '1.0.14', '1.0.13.1'],
      ['an installed version that is empty', '1.0.14', ''],
      ['an installed version with a suffix', '1.0.14', '1.0.13-beta'],
    ])('offers no update for %s', async (_label, latest, installed) => {
      const { time, net, service } = setup({ installed })
      net.answer(() => document(latest))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(service.getStatus()).toEqual({ latestVersion: latest, updateAvailable: false })
    })

    it('works out "newer" at each read, so the offer goes once the extension has updated', async () => {
      const { time, net, store, service, installedVersion } = setup()
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(service.getStatus().updateAvailable).toBe(true)

      installedVersion.value = '1.0.14'
      expect(service.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: false })
      expect(net.fetch).toHaveBeenCalledOnce()
      // Nothing about being out of date is stored.
      expect(Object.keys(store.record!).sort()).toEqual([
        'answeredAt',
        'attemptedAt',
        'failures',
        'version',
      ])
    })

    it('offers nothing when the installed version cannot be read', async () => {
      const { time, net, store } = setup()
      net.answer(() => document('1.0.14'))
      const service = new LatestVersionService({
        store,
        installedVersion: () => {
          throw new Error('no manifest')
        },
        fetch: net.fetch,
        now: () => time.now,
        random: () => 0,
        timers: time.timers,
      })
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(service.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: false })
    })

    it('takes back a mistaken announcement: a lower answer replaces a higher one', async () => {
      const { time, net, service, changes } = setup()
      net.answer(() => document('1.0.15'))
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(service.getStatus().latestVersion).toBe('1.0.15')

      await time.advance(LATEST_VERSION_CHECK_INTERVAL_MS)
      expect(net.fetch).toHaveBeenCalledTimes(2)
      expect(service.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: true })
      expect(changes).toEqual([
        { latestVersion: '1.0.15', updateAvailable: true },
        { latestVersion: '1.0.14', updateAvailable: true },
      ])
    })

    it('keeps the last answer through checks that get none, quietly', async () => {
      const { time, net, store, service, logger, changes } = setup()
      net.answer(() => document('1.0.14'))
      net.answer(
        () =>
          new Response('{"schema":2}', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
      )
      net.answer(() => notFound())
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      await time.advance(LATEST_VERSION_CHECK_INTERVAL_MS)
      await time.advance(LATEST_VERSION_RETRY_DELAYS_MS[0]!)

      expect(net.fetch).toHaveBeenCalledTimes(3)
      expect(service.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: true })
      expect(store.record).toMatchObject({ failures: 2, version: '1.0.14' })
      expect(changes).toHaveLength(1)
      // One line for each check without an answer, and nothing louder.
      expect(logger.info.mock.calls.map(([line]) => line)).toEqual([
        '[LatestVersion] no answer (schema)',
        '[LatestVersion] no answer (http_status)',
      ])
    })
  })

  describe('schedule', () => {
    it('checks again a day after an answer, plus its jitter, and not before', async () => {
      const { time, net, service } = setup({ random: () => 0.25 })
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(time.nextAt! - START)
      const answeredAt = time.now
      expect(time.nextAt).toBe(answeredAt + DAY + LATEST_VERSION_CHECK_JITTER_MS / 4)

      await time.advance(DAY)
      expect(net.fetch).toHaveBeenCalledTimes(1)
      await time.advance(LATEST_VERSION_CHECK_JITTER_MS / 4)
      expect(net.fetch).toHaveBeenCalledTimes(2)
    })

    it('sends at most one request a day while answers come', async () => {
      const { time, net, service } = setup({ random: () => 0.999 })
      for (let i = 0; i < 20; i++) net.answer(() => document('1.0.14'))
      service.start()
      const sentAt: number[] = []
      net.fetch.mockImplementation(async () => {
        sentAt.push(time.now)
        return document('1.0.14')
      })
      await time.advance(10 * DAY)
      expect(sentAt.length).toBeGreaterThanOrEqual(9)
      for (let i = 1; i < sentAt.length; i++)
        expect(sentAt[i]! - sentAt[i - 1]!).toBeGreaterThanOrEqual(DAY)
    })

    it('backs off after failures, 2, 4, 8 and 16 hours, then daily: no more than four in any day', async () => {
      const { time, net, store, service } = setup()
      const sentAt: number[] = []
      net.fetch.mockImplementation(async () => {
        sentAt.push(time.now)
        throw new TypeError('Failed to fetch')
      })
      service.start()
      await time.advance(6 * DAY)

      const first = START + LATEST_VERSION_FIRST_CHECK_DELAY_MS
      expect(sentAt.slice(0, 6)).toEqual([
        first,
        first + 2 * HOUR,
        first + 6 * HOUR,
        first + 14 * HOUR,
        first + 30 * HOUR,
        first + 54 * HOUR,
      ])
      for (const at of sentAt) {
        expect(sentAt.filter(other => other >= at && other < at + DAY).length).toBeLessThanOrEqual(
          4
        )
      }
      // The failures counted stop growing once they change no pause.
      expect(store.record!.failures).toBe(LATEST_VERSION_RETRY_DELAYS_MS.length + 1)
    })

    it('starts again from the daily rhythm once an answer comes after failures', async () => {
      const { time, net, store, service } = setup()
      net.answer(() => notFound())
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(store.record!.failures).toBe(1)
      await time.advance(2 * HOUR)
      expect(store.record).toMatchObject({ failures: 0, version: '1.0.14' })
      expect(time.nextAt).toBe(time.now + DAY)
    })
  })

  describe('across a restart of the background', () => {
    it('does not ask again within a day of the last request', async () => {
      const { time, net, store, service, make } = setup()
      net.answer(() => document('1.0.14'))
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      const attemptedAt = store.record!.attemptedAt
      expect(net.fetch).toHaveBeenCalledOnce()

      // The worker stops an hour later and starts again.
      await time.advance(HOUR)
      service.stop()
      const restarted = make()
      restarted.start()
      expect(restarted.getStatus()).toEqual({ latestVersion: '1.0.14', updateAvailable: true })
      await time.advance(attemptedAt + DAY - time.now)
      expect(net.fetch).toHaveBeenCalledOnce()
      // Due a day after the last request, and never in the first half minute of a start.
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(net.fetch).toHaveBeenCalledTimes(2)
    })

    it('restarting every few minutes sends nothing more', async () => {
      const { time, net, make } = setup({
        record: {
          attemptedAt: START - HOUR,
          failures: 0,
          version: '1.0.14',
          answeredAt: START - HOUR,
        },
      })
      let service = make()
      for (let i = 0; i < 100; i++) {
        service.start()
        await time.advance(5 * 60 * SECOND)
        service.stop()
        service = make()
      }
      expect(net.fetch).not.toHaveBeenCalled()
    })

    it('keeps the back-off of the failures it recorded', async () => {
      const { time, net, make } = setup({ record: { attemptedAt: START - HOUR, failures: 2 } })
      const service = make()
      service.start()
      // 4 hours after the second failure, an hour ago.
      expect(time.nextAt).toBe(START - HOUR + 4 * HOUR + LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      await time.advance(3 * HOUR)
      expect(net.fetch).not.toHaveBeenCalled()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(net.fetch).toHaveBeenCalledOnce()
    })

    it('records each attempt before its request goes, so a stop during the request sends no early retry', async () => {
      const { time, net, store, service, make } = setup()
      const held = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(net.fetch).toHaveBeenCalledOnce()
      expect(store.record).toEqual({ attemptedAt: time.now, failures: 0 })

      service.stop()
      const restarted = make()
      restarted.start()
      held.release(document('1.0.99'))
      await time.advance(DAY - SECOND)
      expect(net.fetch).toHaveBeenCalledOnce()
      // The abandoned request published nothing.
      expect(restarted.getStatus()).toEqual({ latestVersion: null, updateAvailable: false })
    })

    it('counts from now when the clock was set back past the last request', async () => {
      const { time, net, make } = setup({
        record: {
          attemptedAt: START + 30 * DAY,
          failures: 0,
          version: '1.0.14',
          answeredAt: START + 30 * DAY,
        },
      })
      const service = make()
      service.start()
      expect(time.nextAt).toBe(START + DAY + LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      await time.advance(DAY + LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(net.fetch).toHaveBeenCalledOnce()
    })
  })

  describe('one check at a time, the latest one wins', () => {
    it('does not start a second request while one is out', async () => {
      const { time, net, service } = setup()
      const held = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      const check = (service as unknown as { check(): Promise<void> }).check.bind(service)
      const again = check()
      const andAgain = check()
      await flush()
      expect(net.fetch).toHaveBeenCalledOnce()
      held.release(document('1.0.14'))
      await Promise.all([again, andAgain])
      expect(service.getStatus().latestVersion).toBe('1.0.14')
    })

    it('a check that finishes after a later one publishes nothing over it', async () => {
      const { time, net, store, service, changes } = setup()
      const older = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      // The first check is out when the service restarts and a newer check runs.
      service.stop()
      service.start()
      await time.advance(10 * SECOND)
      net.answer(() => document('1.0.15'))
      await (service as unknown as { check(): Promise<void> }).check()
      expect(service.getStatus().latestVersion).toBe('1.0.15')
      const newer = { ...store.record! }

      older.release(document('1.0.14'))
      await flush()
      expect(service.getStatus().latestVersion).toBe('1.0.15')
      expect(store.record).toEqual(newer)
      expect(changes).toEqual([{ latestVersion: '1.0.15', updateAvailable: true }])
    })

    it('does not write over the record of an attempt that began after it', async () => {
      const { time, net, store, service } = setup()
      const held = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      // Another attempt is recorded while this one is out.
      const later = {
        attemptedAt: time.now + 5 * SECOND,
        failures: 0,
        version: '1.0.16',
        answeredAt: time.now + 6 * SECOND,
      }
      store.record = { ...later }
      held.release(document('1.0.14'))
      await flush()
      expect(store.record).toEqual(later)
      expect(service.getStatus().latestVersion).toBe('1.0.16')
    })

    it('keeps checking after it was overtaken: the later attempt decides when the next check goes', async () => {
      const { time, net, store, service, changes } = setup()
      const held = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      // A later attempt that failed twice is recorded while this one is out.
      const laterAt = time.now + 5 * SECOND
      store.record = { attemptedAt: laterAt, failures: 2 }
      held.release(document('1.0.14'))
      await flush()
      expect(store.record).toEqual({ attemptedAt: laterAt, failures: 2 })
      expect(changes).toEqual([])
      // Due 4 hours after that attempt (its second failure), counted from no
      // later than now; the spent timer is replaced.
      expect(time.size).toBe(1)
      expect(time.nextAt).toBe(time.now + LATEST_VERSION_RETRY_DELAYS_MS[1]!)

      net.answer(() => document('1.0.15'))
      await time.advance(LATEST_VERSION_RETRY_DELAYS_MS[1]! - 1)
      expect(net.fetch).toHaveBeenCalledOnce()
      await time.advance(1)
      expect(net.fetch).toHaveBeenCalledTimes(2)
      expect(service.getStatus()).toEqual({ latestVersion: '1.0.15', updateAvailable: true })
    })

    it('a stop ends the request under way and the timer, and publishes nothing', async () => {
      const { time, net, store, service, changes } = setup()
      net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      const signal = net.requests[0]!.init?.signal
      service.stop()
      await flush()
      expect(signal?.aborted).toBe(true)
      expect(time.size).toBe(0)
      expect(store.record).toEqual({
        attemptedAt: START + LATEST_VERSION_FIRST_CHECK_DELAY_MS,
        failures: 0,
      })
      expect(changes).toEqual([])
    })
  })

  describe('storage', () => {
    it('sends no request whose attempt it cannot record, and tries again hours later', async () => {
      const { time, net, store, service } = setup()
      store.failWrites = true
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      expect(net.fetch).not.toHaveBeenCalled()
      expect(time.nextAt).toBe(time.now + LATEST_VERSION_RETRY_DELAYS_MS[0]!)

      store.failWrites = false
      net.answer(() => document('1.0.14'))
      await time.advance(LATEST_VERSION_RETRY_DELAYS_MS[0]!)
      expect(net.fetch).toHaveBeenCalledOnce()
      expect(service.getStatus().latestVersion).toBe('1.0.14')
    })

    it('offers nothing while the record cannot be read', () => {
      const { make, store } = setup()
      store.get = () => {
        throw new Error('preferences not loaded')
      }
      expect(make().getStatus()).toEqual({ latestVersion: null, updateAvailable: false })
    })

    it('does not bring back a record cleared while its request ran', async () => {
      const { time, net, store, service } = setup({
        record: {
          attemptedAt: START - 2 * DAY,
          failures: 3,
          version: '1.0.14',
          answeredAt: START - 3 * DAY,
        },
      })
      const held = net.hold()
      service.start()
      await time.advance(LATEST_VERSION_FIRST_CHECK_DELAY_MS)
      store.record = undefined
      held.release(notFound())
      await flush()
      expect(store.record).toEqual({ attemptedAt: time.now, failures: 1 })
      expect(service.getStatus()).toEqual({ latestVersion: null, updateAvailable: false })
    })
  })
})
