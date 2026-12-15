import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  LATEST_VERSION_MAX_BODY_BYTES,
  LATEST_VERSION_TIMEOUT_MS,
  fetchLatestExtensionVersion,
  type LatestVersionFetch,
} from '../src/utils/latest-version-fetch'

const URL_ = 'https://qbit.org/wallet/version.json'
const DOCUMENT = { schema: 1, extension: { version: '1.0.14' } }

/** Timers the test runs by hand, counting what is still set. */
class ManualTimers {
  now = 0
  private next = 1
  private readonly pending = new Map<number, { at: number; callback: () => void }>()

  setTimeout = (callback: () => void, ms: number): unknown => {
    const handle = this.next++
    this.pending.set(handle, { at: this.now + ms, callback })
    return handle
  }

  clearTimeout = (handle: unknown): void => {
    this.pending.delete(handle as number)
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

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

/** A body the test feeds by hand; `cancelled` says whether the reader gave it up. */
function streamedBody() {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const state = { cancelled: false }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      source = controller
    },
    cancel() {
      state.cancelled = true
    },
  })
  return {
    stream,
    state,
    push: (text: string | Uint8Array) =>
      source.enqueue(typeof text === 'string' ? new TextEncoder().encode(text) : text),
    close: () => source.close(),
  }
}

