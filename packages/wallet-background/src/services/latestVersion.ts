/**
 * The daily check for the latest released extension version.
 *
 * Once a day the background asks qbit.org for one fixed document that names
 * the latest release (fetchLatestExtensionVersion). The answer selects a
 * version string and nothing else: the banner's words and its link are in
 * the extension. Whether that version is newer than the one installed is
 * worked out at each read (getStatus) and never stored, so the update offer
 * goes away by itself once the browser has updated the extension.
 *
 * Schedule: the first request a short while after start-up, then one a day
 * with some jitter. Each attempt is recorded before its request goes, and
 * the next one is due a day after it, or sooner after failures, with a
 * growing pause (LATEST_VERSION_RETRY_DELAYS_MS), so a background that
 * restarts does not ask again early: at most one request a day once answers
 * come, and no more than four a day while they do not. In-worker timers, no
 * alarm permission: the background keeps itself running, and a restart reads
 * the record again.
 *
 * One check runs at a time; a check stopped or overtaken by a later attempt
 * publishes nothing. The latest answer replaces the one before it, even with
 * a lower version, so a mistaken announcement can be taken back. A check
 * that gets no answer keeps the last answer.
 */

import { EventEmitter } from 'eventemitter3'

import type { LatestVersionCheckRecord } from '@qbit/preference-service'
import {
  NO_LATEST_VERSION,
  isNewerReleaseVersion,
  type LatestVersionStatus,
} from '@qbit/wallet-shared'

import {
  fetchLatestExtensionVersion,
  type LatestVersionAnswer,
  type LatestVersionFetch,
} from '../utils/latest-version-fetch'

export interface LatestVersionTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** Where the check keeps its record (LatestVersionCheckRecord). */
export interface LatestVersionStore {
  /** The record as stored now; undefined when there is none or it cannot be read. */
  get(): LatestVersionCheckRecord | undefined
  /** Store `record`; resolves once it is saved, rejects when it could not be. */
  set(record: LatestVersionCheckRecord): Promise<void>
}

export interface LatestVersionServiceConfig {
  store: LatestVersionStore
  /** The version installed now, as the manifest has it. */
  installedVersion: () => string
  fetch?: LatestVersionFetch
  now?: () => number
  /** A number in [0, 1) for the jitter; Math.random by default. */
  random?: () => number
  timers?: LatestVersionTimers
  /** One line for a check that ends without an answer. */
  logger?: { info(message: string, ...details: unknown[]): void }
  timeoutMs?: number
  maxBodyBytes?: number
}

export interface LatestVersionEvents {
  /** The latest version known changed: the status as getStatus now gives it. */
  changed: (status: LatestVersionStatus) => void
}

/** The first check goes this long after start-up, plus up to LATEST_VERSION_FIRST_CHECK_JITTER_MS. */
export const LATEST_VERSION_FIRST_CHECK_DELAY_MS = 30_000
export const LATEST_VERSION_FIRST_CHECK_JITTER_MS = 30_000
/** Between two checks after an answer, plus up to LATEST_VERSION_CHECK_JITTER_MS. */
export const LATEST_VERSION_CHECK_INTERVAL_MS = 24 * 60 * 60_000
export const LATEST_VERSION_CHECK_JITTER_MS = 60 * 60_000
/**
 * The pause after the first, second, ... failed check in a row; after more
 * failures than it lists, LATEST_VERSION_CHECK_INTERVAL_MS.
 */
export const LATEST_VERSION_RETRY_DELAYS_MS: readonly number[] = [
  2 * 60 * 60_000,
  4 * 60 * 60_000,
  8 * 60 * 60_000,
  16 * 60 * 60_000,
]
/** Failures counted beyond this many change no pause, so the record keeps no more. */
const MAX_FAILURES_KEPT = LATEST_VERSION_RETRY_DELAYS_MS.length + 1

