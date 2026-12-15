import { describe, expect, it } from 'vitest'

import {
  LATEST_VERSION_URL,
  NO_LATEST_VERSION,
  CHROME_WEB_STORE_LISTING_URL,
  compareReleaseVersions,
  isNewerReleaseVersion,
  parseReleaseVersion,
  readLatestVersionStatus,
} from '../src'

describe('parseReleaseVersion', () => {
  it.each([
    ['0.0.0', [0, 0, 0]],
    ['1.0.13', [1, 0, 13]],
    ['1.0.14', [1, 0, 14]],
    ['10.20.30', [10, 20, 30]],
    ['65535.65535.65535', [65535, 65535, 65535]],
  ])('reads %s', (value, parts) => {
    expect(parseReleaseVersion(value)).toEqual(parts)
  })

  it.each([
    ['a missing value', undefined],
    ['null', null],
    ['a number', 1.014],
    ['an array', [1, 0, 14]],
    ['an object', { major: 1 }],
    ['the empty string', ''],
    ['two parts', '1.0'],
    ['four parts', '1.0.14.0'],
    ['an empty part', '1..14'],
    ['a leading zero', '1.0.014'],
    ['a leading zero of a first part', '01.0.0'],
    ['a prefix', 'v1.0.14'],
    ['a suffix', '1.0.14-beta'],
    ['build metadata', '1.0.14+1'],
    ['a leading space', ' 1.0.14'],
    ['a trailing newline', '1.0.14\n'],
    ['a sign', '+1.0.14'],
    ['a negative part', '1.-1.14'],
    ['an exponent', '1e3.0.0'],
    ['a decimal part', '1.0.1.5'],
    ['non-ASCII digits', '١.٠.١٤'],
    ['full-width digits', '１.０.１４'],
    ['a part above 65535', '1.0.65536'],
    ['a first part above 65535', '65536.0.0'],
    ['a six-digit part', '1.0.100000'],
    ['an oversized string', `${'9'.repeat(400)}.0.0`],
  ])('refuses %s', (_label, value) => {
    expect(parseReleaseVersion(value)).toBeUndefined()
  })
})

describe('compareReleaseVersions', () => {
  it('compares part by part, by number rather than as text', () => {
    expect(compareReleaseVersions('1.0.14', '1.0.13')).toBe(1)
    expect(compareReleaseVersions('1.0.13', '1.0.14')).toBe(-1)
    expect(compareReleaseVersions('1.0.14', '1.0.14')).toBe(0)
    expect(compareReleaseVersions('1.0.10', '1.0.9')).toBe(1)
    expect(compareReleaseVersions('1.10.0', '1.9.99')).toBe(1)
    expect(compareReleaseVersions('2.0.0', '1.65535.65535')).toBe(1)
    expect(compareReleaseVersions('0.0.1', '0.0.0')).toBe(1)
  })

  it('has no answer unless both sides are release versions', () => {
    expect(compareReleaseVersions('1.0.14', '')).toBeUndefined()
    expect(compareReleaseVersions('', '1.0.14')).toBeUndefined()
    expect(compareReleaseVersions('1.0.14', '1.0.14.0')).toBeUndefined()
    expect(compareReleaseVersions('1.0.65536', '1.0.0')).toBeUndefined()
  })
})

describe('isNewerReleaseVersion', () => {
  it('is true only for a release version above another one', () => {
    expect(isNewerReleaseVersion('1.0.14', '1.0.13')).toBe(true)
    expect(isNewerReleaseVersion('1.0.13', '1.0.13')).toBe(false)
    expect(isNewerReleaseVersion('1.0.12', '1.0.13')).toBe(false)
    expect(isNewerReleaseVersion('1.0.14', '1.0')).toBe(false)
    expect(isNewerReleaseVersion('1.0.14', undefined)).toBe(false)
    expect(isNewerReleaseVersion('v1.0.14', '1.0.13')).toBe(false)
  })
})

describe('readLatestVersionStatus', () => {
  it('keeps a status that names a release version', () => {
    expect(readLatestVersionStatus({ latestVersion: '1.0.14', updateAvailable: true })).toEqual({
      latestVersion: '1.0.14',
      updateAvailable: true,
    })
    expect(readLatestVersionStatus({ latestVersion: '1.0.13', updateAvailable: false })).toEqual({
      latestVersion: '1.0.13',
      updateAvailable: false,
    })
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', '1.0.14'],
    ['no version', { updateAvailable: true }],
    ['a malformed version', { latestVersion: 'v1.0.14', updateAvailable: true }],
  ])('reads %s as no latest version', (_label, value) => {
    expect(readLatestVersionStatus(value)).toEqual(NO_LATEST_VERSION)
  })

  it('offers an update only when the status says so with true', () => {
    expect(readLatestVersionStatus({ latestVersion: '1.0.14', updateAvailable: 'yes' })).toEqual({
      latestVersion: '1.0.14',
      updateAvailable: false,
    })
  })
})

describe('the bundled update URLs', () => {
  it('fetches one fixed document from qbit.org and sends the user to the store listing', () => {
    const url = new URL(LATEST_VERSION_URL)
    expect(url.href).toBe('https://qbit.org/wallet/version.json')
    expect(url.search).toBe('')
    expect(CHROME_WEB_STORE_LISTING_URL).toBe(
      'https://chromewebstore.google.com/detail/qbit-wallet/cokokejgpemlpcpgkogdefcifipdpbhm'
    )
    // The link is on an origin qbit.org does not serve: a document qbit.org
    // controls names a version, never the page the update links open.
    expect(new URL(CHROME_WEB_STORE_LISTING_URL).origin).not.toBe(url.origin)
    expect(new URL(CHROME_WEB_STORE_LISTING_URL).hostname.endsWith('qbit.org')).toBe(false)
  })
})
