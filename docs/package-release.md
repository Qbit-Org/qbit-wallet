# Package Release Flow

This document describes how to version the packages under `packages/`. It uses
Changesets for versions and changelogs, and uses the local impact script to
decide which related packages need review before release.

> **The packages are not published.** Every package under `packages/` is
> `"private": true`, and `.changeset/config.json` sets
> `privatePackages.version: true` and `privatePackages.tag: false`, so
> Changesets still bumps their versions and writes their changelogs, but
> creates no tags and `changeset publish` skips them. This project does not
> own the `@qbit` scope on npm (#289); publishing waits for an npm scope
> decision (#96). Do not remove `private` or add `publishConfig` before then.
>
> **Do not run `changeset publish`.** No workflow runs it. The SDK packages
> (`@qbit-oss/pqc`, `@qbit-oss/protocol`, `@qbit-oss/api`) are npm
> dependencies, not workspace packages: they are versioned and published from
> the `Qbit-Org` repositories, so do not add changesets for them. A wallet
> package whose SDK dependency moves gets its own changeset.
>
> The extension (`qbit-extension`) is in the Changesets `ignore` list. It is
> versioned by hand for each Chrome Web Store release, so a package bump never
> moves it.

## 1. Check Changed Packages

For current worktree changes:

```sh
pnpm affected:packages
```

For a branch-level release check against `main`:

```sh
pnpm affected:packages -- --since main
```

The script reports:

- packages changed under `packages/`
- direct dependents to check
- transitive dependents to consider
- changed files used for the report

Use the output as the review checklist. Direct dependents are the first packages
to inspect. For low-level contract packages, also inspect transitive dependents.

## 2. Decide Version Bumps

Do not mechanically copy one package's `patch`, `minor`, or `major` bump to
dependent packages. Choose each package's bump based on that package's own
public API and behavior.

| Change type | Bump |
| --- | --- |
| Bug fix, internal implementation change, dependency metadata update | `patch` |
| Non-breaking public API or behavior addition | `minor` |
| Breaking public API or behavior change | `major` |

Downstream packages usually need a release only when one of these is true:

- their code changed
- their public API or behavior changed
- their package metadata should move forward with an internal dependency update
- they need integration work for a dependency change

`wallet-background` has broad `peerDependencies`, so treat service or shared
contract changes as integration-impacting and test it when the script reports it.

## 3. Add Changesets

Create a changeset:

```sh
pnpm changeset
```

Select every package whose version should move and choose the correct bump
for each one. The generated file in `.changeset/` should explain the user-facing or
package-consumer-facing reason for the release.

For dependency-only downstream releases, use `patch` unless that downstream
package also exposes new or breaking behavior.

Changesets is configured with:

```json
"updateInternalDependencies": "patch"
```

That means packages included in the same changeset can receive patch-level
internal dependency updates when needed.

## 4. Verify Before Versioning

Run focused checks for the changed and affected packages. For broad package
changes, run the workspace-level checks. Build first, because typecheck and
some tests read the other workspace packages from their build output:

```sh
pnpm build
pnpm -r typecheck
pnpm -r test
```

If a package has special build behavior, run its package script directly. For
example, `wallet-core` uses `build:all` in `prepublishOnly`.

## 5. Apply Versions

Package versions and changelogs are applied when a release is prepared, in
the pull request that sets the extension version. No workflow applies them,
and an ordinary pull request does not run `changeset version`. On a branch
cut from `release/x.y.z`, run:

```sh
corepack pnpm release:prepare x.y.z
```

The command:

- sets the extension version in `apps/extension/package.json` and
  `apps/extension/build/_raw/manifest/_base_v3.json`;
- gives `docs/releases/release-notes.md` a `## x.y.z` heading when it has
  none;
- runs `pnpm run version-packages`, which updates package versions, internal
  dependency ranges when needed, and package changelogs, and deletes every
  changeset it applied.

It commits nothing, and it refuses a version lower than the current one
before it writes anything. Review the generated changes before committing:

```sh
git diff
```

Commit them as one change and open the pull request into `release/x.y.z`.

The `Package versions applied` check, from
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml), is required on
`main` and on release branches. It fails a pull request that changes the
extension version and would leave a changeset pending on the branch it
targets: the pull request that sets the version, and the release pull request
that brings it to `main`. A pull request that leaves the version alone passes
whatever `.changeset/` holds, and so does one that only lowers it, such as a
revert of a release's preparation. A pull request into another branch that
only brings it to the version `main` already has passes too: a back-merge
from `main` into a release branch that is not prepared yet raises that
branch's version, and the changesets the branch holds belong to its own
release.

If a changeset lands after the version was set, the release pull request
fails the check. Run the command again with the same version: it leaves the
version files as they are and applies the new changeset. For a changeset that
landed on the release branch, run it on a branch cut from the release branch
and open a pull request into it. For one that came from `main` with the
back-merge, run it on the `backmerge/x.y.z` branch and include the result in
the commit a maintainer signs there. A changeset that names only
`qbit-extension` is never applied, because changesets ignores that package:
the command says which file it is, and the file is deleted by hand.

## 6. Publishing

Nothing is published to npm while the packages are private, and
`changeset publish` must not be run; see the notes at the top of this
document. Check what a version run would change with:

```sh
pnpm changeset status --verbose
```

## 7. Chrome Web Store: optional loopback permission

The store artifact declares `http://127.0.0.1:3002/*` under
`optional_host_permissions` and names `http://127.0.0.1:3002` in the
extension-page CSP `connect-src`. Required `host_permissions` hold the two
public explorer origins and the phishing denylist entries described in
section 8. When filling in the Web Store listing and the privacy/permission
justification, describe the loopback permission as follows:

- **What it is for**: an advanced developer feature, *Local Regtest*, that lets
  the wallet talk to a Qbit regtest indexer the user runs on their own machine.
  Regtest coins have no monetary value.
- **When it is requested**: only after the user selects the **Local Regtest**
  network row in Network settings (or **Local Regtest → Enabled** in Advanced
  settings), reads the in-app explanation, ticks the acknowledgement, and
  presses **Enable**. The request is made from
  that button's click handler; nothing requests it automatically and websites
  cannot trigger it.
- **What is sent**: while Regtest is active, ordinary wallet API requests
  (balances, UTXOs, history, fees, transaction status, broadcast) go to the
  local service. The identity probe run before switching sends no wallet data.
  Seed phrases, private keys and passwords are never sent.
- **How it is revoked**: choosing **Disabled** under **Local Regtest** in
  Advanced settings clears the in-app consent and returns to Mainnet; the
  browser permission itself is revoked from Chrome's extension controls (the
  API cannot remove it because the `<all_urls>` content script makes the
  origin a required scriptable host), and revoking there returns the wallet
  to Mainnet immediately.