const DEFAULT_TIMERS: LatestVersionTimers = {
  setTimeout: (callback, ms): unknown => setTimeout(callback, ms),
  clearTimeout: (handle): void => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export class LatestVersionService extends EventEmitter<LatestVersionEvents> {
  private readonly store: LatestVersionStore
  private readonly installedVersion: () => string
  private readonly fetchImpl: LatestVersionFetch | undefined
  private readonly now: () => number
  private readonly random: () => number
  private readonly timers: LatestVersionTimers
  private readonly logger: LatestVersionServiceConfig['logger']
  private readonly timeoutMs: number | undefined
  private readonly maxBodyBytes: number | undefined

  private started = false
  private timer: { handle: unknown } | undefined
  private running: Promise<void> | undefined
  private abort: AbortController | undefined
  /** Moves at each stop: a check or a timer of an earlier one then publishes and schedules nothing. */
  private generation = 0

  constructor(config: LatestVersionServiceConfig) {
    super()
    this.store = config.store
    this.installedVersion = config.installedVersion
    this.fetchImpl = config.fetch
    this.now = config.now ?? Date.now
    this.random = config.random ?? Math.random
    this.timers = config.timers ?? DEFAULT_TIMERS
    this.logger = config.logger
    this.timeoutMs = config.timeoutMs
    this.maxBodyBytes = config.maxBodyBytes
  }

  /** Schedule the checks; the first one goes a short while from now. Starting again does nothing. */
  start(): void {
    if (this.started) return
    this.started = true
    const record = this.readRecord()
    const now = this.now()
    const due = record ? this.dueAfter(record, now) : now
    this.schedule(
      Math.max(due - now, 0) +
        LATEST_VERSION_FIRST_CHECK_DELAY_MS +
        this.jitter(LATEST_VERSION_FIRST_CHECK_JITTER_MS)
    )
  }

  /** Stop the checks: the timer is cleared and a request under way is abandoned, publishing nothing. */
  stop(): void {
    this.started = false
    this.generation += 1
    this.clearTimer()
    this.abort?.abort()
    this.abort = undefined
    this.running = undefined
  }

  /**
   * The latest version known, and whether it is newer than the version
   * installed now: nothing known when no answer is stored, and no update
   * when either version is not an `x.y.z` release version.
   */
  getStatus(): LatestVersionStatus {
    const latestVersion = this.readRecord()?.version
    if (latestVersion === undefined) return { ...NO_LATEST_VERSION }
    let installed: unknown
    try {
      installed = this.installedVersion()
    } catch {
      installed = undefined
    }
    return { latestVersion, updateAvailable: isNewerReleaseVersion(latestVersion, installed) }
  }

  private readRecord(): LatestVersionCheckRecord | undefined {
    try {
      return this.store.get()
    } catch {
      return undefined
    }
  }

  /**
   * When the check after `record`'s attempt is due: a day after it, or the
   * pause its failures call for, counted from now at the latest, so that a
   * clock set back cannot put it off for longer than that.
   */
  private dueAfter(record: LatestVersionCheckRecord, now: number): number {
    return Math.min(record.attemptedAt, now) + this.pauseAfter(record.failures)
  }

  private pauseAfter(failures: number): number {
    if (failures <= 0) return LATEST_VERSION_CHECK_INTERVAL_MS
    return LATEST_VERSION_RETRY_DELAYS_MS[failures - 1] ?? LATEST_VERSION_CHECK_INTERVAL_MS
  }

  private jitter(range: number): number {
    let value: number
    try {
      value = this.random()
    } catch {
      return 0
    }
    return Number.isFinite(value) && value >= 0 && value < 1 ? Math.floor(value * range) : 0
  }

  private schedule(delayMs: number): void {
    this.clearTimer()
    const generation = this.generation
    const timer = {
      handle: this.timers.setTimeout(() => {
        if (this.timer === timer) this.timer = undefined
        if (generation === this.generation) void this.check()
      }, delayMs),
    }
    this.timer = timer
  }

  private clearTimer(): void {
    if (!this.timer) return
    this.timers.clearTimeout(this.timer.handle)
    this.timer = undefined
  }

  /** One check, unless one is under way already. Never rejects. */
  private check(): Promise<void> {
    if (this.running) return this.running
    const run: Promise<void> = this.runCheck()
      .catch((error: unknown) => {
        this.logger?.info('[LatestVersion] the check stopped', {
          name: (error as { name?: unknown } | null)?.name,
        })
      })
      .finally(() => {
        if (this.running === run) this.running = undefined
      })
    this.running = run
    return run
  }

  private async runCheck(): Promise<void> {
    const generation = this.generation
    const startedAt = this.now()
    const previous = this.readRecord()

    // The attempt is on disk before its request goes: a background that
    // stops while it runs does not ask again before the attempt's pause.
    // No record, no request.
    const attempt: LatestVersionCheckRecord = {
      ...(previous ?? { failures: 0 }),
      attemptedAt: startedAt,
    }
    try {
      await this.store.set(attempt)
    } catch {
      if (generation !== this.generation) return
      this.logger?.info('[LatestVersion] the attempt could not be recorded, so no request was sent')
      this.scheduleNext(Math.min((previous?.failures ?? 0) + 1, MAX_FAILURES_KEPT))
      return
    }
    if (generation !== this.generation) return

    const abort = new AbortController()
    this.abort = abort
    let answer: LatestVersionAnswer
    try {
      answer = await fetchLatestExtensionVersion({
        ...(this.fetchImpl ? { fetch: this.fetchImpl } : {}),
        ...(this.timeoutMs !== undefined ? { timeoutMs: this.timeoutMs } : {}),
        ...(this.maxBodyBytes !== undefined ? { maxBodyBytes: this.maxBodyBytes } : {}),
        timers: this.timers,
        signal: abort.signal,
      })
    } finally {
      if (this.abort === abort) this.abort = undefined
    }

    // Published only by the latest check: not after a stop, and not over
    // the record of an attempt that began after this one. That record then
    // decides when the next check goes, as it does at start-up: the timer
    // that started this check is spent, and the checks must not stop.
    if (generation !== this.generation) return
    const current = this.readRecord()
    if (current && current.attemptedAt > startedAt) {
      const now = this.now()
      this.schedule(
        Math.max(this.dueAfter(current, now) - now, 0) + this.jitter(LATEST_VERSION_CHECK_JITTER_MS)
      )
      return
    }

    const before = this.getStatus().latestVersion
    // A record cleared while the request ran (a wallet reset) is not brought back.
    const base: LatestVersionCheckRecord = current ?? { attemptedAt: startedAt, failures: 0 }
    const next: LatestVersionCheckRecord = answer.ok
      ? { attemptedAt: startedAt, failures: 0, version: answer.version, answeredAt: this.now() }
      : {
          attemptedAt: startedAt,
          failures: Math.min(base.failures + 1, MAX_FAILURES_KEPT),
          ...(base.version !== undefined && base.answeredAt !== undefined
            ? { version: base.version, answeredAt: base.answeredAt }
            : {}),
        }
    let saved = true
    try {
      await this.store.set(next)
    } catch {
      saved = false
    }
    if (!answer.ok || !saved) {
      this.logger?.info(
        `[LatestVersion] ${answer.ok ? 'answered' : `no answer (${answer.reason})`}${
          saved ? '' : '; the result could not be saved'
        }`
      )
    }
    if (generation !== this.generation) return
    this.scheduleNext(next.failures)

    const status = this.getStatus()
    if (status.latestVersion !== before) this.emit('changed', status)
  }

  private scheduleNext(failures: number): void {
    this.schedule(this.pauseAfter(failures) + this.jitter(LATEST_VERSION_CHECK_JITTER_MS))
  }
}
