import { describe, expect, it } from 'vitest'

import { BaseProxyStorageAdapter } from '@qbit/wallet-storage'
import { PreferenceService, readLatestVersionCheck } from '../src/preference-service'
import {
  RELEASES,
  answeredLatestVersionCheck,
  readReleaseStorage,
} from '../../../tests/fixtures/release-storage/release-storage'

// chrome.storage.local hands out copies, and keeps copies of what it is given.
class DumpStorage extends BaseProxyStorageAdapter {
  constructor(readonly values: Record<string, unknown>) {
    super()
  }

  async get(key: string): Promise<any> {
    return structuredClone(this.values[key])
  }

  async set(key: string, value: any): Promise<void> {
    this.values[key] = structuredClone(value)
  }
}

const logger = { debug() {}, info() {}, warn() {}, error() {} }

async function load(values: Record<string, unknown>) {
  const storage = new DumpStorage(values)
  const service = new PreferenceService()
  await service.init({ storage, logger })
  return { service, storage }
}

const ANSWERED = { attemptedAt: 1_000, failures: 0, version: '1.0.14', answeredAt: 1_200 }

describe('readLatestVersionCheck', () => {
  it('copies a record this version writes, with or without an answer', () => {
    expect(readLatestVersionCheck(ANSWERED)).toEqual(ANSWERED)
    expect(readLatestVersionCheck(ANSWERED)).not.toBe(ANSWERED)
    expect(readLatestVersionCheck({ attemptedAt: 0, failures: 3 })).toEqual({
      attemptedAt: 0,
      failures: 3,
    })
  })

  it('leaves out fields it does not know', () => {
    expect(
      readLatestVersionCheck({ ...ANSWERED, outdated: true, url: 'https://example.test' })
    ).toEqual(ANSWERED)
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an array', [ANSWERED]],
    ['a string', '1.0.14'],
    ['no attempt time', { failures: 0 }],
    ['a negative attempt time', { attemptedAt: -1, failures: 0 }],
    ['an infinite attempt time', { attemptedAt: Infinity, failures: 0 }],
    ['a NaN attempt time', { attemptedAt: NaN, failures: 0 }],
    ['an attempt time as text', { attemptedAt: '1000', failures: 0 }],
    ['no failure count', { attemptedAt: 1_000 }],
    ['a fractional failure count', { attemptedAt: 1_000, failures: 1.5 }],
    ['a negative failure count', { attemptedAt: 1_000, failures: -1 }],
  ])('reads %s as no record', (_label, value) => {
    expect(readLatestVersionCheck(value)).toBeUndefined()
  })

  it.each([
    ['a malformed version', { ...ANSWERED, version: 'v1.0.14' }],
    ['a version part above 65535', { ...ANSWERED, version: '1.0.65536' }],
    ['an empty version', { ...ANSWERED, version: '' }],
    ['a version without its time', { attemptedAt: 1_000, failures: 0, version: '1.0.14' }],
    ['a time without its version', { attemptedAt: 1_000, failures: 0, answeredAt: 1_200 }],
  ])('keeps the attempt and drops %s', (_label, value) => {
    expect(readLatestVersionCheck(value)).toEqual({ attemptedAt: 1_000, failures: 0 })
  })
})

describe('the latest-version check record in the preferences', () => {
  it('is saved and read back by a new start', async () => {
    const values: Record<string, unknown> = {}
    const first = await load(values)
    expect(first.service.getLatestVersionCheck()).toBeUndefined()

    first.service.setLatestVersionCheck(ANSWERED)
    await first.service.persist()

    const second = await load(values)
    expect(second.service.getLatestVersionCheck()).toEqual(ANSWERED)
  })

  it('is removed by a record that cannot be read, and by none', async () => {
    const { service } = await load({})
    service.setLatestVersionCheck(ANSWERED)
    service.setLatestVersionCheck({ attemptedAt: -5, failures: 0 })
    expect(service.getLatestVersionCheck()).toBeUndefined()

    service.setLatestVersionCheck(ANSWERED)
    service.setLatestVersionCheck(undefined)
    expect(service.getLatestVersionCheck()).toBeUndefined()
  })

  it('drops a stored value this version cannot read when it loads, and keeps the rest', async () => {
    const values: Record<string, unknown> = {
      preference: { locale: 'fr', latestVersionCheck: { attemptedAt: 'yesterday', failures: 0 } },
    }
    const { service, storage } = await load(values)
    expect(service.getLatestVersionCheck()).toBeUndefined()
    expect(service.getLocale()).toBe('fr')
    await service.persist()
    expect(storage.values['preference']).not.toHaveProperty('latestVersionCheck')
  })

  it('normalizes a stored record when it loads', async () => {
    const values: Record<string, unknown> = {
      preference: { latestVersionCheck: { ...ANSWERED, version: '01.0.14', extra: 1 } },
    }
    const { service, storage } = await load(values)
    expect(service.getLatestVersionCheck()).toEqual({ attemptedAt: 1_000, failures: 0 })
    await service.persist()
    expect((storage.values['preference'] as Record<string, unknown>)['latestVersionCheck']).toEqual(
      {
        attemptedAt: 1_000,
        failures: 0,
      }
    )
  })

  it('is gone after a reset of the preferences', async () => {
    const { service } = await load({})
    service.setLatestVersionCheck(ANSWERED)
    await service.resetAllData({ keep: ['locale', 'themeMode'] })
    expect(service.getLatestVersionCheck()).toBeUndefined()
  })
})

describe('the guard against a fixture that reached qbit.org', () => {
  it('finds the version of an answered check, and nothing in an attempt alone', () => {
    expect(answeredLatestVersionCheck({ preference: { latestVersionCheck: ANSWERED } })).toBe(
      '1.0.14'
    )
    expect(
      answeredLatestVersionCheck({
        preference: { latestVersionCheck: { attemptedAt: 1, failures: 1 } },
      })
    ).toBeUndefined()
    expect(answeredLatestVersionCheck({ preference: {} })).toBeUndefined()
    expect(answeredLatestVersionCheck({})).toBeUndefined()
  })
})

describe.each(RELEASES)('preferences stored by %s', release => {
  it('hold no answer of a latest-version check, which would come from the real qbit.org', () => {
    expect(answeredLatestVersionCheck(readReleaseStorage(release).storage)).toBeUndefined()
  })

  it('load with no latest-version check record, add none, and take one afterwards', async () => {
    const dump = readReleaseStorage(release)
    const { service, storage } = await load(dump.storage)

    expect(service.getLatestVersionCheck()).toBeUndefined()
    await service.persist()
    expect(storage.values['preference']).not.toHaveProperty('latestVersionCheck')

    service.setLatestVersionCheck(ANSWERED)
    await service.persist()
    const again = await load(storage.values)
    expect(again.service.getLatestVersionCheck()).toEqual(ANSWERED)
    expect(again.service.getChainType()).toBe(dump.wallet.settings.chainType)
  })
})
