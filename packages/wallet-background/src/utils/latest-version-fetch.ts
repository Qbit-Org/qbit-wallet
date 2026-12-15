/**
 * The one request of the latest-version check: a plain GET of the fixed
 * document on qbit.org that names the latest released extension version.
 *
 * It carries nothing of the wallet: no query string, no header of its own (so
 * the browser sends it without a CORS preflight), no credentials or cookies,
 * no referrer, and no cached copy is used. Redirects are refused. One deadline
 * covers the headers and the whole body, and the body is read up to a small
 * cap. Anything but the expected document is "no answer", with a fixed
 * reason, and nothing here throws.
 *
 * Expected document (`Content-Type: application/json`):
 *   { "schema": 1, "extension": { "version": "x.y.z" } }
 * `schema` is the integer 1: later additions are new keys, which are ignored,
 * and a breaking change raises the number, which this reader refuses.
 */

import { LATEST_VERSION_URL, parseReleaseVersion } from '@qbit/wallet-shared'

export type LatestVersionFetch = (input: string, init?: RequestInit) => Promise<Response>

/** Why a check got no answer: fixed values, never taken from the response. */
export type LatestVersionNoAnswer =
  | 'network_error'
  | 'timeout'
  | 'aborted'
  | 'redirect'
  | 'http_status'
  | 'content_type'
  | 'oversized'
  | 'malformed'
  | 'schema'
  | 'version'

export type LatestVersionAnswer =
  | { ok: true; version: string }
  | { ok: false; reason: LatestVersionNoAnswer }

export interface LatestVersionFetchOptions {
  fetch?: LatestVersionFetch
  /** The one deadline for the headers and the whole body. */
  timeoutMs?: number
  /** The most body bytes read; a longer body is no answer. */
  maxBodyBytes?: number
  /** Ends the request early: the answer is then `aborted`. */
  signal?: AbortSignal
  /** Timers for the deadline; the global ones by default. */
  timers?: {
    setTimeout(callback: () => void, ms: number): unknown
    clearTimeout(handle: unknown): void
  }
}

export const LATEST_VERSION_TIMEOUT_MS = 10_000
/** The expected document is under 100 bytes; a few KB leave room for added keys. */
export const LATEST_VERSION_MAX_BODY_BYTES = 4_096
/** The schema this version reads. */
export const LATEST_VERSION_SCHEMA = 1

const DEFAULT_TIMERS = {
  setTimeout: (callback: () => void, ms: number): unknown => setTimeout(callback, ms),
  clearTimeout: (handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

class Stop extends Error {
  constructor(readonly reason: 'timeout' | 'aborted') {
    super(reason)
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Whether `response` is the fixed URL itself, not a redirect or another document. */
function isRedirect(response: Response): boolean {
  if (response.type === 'opaqueredirect' || response.redirected === true) return true
  if (response.status >= 300 && response.status < 400) return true
  // A fetch made with `redirect: 'manual'` never follows one, but a response
  // that says it came from another URL is not the document either.
  return (
    typeof response.url === 'string' && response.url !== '' && response.url !== LATEST_VERSION_URL
  )
}

function isJsonContentType(value: string | null): boolean {
  if (value === null) return false
  const mediaType = (value.split(';', 1)[0] ?? '').trim().toLowerCase()
  return mediaType === 'application/json'
}

/**
 * The body as UTF-8 text, or `oversized` past `maxBytes`. `stopped` settles
 * when the deadline passes or the caller aborts; the reader is cancelled then.
 */
async function readBody(
  response: Response,
  maxBytes: number,
  stopped: Promise<never>
): Promise<{ text: string } | { oversized: true } | { malformed: true }> {
  const declared = response.headers.get('content-length')
  if (declared !== null) {
    const length = Number(declared)
    if (Number.isFinite(length) && length > maxBytes) return { oversized: true }
  }
  const body = response.body
  if (!body || typeof body.getReader !== 'function') {
    // No stream to read in steps (a test double): read it whole, under the same deadline.
    const text = await Promise.race([response.text(), stopped])
    return new TextEncoder().encode(text).byteLength > maxBytes ? { oversized: true } : { text }
  }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), stopped])
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) return { oversized: true }
      chunks.push(value)
    }
  } finally {
    // Cancel what is left of a body not read to its end (over the cap, past
    // the deadline, aborted); a finished one is already closed.
    void reader.cancel().catch(() => undefined)
    try {
      reader.releaseLock()
    } catch {
      // A read still pending keeps the lock until the cancel settles it.
    }
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  } catch {
    return { malformed: true }
  }
}