## 8. Chrome Web Store: phishing denylist host permissions

The store artifact also declares `*://*.<entry>/*` under `host_permissions`
for each domain on the bundled phishing denylist. The build generates them
from `BUNDLED_PHISHING_DENYLIST`, and `package-artifact-validation.js` pins the
reviewed list by its length and SHA-256
(`REVIEWED_PHISHING_HOST_PERMISSIONS_COUNT` and
`REVIEWED_PHISHING_HOST_PERMISSIONS_SHA256`), so a denylist change fails
packaging until it is reviewed and both pins are updated too. The listing will
show these phishing domains among the extension's sites. Describe them as
follows:

- **What they are for**: a `declarativeNetRequest` `redirect` rule sends a
  top-level navigation to a known phishing domain, including one reached
  through a redirect or link wrapper, to the wallet's own warning page, which
  explains the block and lets the user proceed. Chrome fires a redirect only
  with host access to the site; the `block` rule that stops these sites
  otherwise needs none, but shows only the browser's generic error page.
- **What is accessed**: nothing is fetched from or injected into those sites
  beyond what the `<all_urls>` content script already does; the access lets
  the redirect fire.
- **Install warning**: none added. The content script's `<all_urls>` match
  already brings "Read and change all your data on all websites", and
  `chrome.management.getPermissionWarningsByManifest` reports that same single
  warning with and without these entries.

Build the workspace packages first, as CI does (`test:e2e:prepare` runs the
same two build steps). `package:test` uses their build output, the denylist
included, so on a fresh install it stops with a missing-module error, and after
a denylist change it still checks the old list until they are rebuilt.

