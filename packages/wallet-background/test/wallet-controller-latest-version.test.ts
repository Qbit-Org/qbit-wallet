import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BUS_EVENTS, BUS_METHODS } from '@qbit/wallet-shared'

import { getUiControllerMethod } from '../src/controllers/ui-access'
import { WalletController } from '../src/controllers/wallet'
import { preferenceService } from '../src/services'
import { LATEST_VERSION_FIRST_CHECK_DELAY_MS } from '../src/services/latestVersion'
import { bgEventBus } from '../src/utils/eventBus'
import type { LatestVersionFetch } from '../src/utils/latest-version-fetch'

// The latest-version check through the wallet controller and the UI port:
// the preferences and the event bus are the real ones; the request, the
// timers and the jitter are injected.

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

function document(version: string): Response {
  return new Response(JSON.stringify({ schema: 1, extension: { version } }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

let disk: DiskAdapter
let broadcasts: Array<{ method: string; params: unknown }>
const recordBroadcast = (message: { method: string; params: unknown }) => {
  broadcasts.push(message)
}

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 14, 12) })
  disk = new DiskAdapter()
  await preferenceService.init({ storage: disk as any, logger })
  broadcasts = []
  bgEventBus.addEventListener(BUS_EVENTS.broadcastToUI, recordBroadcast)
})

afterEach(() => {
  bgEventBus.removeEventListener(BUS_EVENTS.broadcastToUI, recordBroadcast)
  vi.useRealTimers()
})

function controller(fetch: LatestVersionFetch) {
  return new WalletController({
    now: () => Date.now(),
    latestVersionCheck: {
      fetch,
      random: () => 0,
      timers: {
        setTimeout: (callback, ms) => setTimeout(callback, ms),
        clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
      },
    },
  })
}

const fromUi = (wallet: WalletController, method: string, ...params: unknown[]) =>
  getUiControllerMethod(wallet, method)(...params)

describe('getLatestVersionStatus over the UI port', () => {
  it('knows nothing, and asks nothing, before the checks start', async () => {
    const fetch = vi.fn<LatestVersionFetch>()
    const wallet = controller(fetch)

    await expect(fromUi(wallet, 'getLatestVersionStatus')).resolves.toEqual({
      latestVersion: null,
      updateAvailable: false,
    })
    await vi.advanceTimersByTimeAsync(LATEST_VERSION_FIRST_CHECK_DELAY_MS * 10)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('answers what the first check learned, keeps it with the preferences, and tells every page', async () => {
    const fetch = vi.fn<LatestVersionFetch>(async () => document('1.0.14'))
    const wallet = controller(fetch)
    wallet.startLatestVersionChecks({ installedVersion: () => '1.0.13' })
    wallet.startLatestVersionChecks({ installedVersion: () => '1.0.13' })

    await vi.advanceTimersByTimeAsync(LATEST_VERSION_FIRST_CHECK_DELAY_MS)

    expect(fetch).toHaveBeenCalledOnce()
    await expect(fromUi(wallet, 'getLatestVersionStatus')).resolves.toEqual({
      latestVersion: '1.0.14',
      updateAvailable: true,
    })
    expect(preferenceService.getLatestVersionCheck()).toMatchObject({
      failures: 0,
      version: '1.0.14',
    })
    // On disk, not only in memory: a restarted background reads it.
    expect(JSON.parse(disk.disk.get('preference')!).latestVersionCheck).toMatchObject({
      version: '1.0.14',
    })
    expect(
      broadcasts.filter(({ method }) => method === BUS_METHODS.LATEST_VERSION_CHANGED)
    ).toEqual([
      {
        method: BUS_METHODS.LATEST_VERSION_CHANGED,
        params: { latestVersion: '1.0.14', updateAvailable: true },
      },
    ])
  })

  it('offers no update once the installed version has caught up', async () => {
    const fetch = vi.fn<LatestVersionFetch>(async () => document('1.0.14'))
    const wallet = controller(fetch)
    wallet.startLatestVersionChecks({ installedVersion: () => '1.0.14' })
    await vi.advanceTimersByTimeAsync(LATEST_VERSION_FIRST_CHECK_DELAY_MS)

    await expect(fromUi(wallet, 'getLatestVersionStatus')).resolves.toEqual({
      latestVersion: '1.0.14',
      updateAvailable: false,
    })
  })

  it('keeps the version the banner was closed for and tells every page', async () => {
    const wallet = controller(vi.fn<LatestVersionFetch>())

    await fromUi(wallet, 'setSkippedVersion', '1.0.14')

    expect(preferenceService.getSkippedVersion()).toBe('1.0.14')
    await expect(fromUi(wallet, 'getSkippedVersion')).resolves.toBe('1.0.14')
    expect(
      broadcasts.filter(({ method }) => method === BUS_METHODS.SKIPPED_VERSION_CHANGED)
    ).toEqual([{ method: BUS_METHODS.SKIPPED_VERSION_CHANGED, params: '1.0.14' }])
  })

  it('keeps the wallet configuration and the version notices bundled', async () => {
    const fetch = vi.fn<LatestVersionFetch>(async () => document('1.0.14'))
    const wallet = controller(fetch)
    await expect(fromUi(wallet, 'getWalletConfig')).resolves.toEqual({
      version: '',
      statusMessage: '',
      chainTip: '',
    })
    await fromUi(wallet, 'getVersionDetail', '1.0.14')
    expect(fetch).not.toHaveBeenCalled()
  })
})
