# Dependency security and license review

Review date: 2026-12-23 (advisory refresh of the 2026-09-02 review; evidence
regenerated on 2026-11-02 after `follow-redirects` moved to 1.16.2, on
2026-11-03 after the move from pnpm 8.6.0 to pnpm 11.28.9, on 2026-11-05
after merging `release/1.0.8` at #140, which removed unused dependencies from
the extension and keyring-service, twice more on 2026-11-05, after the
`@qbit/wallet-api` and `@qbit/notification-service` workspaces and then `antd`
were removed, and on 2026-11-10 after `bitcoinjs-lib` moved to 6.1.8 for the
critical `GHSA-8vv3-6qpc-gpw6`; on 2026-11-17 the high `picomatch` advisory
`GHSA-fc5q-39xc-vjpf` was accepted with the evidence unchanged, and on
2026-11-18 its exception was removed after GitHub withdrew the advisory. The SDK 0.1.2 audit and inventory were regenerated that day, again on
2026-11-19 after `@qbit/wallet-core` dropped `@bitcoinerlab/secp256k1`, on
2026-11-20 after the cold-wallet QR flow's `@zxing/library`,
`@zxing/browser` and `@unisat/animated-qr` were removed, on 2026-12-01
after `cross-spawn` moved to 7.1.2 for the critical `GHSA-ghv9-86vm-4v8m`, on
2026-12-04 after `lerna` was removed, which took `tar` and its 19 high
records out of the lockfile, on 2026-12-05 after `ws` moved to 8.23.1 for the
high `GHSA-37g9-w4hg-h9qr` and the extension's unused Jest 27 and the five
packages only it used were removed, on 2026-12-05 after
`react-router-dom` moved to 7.18.7 for the high `GHSA-x8j4-g9rr-8j87`, and on
2026-12-23 after `vite`, `parse5`, `probe-image-size` and `domutils` moved to
fixed versions for one critical and four high advisories.)

Scope: the complete frozen pnpm workspace closure, including shipped extension
runtime packages, extension build and packaging dependencies, test-only tooling,
workspace contracts, security-adjacent packages, GitHub Actions, and license
metadata. Build dependencies are treated as release-supply-chain inputs rather
than being dismissed as non-production. This is an internal engineering review,
not an external audit, legal opinion, or organizational sign-off.

## Evidence binding

The evidence was generated from a clean tracked worktree at the audited code
commit below. The report and generated evidence files are committed afterward,
so the audited commit deliberately identifies the exact source, manifests,
policy, and lockfile that were executed.

| Evidence | Value |
| --- | --- |
| Audited commit | `e5ff83536c6c325b082bb143dc80f8564b7addd6` |
| Comparison commit (`origin/release/1.0.5`) | `c3d0f3a3674f76e4a3ff1a8efa1865638c5b2909` |
| Evidence-generation command | `corepack pnpm security:evidence` |
| Audit command | `corepack pnpm audit --json` |
| Frozen-install command | `corepack pnpm install --frozen-lockfile` |
| `pnpm-lock.yaml` SHA-256 | `1b13792831ddefa55dc9ca394bc6e88a59e390c19b330634d33469784b9eacfe` |
| [Raw audit output](./dependency-audit.json) SHA-256 | `2a97e7ebb2aa73c712f7c356f4c34106f9b56d17497862a17409f356d8cf2906` |
| [Package inventory](./dependency-inventory.json) SHA-256 | `1880af45a8712f04f5a76aa64175a9b53eb82aeff4fb25f3a196e63c655cf929` |
| Qbit SDK npm packages | `@qbit-oss/pqc` 0.1.1 and `@qbit-oss/protocol`, `@qbit-oss/api` 0.1.2, pinned in `scripts/security/sdk-package-pins.json` |

The inventory is the package-by-package machine-readable record. It contains
all 375 direct declarations, all 129 resolved packages classified as crypto-,
serialization-, networking-, or archive-adjacent, and every advisory with
directness, dependency paths, delivery context, and reachability.

## Outcome

The previous report's 112 vulnerable occurrences were not reused. A fresh
full-closure audit of the merged `origin/main` lockfile reported 216 vulnerable
occurrences: 9 critical, 103 high, 85 moderate, and 19 low. The original
dependency tranches reduced that result to 49 occurrences on 2026-08-05.
Although the lockfile was unchanged, advisory records published on August 6
and 7 raised the live result at PR head `aba54ae7` to 54 occurrences, including
five new highs. Targeted parent and direct-dependency upgrades reduced the
2026-08-18 result to 47 occurrences: 0 critical, 4 high, 33 moderate, and 10
low. Advisory records published after that refresh raised the live result at
the rebased PR head `40ac59c3` to 61 occurrences, including 15 highs across
`tar`, `pacote`, `browserslist`, and `fast-uri`. Root override upgrades on
2026-09-02 reduced that result to 50 occurrences: 0 critical, 4 high,
34 moderate, and 12 low. With the lockfile unchanged, advisory records
published through early October raised the live result on `main` at `5ec0f6a4`
to 106 occurrences, including 6 critical and 28 high, and the dependency-policy
job failed on every branch. The 2026-10-16 refresh reduced that result to 56
occurrences: 0 critical, 5 high, 41 moderate, and 10 low.
Removing the unused `typed-css-modules-loader` declaration, the only path to
the two accepted PostCSS advisories, then reduced that result to 45
occurrences: 0 critical, 1 high, 34 moderate, and 10 low. With the lockfile
unchanged, advisory records published from October 20 to 22 added 3 highs,
and GitHub withdrew the accepted `braces` high and a moderate `sprintf-js`
record on October 22 and 23. The live result at `e14fe9d4` on `release/1.0.4`
and `main`, measured on 2026-10-23 after both withdrawals, was 52
occurrences, and the dependency-policy job failed again. The 2026-10-23
refresh reduced the current result to 45 occurrences: 0 critical, 0 high, 35
moderate, and 10 low. On 2026-10-26 the Qbit SDK moved from submodules to the
npm packages `@qbit-oss/pqc`, `@qbit-oss/protocol` and `@qbit-oss/api`, which
add no advisory. Records published since October 23 for `fast-uri` and
`serialize-javascript` raised the result to 50 occurrences: 0 critical,
0 high, 37 moderate, and 13 low. With the lockfile unchanged, records
published or updated from October 27 to 29 raised the live result at
`ea8f3a5` on `release/1.0.6` to 53 occurrences, including the high
`decode-uri-component` record `GHSA-qr28-fpjm-wq7f`, and the
dependency-policy job failed again. Removing the build and test tooling
paths to `decode-uri-component` on 2026-10-29 reduced the current result to
50 occurrences: 0 critical, 0 high, 36 moderate, and 14 low. With the
lockfile unchanged, records published on October 30 raised the live result
at `0168a04` on `release/1.0.7` to 58 occurrences, including the high
`follow-redirects` record `GHSA-mrwp-f3q8-3g9p`, and the dependency-policy
job failed again. Moving `follow-redirects` to 1.16.2 on 2026-11-02 reduced
the result to 57 occurrences: 0 critical, 0 high, 43 moderate, and 14 low.
The move to pnpm 11.28.9 on 2026-11-03 changed no resolved version, and the
audit still had the same 44 advisory records. pnpm 11's audit counts one
occurrence per advisory record, so the result at `eae9633` was 44 occurrences:
0 critical, 0 high, 34 moderate, and 10 low. That change's evidence was
regenerated at `68e6a41`, after it merged `release/1.0.8` at #140: #140's
removal of the unused Sentry declarations took out the `@sentry/browser`
record, leaving 43 occurrences: 0 critical, 0 high, 33 moderate, and 10 low.
Removing the `@qbit/wallet-api` and `@qbit/notification-service` workspaces
left the result at 43 occurrences: 0 critical, 0 high, 33 moderate,
and 10 low. Removing `antd`, which no screen rendered any more and through which
`moment@2.30.1` had stayed in the lockfile after #140 removed its declaration,
then cleared the moderate `moment`
record `GHSA-4p3w-j4w9-5jqw` and reduced the result to 42 occurrences:
0 critical, 0 high, 32 moderate, and 10 low. With the lockfile unchanged, the
critical `bitcoinjs-lib` record `GHSA-8vv3-6qpc-gpw6`, published on
2026-11-10, raised the live result at `de81656` on `release/1.0.9` to 43
occurrences: 1 critical, 0 high, 32 moderate, and 10 low, and the
dependency-policy job failed on every pull request. Moving `bitcoinjs-lib` to
6.1.8, the first patched 6.x release, cleared it and returned the current
result to the same 42 records: 0 critical, 0 high, 32 moderate, and 10 low.
With the lockfile unchanged again, GitHub updated the high `picomatch` record
`GHSA-fc5q-39xc-vjpf` on 2026-11-17 to cover every release through 4.0.7,
including the installed 2.3.2 and 4.0.5, with no patched release, and by then
the live audit no longer reported the low `deepmerge` record
`GHSA-gcqx-w48m-w2h4`. The live result at `374f694e` on `release/1.0.10` was
42 occurrences: 0 critical, 1 high, 32 moderate, and 9 low. The
dependency-policy job failed on pull requests into `release/1.0.10` and
`main`, on the unaccepted high and because the policy compared the high count
with the record's two findings rather than with its one record. The policy now
compares each critical and high count with the number of records, and #238
accepted the `picomatch` record under a schema-v2 exception on 2026-11-17.
GitHub withdrew `GHSA-fc5q-39xc-vjpf` on 2026-11-18, so the live audit no
longer reports it and the policy failed on every pull request into
`release/1.0.11` on the stale exception. The exception was removed that day,
with `picomatch` 2.3.2 and 4.0.5 unchanged in the lockfile. The live result at
`15a5b643` on `release/1.0.11` is 41 occurrences: 0 critical, 0 high, 32
moderate, and 9 low.

With the lockfile unchanged since `b986c1b`, GitHub published the moderate
`tiny-secp256k1` record `GHSA-hj9c-qx2w-g7mh` on 2026-11-19 at 22:43 UTC,
after that day's evidence was generated. It covers 2.1.0 up to 2.2.5, and so
the installed 2.2.3, which `@qbit/wallet-core` and the repository root
declare. The live result at `fa23068b` on `release/1.0.12` on 2026-11-20 is
42 records: 0 critical, 0 high, 33 moderate, and 9 low. Removing the
cold-wallet QR packages that day changed no advisory record.

