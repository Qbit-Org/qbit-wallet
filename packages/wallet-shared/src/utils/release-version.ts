import type { LatestVersionStatus } from '../types/latest-version'

/**
 * A release version as the extension's manifest and qbit.org's latest-version
 * document write it: three dot-separated numbers with no leading zero and
 * nothing before or after, each at most 65535, the highest part Chrome
 * accepts in a manifest version.
 */
export type ReleaseVersionParts = readonly [number, number, number]

const RELEASE_VERSION = /^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})$/
const MAX_RELEASE_VERSION_PART = 65535

/** The parts of `value`, or undefined for anything that is not a release version (ReleaseVersionParts). */
export function parseReleaseVersion(value: unknown): ReleaseVersionParts | undefined {
  if (typeof value !== 'string') return undefined
  const match = RELEASE_VERSION.exec(value)
  if (!match) return undefined
  const parts = [Number(match[1]), Number(match[2]), Number(match[3])] as const
  return parts.every(part => part <= MAX_RELEASE_VERSION_PART) ? parts : undefined
}

/**
 * -1, 0 or 1 as `a` is lower than, the same as or higher than `b`, by number
 * part by part; undefined unless both are release versions.
 */
export function compareReleaseVersions(a: unknown, b: unknown): -1 | 0 | 1 | undefined {
  const left = parseReleaseVersion(a)
  const right = parseReleaseVersion(b)
  if (!left || !right) return undefined
  const difference = left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
  return difference === 0 ? 0 : difference < 0 ? -1 : 1
}

/** Whether `candidate` is a release version higher than the release version `than`; false when either is not one. */
export function isNewerReleaseVersion(candidate: unknown, than: unknown): boolean {
  return compareReleaseVersions(candidate, than) === 1
}

/** No latest version known, so no update to offer. */
export const NO_LATEST_VERSION: Readonly<LatestVersionStatus> = Object.freeze({
  latestVersion: null,
  updateAvailable: false,
})

/**
 * `value` as a LatestVersionStatus, for a page reading one from the
 * background: NO_LATEST_VERSION unless it names a release version, and an
 * update only when it says so with `true`.
 */
export function readLatestVersionStatus(value: unknown): LatestVersionStatus {
  if (typeof value !== 'object' || value === null) return { ...NO_LATEST_VERSION }
  const { latestVersion, updateAvailable } = value as Record<string, unknown>
  if (!parseReleaseVersion(latestVersion)) return { ...NO_LATEST_VERSION }
  return { latestVersion: latestVersion as string, updateAvailable: updateAvailable === true }
}