/** One check with an injected fetch that answers `response`. */
async function check(response: Response | (() => Promise<Response>)) {
  const fetch = vi.fn<LatestVersionFetch>(async () =>
    typeof response === 'function' ? response() : response
  )
  const answer = await fetchLatestExtensionVersion({ fetch })
  return { answer, fetch }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchLatestExtensionVersion', () => {
  it('reads the version of the expected document', async () => {
    const { answer } = await check(json(DOCUMENT))
    expect(answer).toEqual({ ok: true, version: '1.0.14' })
  })

  it('sends one plain GET of the fixed URL: no query, headers, body, credentials, referrer or cache', async () => {
    const globalFetch = vi.fn()
    vi.stubGlobal('fetch', globalFetch)
    const { fetch } = await check(json(DOCUMENT))

    expect(globalFetch).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe(URL_)
    expect(new URL(url).search).toBe('')
    expect(init).toEqual({
      method: 'GET',
      mode: 'cors',
      redirect: 'manual',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: expect.any(AbortSignal),
    })
    expect(init).not.toHaveProperty('headers')
    expect(init).not.toHaveProperty('body')
  })

  it('ignores keys it does not know, and takes a JSON type with parameters', async () => {
    const { answer } = await check(
      json(
        {
          schema: 1,
          extension: { version: '1.0.15', url: 'https://evil.example', notes: 'Update now!' },
          wallet: { version: '9.9.9' },
          message: 'ignored',
        },
        { headers: { 'Content-Type': 'Application/JSON; charset=utf-8' } }
      )
    )
    expect(answer).toEqual({ ok: true, version: '1.0.15' })
  })

  it.each([
    ['204', 204],
    ['404', 404],
    ['500', 500],
    ['503', 503],
  ])('has no answer for a %s status', async (_label, status) => {
    const { answer } = await check(
      new Response(status === 204 ? null : JSON.stringify(DOCUMENT), {
        status,
        headers: { 'content-type': 'application/json' },
      })
    )
    expect(answer).toEqual({ ok: false, reason: 'http_status' })
  })

  it.each([
    [
      'a redirect status',
      () => new Response(null, { status: 301, headers: { location: 'https://evil.example/' } }),
    ],
    [
      'an opaque redirect',
      () => Object.defineProperty(json(DOCUMENT), 'type', { value: 'opaqueredirect' }),
    ],
    [
      'a followed redirect',
      () => Object.defineProperty(json(DOCUMENT), 'redirected', { value: true }),
    ],
    [
      'an answer from another URL',
      () =>
        Object.defineProperty(json(DOCUMENT), 'url', {
          value: 'https://qbit.org/wallet/other.json',
        }),
    ],
  ])('refuses %s', async (_label, response) => {
    const { answer } = await check(response())
    expect(answer).toEqual({ ok: false, reason: 'redirect' })
  })

  it('takes an answer that names the fixed URL itself', async () => {
    const response = Object.defineProperty(json(DOCUMENT), 'url', { value: URL_ })
    const { answer } = await check(response)
    expect(answer).toEqual({ ok: true, version: '1.0.14' })
  })

  it.each([
    ['no content type', undefined],
    ['text/html', 'text/html'],
    ['text/plain', 'text/plain'],
    ['a JSON-like type', 'application/json-patch+json'],
    ['application/javascript', 'application/javascript'],
  ])('has no answer for %s', async (_label, contentType) => {
    const response = new Response(JSON.stringify(DOCUMENT), { status: 200 })
    response.headers.delete('content-type')
    if (contentType) response.headers.set('content-type', contentType)
    const { answer } = await check(response)
    expect(answer).toEqual({ ok: false, reason: 'content_type' })
  })

  it.each([
    ['an empty body', ''],
    ['malformed JSON', '{"schema":1,'],
    ['an HTML page', '<html>not found</html>'],
    ['an array', '[1]'],
    ['null', 'null'],
    ['a string', '"1.0.14"'],
    ['a number', '1'],
  ])('has no answer for %s', async (_label, body) => {
    const { answer } = await check(json(body))
    expect(answer).toEqual({ ok: false, reason: 'malformed' })
  })

  it('has no answer for a body that is not UTF-8', async () => {
    const bytes = new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d])
    const { answer } = await check(
      new Response(bytes, { status: 200, headers: { 'content-type': 'application/json' } })
    )
    expect(answer).toEqual({ ok: false, reason: 'malformed' })
  })

  it.each([
    ['no schema', { extension: { version: '1.0.14' } }],
    ['schema 2', { schema: 2, extension: { version: '1.0.14' } }],
    ['schema 0', { schema: 0, extension: { version: '1.0.14' } }],
    ['schema as text', { schema: '1', extension: { version: '1.0.14' } }],
    ['schema true', { schema: true, extension: { version: '1.0.14' } }],
  ])('refuses a document with %s', async (_label, document) => {
    const { answer } = await check(json(document))
    expect(answer).toEqual({ ok: false, reason: 'schema' })
  })

  it.each([
    ['no extension', { schema: 1 }],
    ['an extension that is not an object', { schema: 1, extension: '1.0.14' }],
    ['an extension array', { schema: 1, extension: ['1.0.14'] }],
    ['no version', { schema: 1, extension: {} }],
    ['an empty version', { schema: 1, extension: { version: '' } }],
    ['a numeric version', { schema: 1, extension: { version: 1.014 } }],
    ['two parts', { schema: 1, extension: { version: '1.0' } }],
    ['four parts', { schema: 1, extension: { version: '1.0.14.1' } }],
    ['a prefix', { schema: 1, extension: { version: 'v1.0.14' } }],
    ['a suffix', { schema: 1, extension: { version: '1.0.14-rc1' } }],
    ['a leading zero', { schema: 1, extension: { version: '1.0.014' } }],
    ['a part above 65535', { schema: 1, extension: { version: '1.0.65536' } }],
    ['spaces', { schema: 1, extension: { version: ' 1.0.14 ' } }],
    ['markup', { schema: 1, extension: { version: '<b>1.0.14</b>' } }],
  ])('refuses a document with %s', async (_label, document) => {
    const { answer } = await check(json(document))
    expect(answer).toEqual({ ok: false, reason: 'version' })
  })

  it('takes the highest part Chrome accepts', async () => {
    const { answer } = await check(json({ schema: 1, extension: { version: '65535.65535.65535' } }))
    expect(answer).toEqual({ ok: true, version: '65535.65535.65535' })
  })

  it('has no answer for a network failure, and never rejects', async () => {
    const fetch = vi.fn<LatestVersionFetch>(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(fetchLatestExtensionVersion({ fetch })).resolves.toEqual({
      ok: false,
      reason: 'network_error',
    })
  })

  it('has no answer for a body that fails while it is read', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new TypeError('network error'))
      },
    })
    const { answer } = await check(
      new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
    )
    expect(answer).toEqual({ ok: false, reason: 'network_error' })
  })

  describe('body cap', () => {
    it('refuses a declared length over the cap without reading the body', async () => {
      const body = streamedBody()
      const response = new Response(body.stream, {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'content-length': String(LATEST_VERSION_MAX_BODY_BYTES + 1),
        },
      })
      const { answer } = await check(response)
      expect(answer).toEqual({ ok: false, reason: 'oversized' })
    })

    it('stops reading a streamed body past the cap and cancels it', async () => {
      const body = streamedBody()
      const response = new Response(body.stream, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
      const fetch = vi.fn<LatestVersionFetch>(async () => response)
      const answer = fetchLatestExtensionVersion({ fetch })
      body.push(`{"schema":1,"extension":{"version":"1.0.14"},"pad":"`)
      body.push('x'.repeat(LATEST_VERSION_MAX_BODY_BYTES))
      await expect(answer).resolves.toEqual({ ok: false, reason: 'oversized' })
      await flush()
      expect(body.state.cancelled).toBe(true)
    })

    it('reads a body of exactly the cap', async () => {
      const prefix = '{"schema":1,"extension":{"version":"1.0.14"},"pad":"'
      const text = `${prefix}${'x'.repeat(LATEST_VERSION_MAX_BODY_BYTES - prefix.length - 2)}"}`
      expect(new TextEncoder().encode(text).byteLength).toBe(LATEST_VERSION_MAX_BODY_BYTES)
      const { answer } = await check(json(text))
      expect(answer).toEqual({ ok: true, version: '1.0.14' })
    })
  })

  describe('deadline', () => {
    it('ends a request that never answers, even one that ignores the abort', async () => {
      const timers = new ManualTimers()
      let signal: AbortSignal | undefined
      const fetch = vi.fn<LatestVersionFetch>((_url, init) => {
        signal = init?.signal ?? undefined
        return new Promise<Response>(() => undefined)
      })
      let settled: unknown
      void fetchLatestExtensionVersion({ fetch, timers }).then(answer => (settled = answer))

      await timers.advance(LATEST_VERSION_TIMEOUT_MS - 1)
      expect(settled).toBeUndefined()
      await timers.advance(1)
      expect(settled).toEqual({ ok: false, reason: 'timeout' })
      expect(signal?.aborted).toBe(true)
      expect(timers.size).toBe(0)
    })

    it('is one deadline for the headers and the body: a body that stalls after the headers ends at it', async () => {
      const timers = new ManualTimers()
      const body = streamedBody()
      let answerHeaders!: (response: Response) => void
      const fetch = vi.fn<LatestVersionFetch>(
        () => new Promise<Response>(resolve => (answerHeaders = resolve))
      )
      let settled: unknown
      void fetchLatestExtensionVersion({ fetch, timers }).then(answer => (settled = answer))

      // Headers after 6 seconds, then part of the body, then nothing.
      await timers.advance(6_000)
      answerHeaders(
        new Response(body.stream, { status: 200, headers: { 'content-type': 'application/json' } })
      )
      body.push('{"schema":1,')
      await timers.advance(3_999)
      expect(settled).toBeUndefined()
      await timers.advance(1)
      expect(settled).toEqual({ ok: false, reason: 'timeout' })
      expect(body.state.cancelled).toBe(true)
      expect(timers.size).toBe(0)
    })

    it('ends a body that never ends', async () => {
      const timers = new ManualTimers()
      const body = streamedBody()
      const fetch = vi.fn<LatestVersionFetch>(
        async () =>
          new Response(body.stream, {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
      )
      let settled: unknown
      void fetchLatestExtensionVersion({ fetch, timers }).then(answer => (settled = answer))
      for (let second = 0; second < 9; second++) {
        body.push(' ')
        await timers.advance(1_000)
      }
      expect(settled).toBeUndefined()
      await timers.advance(1_000)
      expect(settled).toEqual({ ok: false, reason: 'timeout' })
      expect(body.state.cancelled).toBe(true)
    })

    it('clears its timer when the answer comes in time', async () => {
      const timers = new ManualTimers()
      const fetch = vi.fn<LatestVersionFetch>(async () => json(DOCUMENT))
      await expect(fetchLatestExtensionVersion({ fetch, timers })).resolves.toEqual({
        ok: true,
        version: '1.0.14',
      })
      expect(timers.size).toBe(0)
    })
  })

  describe('abort', () => {
    it('ends at once when the caller aborts, with the request aborted too', async () => {
      const timers = new ManualTimers()
      const caller = new AbortController()
      let signal: AbortSignal | undefined
      const fetch = vi.fn<LatestVersionFetch>((_url, init) => {
        signal = init?.signal ?? undefined
        return new Promise<Response>(() => undefined)
      })
      const answer = fetchLatestExtensionVersion({ fetch, timers, signal: caller.signal })
      await flush()
      caller.abort()
      await expect(answer).resolves.toEqual({ ok: false, reason: 'aborted' })
      expect(signal?.aborted).toBe(true)
      expect(timers.size).toBe(0)
    })

    it('sends nothing for a caller that aborted before', async () => {
      const caller = new AbortController()
      caller.abort()
      const fetch = vi.fn<LatestVersionFetch>()
      await expect(fetchLatestExtensionVersion({ fetch, signal: caller.signal })).resolves.toEqual({
        ok: false,
        reason: 'aborted',
      })
      expect(fetch).not.toHaveBeenCalled()
    })
  })
})