With the lockfile unchanged since `7ee90e9`, which landed as `7747a78`
(#254), GitHub published the critical `cross-spawn` record
`GHSA-ghv9-86vm-4v8m` on 2026-12-01 at 02:58 UTC. It covers 7.0.0 up to
7.1.0, and so the installed 7.0.6, which only build, lint, test and release
tooling loads. GitHub also published two moderate records after the
2026-11-20 evidence: `i18next` `GHSA-6jcc-5g8w-32mx` on 2026-11-23, for the
installed 21.8.1, and `glob` `GHSA-qxr8-q827-836c` on 2026-12-01, for 13.0.6.
On 2026-11-30 it narrowed the `glob` record `GHSA-3g3m-2fjr-6pw4` to versions
before 13.0.7, which still covers the installed 10.5.0, 11.1.0 and 13.0.6,
though the 13.0.6 copy now needs only a patch release, not the major-version
move noted for 2026-11-02 below. The live result at
`82ee8644` on `release/1.0.12` on 2026-12-01 was 45 records: 1 critical,
0 high, 35 moderate, and 9 low, and the dependency-policy job failed on every
pull request. Overriding `cross-spawn` to 7.1.2, the newest 7.x release,
cleared the critical record and left 44 records: 0 critical, 0 high,
35 moderate, and 9 low. The two new moderate records are recorded here, not
remediated: `i18next` is patched only in 26.3.4, five major versions above the
installed one, and `glob` only in 14.0.6.

With the lockfile unchanged since `f5dbf35`, GitHub published 21 high
advisories from 2026-12-01 to 2026-12-03: 19 for `tar` 7.5.22, among them
`GHSA-7c32-79xj-j3jp`; `ws` `GHSA-37g9-w4hg-h9qr`, listed once for 7.5.13
and once for 8.21.1; and `react-router` `GHSA-x8j4-g9rr-8j87` for 6.3.0, which
the extension's UI ships. It also published three moderate records: `tar`
`GHSA-p96f-8xj2-g85p`, `minimatch` `GHSA-c859-jr93-m5j4` for 9.0.9 and
10.2.6, and `terser` `GHSA-6jpm-p5cq-9q44` for 5.44.0. The live result at
`10eb3979` on `release/1.0.14` on 2026-12-04 was 69 records: 0 critical,
22 high, 38 moderate, and 9 low, and the dependency-policy job failed on every
pull request (#267). Only `lerna` brought `tar` in, directly and through
`pacote` and `node-gyp`, and 18 of the 19 `tar` highs are fixed only in
`tar` 8, which no release of those three accepts. `lerna` was therefore
removed, and the root `build` script runs `corepack pnpm -r --if-present run
build` instead (#270). That takes 334 packages out of the lockfile and adds
none, `tar` among them, and 28 records disappear: the 20 `tar` records, the
five moderate `ip-address` records, and the moderate `smol-toml`, `nx` and
`glob` `GHSA-qxr8-q827-836c` records. The result is 41 records: 0 critical,
3 high, 29 moderate, and 9 low. The three highs are the two `ws` lines and
`react-router`, which their own changes under #267 remove. The `minimatch`
and `terser` moderates are recorded here, not remediated.

With the lockfile unchanged since the `lerna` removal, GitHub published the
moderate `glob` record `GHSA-c6wh-w8c3-cv3g` on 2026-12-04 at 21:47 UTC, for
the installed 7.2.3 and 10.5.0; it is patched only in 14.0.6. The live result
at `e06bab1c` on `release/1.0.14` on 2026-12-05 was 42 records: 0 critical, 3
high, 30 moderate, and 9 low. Only test tooling loads `ws`: 8.21.1 through
`jsdom` 27, Vitest's test environment, and 7.5.13 through `jsdom` 16 under the
extension's Jest 27, which no script, workflow or configuration ran. Removing
`jest` and `jest-watch-typeahead` from `apps/extension`, with `@types/jest`,
`babel-jest`, `jest-resolve`, `identity-obj-proxy` and `react-app-polyfill`,
which nothing but its configuration used, took `jsdom` 16 and `ws` 7.5.13 out
of the lockfile, and overriding `ws@8` to 8.23.1, the newest 8.x release, moved
the remaining copy (#268). Both `ws` lines and the low `@tootallnate/once`
record `GHSA-vpq2-c234-7xj6`, which only `jsdom` 16 reached, are gone, leaving
39 records: 0 critical, 1 high, 30 moderate, and 8 low. The high `react-router`
record remains, unaccepted, for its own change under #267. The new `glob`
record is recorded here, not remediated.

`react-router` ships in the extension's UI. `GHSA-x8j4-g9rr-8j87` is a
quadratic-time regular expression in `matchPath` and `matchRoutes`, fixed in
7.18.3 with no fixed 6.x release, and the shipped 6.3.0 was not reachable
through it: the slow expression runs only on the part of a path that a splat
route matched, and none of the wallet's routes is a splat route. Moving
`react-router-dom` to 7.18.7 in `apps/extension`, and removing the
`react-router-dom` peer declaration that nothing in `@qbit/wallet-state` used
(#269), cleared that record and the two moderate `react-router` records
`GHSA-9jcx-v3wj-wh4m` and `GHSA-wrjc-x8rr-h8h6`, and left 36 records: 0
critical, 0 high, 28 moderate, and 8 low. With the `tar`, `ws` and
`react-router` changes under #267 all in, no critical or high record remains
and the dependency-policy job passes again.

With the lockfile unchanged since `a7136a1`, the live result at `fd07f907` on
`release/1.0.14` on 2026-12-23 was 53 records: 1 critical, 4 high, 38 moderate,
and 10 low, and the dependency-policy job failed on every pull request. The
critical record is `vite` `GHSA-p4f5-76q4-ffq7`. The highs are `parse5`
`GHSA-wp8c-jm64-5g84`, `probe-image-size` `GHSA-gvwc-5hr5-44p8`, and `domutils`
`GHSA-42h4-gpjh-8xhf` and `GHSA-67qx-9g9r-35qr`. Only build and test tooling
loads the four packages. Root overrides move them to `vite` 6.4.6, `parse5`
8.1.1, `probe-image-size` 7.5.0 and `domutils` 4.1.2 (#275). `domutils` is fixed
only in 4.1.0, and `css-select` 4, which `html-webpack-plugin` reaches through
`pretty-error` and `renderkid`, fails when it is given `domutils` 4. `css-select`
7.0.0 and `htmlparser2` 12.0.0, the releases that depend on `domutils` 4, are
therefore overridden with it. `svgo` 3 and 4 and `pretty-error` give the same
output with the new versions as with the old ones. The result is 41 records:
0 critical, 0 high, 33 moderate, and 8 low. The moderate `css-what`
(`GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942`, `GHSA-9j36-46c5-8qff`), `semver`
`GHSA-rfgr-cjwv-66j6` and `postcss-selector-parser` `GHSA-67xj-gfww-g738`
records published since the 2026-12-05 evidence are recorded here, not
remediated.

| Snapshot | Critical | High | Moderate | Low | Total occurrences |
| --- | ---: | ---: | ---: | ---: | ---: |
| Merged baseline `dfc6c2e` | 9 | 103 | 85 | 19 | 216 |
| Prior audited result `8d87c4a` | 0 | 4 | 35 | 10 | 49 |
| Advisory-feed drift at unchanged-lock head `aba54ae` | 0 | 9 | 35 | 10 | 54 |
| Audited result `0f12d7b` (2026-08-18) | 0 | 4 | 33 | 10 | 47 |
| Advisory-feed drift at rebased head `40ac59c` | 0 | 15 | 34 | 12 | 61 |
| Audited result `c1098b3` (2026-09-02) | 0 | 4 | 34 | 12 | 50 |
| Advisory-feed drift at unchanged-lock `main` `5ec0f6a` | 6 | 28 | 60 | 12 | 106 |
| Audited result `60e5f4e` (2026-10-16) | 0 | 5 | 41 | 10 | 56 |
| Audited result `5ec04cd` (2026-10-16) | 0 | 1 | 34 | 10 | 45 |
| Advisory-feed drift at unchanged-lock `release/1.0.4` `e14fe9d` | 0 | 3 | 38 | 11 | 52 |
| Audited result `64309e9` (2026-10-23) | 0 | 0 | 35 | 10 | 45 |
| Audited result `c702dff` (2026-10-23, `patch-package` moved to development dependencies) | 0 | 0 | 35 | 10 | 45 |
| Audited result `eede40b` (2026-10-26, Qbit SDK from npm) | 0 | 0 | 37 | 13 | 50 |
| Advisory-feed drift at unchanged-lock `release/1.0.6` `ea8f3a5` | 0 | 1 | 38 | 14 | 53 |
| Audited result `9accff3` on `release/1.0.6` (2026-10-29, `decode-uri-component` paths removed) | 0 | 0 | 36 | 14 | 50 |
| Audited result `77a019d` (2026-10-30, `release/1.0.6` merged into `release/1.0.7`) | 0 | 0 | 36 | 14 | 50 |
| Audited result `f1017d9` (2026-10-30, Qbit SDK 0.1.1) | 0 | 0 | 36 | 14 | 50 |
| Advisory-feed drift at unchanged-lock `release/1.0.7` `0168a04` | 0 | 1 | 43 | 14 | 58 |
| Audited result `ea3fee0` (2026-11-02, `follow-redirects` 1.16.2) | 0 | 0 | 43 | 14 | 57 |
| Audited result `eae9633` (2026-11-03, pnpm 11.28.9; one occurrence per advisory record) | 0 | 0 | 34 | 10 | 44 |
| Audited result `68e6a41` (2026-11-05, `release/1.0.8` at #140 merged) | 0 | 0 | 33 | 10 | 43 |
| Audited result `802dc03` (2026-11-05, `wallet-api` and `notification-service` removed) | 0 | 0 | 33 | 10 | 43 |
| Audited result `a941b06` (2026-11-05, `antd` removed, taking `moment@2.30.1` with it) | 0 | 0 | 32 | 10 | 42 |
| Advisory-feed drift at unchanged-lock `release/1.0.9` `de81656` | 1 | 0 | 32 | 10 | 43 |
| Audited result `41ce38b` (2026-11-10, `bitcoinjs-lib` 6.1.8) | 0 | 0 | 32 | 10 | 42 |
| Advisory-feed drift at unchanged-lock `release/1.0.10` `374f694` (2026-11-17, `picomatch` accepted) | 0 | 1 | 32 | 9 | 42 |
| Advisory-feed drift at unchanged-lock `release/1.0.11` `15a5b64` (2026-11-18, `picomatch` advisory withdrawn) | 0 | 0 | 32 | 9 | 41 |
| Audited result `7a9cdf6` (2026-11-18, Qbit protocol and API 0.1.2) | 0 | 0 | 32 | 9 | 41 |
| Audited result `b986c1b` (2026-11-19, `@bitcoinerlab/secp256k1` removed) | 0 | 0 | 32 | 9 | 41 |
| Advisory-feed drift at unchanged-lock `release/1.0.12` `fa23068` (2026-11-20, `tiny-secp256k1` record published) | 0 | 0 | 33 | 9 | 42 |
| Audited result `7ee90e9` (2026-11-20, cold-wallet QR packages removed) | 0 | 0 | 33 | 9 | 42 |
| Advisory-feed drift at unchanged-lock `release/1.0.12` `82ee864` (2026-12-01, `cross-spawn`, `i18next` and `glob` records published) | 1 | 0 | 35 | 9 | 45 |
| Audited result `f5dbf35` (2026-12-01, `cross-spawn` 7.1.2) | 0 | 0 | 35 | 9 | 44 |
| Advisory-feed drift at unchanged-lock `release/1.0.14` `10eb397` (2026-12-04, `tar`, `ws`, `react-router`, `minimatch` and `terser` records published) | 0 | 22 | 38 | 9 | 69 |
| Audited result `e94be44` (2026-12-04, `lerna` removed) | 0 | 3 | 29 | 9 | 41 |
| Advisory-feed drift at unchanged-lock `release/1.0.14` `e06bab1` (2026-12-05, `glob` record published) | 0 | 3 | 30 | 9 | 42 |
| Audited result `419147d` (2026-12-05, `ws` 8.23.1, Jest 27 removed) | 0 | 1 | 30 | 8 | 39 |
| Audited result `a7136a1` (2026-12-05, `react-router-dom` 7.18.7) | 0 | 0 | 28 | 8 | 36 |
| Advisory-feed drift at unchanged-lock `release/1.0.14` `fd07f90` (2026-12-23, `vite`, `parse5`, `probe-image-size`, `domutils`, `css-what`, `semver` and `postcss-selector-parser` records published) | 1 | 4 | 38 | 10 | 53 |
| Current audited result `e5ff835` (2026-12-23, `vite` 6.4.6, `parse5` 8.1.1, `probe-image-size` 7.5.0, `domutils` 4.1.2) | 0 | 0 | 33 | 8 | 41 |

pnpm 8's metadata counted vulnerable dependency occurrences and pnpm 11's
counts advisory records, one per record however many installed versions it
lists as findings. Neither counts independent vulnerabilities. The current
audit contains 41 advisory records. Six affect a directly declared package
and 35 are transitive. It reports zero critical or high advisories.

Registry advisory data can change without a repository change, so this
snapshot is not permanent. The live audit runs in the `Dependency policy` CI
job on every pull request into `main` or a `release/*` branch and on every
push to `main`, and that job fails on any unaccepted critical or high
advisory. It is not a required status check: the rulesets require only
`Typecheck, test, and build`, `Playwright G3 scenarios`, `signed-landing` and
`Package versions applied` on `main`, so a failing
dependency-policy run does not block a merge ([Qbit-Org/qbit-wallet#5](https://github.com/Qbit-Org/qbit-wallet/issues/5)). It failed on
`main` at `e14fe9d4` (run 39671024040), and it passes on current pull
requests into `release/1.0.5` after #307 cleared the late-October advisories
(for example run 40008140587). It failed again on the 1.0.6 release pull
request at `ea8f3a5` (run 40939007581). The job also runs only on those events, so an
advisory published in a week without pushes is not reported until the next
run. The August feed drift introduced the Nx
remote-cache advisory `GHSA-vp3h-ghgh-jr7g`, two `image-size` advisories
(`GHSA-w3rx-r6r6-pgpr` and `GHSA-5p2g-fcmc-qvqq`), and predictable-output
advisories in both installed Nanoid version lines (`GHSA-28wg-ghj8-5hjv` and
`GHSA-2v37-7h3g-55p8`). All five were remediated without adding exceptions.
The September feed drift added the node-tar recursion advisory
`GHSA-r292-9mhp-454m`, the pacote denial-of-service advisory
`GHSA-w4pp-8pjf-rmxw`, two Browserslist advisories (`GHSA-c83g-rgw3-j3cx` and
`GHSA-73wf-gq98-2v4g`), and four `fast-uri` host-confusion and request-forgery
advisories (`GHSA-5jgf-p345-68v8`, `GHSA-f65p-4m7j-42xc`,
`GHSA-fph4-wmhf-6fwf`, and `GHSA-jqff-g426-hqxp`). All eight were remediated
through root override upgrades without adding exceptions.
The October feed drift added 28 critical/high records. Removing the unused
`webpack-dev-server` extension declaration cleared `webpack-dev-middleware`,
`node-forge`, `compression`, and `proxy-addr`; root override upgrades cleared
`axios`, `brace-expansion`, `fast-uri`, `handlebars`, `http-cache-semantics`,
`js-yaml`, `nx`, `probe-image-size`, `shell-quote`, `smol-toml`,
`source-map-js`, `svgo`, and `tinypool`. The `braces` record
`GHSA-vfj7-8cjw-p6xm` had no patched release and was the only one accepted as
an exception. The two PostCSS exceptions due on 2026-10-31 were removed with
their only dependency path instead of being renewed.
The late-October feed drift added two `follow-redirects` highs
(`GHSA-q3jh-wrc6-jgq8` and `GHSA-8r9p-f939-6h3c`) and five `vite` records for
its bundled `launch-editor` and dev server, including the high
`GHSA-587h-7wmj-h5pm`. Root overrides to `follow-redirects@1.16.1` and
`vite@6.4.4`, the first patched releases, cleared all seven. GitHub withdrew
the `braces` advisory `GHSA-vfj7-8cjw-p6xm` and the moderate `sprintf-js`
advisory `GHSA-hp3w-g68c-fv3c` on 2026-10-23 and 2026-10-22 respectively, so
the `braces` exception was deleted. Two new moderate records remain visible:
`@vitest/mocker` `GHSA-qxg6-89mg-rqv8`, patched only in Vitest 4.1.12 and
5.0.3, and `ip-address` `GHSA-rxp7-6hxx-x8q5`, patched in 10.7.4.
On 2026-10-29 the feed added the `decode-uri-component` high
`GHSA-qr28-fpjm-wq7f`: quadratic time in the fallback decoder, in 0.5.0 and
earlier. The only installed copy, 0.2.2, came in through `source-map-resolve`,
under gulp 4's `snapdragon` and under the `css` package that
`@testing-library/jest-dom` and `stylus` used. The patched 0.5.1 is an ES
module only, and `source-map-resolve` loads it with `require()`, so it was
not overridden. As on `release/1.0.7` (#90), the unused
`@testing-library/jest-dom` declaration was removed and gulp moved to 5.0.1
and `stylus` to 0.64.0, which removes every path to it. That cleared the
high, the moderate `GHSA-vcc3-ghjq-m6fr` for the same package and the
moderate `micromatch` 3 record `GHSA-952p-6rrq-rcjv`, and the packaged
extension is byte-identical. Two new records remain visible: the moderate
`vite` `GHSA-8g5g-mxqh-grgj`, patched in 6.4.5, and the low `deepmerge`
`GHSA-gcqx-w48m-w2h4`, which has no patched release.
On 2026-10-30 the feed added the `follow-redirects` high
`GHSA-mrwp-f3q8-3g9p` for 1.16.0 and 1.16.1: a `sensitiveHeaders` array
created in another realm failed an `instanceof Array` check and was
discarded, so custom credential headers could follow a cross-origin
redirect. The root override moved to 1.16.2, the patched release, whose only code
change is that check. Only `nx` 22.7.9, which `lerna` runs, and the `axios`
1.20.0 it depends on load the package, all in Node tooling, and the packaged
extension is byte-identical. Two new moderate records remain visible:
`glob` `GHSA-3g3m-2fjr-6pw4`, patched only in 14.0.2, and `minimatch`
`GHSA-g3hv-75wg-m249`, patched only in 11.0.1. Every installed copy is on an
earlier major line (`glob` 10.5.0, 11.1.0 and 13.0.6; `minimatch` 3.1.5, 5.1.9,
9.0.9 and 10.2.6), several of them held by root overrides, so clearing them
needs major-version moves rather than an override bump.

## Package inventory

The 18 workspaces contain 1,570 registry lock entries and 375 direct dependency
declarations. Lockfile v9 keeps one entry per name@version; its 1,698 peer
variants are snapshots. Direct declarations are classified by how they enter
the product or engineering process:

| Delivery classification | Direct declarations | Meaning |
| --- | ---: | --- |
| Shipped runtime | 134 | Code or assets included in, or invoked by, the extension runtime |
| Extension build/packaging | 70 | Compilers, loaders, bundlers, service-worker tooling, and packaging inputs |
| Test-only tooling | 28 | Unit, browser, fixture, and conformance test dependencies |
| Development/quality tooling | 122 | Lint, formatting, repository tooling, and non-release developer commands |
| Workspace contract | 21 | Root/workspace linkage declarations that inherit use from consumers |

The two shipped-runtime declarations added on 2026-12-04 are the repository
root's `buffer` 5.7.1 and `react-is` 18.3.1. No root source uses them: they
pin the copies the extension bundles from the root `node_modules`, as
described under the validation evidence below, so they are root
`dependencies` and classified as shipped runtime.

The `workspace contract` classification is kept separate because a root or
workspace-link declaration does not establish runtime reachability on its own.
The inventory records each declaration's manifest, dependency section,
specifier, resolved versions, delivery classification, and security-adjacent
categories.

Security categories intentionally overlap. For example, a network protocol
package may also serialize attacker-controlled data.

| Security-adjacent category | Resolved package/version records |
| --- | ---: |
| Crypto | 48 |
| Serialization | 67 |
| Networking | 12 |
| Archive/compression | 5 |

## Advisory directness and reachability

The final audit has the following direct advisory records:

| Direct package | Advisory | Severity | Reviewed path |
| --- | --- | --- | --- |
| `vitest` | `GHSA-82fw-gwwq-j7x9` | Moderate | Test-only runner |
| `yaml` | `GHSA-48c2-rrv3-qjmp` | Moderate | Exact root policy/evidence parser (`yaml@2.8.1`) on development, build, and test paths; the separate transitive `yaml@1.10.2` record is reachable through `postcss-loader` |
| `tiny-secp256k1` | `GHSA-hj9c-qx2w-g7mh` | Moderate | Shipped runtime: `@qbit/wallet-core` declares `tiny-secp256k1@2.2.3`, and the repository root declares it for tooling. Published on 2026-11-19 after the previous evidence and fixed in 2.2.5. The cold-wallet QR removal does not move the package, and how the wallet's own use is exposed is not reviewed here |
| `i18next` | `GHSA-6jcc-5g8w-32mx` | Moderate | Shipped runtime: `apps/extension` and `@qbit/wallet-state` declare `i18next@21.8.1`, directly and through `react-i18next@11.16.9`. Published on 2026-11-23 after the previous evidence and fixed only in 26.3.4. The `cross-spawn` override does not move the package, and how the wallet's own use is exposed is not reviewed here |
| `@babel/core` | `GHSA-4x5r-pxfx-6jf8` | Low | Build, test, and quality-tooling paths; reachable under the production-closure rule because `apps/extension` declares its build tooling as dependencies |
| `tsup` | `GHSA-3mv9-4h5g-vhg3` | Low | Development build tooling |

Across all advisory dependency paths, the inventory records 33 reachable path
occurrences, 1,354 extension-build occurrences, 563 test-only occurrences, and
437 development-tooling occurrences. At `a7136a1` they were 31, 1,063, 745 and
440. At `eae9633` they were 35, 1,000, 606 and
609. The advisory feed then narrowed the `minimatch` record
`GHSA-g3hv-75wg-m249` to 9.0.9 and 10.2.6, though 3.1.5 and 5.1.9 stayed in the
lockfile, which took out 114 paths: they were 35, 994, 565 and 542 at
`92fe750`, and 32, 986, 567 and 541 at `68e6a41`, after #140. Removing the
`@qbit/wallet-api` and `@qbit/notification-service` workspaces took out 13
test-only and 11 development-tooling occurrences, and removing `antd` took out
the `moment` record's two reachable paths. The `tiny-secp256k1` record published
on 2026-11-19 added one reachable and one development-tooling path. The
`i18next` record published on 2026-11-23 added four reachable paths, and the
`glob` record published on 2026-12-01 added 27 development-tooling paths, all
through `lerna`. With the records published from 2026-12-01 to 2026-12-03,
the live base `10eb3979` had 37, 1,040, 750 and 807. Removing `lerna` took
out 509 development-tooling paths, among them all 180 of the 20 `tar`
records, all 105 of the five `ip-address` records, and 106 of the two
`minimatch` records' 138. The `brace-expansion` record `GHSA-q2hr-2g5m-vwhr`
keeps 116 of its 117 paths, but the ones it now lists run through test and
build tooling instead of `lerna`, which moves 39 to test-only and 5 to
extension-build. That left 37, 1,046, 789 and 298. The `glob` record published
on 2026-12-04 added 4 extension-build, 171 test-only and 42 development-tooling
paths, so the live base `e06bab1c` had 37, 1,050, 960 and 340 on 2026-12-05.
Removing Jest 27 and its packages and moving `ws` took out the 59 test-only
paths of the two `ws` lines, the 16 of the `@tootallnate/once` record and 18 of
the `@babel/core` record's. The `glob` record now lists 208 paths, nine fewer,
and the `brace-expansion` record still 116, but the paths they list changed:
122 fewer are test-only, 100 more are development-tooling and 13 more are
extension-build. Moving `react-router-dom` to 7.18.7 took out the six
reachable paths of the three `react-router` records. pnpm 11's audit listed
2,250 paths
at `eae9633` where pnpm 8 listed 5,313: it no longer prints a root path for an
overridden package (such as `. > fast-uri@3.1.7`), and it reports a workspace
package's dependencies from that package's own importer rather than through
each workspace link. These counts are therefore not comparable with earlier
inventories.

Advisory reachability no longer depends on how many paths the audit lists. An
advisory is reachable when a vulnerable version is in a production closure:
reachable from an importer's dependencies or optionalDependencies through the
lockfile, following workspace links. Each advisory's `productionClosure`
records one such path per vulnerable version, or `null`. Under this rule
`esbuild` `GHSA-67mh-4wv8-2f99` is no longer reachable: pnpm 8 marked
`esbuild@0.18.20` reachable only through the root path `. > esbuild@0.18.20`,
and pnpm 11 binds the optional `esbuild` peer of `css-minimizer-webpack-plugin`
and `terser-webpack-plugin` to 0.25.12, so no production path reaches 0.18.20.
The other advisories that pnpm 8 marked reachable keep it through
`apps/extension` paths, and `@babel/core` `GHSA-4x5r-pxfx-6jf8` and `glob`
`GHSA-3g3m-2fjr-6pw4` become reachable because `apps/extension` declares its
build tooling as dependencies. Moving `patch-package` from
`@qbit/keyring-service` dependencies to devDependencies (#289) took its
closure out of the production closure. These are combinatorial
dependency paths and must not be added together as independent
vulnerabilities or execution flows. Every
path is retained so a future direct dependency or reachability change can
invalidate a stale disposition.

Path contexts retain both the vulnerable version and the direct package's
resolved version. Direct declarations and fallback closure metadata join on
that exact version, so parallel versions cannot inherit one another's delivery
or reachability classification.

Moderate and low findings remain visible and fail neither the current policy
nor this release baseline. They include reachable records in transitive
packages such as `bn.js` and `uuid`, the direct
`tiny-secp256k1` and `i18next` records, the exact direct and transitive `yaml` parser closure, and the reviewed low-severity
`elliptic` record. They remain modernization work;
their lower severity is not evidence of unreachability.

## Accepted high-risk dispositions

No high advisory record remains, and no schema-v2 exception is in force. The
high `tar`, `ws` and `react-router` records published from 2026-12-01 to
2026-12-03 were cleared by removing or moving the packages (#267), and the
critical `vite` and high `parse5`, `probe-image-size` and `domutils` records
found on 2026-12-23 by moving them (#275), not accepted.

The two PostCSS records accepted on 2026-09-02 (`GHSA-6g55-p6wh-862q` and
`GHSA-r28c-9q8g-f849`, `postcss@6.0.1/7.0.39`) were reachable only through the
unused `typed-css-modules-loader` extension declaration. Tracked-source search
still found no webpack, Gulp, script, or source reference to it, and the
repository holds no generated CSS-module type declarations, so the 2026-10-16
refresh removed the declaration and deleted both exceptions before their
2026-10-31 expiry. All other critical and high build-path advisories found
since the merged baseline were upgraded; none was suppressed merely for being
build-only.

### picomatch disposition on 2026-11-17

The `picomatch@2.3.2/4.0.5` exception for `GHSA-fc5q-39xc-vjpf`, accepted on
2026-11-17 in #238 as conditionally reachable through Node-side build, test,
lint, and release tooling and tracked in
[#235](https://github.com/Qbit-Org/qbit-wallet/issues/235), was deleted on
2026-11-18. GitHub withdrew the advisory that day, `pnpm audit` no longer
reports it, and the policy rejects an exception with no matching audit record.
Both `picomatch` versions are unchanged in the lockfile.

### braces

The `braces@3.0.3` exception for `GHSA-vfj7-8cjw-p6xm`, accepted on
2026-10-16 as conditionally reachable through Node-side build, test, lint, and
release tooling and tracked in #252, was deleted on
2026-10-23. GitHub withdrew the advisory that day, `pnpm audit` no longer
reports it, and the policy rejects an exception with no matching audit record.
The root `braces` 3.0.3 override predates the exception and is unchanged; it
keeps every path on the release that fixed `GHSA-grv7-fg5c-xmjg`.

## Crypto, serialization, networking, and archive review

The machine inventory is exhaustive. The following table calls out the custody
and protocol dependencies with the greatest impact:

| Package or source | Reviewed use | Disposition |
| --- | --- | --- |
| `@qbit-oss/pqc` 0.1.1 (npm) | PQC keys, signatures, counters, and WASM | Exact version, registry integrity, provenance (`Qbit-Org/qbit-pqc` `v0.1.1`, compared with the registry attestation), WASM and qbit Core fixture digests pinned; golden and qbit Core vectors, pin check, and extension import smoke are required here; package tests, MV3 smoke and reproducible rebuild run upstream |
| `@qbit-oss/protocol`, `@qbit-oss/api` 0.1.2 (npm) | qbit protocol/API encoding | Exact version, registry integrity and provenance (`Qbit-Org/qbit-js` `v0.1.2`, compared with the registry attestation) pinned; qbit Core sighash/PSBT vectors and protocol/Core conformance are required here; package tests run upstream |
| `@noble/curves` 1.4.2/1.7.0; `@noble/hashes` 1.4.0/1.6.0/1.8.0 | Curve and hash primitives | Retain exact closure and conformance evidence |
| `bitcoinjs-lib@6.1.8`; `tiny-secp256k1@2.2.3` | PSBT and classical signing | Wallet tests bind displayed and signed transaction bytes; 6.1.8 fixes the critical `GHSA-8vv3-6qpc-gpw6` in `Block.checkTxRoots()`, which the wallet never calls, and keeps 6.1.6's `psbt.js` byte for byte, so the workspace patch applies unchanged |
| `bitcore-lib@10.0.0`; `hdkey@2.1.0`; `bip39@3.1.0` | HD derivation, extended-key parsing, and mnemonics | Derivation/recovery tests required; no signing through transitive `elliptic` |
| `@metamask/browser-passworder@6.0.0` | Vault encryption and legacy migration | Exact direct pin; new writes carry 900,000-round PBKDF2 metadata and AES-256-GCM; migration tests fail closed on storage error |
| `browser-passworder@2.0.3` | Obsolete direct dependency | Source guard forbids import; retained pending explicit removal approval |
| `scrypt-js@3.0.1`; `crypto-browserify@3.12.1` | Crypto closure/browser compatibility | No new custody or signing use without review |
| `bs58check` 2.1.2/3.0.1; `varuint-bitcoin@1.1.2`; `bech32@2.0.0` | Bitcoin/address serialization | Covered by wallet and protocol tests |
| `@qbit-oss/protocol` | Local protocol serialization | Workspace source plus qbit Core conformance binds encoded behavior |

`elliptic@6.6.1` remains transitive with a low-severity ECDSA nonce advisory
and no patched release. Wallet signing uses `@qbit/wallet-core` ECPairs
backed by `tiny-secp256k1`; Bitcore and HDKey are restricted to derivation and
parsing. The security suite guards against introducing Elliptic/Bitcore ECDSA
signing. Such an import would invalidate this disposition.

| Adjacent area | Notable resolved dependencies | Boundary |
| --- | --- | --- |
| Networking | `@qbit-oss/api`, `ws@8.23.1`, `websocket-driver@0.7.5` | Runtime/API inputs remain covered by type, unit, integration, and policy gates |
| Archive/compression | `browserify-zlib@0.2.0`, `gulp-zip@5.1.0`, `gzip-size@6.0.0`, `modern-tar@0.7.7`, `yazl@2.5.1` | Runtime decompression is separated from build/package tooling in the inventory |
| Serialization | `@qbit-oss/protocol`, `serialize-javascript@7.0.3`, `yaml`, Bitcoin encoders, and JSON-schema tooling | Runtime protocol paths are distinguished from test/build parsing paths |

## Dependency remediation tranches

The original remediation tranches were committed separately and followed by the
complete release-validation matrix. The 2026-08-11 advisory-feed response was
also separated by concern. Following the 2026-08-18 rebase, commit `0f12d7b8`
repaired the merged lock graph and reconciled the dependency evidence with the
language audit, then reran the dependency, build, typecheck, unit-test,
package, and deterministic-build gates that cover the changed closure. The
2026-09-02 pass addressed the Codex and Tenki review findings on the rebased
branch together with the September advisory drift, again separated by concern,
and reran the dependency, lint, build, and security-tooling gates listed below.
The 2026-10-16 advisory refresh (PR #251) separated the dependency changes, the
regenerated evidence, and the language-audit integration into their own
commits. The 2026-10-23 refresh committed the dependency change as `64309e97`;
the regenerated evidence and this review follow in a separate commit. The same
applies to the `patch-package` move in `c702dffc`, the 2026-11-02
`follow-redirects` update in `ea3fee07`, and the 2026-11-03 move to pnpm
11.28.9 in `eae96336`. The 2026-11-02 removal of the `@qbit/wallet-api` and
`@qbit/notification-service` workspaces was rebased on 2026-11-05 onto
`release/1.0.8` at `0638892`, which includes #140 and the move to pnpm 11.28.9.
Its change, without the regenerated evidence and this review's figures, was
committed as `802dc03c`, and the evidence was regenerated there. The commit
that adds them has the same parent as `802dc03c` and otherwise the same files,
so `802dc03c` is not in this PR's history: its tree is that commit's tree with
the two evidence files and this review as they are in its parent. The
2026-11-03 removal of `antd`, `antd-dayjs-webpack-plugin` and
`babel-plugin-import` was rebased and committed the same way, as `a941b06e`,
which is not in this PR's history either.

The 2026-11-10 move of `bitcoinjs-lib` to 6.1.8 is commit `41ce38b8`, and
it is in this change's history: the regenerated evidence and this review
follow in the next commit, whose parent it is. The 2026-11-20 removal of the
cold-wallet QR packages is commit `7ee90e9a`, followed the same way by its
regenerated evidence and this review. The 2026-12-01 `cross-spawn` override is
commit `f5dbf35d`, followed the same way. A squash merge leaves it out of the
branch's history; its tree is base `82ee8644` with the override, the relock
and the license baseline applied. The 2026-12-04 removal of `lerna` is commit
`ae782492`, followed by the license baseline at `e94be446`,
the evidence regenerated there, and this review. The squash merge leaves
those commits out of the branch's history too.
The 2026-12-05 `ws` override and Jest 27 removal is commit `fe664f97`, followed
by the license baseline at `419147d9`, the evidence regenerated there, and this
review. A squash merge leaves those commits out of the branch's history as
well; the tree of `419147d9` is base `e06bab1c` with the manifest changes, the
relock and the license baseline applied.
The 2026-12-23 overrides, relock and license baseline are commit `e5ff8353`,
followed by the evidence regenerated there and this review. A squash merge
leaves it out of the branch's history.

| Commit | Reviewable tranche | Result |
| --- | --- | --- |
| `8b80c37` | Patch merged-lockfile criticals in Webpack, JSON Schema, shell quoting, and WebSocket tooling | Removed all critical findings |
| `bfac446` | Upgrade the Vitest/Vite test toolchain | Removed vulnerable test-chain highs while preserving tests |
| `867e654` | Upgrade vulnerable direct and transitive leaves, including Lodash/PostCSS families | Reduced runtime/build high exposure |
| `8137968` | Modernize legacy build parents, including SVGR, CSS minimization, Workbox, and related tooling | Removed the remaining active build-path critical/high findings |
| `c89f5be` | Make the full-closure dependency policy and CI jobs fail closed | Established the blocking policy baseline |
| `95bba39` | Pin the Prettier import-sort plugin's exact compiler peer | Made the build tool's clean-install peer resolution explicit and reproducible |
| `24616943` | Patch the newly disclosed `fast-uri` and `ip-address` highs | Restored zero unaccepted critical/high findings on the 2026-08-05 live audit |
| `db7c491e` | Bind license review directly to every exact lockfile identity | Removed pnpm store-index nondeterminism and expanded review from one version per package name to the full lock closure |
| `4baa1332` | Audit package references in every supported `npm exec` and `npm x` form | Closed mutable executable-package bypasses while preserving package-manager control arguments |
| `f72c329e` | Audit tracked manifests recursively through initialized submodules | Included all pinned submodule workspaces and failed closed on missing, drifted, or conflicted submodule checkouts |
| `cb8ea0b2` | Lint every tracked JS/TS source, test, build script, configuration, and initialized-submodule file | Replaced static path lists with deterministic tracked-file discovery and enabled React Hooks/security checks without hiding legacy debt |
| `092c9571` | Structurally parse lockfiles and workflow YAML, close runner/specifier/audit-metadata bypasses, and commit the evidence generator | Rejected duplicate/non-registry lock entries, YAML flow-form Actions, mutable runner aliases, and inconsistent high/critical audit metadata |
| `5eb79d71` | Guard the optional P2TR witness script exposed by the expanded lint/build validation | Preserved the non-P2TR fallback while restoring strict declaration-build typing |
| `91e59de1` | Permit replacement only of the two generated evidence targets | Kept source/config/lockfile cleanliness fail-closed while making exact-commit evidence regeneration repeatable |
| `2c838e15` | Reject explicit lockfile tarball overrides even when paired with registry-shaped keys and valid integrity | Prevented a frozen lockfile from redirecting an install to an attacker-controlled tarball |
| `75f18958` | Join dependency declarations, audit paths, and closure fallback by exact resolved version | Prevented parallel versions such as `yaml@1.10.2`/`2.8.1` and `uuid@8`/`9`/`11.1.0` from inheriting one another's reachability |
| `0ac70bca` | Enforce machine-checkable reachability guards for demonstrably unreachable exceptions | Made tracked build/script/config/source activation invalidate the PostCSS dispositions and prevented invalid exceptions from counting as accepted |
| `5bd0fc00` | Audit the `pnx` and `pnpx` fetch-and-run aliases | Prevented pnpm runner aliases from bypassing the exact-version requirement |
| `a971f40b` | Audit npm/pnpm initializer runners and validate complete registry identities | Covered `npm init/create/innit` and `pnpm create` while rejecting URL, Git, path, alias, tag, and range forms even when they end in a version-like suffix |
| `73985afb` | Cover Yarn, `yarnpkg`, and Bun runner variants | Applied the same exact-package policy to Yarn initializers, Corepack's alternate Yarn binary, `bun x`, and `bun create` |
| `3e25adbf` | Prefer direct-runner package references before the argument delimiter | Prevented a pinned post-delimiter child command from masking a mutable package selected by npm, npx, pnpm, Yarn, or Bun runners |
| `09bcc51a` | Reject package-manager registry and configuration overrides | Prevented a command from resolving an exact package identity through an attacker-controlled registry or configuration file |
| `f5cffd00` | Audit explicit `-p` and `--package` declarations across direct runners | Covered repeatable explicit package selections in pnpx, pnx, pnpm dlx, Yarn dlx, bunx, and `bun x` forms |
| `30f2ccc1` | Audit reordered direct-runner package flags | Added adversarial trailing-flag coverage; its initial interpretation was superseded by `a317f48b` after validating package-manager positional semantics |
| `a317f48b` | Preserve positional package selection once direct runners begin child arguments | Prevented an exact-looking trailing child flag from masking a mutable positional package across npx, pnpm, Yarn, and Bun runners |
| `91366780` | Audit npm-level package declarations before `exec` and `x` | Included every package selected by prefix and in-command `--package` options while retaining npm exec's documented option parsing |
| `21b6fe60` | Reject resolution-affecting runner environment configuration | Covered case-insensitive `npm_config_*` registry/config-file assignments, workflow environment keys, and npm's `--reg` shorthand |
| `e3ac1692` | Audit path-qualified package-manager binaries | Prevented absolute, relative, and repository-local runner paths from bypassing command policy without matching URLs or package/wrapper names |
| `61414eee` | Audit workflow runner environments independent of YAML key order | Prevented job or step environment configuration placed after a `run` key from changing the reviewed package registry |
| `a951932f` | Reject quoted or escaped package-manager executable names | Prevented shell token assembly such as `n\px` or `np""x` from bypassing the canonical runner parser |
| `8d87c4a6` | Reject scoped npm registry environment overrides | Prevented `npm_config_@scope:registry` assignments from redirecting an exact scoped package through an unreviewed registry |
| `2da74551` | Upgrade Lerna and pin Nx/devkit to 22.7.8 | Removed the vulnerable Nx remote-cache implementation from the full workspace closure |
| `3abd2f91` | Upgrade Less to 4.8.1 | Removed the unpatched legacy `image-size@0.5.5` closure through its direct build-tool parent |
| `b8088f88` | Upgrade direct Nanoid and PostCSS declarations | Patched both installed Nanoid advisory ranges and retained only the separately reviewed PostCSS exceptions |
| `670a1b7e` | Refresh the exact license baseline | Bound license review to all 2,566 identities in the remediated lockfile |
| `0f12d7b8` | Repair the rebased lock graph and language-audit integration | Restored frozen installs without changing package identities and kept generated dependency evidence inside exact reviewed residuals |
| `7868541c` | Drop the unused `@ts-expect-error` in the wallet-state expand-view hook | Restored the `@qbit/wallet-state` declaration build that gated the verify, Playwright, and conformance jobs |
| `1f977251` | Reject runner working-directory and prefix overrides and unreviewed npm pre-command options | Prevented `--prefix`, `-C`, `--dir`, or `--cwd` from resolving an exact package through a differently located `.npmrc` |
| `654108ae` | Require exact Corepack `<manager>@<spec>` downloads | Prevented `corepack pnpm@latest`, `corepack prepare`, and `corepack use` from fetching a mutable package manager |
| `50a23487` | Audit npm, pnpm, Yarn, and Bun install/add forms and aliases | Prevented `npm install -g mutable-tool@latest` style fetches of unaudited mutable packages |
| `6ceb8bd8` | Normalize a delimiter placed before the command word | Prevented `npm -- exec mutable-tool@latest` from truncating the audited command |
| `36558d21` | Reject shell expansion in an executable's name | Prevented `X=; np${X}x mutable-tool@latest` and command substitution from synthesizing a package manager the textual audit never sees |
| `3287de20` | Write both generated evidence files only after both are computed | Prevented a mid-generation failure from leaving a refreshed audit snapshot beside a stale inventory |
| `bb1fe823` | Compose the shared lint rules for both lint entry points | Removed rule drift between the workspace and repository ESLint configurations without changing either configuration's effective output |
| `50075ed5` | Audit tracked `.npmrc` keys and reject other package-manager configuration files | Prevented a tracked registry or config-file key from redirecting installs or hiding advisories before the policy job runs |
| `9676078f` | Guard the inactive `AddressInput` effect | Stopped an inactive recipient input from reporting an address to its parent |
| `4e828a27` | Onboard new lockfile identities as `pending-review` records | Made license-baseline regeneration possible while keeping the policy fail-closed until a reviewer approves each new identity |
| `1fca3e27` | Patch the `tar`, `pacote`, `browserslist`, and `fast-uri` highs through root overrides | Restored zero unaccepted critical/high findings on the 2026-09-02 live audit without adding exceptions |
| `c1098b39` | Refresh the exact license baseline | Bound license review to all 2,547 identities in the remediated lockfile, including the reviewed `lucide-react` replacement for Font Awesome |
| `60e5f4e8` | Remove the unused `webpack-dev-server`, pin patched releases for the October advisories, review 28 new license identities, and accept `braces` | Restored zero unaccepted critical/high findings on the 2026-10-16 live audit with one new exception for an advisory that has no patched release |
| `dafc8d03` | Regenerate the dependency evidence | Bound the audit snapshot and inventory to the remediated lockfile |
| `26447f36` | Treat the risk-exception file as reviewed dependency metadata in the language audit | Allowed exact audit paths that contain external package names such as `fork-ts-checker-webpack-plugin` |
| `5ec04cde` | Remove the unused `typed-css-modules-loader` and delete both PostCSS exceptions | Removed `postcss@6.0.1/7.0.39` from the lockfile, leaving `braces` as the only accepted high record |
| `28dc2e5e` | Regenerate the dependency evidence | Bound the audit snapshot and inventory to the lockfile without the loader |
| `64309e97` | Pin patched `follow-redirects` and `vite` releases, review two new license identities, and delete the withdrawn `braces` exception | Restored zero critical/high findings on the 2026-10-23 live audit with no exception in force |
| `c702dffc` | Move `patch-package` to `@qbit/keyring-service` devDependencies and mark the wallet packages private (#289) | Classified `patch-package` as development tooling; the live audit stayed at zero critical/high findings |
| `ea3fee07` | Pin the patched `follow-redirects@1.16.2` and review its license identity | Restored zero critical/high findings on the 2026-11-02 live audit with no exception in force |
| `eae96336` | Move from pnpm 8.6.0 to pnpm 11.28.9 with a hashed pin, convert the lockfile to v9, and read pnpm 11's settings, lockfile and audit paths in the policy and evidence tooling | Kept every resolved version and integrity; removed four auto-installed peers pnpm 8 never installed; zero critical/high findings with no exception in force |
| `802dc03c` | Remove the unused `@qbit/wallet-api` and `@qbit/notification-service` workspaces | Dropped 2 workspaces, 20 direct declarations and the `@types/randomstring@1.3.0` license identity; the live audit stayed at zero critical/high findings |
| `a941b06e` | Remove `antd`, which no screen rendered any more, and its `antd-dayjs-webpack-plugin` and `babel-plugin-import` build plugins | Cleared the moderate `moment` record `GHSA-4p3w-j4w9-5jqw`, which only `antd` still reached, and dropped 56 lock entries and their license identities, `moment@2.30.1` among them; the live audit stayed at zero critical/high findings |
| `41ce38b8` | Move `bitcoinjs-lib` to 6.1.8, the first patched 6.x release for the critical `GHSA-8vv3-6qpc-gpw6`, and review its license identity | Restored zero critical/high findings on the 2026-11-10 live audit with no exception in force; only `bitcoinjs-lib` moved in the lockfile, and its `psbt.js` and the workspace patch are unchanged |
| `7ee90e9a` | Remove `@zxing/library`, `@zxing/browser` and `@unisat/animated-qr` with the unreachable cold-wallet QR flow that alone used them | Dropped 3 direct declarations and 15 lock entries and their license identities, `qrcode@1.5.4` and its `yargs@15.4.1` chain among them, and onboarded none; the live audit stayed at zero critical/high findings, and the removal changed no advisory record or path count: the 42nd record, `tiny-secp256k1` `GHSA-hj9c-qx2w-g7mh`, is feed drift that the unchanged base lockfile shows too |
| `f5dbf35d` | Override `cross-spawn` to 7.1.2, the newest 7.x release, for the critical `GHSA-ghv9-86vm-4v8m`, and review its license identity | Restored zero critical/high findings on the 2026-12-01 live audit with no exception in force; only `cross-spawn` moved in the lockfile, and every code change between 7.0.6 and 7.1.2 is on a Windows-only path |
| `ae782492` | Remove `lerna` and build the workspace with `corepack pnpm -r`; remove the 19 overrides and the `allowBuilds` entry that only its tree used; declare the bundled `buffer` 5.7.1 and `react-is` 18.3.1 at the repository root | Removed `tar` and 333 other packages from the lockfile, onboarded none and cleared 28 advisory records, the 20 `tar` records among them; the store ZIP is byte-identical to the base; the `ws` and `react-router` highs remain for their own changes |
| `fe664f97` | Override `ws@8` to 8.23.1, the newest 8.x release, for the high `GHSA-37g9-w4hg-h9qr`; remove the unused Jest 27 (`jest`, `jest-watch-typeahead` and the extension's `jest` block) and the five declarations only it used (`@types/jest`, `babel-jest`, `jest-resolve`, `identity-obj-proxy` and `react-app-polyfill`); and review the new license identity | Cleared both `ws` lines and the low `@tootallnate/once` record on the 2026-12-05 live audit; removed 162 lock entries and their license identities, the 161 that only those seven declarations still brought in, `jsdom@16.7.0`, `ws@7.5.13`, `@jest/transform@27.5.1` and `core-js@3.46.0` among them, and `ws@8.21.1`, and onboarded `ws@8.23.1`; the store ZIP is byte-identical; the high `react-router` record remains unaccepted (#267) |
| `e5ff8353` | Override `vite` to 6.4.6, `parse5` to 8.1.1, `probe-image-size` to 7.5.0 and `domutils` to 4.1.2, with `css-select` 7.0.0 and `htmlparser2` 12.0.0, which `domutils` 4 needs, and review the 14 new license identities | Restored zero critical/high findings on the 2026-12-23 live audit with no exception in force; the store ZIP is byte-identical |

## Lint and dependency policy jobs

CI now exposes stable top-level jobs named `Lint` and `Dependency policy`.
Both perform a frozen install using the repository's exact pnpm and Node pins.
The lint entry point is the deterministic root command `corepack pnpm lint`;
it runs every workspace lint script and then all 830 tracked `.cjs`, `.js`,
`.mjs`, `.ts`, and `.tsx` files, including tests, extension build/packaging
scripts, root/workspace configs, and initialized submodules. ESLint-recommended
correctness checks, dynamic-code/URL security rules, and React
`rules-of-hooks` are blocking errors. Named legacy TypeScript/style and
`exhaustive-deps` debt remains visible as warnings rather than being globally
disabled; the 2026-09-02 run had zero errors with 894 warnings still visible.
Both lint entry points compose their shared dynamic-code, React Hooks,
unused-variable, and `chrome` global rules from `.eslintrc.shared.cjs`.

`corepack pnpm security:dependencies` and its adversarial tests fail closed on:

- any unaccepted critical/high advisory in the live full closure;
- an exception with a missing exact package/advisory/version/path match,
  reachability analysis, machine-checked absence guard, controls, owner,
  expiry, removal plan, or Qbit-Org/qbit-wallet tracking issue;
- an expired exception or one issued for more than 180 days;
- Git, URL, filesystem, mutable-tag, or otherwise unpinned dependency
  declarations, including root pnpm overrides;
- ambiguous/duplicate lockfile keys, non-registry resolutions, explicit
  tarball overrides, or any registry lock entry without SHA-512 integrity;
- a structurally parsed third-party GitHub Action, including YAML flow forms
  and quoted keys, not pinned to a lowercase 40-character commit;
- mutable package/workflow execution through npm, pnpm, Yarn, or Bun direct
  runners, initializer aliases, and install/add forms (including path-qualified
  binaries, rejected quoted/escaped spellings, shell expansion in an
  executable's name, a delimiter placed before the command word, and mutable
  `<manager>@<spec>` Corepack downloads), package-manager registry,
  configuration, working-directory, or prefix flags, global or scoped registry
  environment assignments, order-independent workflow environment
  assignments, or a browser release alias such as `stable`;
- any key in a tracked `.npmrc` (pnpm 11 reads only auth and registry
  settings there), an unreviewed setting in `pnpm-workspace.yaml` or one that
  changes `nodeLinker: hoisted`, `linkWorkspacePackages`, an override, a patch
  path, or an `allowBuilds` approval, a nested `pnpm-workspace.yaml`, or any
  tracked Yarn, Bun, or pnpmfile configuration file;
- a license record still marked `pending-review`;
- critical/high audit counts that are missing, not non-negative integers, or
  different from the number of critical/high advisory records (pnpm 11 counts
  one per record, not one per finding), or a critical/high record whose
  findings are missing or empty; and
- any unexplained package addition, removal, version/license-expression change,
  or unknown-license-file hash change against the exact full-closure baseline.

The audited policy checked 1,570 integrity-pinned registry entries, 375
dependency specifiers (the 32 overrides are now audited in
`pnpm-workspace.yaml`), 49 Action references, two tracked package-manager
configuration files, 275 executable package/workflow commands, and 1,570 exact
package/version license records. The browser smoke-test installer is an exact
direct dependency and installs `chrome@148.0.7778.97`; it no longer downloads
mutable `stable` through `pnpm dlx`. Tracked-file discovery recurses into any
initialized submodule and fails before review if a checkout is absent,
conflicted, or differs from its recorded gitlink; since 2026-10-26 the
repository has none, and the Qbit SDK comes from npm
(`scripts/security/sdk-package-pins.json`). `corepack pnpm security:evidence`
is now a tracked, exact-dependency command that refuses dirty
source/config/lockfile inputs and binds both generated outputs to the audited
commit and audit bytes.

## License baseline

`scripts/security/dependency-license-baseline.json` records the package,
version, and normalized license expression for all 1,570 distinct identities
in the complete lockfile closure, including parallel versions and
platform-specific optional packages. The baseline is bound to the exact
`pnpm-lock.yaml` SHA-256, while every one of the 1,570 registry entries must retain
SHA-512 registry integrity. Package additions, removals, version changes, and
any lockfile change therefore fail CI until the license review is deliberately
updated.

The CI gate derives its identity set directly from the committed lockfile. It
does not invoke `pnpm licenses list`: pnpm 8.6.0's command failed on clean
Linux installs when a package store-index file was absent, first for
`@vue/compiler-sfc` and later for `@testing-library/dom`, even though the
frozen install itself succeeded. It also emitted only one version per package
name. Direct lockfile validation removes both the store-layout dependency and
that version-collapsing blind spot. Newly added non-platform records were
reviewed from exact installed manifests; 90 non-host platform binary records
inherit the MIT license verified on the matching esbuild, Nx, Parcel watcher,
or Rollup package family, and two non-hoisted versions retain their
same-package reviewed license. The baseline preserves 16 version-specific
license-expression differences that the former one-version-per-name output
could not represent. The 2026-09-02 refresh onboarded `lucide-react@1.34.0`,
`tar@7.5.22`, `pacote@21.5.1`, and `fast-uri@3.1.6` through the pending-review
flow, reviewed each against its installed manifest and license file, and
removed the five Font Awesome records plus the 18 identities superseded by the
advisory patches. The 2026-10-16 refresh onboarded 28 identities through the
same flow, each checked against the registry license for its exact version and
against the license recorded for its previous version, and dropped the
identities removed with `webpack-dev-server` and the superseded versions.
Removing `typed-css-modules-loader` then dropped 29 more identities, including
`postcss@6.0.1` and `postcss@7.0.39`. The 2026-10-23 refresh onboarded
`follow-redirects@1.16.1` and `vite@6.4.4` through the pending-review flow,
verified MIT against each installed manifest and license file, confirmed that
the bundled-dependency license notice in `vite@6.4.4` is byte-identical to
6.4.3's, and dropped the superseded `follow-redirects@1.16.0` and `vite@6.4.3`.
The 2026-11-02 refresh onboarded `follow-redirects@1.16.2` through the same
flow, verified MIT against its installed manifest and its license file, which
is byte-identical to 1.16.1's, and dropped the superseded
`follow-redirects@1.16.1`. Removing the `@qbit/wallet-api` workspace dropped
`@types/randomstring@1.3.0`, which only it declared, and onboarded none,
leaving 2,136. Removing `antd`, `antd-dayjs-webpack-plugin` and
`babel-plugin-import` dropped the 56 identities, all MIT, that only they
brought in, among them `antd@4.20.4`, `moment@2.30.1`, `dayjs@1.11.18`,
`date-fns@2.30.0` and 34 `rc-*` component identities, and onboarded none,
leaving 2,080. The 2026-11-10 refresh onboarded `bitcoinjs-lib@6.1.8` through
the pending-review flow, verified MIT against its installed manifest and its
license file, which is byte-identical to 6.1.6's, and dropped the superseded
`bitcoinjs-lib@6.1.6`, leaving 2,080. Removing `@bitcoinerlab/secp256k1` from
`@qbit/wallet-core` on 2026-11-19 dropped `@bitcoinerlab/secp256k1@1.0.5`
(MIT) and onboarded none, leaving 2,079. Its two dependencies stay:
`@qbit/wallet-core` declares `@noble/secp256k1@1.7.2` and
`@noble/hashes@1.8.0` itself. Removing `@zxing/library`, `@zxing/browser` and
`@unisat/animated-qr` on 2026-11-20 dropped the 15 identities that only they
brought in, all MIT or ISC apart from `@zxing/text-encoding@0.9.0`
(`Unlicense OR Apache-2.0`), and onboarded none, leaving 2,064. The
2026-12-01 refresh replaced `cross-spawn@7.0.6` with `cross-spawn@7.1.2` and
rebound the baseline to the new lockfile by hand, since the evidence host had
no installed `node_modules` for the pending-review flow to read. 7.1.2's
registry manifest says MIT, and the `LICENSE` in its registry tarball, checked
against the lockfile integrity, is byte-identical to 7.0.6's, leaving 2,064.
Removing `lerna` on 2026-12-04 dropped the 334 identities that only its tree
brought in, among them `tar@7.5.22`, `pacote@21.5.1`, `node-gyp@12.2.0`,
`nx@22.7.9` and `sigstore@4.1.1`, and onboarded none, leaving 1,730. The
repository root's new `buffer` and `react-is` declarations resolve to
`buffer@5.7.1` and `react-is@18.3.1`, already recorded as MIT.
Removing Jest 27 and the five declarations only it used on 2026-12-05 dropped
the 161 identities that only they still brought in, `jest@27.4.3`,
`jsdom@16.7.0`, `ws@7.5.13`, `type-fest@0.21.3`, `@jest/transform@27.5.1` and
`core-js@3.46.0` among them. Nine of them had stayed while `lerna`'s tree also
used them, such as `agent-base@6.0.2` and `mime-types@2.1.35`. The same refresh
replaced `ws@8.21.1` with `ws@8.23.1`, onboarded through the pending-review
flow and verified MIT against its installed manifest and `LICENSE`, leaving
1,569.
The 2026-12-05 move to `react-router-dom` 7.18.7 dropped `history@5.3.0`,
`react-router@6.3.0` and `react-router-dom@6.3.0`, and onboarded
`react-router@7.18.7`, `react-router-dom@7.18.7`, `cookie@1.1.1` and
`set-cookie-parser@2.7.3` through the pending-review flow. Each declares MIT in
its installed `package.json` and ships the MIT license text (`LICENSE.md` for
the two router packages, `LICENSE` for the other two), leaving 1,570.
The 2026-12-23 overrides dropped 19 identities and onboarded 14 through the
pending-review flow: `vite@6.4.6`, `parse5@8.1.1`, `probe-image-size@7.5.0`,
`htmlparser2@12.0.0` and `dom-serializer@3.2.0` (MIT), `boolbase@2.0.0` (ISC),
and `domutils@4.1.2`, `css-select@7.0.0`, `css-what@8.1.0`,
`domelementtype@3.0.0`, `domhandler@6.0.1`, `nth-check@3.0.1`, `entities@8.1.0`
and `entities@9.0.0` (BSD-2-Clause). Each was checked against its installed
manifest and license text, leaving 1,565.

Lockfile changes are onboarded with
`corepack pnpm security:dependencies -- --write-license-baseline`. The command
rebinds the baseline to the current `pnpm-lock.yaml`, drops identities the
lockfile no longer contains, and records every new identity as
`pending-review: <license observed in the installed manifest>` (or
`license metadata unavailable`). Nothing is approved automatically, even when
the observed expression is on the allowlist: the policy fails closed on every
pending record until a reviewer verifies the package's license and replaces the
marker with the reviewed expression.

Four packages need file-level evidence because metadata collection reports an
unknown or ambiguous license:

| Package | Reviewed disposition | License-file SHA-256 |
| --- | --- | --- |
| `bigi@1.4.2` | Permissive text in `LICENSE.md` | `2ec211b33474976515790a5d980db86edbb5fdb6f754e9b52fc51a3207aaf1f2` |
| `buffer-compare@1.1.1` | MIT text in `LICENSE` | `7e13db436c0a802ef58d0096cc07323e53ad64ab9a5f3260c53e003e6dcd77d6` |
| `react-cache@2.0.0-alpha.1` | MIT text in `LICENSE` | `52412d7bc7ce4157ea628bbaacb8829e0a9cb3c58f57f99176126bc8cf2bfc85` |
| `spawndamnit@3.0.1` | MIT text in `LICENSE` | `aac99045d4e36ab3b1e2914337620963b56cbac53de280c94f29261a22ab5b0f` |

The earlier MPL-2.0 provenance introduced through
`@metamask/browser-passworder` remains recorded in the exact baseline. License
allowlisting is an engineering control, not legal approval; release publication
still requires the applicable notices and source-obligation review.

## Validation evidence

The gates covering the changed dependency and build paths passed at the audited
dependency commit, except for the 2026-11-05 removals and the 2026-12-01
`cross-spawn` override, whose local run is described below. For the removals, the frozen
install and the live dependency policy ran on the tree after each removal, and
every other gate run locally ran only on this branch's rebased final tree; all ran
before the commits were created, with evidence that the generator produced the
same way, and none was rerun at the audited commits. The final tree has
`a941b06e`'s lockfile and manifests and the follow-up fix that makes
`getVersionDetail` ignore inherited names. The evidence they ran with matches
the committed evidence in every record; at most the audited commit, the order
of pnpm's raw audit lists and the hashes that depend on them differ. The
2026-11-10 `bitcoinjs-lib` move ran its unit tests, lint, typecheck and builds
on the tree of its audited commit `41ce38b8`, apart from a later rewording of
its changeset, which none of them reads, and its live policy and security
suites with the evidence regenerated there. The 2026-11-17 `picomatch`
exception changed no dependency, lockfile, or build input, and its gates ran
on `374f694e` with the change applied, against the committed evidence. Its
removal on 2026-11-18 changed no dependency, lockfile, or build input either,
and its gates ran on `15a5b643` with the change applied, against the
committed evidence. The 2026-12-01 `cross-spawn` override ran only the live
dependency policy locally, with the evidence regenerated at its audited commit
`f5dbf35d`: the evidence host had no installed `node_modules`, so its other
gates are the PR's branch CI runs. The 2026-12-04 `lerna` removal ran every
gate below that is marked as run on the tree of its final commit, whose
dependency, build and source inputs are those of its audited commit
`e94be446`; only this review and the release notes differ.
The 2026-12-05 `ws` override and Jest 27 removal ran every gate that its column
marks as run on a tree whose dependency, build and source inputs are those of
its audited commit `419147d9`.
The 2026-12-05 `react-router-dom` move ran every gate that its column marks as
run locally on a tree whose dependency, build and source inputs are those of
its audited commit `a7136a13`. Its browser scenarios ran before the change was
rebuilt on #270 and #268, on 1.0.13's lockfile with the same router, source and
tests: all 68 on the e2e build of `74bad92d`, before the navigation fix in
`NavigationProvider.tsx`, and the 27 that cover locking, unlocking, the unlock
history, the returns and the settings screens' Back again after it. The store
ZIP built then and the one built now are byte-identical.
The 2026-12-23 overrides ran every gate that their column marks as run locally
on a tree whose dependency and build inputs are those of the audited commit
`e5ff8353`.
Environment-dependent release integration not run locally is identified below
and remains subject to the PR's branch CI:

| Gate | 2026-09-02 refresh result | 2026-10-16 refresh result | 2026-10-23 refresh result | 2026-11-02 refresh result | 2026-11-03 pnpm 11.28.9 result | 2026-11-05 workspace and `antd` removal result | 2026-11-10 `bitcoinjs-lib` 6.1.8 result | 2026-11-17 `picomatch` exception result | 2026-11-18 `picomatch` exception removal result | 2026-12-01 `cross-spawn` 7.1.2 result | 2026-12-04 `lerna` removal result | 2026-12-05 `ws` 8.23.1 and Jest 27 removal result | 2026-12-05 `react-router-dom` 7.18.7 result | 2026-12-23 `vite`, `parse5`, `probe-image-size` and `domutils` result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Frozen install | Passed with the lockfile unchanged | Passed with the lockfile unchanged | Passed against the regenerated lockfile | Passed against the regenerated lockfile | Passed from a clean `node_modules` against the v9 lockfile | Passed from an empty `node_modules` against both regenerated lockfiles; each is a one-pass pnpm 11.28.9 relock, the first of the base lockfile and the second of the first, and relocking the base lockfile gives the second byte for byte too | Passed against the regenerated lockfile, whose diff from the base touches only `bitcoinjs-lib`: its `patchedDependencies` key, one package entry, one snapshot and three importer specifiers; the installed copy is 6.1.8 with the workspace patch applied | Passed with the lockfile unchanged | Passed with the lockfile unchanged | Not run locally; the lockfile is a one-pass pnpm 11.28.9 `--lockfile-only` relock whose diff from the base touches only `cross-spawn`: the override line, one package entry, one snapshot and eight dependents' references. Branch CI installs it frozen | Passed from an empty `node_modules` in fresh checkouts on Node 24.23.0 and on the pinned 22.22.3, against a one-pass pnpm 11.28.9 relock of the base lockfile that removes 334 packages and adds or moves none | Passed against the regenerated lockfile, a one-pass pnpm 11.28.9 relock of the base lockfile whose diff removes the 161 entries that only Jest 27 and the five declarations it alone used still brought in, replaces `ws@8.21.1` with 8.23.1, and binds the optional `type-fest` peer of `@pmmmwh/react-refresh-webpack-plugin` to the 0.20.2 already in the lockfile, since 0.21.3 left with Jest 27 | Passed against the regenerated lockfile, a one-pass pnpm 11.28.9 relock of the base lockfile whose diff touches only the router: `react-router` and `react-router-dom` 6.3.0 to 7.18.7, `history@5.3.0` out, `cookie@1.1.1` and `set-cookie-parser@2.7.3` in, and the peer declaration dropped from `@qbit/wallet-state`'s importer | Passed against the regenerated lockfile, a one-pass pnpm 11.28.9 relock whose diff touches only the overridden packages and their own dependencies |
| Root lint | Passed with zero errors; 894 legacy warnings remain visible | Passed with zero errors; 893 warnings remain visible | Passed with zero errors; 893 warnings remain visible | Passed with zero errors; 853 warnings remain visible | Passed with zero errors; 853 warnings remain visible | Passed with zero errors; 730 repo-level warnings against base `0638892`'s 817, and per file and rule no file gains a warning except `settingLocales.test.ts`, whose one moved there from the deleted `EnableSignData.test.tsx` | Passed with zero errors; 730 repo-level warnings, as on 2026-11-05; the only linted file that changed is a string in `fresh-chain-language.test.mjs` | `lint:repo` passed with zero errors; none of its 692 warnings is in a changed file. The workspace lint was not rerun; no workspace file changed | Passed with zero errors; none of the 692 repo-level warnings is in a changed file, and no changed file is linted | Not rerun locally; no linted file changed; branch CI runs `Lint` | Passed with zero errors; the 2,926 workspace and repository warnings, 642 of them repo-level, match base `10eb3979` per file and rule | Passed with zero errors; 2,926 workspace and repository warnings, 642 of them repo-level, as on the base; no linted file changed | Passed with zero errors; 2,926 workspace and repository warnings, as on the base, and per file and rule no file gains a warning | Passed with zero errors |
| Workspace declaration/background builds | Passed | Passed | Passed | Passed | Passed | Passed | Passed | Passed | Not rerun; no build input changed | Not rerun locally; remains a branch CI gate | Passed from a checkout with no build output, both through the root `corepack pnpm build` (16 packages in dependency order, `@qbit/wallet-background` last) and through CI's two commands; `test:e2e:prepare` passed | Passed | Passed | Passed |
| Typecheck | Passed | Passed | Passed | Passed | Passed; the extension's 20 and `@qbit/wallet-background`'s one known `tsc` errors are unchanged from the base | Passed; a root `tsc` run over `apps/extension`, which CI does not run, has the same 20 errors as base `0638892`, and `@qbit/wallet-background`'s one known error is unchanged | Passed (`corepack pnpm typecheck`, as CI runs it); the root `tsc` run over `apps/extension` was not repeated | Not rerun; no TypeScript changed | Not rerun; no TypeScript changed | Not rerun locally; no TypeScript changed; branch CI runs it | Passed (`-r typecheck`); the direct `tsc` runs show the base's one `@qbit/wallet-background` error (`qbit-shared-reads.ts`, TS2412) and its 20 extension errors, and no other | Passed (`corepack pnpm -r --if-present run typecheck`, as CI runs it) | Passed (`corepack pnpm -r --if-present run typecheck`, as CI runs it) | Passed (`corepack pnpm -r typecheck`) |
| Workspace unit tests and PQC golden vectors | Passed | Passed, including the full suite under the `tinypool` 2.1.2 override | Passed: 22 Vitest suites, 2,110 tests, on `vite@6.4.4` | Passed: 242 Vitest suites, 3,746 tests; 12 PQC golden and package-vector tests | Passed: 243 Vitest suites, 3,811 tests; 88 extension script tests; 12 PQC golden and 3 protocol-vector tests | Passed: 252 Vitest suites, 4,143 tests, plus 88 extension script tests; 12 PQC golden and 3 protocol-vector tests | Passed: 252 Vitest suites, 4,145 tests, plus 88 extension script tests; 12 PQC golden and 3 protocol-vector tests | Not rerun; no workspace code changed | Not rerun; no workspace code changed | Not rerun locally; remains a branch CI gate | Passed: 424 Vitest files with 9,291 tests, 131 extension script tests, and 12 PQC golden and 3 protocol-vector tests | Passed: 424 Vitest files, 9,291 tests, plus 131 extension script tests; 12 PQC golden and 3 protocol-vector tests | Passed: 424 Vitest files, 9,300 tests, 9 of them new navigation tests, plus 131 extension script tests; 12 PQC golden and 3 protocol-vector tests | Passed: 428 Vitest files, 9,389 tests, plus 131 extension script tests; 12 PQC golden and 3 protocol-vector tests |
| Security policy unit/adversarial suite | 60 policy-tooling tests and the 13-scenario adversarial suite passed | 95 policy-tooling tests and the adversarial suite passed | 99 policy-tooling tests and the 13-scenario adversarial suite passed | 128 policy-tooling tests and the adversarial suite passed | 138 policy-tooling tests passed; the adversarial suite was not run separately | 163 policy-tooling tests and the adversarial suite passed | 163 policy-tooling tests and the adversarial suite passed | 223 policy-tooling tests passed, 221 before the change; the adversarial suite was not run separately | 238 policy-tooling tests passed, as before the change; the adversarial suite was not run separately | Not rerun locally; remains a branch CI gate | Passed, 279 of 279 tests, with the evidence regenerated at the audited commit | 279 policy-tooling tests passed; the adversarial suite was not run separately | 279 policy-tooling tests passed; the adversarial suite was not run separately | 279 policy-tooling tests passed; the adversarial suite passed |
| Live dependency policy | Passed; 0 unaccepted critical/high findings | Passed; 1 accepted (`braces`) and 0 unaccepted critical/high records after the PostCSS exceptions were removed | Passed; 0 critical/high records and no exception in force | Passed; 0 critical/high records and no exception in force | Passed; 0 critical/high records and no exception in force | Passed; 0 critical/high records and no exception in force | Passed; 0 critical/high records and no exception in force; the base `de81656` fails on the unaccepted critical `GHSA-8vv3-6qpc-gpw6` | Passed; 1 accepted (`picomatch`) and 0 unaccepted critical/high records; the base `374f694e` fails on the unaccepted high and on the metadata count, and without the exception the change fails only on the unaccepted high | Passed; 0 critical/high records and no exception in force; the base `15a5b643` fails on the stale `picomatch` exception | Failed locally only on the unknown-license checks of `bigi@1.4.2`, `buffer-compare@1.1.1` and `spawndamnit@3.0.1`, which read an installed `node_modules` the evidence host did not have; 0 critical/high records and no exception in force; the base `82ee8644` fails on the unaccepted critical `GHSA-ghv9-86vm-4v8m`. Branch CI, which installs first, is the passing run | Failed only on the unaccepted high `ws` `GHSA-37g9-w4hg-h9qr` and `react-router` `GHSA-x8j4-g9rr-8j87` records, which their own changes under #267 remove; no `tar` record, and the license baseline and evidence bind | Failed only on the unaccepted high `react-router` record `GHSA-x8j4-g9rr-8j87`, which its own change under #267 removes; 0 critical records and no exception in force; the base `e06bab1c` fails on that and on the `ws` advisory | Passed; 0 critical/high records and no exception in force; the base `72485454` fails on the unaccepted high `GHSA-x8j4-g9rr-8j87` | Passed; 0 critical/high records and no exception in force; the base `fd07f907` fails on the critical `vite` record and the four highs |
| Extension build/package | Not rerun locally; remains a branch CI gate | Passed locally and in branch CI | Passed locally; neither updated package appears in `apps/extension/dist/chrome` | Passed locally; `follow-redirects` does not appear in `apps/extension/dist/chrome` | Passed locally | Passed locally; `antd`'s code (`anticon`, `getPrefixCls`, `rc-notification`) no longer appears in `apps/extension/dist/chrome`, neither base nor branch bundles `moment` or `dayjs`, and the `moment` matches are unchanged wordlist and message text | Passed locally; of the 71 MV3 ZIP entries only `background.js` differs from the base, and only in the four `bitcoinjs-lib` modules 6.1.8 changes (see below) | Store-channel build passed locally at `374f694e`; neither `apps/extension/dist/chrome` nor the packaged ZIP contains `picomatch` code, and the change touches no build input | Not rerun; no build input changed | Not rerun locally; branch CI builds the package (see below) | Passed (see below) | Passed locally; the development build (`build:chrome:mv3:dev`) compiled with no error | Passed locally; of the 68 MV3 ZIP entries only `ui.js` and `ui.js.LICENSE.txt` differ from the base (see below); the development build (`build:chrome:mv3:dev`) compiled with no error | Passed locally |
| Deterministic extension packaging | Not rerun locally; remains a branch CI gate | Passed locally as a non-canonical drill (`--allow-toolchain-mismatch`); canonical run in branch CI | Passed locally on the pinned Node 22.22.3 and pnpm 8.6.0 | Not rerun as `build:repro:extension`; the base and branch `package:test` ZIPs are byte-identical in a non-canonical local drill on Node 24.22.1; canonical run in branch CI | Passed on the pinned Node 22.22.3 and pnpm 11.28.9; module ids differ from the base, module code does not (see below) | Passed locally as a non-canonical drill (`--allow-toolchain-mismatch`) on Node 24.22.2 and pnpm 11.28.9; canonical run in branch CI | Not rerun as `build:repro:extension`; the base build reproduces the ZIP SHA-256 CI printed for `de81656`; canonical run in branch CI | Not rerun; no build input changed | Not rerun; no build input changed | Not rerun locally; branch CI runs `build:repro:extension` | Passed on the pinned Node 22.22.3 without a toolchain override and on Node 24.23.0: both builds gave SHA-256 `ce6f76529f97dba4b5b10cb717a8211070a4cb0501ea06460d751aa12947e04f`, 1,689,807 bytes, the base's ZIP byte for byte | Passed locally as a non-canonical drill (`--allow-toolchain-mismatch`) on Node 24.23.0 and pnpm 11.28.9; the store ZIP is byte-identical to the base's (see below); canonical run in branch CI | Passed locally as a non-canonical drill (`--allow-toolchain-mismatch`) on Node 24.23.0 and pnpm 11.28.9, two builds byte-identical; canonical run in branch CI | Passed locally on Node 22.22.3 and pnpm 11.28.9; two builds byte-identical, and byte-identical to the build before the overrides (see below); canonical run in branch CI |
| PQC suite | Golden fixture verified locally; build, WASM hash, MV3 smoke, import smoke, and reproducible rebuild remain branch CI gates | Golden fixture verified locally; `Verify @qbit/pqc` passed in branch CI | Golden fixture verified locally; remaining PQC gates run in branch CI | Golden fixture verified locally; remaining PQC gates run in branch CI | Golden fixture verified locally; remaining PQC gates run in branch CI | PQC golden and package-vector tests and the extension import smoke passed locally; remaining PQC gates run in branch CI | PQC golden and package-vector tests and the SDK package pin check passed locally; remaining PQC gates run in branch CI | Not rerun; no PQC input changed | Not rerun; no PQC input changed | Not rerun locally; remains a branch CI gate | Golden vectors ran with the workspace tests; the rest remains a branch CI gate | PQC golden and protocol-vector tests passed locally; remaining PQC gates run in branch CI | PQC golden and protocol-vector tests passed locally; remaining PQC gates run in branch CI | PQC golden and protocol-vector tests passed locally; remaining PQC gates run in branch CI |
| Playwright | Not rerun locally; remains a branch CI gate | `Playwright G3 scenarios` passed in branch CI | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not run locally; branch CI runs it on the signed head, against a byte-identical bundle | Not rerun locally; remains a branch CI gate | Not rerun locally after the change was rebuilt on #270 and #268; before that, all 68 G3 scenarios passed locally on the regtest harness with no retries, on the e2e build of `74bad92d`, Node 24.23.0 and the pinned Chromium 1228, and after the navigation fix the 27 lock, unlock-history, biometric-unlock, send-draft, send-plan and reset-wallet scenarios passed again with no retries on the e2e build of `af2bb705`, whose `ui.js` is byte-identical to the final store build's; branch CI runs them on a signed head | Not rerun locally; remains a branch CI gate |
| Regtest integration smoke | Not rerun locally; remains a branch CI gate | Not rerun locally; runs in the `conformance-smoke` job, which passed in branch CI | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not run locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate |
| qbit Core conformance | Not rerun locally; remains a branch CI gate | `conformance-smoke` passed in branch CI | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not run locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate | Not rerun locally; remains a branch CI gate |

The local evidence host ran the repository pins, Node 22.22.3 with pnpm 8.6.0
through Corepack; gates not rerun locally remain enforced by the PR's branch
CI. The 2026-10-16 refresh ran locally on Node 22.23.3 with pnpm 8.6.0, so the
deterministic-packaging drill there is non-canonical; branch CI runs the
pinned toolchain. The 2026-10-23 refresh ran locally on the pinned Node
22.22.3 and pnpm 8.6.0.

The 2026-11-02 refresh ran locally on Node 24.22.1 with pnpm 8.6.0, outside
the pinned Node 22.22.3, so its results are a non-canonical local drill and
branch CI runs the pinned toolchain. The base `0168a04` and the change were
installed from scratch and built the same way on that host, and the extension
ZIP from `package:test -- --artifact-version 1.0.7` is byte-identical (SHA-256
`4c788eb2fc4c9a918e4fe549e57d3d3518f5c44b5e74fa3e6156f306e018ee20`). The
hoisted layout changed only for `follow-redirects` itself.

The 2026-11-03 move to pnpm 11.28.9 ran locally on the pinned Node 22.22.3
and pnpm 11.28.9. The base `d22cc51`, installed with pnpm 8.6.0 and packaged
with `package:test -- --artifact-version 1.0.7`, gives ZIP SHA-256
`8d2bbe95fb61d6d111e80d8fa9f1536873ac45d071764be64015d6ddcc280abb`; the
change passes `build:repro:extension` with SHA-256
`0573d8d6fb87db9eb71ee821ab3234a76d27c01dc5b69bd98c82799d2ae2d79c`. Of the 73
files, 68 are byte-identical. `background.js`, `content-script.js`,
`pageProvider.js`, and `ui.js` differ only in webpack's deterministic module
ids, which hash each module's path: pnpm 11 hoists `babel-loader@8.2.5`, which
appears in 1,425 module identifiers, and `react-redux`'s
`use-sync-external-store@1.6.0` to different paths, and no bundled package
changes version. The PQC WebAssembly asset keeps its bytes under a new
id-derived name. Built with `moduleIds` and `chunkIds` set to `natural`, the
base and branch webpack outputs are byte-identical.

The 2026-11-05 removals ran locally on Node 24.22.2 with pnpm 11.28.9, outside
the pinned Node 22.22.3, so their results are a non-canonical local drill and
branch CI runs the pinned toolchain. The base `0638892` and this branch's
rebased final tree were installed from empty `node_modules` and built the same
way, with the workspace builds and `package:test -- --artifact-version 1.0.7`.
The comparison covers every change on this branch, not only the two dependency
removals, and the branch removes code from the extension, so the ZIPs differ:
`5a02ef86d15cdf044ee13af942b383bcee55f38941a4838b5b7c1e2062f6a6dc` became
`d585f7e60762260cf855f18e8b540277afc89d861129667f7c4791962667db7f`, 127,016
bytes smaller. Uncompressed, `background.js` is 272,360 bytes and `ui.js`
187,754 bytes smaller, their license notices are shorter, the six locale files
lose the deleted keys, and `images/icons/artifacts/announcement_art.png` is
gone; the other 61 entries are byte-identical. Two clean rebuilds
through `build:repro:extension -- --allow-toolchain-mismatch` produced the same
ZIP. The 2026-11-05 evidence was generated at `a941b06e`.

The 2026-11-10 move to `bitcoinjs-lib` 6.1.8 ran locally on Node 24.22.2 with
pnpm 11.28.9, outside the pinned Node 22.22.3, so its results are a
non-canonical local drill and branch CI runs the pinned toolchain. The base
`de81656` and this change's tree were installed and built the same way, with
the workspace builds and `package:test -- --artifact-version 1.0.8`; the
branch was built before its changeset was reworded, which changes no build
input. The base ZIP has SHA-256
`0cd22edb3374205c5fb6dec5d078af6c960a0fad653af891752a6fe350182a8e`, the hash
CI printed for `de81656` (run 42108542017), and the branch ZIP has
`689001446fb3f9ddfc3dad6851b17b8eece383fe1040f0bb024323c376f22fda`. Of the 71
entries, 70 are byte-identical. `background.js` is 186 bytes larger and
differs only in the four
`bitcoinjs-lib` modules that 6.1.8 changes: `fastMerkleRoot` reports an
adjacent equal pair, `Block.calculateMerkleRoot` passes that flag on and
`checkTxRoots` rejects a block that raises it, `initEccLib` accepts an options
argument, and `Transaction` gains `stripWitnesses`. Webpack's module ids are
unchanged, and the PSBT module, which the workspace patch edits, is
byte-identical. The dependency evidence for that `bitcoinjs-lib` update was
generated at `41ce38b8`.

For the November 18 SDK update, the two new npm tarballs matched the signed
qbit-js v0.1.2 release. The API and protocol packages each retain the MIT license.
The frozen installs preserved the hoisted paths of all 3,005 registry package
instances when comparing the release base with the SDK update. Two Chrome builds
of the dependency-only change produced the same SHA-256,
`546a0a0615fcc5bce84bdf438d34a7a785f4bae6acc59a47cdcfcc5c7b18ba0d`.

On November 19, `@qbit/wallet-core` dropped `@bitcoinerlab/secp256k1`, the
pure-JS curve its ECC manager chose only on a React Native platform, which the
extension never runs on. Relocking the base lockfile removes only that
package's importer entry, package entry and snapshot. The advisory records are
unchanged, and the live dependency policy passed with 0 critical or high
records. Of the 71 MV3 ZIP entries, only `background.js` differs from the base
`c278cd85`. It loses four modules: `@bitcoinerlab/secp256k1`, the CommonJS build
of `@noble/secp256k1`, the empty `crypto` stub that build required, and a Babel
helper only it used. The `@noble/hashes` CommonJS `hmac` and `sha256` modules
drop exports that only `@bitcoinerlab/secp256k1` read, and the wallet-core
module loses its React Native branch. Another 31 modules differ only in minified
local names. No webpack module id moved, so no bundled package changed its
hoisted path. The store ZIP shrinks from 1,831,587 to 1,823,598 bytes.

The 2026-11-20 removal of `@zxing/library`, `@zxing/browser` and
`@unisat/animated-qr` ran locally on Node 24.22.3 with pnpm 11.28.9, outside
the pinned Node 22.22.3, so its results are a non-canonical local drill and
branch CI runs the pinned toolchain. Its lockfile is one pnpm 11.28.9 relock
of the base lockfile that only deletes the 15 identities, and the frozen
install passed against it. Every gate here ran on the tree of `7ee90e9a`,
the security suites with the evidence regenerated there. Lint passed with zero
errors; its unique warnings fell from base `fa23068b`'s 2,359 to 2,325, all
in removed or edited files, and no file gains a warning for any rule. The
workspace typecheck and builds passed, and the root `tsc` run over
`apps/extension` has the same 20 errors as the base. The workspace tests passed:
413 Vitest files with 9,038 tests, 131 extension script tests, and 12 PQC
golden and 3 protocol-vector tests. The adversarial suite, with its 279
policy-tooling tests, and the live dependency policy passed, with 0
critical/high records and no exception in force. The store builds
(`build:chrome:mv3`) of the base and of `7ee90e9a` share 60 of the base's 69
ZIP entries byte for byte. `ui.js` is 460,034 bytes smaller and no longer
carries the QR scanner or the animated-QR code; `background.js` is 289 bytes
smaller, having lost the two controller methods that refused and three UI-port
names; the six locale files lose 30 keys; and
`images/icons/artifacts/singer-info.svg` is gone. The ZIP fell from 1,817,319
to 1,686,723 bytes. The dependency inventory regenerated then identified
`7ee90e9a` as its audited commit.

The 2026-12-01 `cross-spawn` override was relocked with pnpm 11.28.9
(`--lockfile-only`) on Node 24.23.0, outside the pinned Node 22.22.3, on a
host with no installed `node_modules`, so no gate but the live dependency
policy ran locally, and that run is non-canonical. The relock replaces only
the `cross-spawn` identity, whose 7.1.2 release has the same three
dependencies and engines as 7.0.6, so the lockfile graph differs only in that
one package; that the hoisted layout does too is inferred from it, not
checked by an install here. Its dependents (`cross-env`, `eslint`, `execa`,
`foreground-child`, `react-dev-utils` and `spawndamnit`) are build, lint, test
and release tooling, and no tracked source imports `cross-spawn`. Between
7.0.6 and 7.1.2, every code change is on a path that runs only on Windows, and
`index.js` and `LICENSE` are byte-identical. The branch CI runs build and
reproduce the extension on the pinned toolchain. The regenerated dependency
inventory identifies `f5dbf35d` as its audited commit.

The 2026-12-04 removal of `lerna` ran locally with pnpm 11.28.9. The frozen
install, CI's package builds and the reproducible packaging also ran on the
pinned Node 22.22.3 in a fresh checkout, and gave the same store ZIP as on
Node 24.23.0, where every other gate ran, so only the Node 24 runs of lint,
typecheck and tests are non-canonical. A fresh checkout with no `lib/` output
built from the root `corepack pnpm build`: pnpm built the 16 packages that
have a `build` script, skipped the extension, which has none, and started
each build only after the builds of its workspace dependencies had finished
(38 such edges), with `@qbit/wallet-background` last, as CI builds it.
Removing the 334 packages changes the version that pnpm's hoisted linker
places in the root `node_modules` for 29 tooling packages, and without the
root declarations below also for `buffer` and possibly `react-is`, which are
bundled. The extension's webpack `ProvidePlugin` turns each use of the global
`Buffer` into `require('buffer')`, resolved from the module's nearest
`node_modules`. In the 1.0.13 bundle, 80 modules reach the root `buffer` 5.7.1
that way or by
requiring it as Node's built-in: `bitcoinjs-lib`, `bip174`, `bip39`,
`safe-buffer`, `@metamask/browser-passworder` and other third-party packages,
and the built `@qbit/keyring-service`, `@qbit/tx-helpers` and
`@qbit/wallet-background`, none of which declares `buffer`.
`@qbit/wallet-core` imports its own 6.0.3. `react-redux` and `rc-util` share
the root `react-is` 18.3.1, and `hoist-non-react-statics` has its own 16.13.1.
Without `lerna`'s tree, which held a second `buffer` 5.7.1 dependent (`nx`) and
a third `react-is` 18.3.1 dependent (`pretty-format` 30), the linker, which
fills a root slot by the number of dependents unless the repository root
declares the package, put `buffer` 6.0.3 at the root: the bundled
`background.js` lost its 5.7.1 copy and `ui.js` switched to 6.0.3. `react-is`
became a two-against-two tie: one relock here kept 18.3.1 at the root, while
the feasibility trial's put 16.13.1 there and nested 18.3.1 under
`react-redux` and `rc-util`, which gave `ui.js` another copy. The repository
root therefore declares
`buffer` 5.7.1 and `react-is` 18.3.1: the root manifest is the only one whose
dependencies the linker always places in the root `node_modules`, so those
copies no longer depend on how many other packages need them. With the
declarations, every one of the 1,131 source files of the production webpack
build has the same resolved path, chunks, module id and content as at the
base, no directory holding a bundled module changed version, and the 29 root
moves are build, test and release tooling that no tracked source imports.
The store ZIP is byte-identical to the base's, so `background.js`, `ui.js`
and every other entry of its manifest are unchanged. The dependency
inventory regenerated then identified `e94be446` as its audited commit.

The 2026-12-05 `ws` override and Jest 27 removal ran locally on Node 24.23.0
with pnpm 11.28.9, outside the pinned Node 22.22.3, so its results are a
non-canonical local drill and branch CI runs the pinned toolchain.
`build:repro:extension` built the store ZIP twice, byte-identical, with SHA-256
`ce6f76529f97dba4b5b10cb717a8211070a4cb0501ea06460d751aa12947e04f` and
1,689,807 bytes: the 1.0.13 store ZIP, which branch CI's build of the base gave
too. No tracked source imports `ws`, and neither `ws` nor Jest is in the ZIP.
The lockfile's only other movement is the optional `type-fest` peer of
`@pmmmwh/react-refresh-webpack-plugin`, which only the development build loads:
0.21.3 left with Jest 27, and the peer now binds to 0.20.2, already in the
lockfile. `type-fest` ships only type declarations, which the plugin names in
JSDoc comments, and the development build compiled. `@types/jest` was not in
any tsconfig's `types` list, and `corepack pnpm -r typecheck` passes without
it. The polyfills that only `react-app-polyfill` brought in (`core-js@3.46.0`,
`regenerator-runtime@0.13.11`, `whatwg-fetch@3.6.20`, `promise@8.3.0` and
`raf@3.4.1`) left the lockfile; no source imports them, and the ZIP did not
change. The dependency inventory regenerated then identified `419147d9` as its
audited commit.

The 2026-12-05 move to `react-router-dom` 7.18.7 ran locally on Node 24.23.0
with pnpm 11.28.9, outside the pinned Node 22.22.3, so its results are a
non-canonical local drill and branch CI runs the pinned toolchain. The base and
the change were installed and built the same way. The base store ZIP has
SHA-256 `ce6f76529f97dba4b5b10cb717a8211070a4cb0501ea06460d751aa12947e04f`
(1,689,807 bytes), as CI's Node 22 build of 1.0.13's tree does, and the
change's has `dd5663c8dc0030438fa57f242334f1c7110256139b72eac3538b0cfd7e35ed21`
(1,701,984 bytes), as it had on 1.0.13's lockfile, before it was rebuilt on
#270 and #268. Of the 68 entries, 66 are byte-identical, `background.js`,
`content-script.js`, `pageProvider.js` and `phishing-warning.js` among them:
the router is UI-only. `ui.js` is 32,975 bytes larger. react-router 7.18.7's
`exports` map points every condition at its development build, which differs
from its production build only in a constant that enables eight developer
warnings, so those warnings ship; neither `resolve.conditionNames` nor
`NODE_ENV` can select the production build. `ui.js` also keeps one `import()`
of a route module, from framework-mode prefetching, which runs only under the
framework context that `HydratedRouter` provides and the wallet never renders;
the pages' CSP (`script-src 'self' 'wasm-unsafe-eval'`) would confine it to
files packaged in the extension. `ui.js.LICENSE.txt` names react-router v7.18.7
instead of React Router v6.3.0. Neither `cookie` nor `set-cookie-parser`, which
only v7's server-side cookie helpers use, is in the bundle. Two behaviours of
6.3.0 that 7.18.7 changes are kept in the wallet's code: route updates stay
urgent (`useTransitions={false}` in `MainRoute.tsx`), and a route asked for
through the navigation context before the router's first effects have run still
does nothing (`NavigationProvider.tsx`), so a page restored on Home while
locked reaches the unlock screen with no route state and offers Touch ID by
itself. One difference remains: in a window where an unlock put Home in the
unlock screen's place, 6.3.0 numbered every later history entry NaN, so Back on
Security, and on a screen opened from Security or Advanced settings, put
Settings in place instead of stepping back; it now steps back, showing the same
screens. After an unlock that steps back to the send form or to a send plan's
screen, the numbering, and Back, are unchanged. The regenerated dependency
inventory identifies `a7136a13` as its audited commit.

The 2026-12-23 overrides ran locally on the pinned Node 22.22.3 with pnpm
11.28.9. The store ZIP built from #275's tree has SHA-256
`dd97958f0021d3f7d53f287ee06cfadbec8c25dc6900284236633ee4ab6bce0f` with the
previous lockfile and with this one. The regenerated dependency inventory
identifies `e5ff8353` as its audited commit.

## Limitations and ongoing ownership

- The policy and inventory establish repository and release-path controls; they
  do not prove that an upstream publisher or pinned Action commit is benign.
- Advisory severity and path analysis are inputs, not substitutes for exploit
  review. Moderate and low findings remain tracked in the generated inventory.
- No risk exception is in force, so any new critical or high record fails CI
  until it is patched or accepted through a schema-v2 exception.
- Release evidence must retain the policy output, audit snapshot, inventory,
  submodule commits, extension ZIP manifest, and extension ZIP SHA-256.

Dependency modernization and exception removal are tracked in issue #161.
The work also supports the broader release-readiness context in #96, #79,
and #77.
