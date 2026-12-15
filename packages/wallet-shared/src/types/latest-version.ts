/**
 * What the wallet knows of the latest released extension version, as the
 * background answers `getLatestVersionStatus`. The background takes the
 * latest version from qbit.org once a day (LATEST_VERSION_URL); whether it is
 * newer than the version installed now is worked out at each read, never
 * stored, so the answer changes by itself once the extension updates.
 */
export interface LatestVersionStatus {
  /**
   * The latest release qbit.org announced at the last check that got an
   * answer, as `x.y.z`; null while no check has had one.
   */
  latestVersion: string | null
  /** `latestVersion` is newer than the version installed now. */
  updateAvailable: boolean
}