```sh
corepack pnpm test:e2e:prepare
corepack pnpm --filter qbit-extension run package:test -- --artifact-version <version>
```

With the extension's version (for example `1.0.6`), `package:test` fails the
build if the generated manifest's required, optional, or CSP loopback entries,
or its phishing host permissions and web-accessible resources, differ from the
reviewed values, so inspect the packaged `manifest.json` (not only
`apps/extension/build/_raw/manifest/_base_v3.json`) before submission. See
`docs/privacy.md` ("Optional local Regtest connection") for the user-facing
data-flow description.

## 9. Chrome Web Store: idle permission

From 1.0.8 the store artifact also requests `idle`, and
`EXPECTED_MV3_PERMISSIONS` in `package-artifact-validation.js` pins it, so a
build without it, or with any other permission added, fails packaging.
Describe it as follows:

- **What it is for**: locking the wallet when the computer locks. The
  background listens for `chrome.idle` state changes and locks the wallet on
  `locked`, when the user's "Lock when the computer locks" setting is on (the
  default); only `locked` triggers that setting. Any state change, waking
  included, also applies an auto-lock whose time has already passed, since
  the auto-lock timer does not count the time the computer sleeps.
- **What is accessed**: only the computer's idle state. It is neither stored
  nor sent anywhere.
- **Install warning**: none. `chrome.management.getPermissionWarningsByManifest`
  reports the same single warning, "Read and change all your data on all
  websites", for the 1.0.7 manifest and for one with `idle` added.
- **Update**: a CRX update from the unmodified 1.0.7 store build to a build
  with `idle`, installed as an Internal extension and updated through
  Chrome's update service, left the extension enabled with no disable reason
  and no prompt, and granted `idle` (Chrome for Testing 149, the method
  recorded on #3). The same build with `bookmarks` added was disabled with
  `permissions_increase`.

The "Lock when all windows close" setting uses `chrome.windows`, which needs
no permission. Builds without `chrome.idle` or `chrome.windows` (MV2) hide
the matching switch.

## 10. After the Chrome Web Store publishes: the latest-version document

From 1.0.15 the extension asks `https://qbit.org/wallet/version.json` once a
day for the latest released version, and offers the update on the home
screen when the installed version is lower (see `docs/privacy.md`,
"Latest-version check"). The document is served by the qbit.org website's
repository, from the version constant in `app/lib/wallet/release.ts`, and
names only that version:

```json
{ "schema": 1, "extension": { "version": "x.y.z" } }
```

After each release, once the Chrome Web Store shows the new version as
published (not when it is submitted or in review), raise that constant to
the new version in the qbit.org website's repository. It reaches qbit.org
when that repository's staging to main release pull request merges. Raised
earlier, the banner would offer users a version the store does not serve
them yet. To take back a mistaken bump, set the constant to the right
version: the wallet takes the latest answer even when it is lower, at its
next daily check, within about 25 hours. Closing the banner hides that one
version only, so users who closed the banner for the mistaken version see it
again for the corrected one when that is newer than the version they have
installed, and no banner when it is not; the About and Settings update marks
follow the corrected version too.

The banner's Update button and the About screen's update link open Qbit
Wallet's Chrome Web Store listing (`CHROME_WEB_STORE_LISTING_URL` in
`packages/wallet-shared/src/constants/common.ts`), not a page on qbit.org, so
that whoever controls qbit.org cannot choose where they lead. Update the
constant if the listing's id ever changes.

The request needs no permission: the store artifact names
`https://qbit.org/wallet/version.json` in the extension-page CSP
`connect-src` only, which `package-artifact-validation.js` pins in
`EXPECTED_MV3_CSP`. It adds no install warning and no entry to the listing's
sites, so, unlike sections 7 to 9, no permission justification is needed for
it. Describe the request in the listing's privacy answers as
`docs/privacy.md` does: one GET a day of a public document, carrying no
wallet data and not the installed version. The browser adds its standard headers to it and, when the user has restricted
the wallet's site access so that it does not cover qbit.org, the extension's
id as `Origin`, which is the same for every store installation.