/** The release version the document names, or why it names none. */
export function readLatestVersionDocument(text: string): LatestVersionAnswer {
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (!isPlainRecord(document)) return { ok: false, reason: 'malformed' }
  if (document['schema'] !== LATEST_VERSION_SCHEMA) return { ok: false, reason: 'schema' }
  const extension = document['extension']
  const version = isPlainRecord(extension) ? extension['version'] : undefined
  if (!parseReleaseVersion(version)) return { ok: false, reason: 'version' }
  return { ok: true, version: version as string }
}

/**
 * Ask qbit.org for the latest released extension version. Resolves with the
 * version, or with why there is none; never rejects. The deadline, the
 * abort controller and the body reader are released whichever way it ends.
 */
export async function fetchLatestExtensionVersion(
  options: LatestVersionFetchOptions = {}
): Promise<LatestVersionAnswer> {
  const fetchImpl =
    options.fetch ??
    (typeof globalThis.fetch === 'function'
      ? (globalThis.fetch.bind(globalThis) as LatestVersionFetch)
      : undefined)
  if (!fetchImpl) return { ok: false, reason: 'network_error' }
  if (options.signal?.aborted) return { ok: false, reason: 'aborted' }
  const timeoutMs = options.timeoutMs ?? LATEST_VERSION_TIMEOUT_MS
  const maxBodyBytes = options.maxBodyBytes ?? LATEST_VERSION_MAX_BODY_BYTES
  const timers = options.timers ?? DEFAULT_TIMERS

  const controller = new AbortController()
  let stop: (reason: Stop) => void = () => undefined
  // Settles once, at the deadline or the caller's abort: every wait below
  // races it, so a fetch or a body that ignores the abort cannot hold the
  // check past the deadline.
  const stopped = new Promise<never>((_resolve, reject) => {
    stop = (reason): void => {
      controller.abort()
      reject(reason)
    }
  })
  stopped.catch(() => undefined)
  const timer = timers.setTimeout(() => stop(new Stop('timeout')), timeoutMs)
  const onAbort = (): void => stop(new Stop('aborted'))
  options.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    let response: Response
    try {
      response = await Promise.race([
        fetchImpl(LATEST_VERSION_URL, {
          method: 'GET',
          mode: 'cors',
          redirect: 'manual',
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        }),
        stopped,
      ])
    } catch (error) {
      if (error instanceof Stop) return { ok: false, reason: error.reason }
      return { ok: false, reason: 'network_error' }
    }

    if (isRedirect(response)) return { ok: false, reason: 'redirect' }
    if (response.status !== 200) return { ok: false, reason: 'http_status' }
    if (!isJsonContentType(response.headers.get('content-type'))) {
      return { ok: false, reason: 'content_type' }
    }

    let body: Awaited<ReturnType<typeof readBody>>
    try {
      body = await readBody(response, maxBodyBytes, stopped)
    } catch (error) {
      if (error instanceof Stop) return { ok: false, reason: error.reason }
      return { ok: false, reason: 'network_error' }
    }
    if ('oversized' in body) return { ok: false, reason: 'oversized' }
    if ('malformed' in body) return { ok: false, reason: 'malformed' }
    return readLatestVersionDocument(body.text)
  } finally {
    timers.clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
    // Whatever is still open of the request goes with it.
    controller.abort()
  }
}
