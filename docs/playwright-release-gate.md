# Browser Release Gate

The Playwright G3 gate drives the unpacked Chrome MV3 extension in headful
Chromium against a clean qbit regtest backend. It is a release gate: every row
must pass on its first attempt, and a passing retry is still a blocking flaky
result in CI.

## Prerequisites

- Node.js 22 and the repository-pinned pnpm 11.28.9 (`packageManager` in
  `package.json`) through Corepack.
- Docker Engine 25 or later with `docker compose` (the `qbitd` healthcheck uses
  `start_interval`).
- The repository-local Playwright Chromium installation.

Do not install global npm packages or add fixed delays to make a row pass.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm test:e2e:install-browser
corepack pnpm test:e2e:build
```

The extension bundle must exist at `apps/extension/dist/chrome`. Playwright
launches a persistent, isolated browser profile with `--load-extension` and
`--disable-extensions-except`, then discovers the extension from its MV3
service worker. Every spec except `phishing.spec.ts`, `provider-ready.spec.ts`,
`reset-wallet.spec.ts`, `switch-account.spec.ts` and `upgrade.spec.ts` resets
the Docker volumes, starts qbitd and electrs-qbit, funds through qbit Core, and
mines confirmations explicitly. The phishing and provider-ready scenarios need no
regtest node and serve their pages from loopback fixture servers. The
switch-account and reset-wallet scenarios need no regtest node either: their
wallets live on Regtest, whose indexer is a loopback stand-in for a chain on
which no address has any activity, and the reset-wallet dapp page is a loopback
fixture server. The switcher-totals scenario funds accounts and uses the
regtest stack. The stand-in can also report funds in an address's
statistics, hold or fail its statistics reads, and count them; the
switch-account balance rows use that to see which reads reach it. Nor does
the upgrade scenario: it seeds the profile with the data that the 1.0.5,
1.0.6 and 1.0.7 releases stored (`tests/fixtures/release-storage`), and the
browser reaches nothing but loopback. The reset removes only the
volumes of the selected compose project, so set `COMPOSE_PROJECT_NAME` to run
the gate in an isolated project when the default `qbit-wallet-regtest`
project's data must be preserved.

## Commands

Run one scenario from a clean deterministic state:

```sh
corepack pnpm exec playwright test tests/e2e/scenarios/onboard.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/receive.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/send.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/send-draft.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/consolidation.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/send-plan.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/dapp.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/dapp-events.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/approval-hierarchy.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/phishing.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/provider-ready.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/recovery.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/lock.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/biometric-unlock.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/unlock-history.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/switch-account.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/switcher-totals.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/reset-wallet.spec.ts
corepack pnpm exec playwright test tests/e2e/scenarios/upgrade.spec.ts
```

The consolidation scenario runs one of two plans, which
`QBIT_E2E_CONSOLIDATION_PLAN` chooses: `short` or `full` (see
[Consolidation](#consolidation)). Unset or empty, it is `short` when
`CI=true`, as in the G3 job, and `full` otherwise. Any other value fails the
test before the harness is reset, naming the variable and the accepted
values. The test title names the plan that ran.

```sh
QBIT_E2E_CONSOLIDATION_PLAN=short corepack pnpm exec playwright test tests/e2e/scenarios/consolidation.spec.ts
```

Run the complete local gate after building:

```sh
corepack pnpm exec playwright test
```

Before handoff, run the harness typecheck and the repository build gates:

```sh
corepack pnpm exec tsc --noEmit -p tests/e2e/tsconfig.json
corepack pnpm typecheck
corepack pnpm test:e2e:build
```

CI runs the same command in headful Chromium through `xvfb-run`, with one
worker and one bounded retry. `forbidOnly` and `failOnFlakyTests` are enabled in
CI, so focused tests and retry-only passes fail the job.

CI splits the suite into five shards that run in parallel, each on its own
runner with its own extension build and regtest harness: the jobs
`Playwright G3 shard 1 of 5` to `Playwright G3 shard 5 of 5` each run
`playwright test --shard=<n>/5`. Playwright gives each shard whole files, in
file order, by test count, so every test runs in exactly one shard. The
required check, `Playwright G3 scenarios`, passes only when all five passed.
See [Sharded G3 scenarios](ci-tree-pass-marker.md#sharded-g3-scenarios). On
a pull request whose head commit is not signed, the shards wait for a signed
head (see [Signed heads](#signed-heads)). To run what one shard runs:

```sh
corepack pnpm exec playwright test --list --shard=3/5
corepack pnpm exec playwright test --shard=3/5
```

## Signed heads

A pull request lands as one signed commit (see
[CONTRIBUTING.md](../CONTRIBUTING.md)), and review rounds push unsigned
commits that never land. From 2026-11-11, 93 of the 155 G3 runs on
feature-branch pull requests, about 64% of G3's runner-minutes, ran on such
heads. A full G3 run costs about 39 runner-minutes across the five shards.
So on a pull request, CI runs G3 once the head commit is signed.

On each `pull_request` run, `Tree pass marker` decides, in this order, and
the first rule that applies settles it:

1. The pull request has the `ci:full-run` label: G3 runs in full.
2. A [tree pass marker](ci-tree-pass-marker.md) vouches for the tree: the
   shards skip their steps, as before.
3. The pull request changes only documentation that no skipped step reads,
   or only that and the extension version
   ([Docs-only changes](ci-docs-only.md)): the same.
4. GitHub has not verified the signature of the head commit: G3 **waits for
   a signed head**.
5. Otherwise G3 runs in full.

Pushes to `main` and manual dispatches always run in full.

The last step of `Tree pass marker`,
`Check whether the head commit is signed`, runs
[`scripts/security/signed-head-gate.mjs`](../scripts/security/signed-head-gate.mjs).
It looks at the marker's and the docs-only step's verdicts first: on a marker
hit or a docs-only change it sends no request at all. Otherwise it reads the
labels, and then, without the label, the head commit from this repository
(`GET /repos/{repo}/commits/{head SHA}`), a fork's head included. It waits
only when GitHub answered HTTP 200 for exactly that commit, with
`commit.verification.verified` exactly `false` and a reason that says for
certain that the commit is not validly signed: `unsigned`, `unknown_key`,
`no_user`, `unverified_email`, `bad_email`, `expired_key`, `not_signing_key`,
`malformed_signature`, `invalid` or `unknown_signature_type`, as GitHub's
REST documentation of `verification.reason` lists them. Every doubt runs G3
in full under its real name, never a pass and never a wait: a verified head;
any other reason, such as `gpgverify_error`, `gpgverify_unavailable`,
`ocsp_pending`, `ocsp_error` or one GitHub adds later; a failed request; one
that does not answer within its 15 seconds, or within the 30 seconds both
requests share; an answer for another commit or one it cannot read; labels it
cannot read; and a `Tree pass marker` that did not succeed. A wiring error,
such as a missing token or a head SHA that is not a full object ID, fails the
step and so `Tree pass marker`, which also runs G3 in full. The settings that
only a request needs, the token among them, are checked when the step sends
one, so not on a marker hit or a docs-only change. The step's notice and
summary give the decision and its reason on one line.

While a run waits for a signed head:

- No shard starts: the job `Playwright G3 shard <n> of 5` is skipped whole,
  so it takes no runner.
- The job `playwright-release-gate` runs, as it always does, under the name
  `Playwright G3 scenarios (waits for a signed head)`. Its check step passes
  only when the shards' result is `skipped` and no shard recorded that it
  ran; anything else fails it. It records nothing, so `tested` stays unset.
- The run reports no check named `Playwright G3 scenarios`.
- `Record tree pass` does not run, so nothing is saved.

The checks list then shows
`Playwright G3 scenarios (waits for a signed head)` as passed and the shard
job as skipped. Where `Playwright G3 scenarios` is required (see
[`.github/rulesets/README.md`](../.github/rulesets/README.md)), it stays
pending, neither passing nor failing, unless an earlier run on the same
commit already reported it: a run with `ci:full-run` that passed keeps its
pass after the label is removed and the run re-run, and a run cancelled
before `Tree pass marker` finished keeps its failure. To run G3, sign the
head commit and push it, or add the `ci:full-run` label and choose
"Re-run all jobs".
The summaries of `Tree pass marker` and of the waiting job say the same.

**Naming.** The job's name is computed from the `needs` context, which
`jobs.<job_id>.name` may read. It is
`Playwright G3 scenarios (waits for a signed head)` when `Tree pass marker`
succeeded and said wait, and exactly `Playwright G3 scenarios` in every
other state: a `Tree pass marker` that failed, was cancelled or was skipped,
empty outputs, a push to `main` and a manual dispatch. On a commit that no
earlier run reported the required check for, this leaves it pending, not
red. A red required check on every review push
would read as a G3 failure, and a passing one would let an untested head
through. The job cannot simply be skipped instead: a job skipped by its own
`if` reports success, which satisfies a required check. The wiring tests
evaluate the name in each state, check that it can render only these two
names, and check that the waiting one is no required check. GitHub computes
the check's name when the job runs, so only a live run can confirm it. The
first run on an unsigned head did, on pull request #236: the job reported as
`Playwright G3 scenarios (waits for a signed head)`, the shard matrix showed
as one skipped check, and the head commit had no check named
`Playwright G3 scenarios`.

If GitHub ever stops giving the computed name, the fallback is small: keep
the literal name `Playwright G3 scenarios`, and make the check step's waiting
branch fail with its "To run G3" message instead of passing with it. The
wait then shows as a red required check that names the way out.

## Scenario Matrix

The complete gate is 68 tests (`corepack pnpm exec playwright test --list`).
The results and times below are from the `Playwright G3 scenarios` job in run
40526893310 (PR #327, head `4d7c6741`, 2026-10-27), which ran the 14 tests
then in the gate: all 14 passed on the first attempt with none flaky or
skipped in 9.0 minutes. The 54 tests added since show "Not recorded" until a
recorded run includes them. The line numbers are those of the current specs.
Times are CI timings, not performance budgets. Signing samples are recorded
separately with two-decimal millisecond precision.

| Row                   | Test                                      | Required coverage                                                                                          | Result       | CI time |
| --------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------ | ------: |
| MV3 harness           | `foundation/mv3-harness.spec.ts:4`        | Load the unpacked extension and a clean regtest service worker                                             | Pass         |   4.2 s |
| Onboard               | `scenarios/onboard.spec.ts:5`             | Create, back up, and open a Qbit P2MR wallet on regtest                                                    | Pass         |  14.9 s |
| Receive/fund/rotate   | `scenarios/receive.spec.ts:5`             | Fund issued addresses, rotate safely, mine, and retain previous addresses                                  | Pass         |  26.2 s |
| Send                  | `scenarios/send.spec.ts:23`               | Dust rejection; single/multi-input fees; exact displayed/on-chain fee equality; RBF replacement            | Pass         |  67.7 s |
| Send at relay floor   | `scenarios/send.spec.ts:254`              | Custom 0.25 bits/vB: fee is vsize × 0.25 rounded up, accepted, equal on chain, confirmed; 0.24 blocks Next | Not recorded |       — |
| Draft not saved       | `scenarios/send-draft.spec.ts:142`        | Nothing typed into the send form is saved to storage, before or after a lock                               | Not recorded |       — |
| Draft after restart   | `scenarios/send-draft.spec.ts:171`        | After a restart and a network switch, the form opened by its route is empty, also after a reload           | Not recorded |       — |
| Draft on reload       | `scenarios/send-draft.spec.ts:203`        | Reloading the tab on the send form opens it empty                                                          | Not recorded |       — |
| Draft account switch  | `scenarios/send-draft.spec.ts:220`        | Switching account in the page empties the send form                                                        | Not recorded |       — |
| Draft network switch  | `scenarios/send-draft.spec.ts:233`        | Switching network in the page empties the send form                                                        | Not recorded |       — |
| Draft, other window   | `scenarios/send-draft.spec.ts:247`        | An account switch in another window empties the open form; hiding balances there does not                  | Not recorded |       — |
| Draft, other network  | `scenarios/send-draft.spec.ts:286`        | A network switch in another window empties the open form                                                   | Not recorded |       — |
| Draft across a lock   | `scenarios/send-draft.spec.ts:305`        | The open page keeps the form across Back, Forward and a lock; Send starts a new one                        | Not recorded |       — |
| Consolidation         | `scenarios/consolidation.spec.ts:145`     | Batches at 106 and a smaller size for a refused account; still refused below 500; a send reads its history | Not recorded |       — |
| Send plan             | `scenarios/send-plan.spec.ts:117`         | 214 outputs, MAX, one review: 2 merges, then the payment; reopen mid-signing; exact amount, fee, spends    | Not recorded |       — |
| dApp                  | `scenarios/dapp.spec.ts:37`               | Connect; message sign/verify; PSBT sign; broadcast; revoke                                                 | Pass         |  30.8 s |
| dApp events           | `scenarios/dapp-events.spec.ts:7`         | A site setting, a lock and a revocation reach only the sites they concern                                  | Not recorded |       — |
| Approval hierarchy    | `scenarios/approval-hierarchy.spec.ts:72` | Connect, message, provider Send PSBT at 360x600 in light and dark: warning, payload first, gate            | Pass         |  30.0 s |
| Phishing block        | `scenarios/phishing.spec.ts:265`          | Block a direct navigation to a denylisted host before it reaches the network                               | Pass         |   2.1 s |
| Phishing redirect     | `scenarios/phishing.spec.ts:282`          | Warn on a same-site redirect to a denylisted host; Proceed loads the site                                  | Not recorded |       — |
| Phishing link wrapper | `scenarios/phishing.spec.ts:282`          | Warn on another site's link wrapper to a denylisted host; Proceed loads the site                           | Not recorded |       — |
| Phishing site access  | `scenarios/phishing.spec.ts:318`          | Fall back to the block rule while site access is withheld; warn again once it is granted                   | Not recorded |       — |
| Phishing new tab      | `scenarios/phishing.spec.ts:356`          | Warn in the new tab a link opens, and leave the source tab alone                                           | Not recorded |       — |
| Phishing proceed      | `scenarios/phishing.spec.ts:381`          | Warn on a denylisted link; Proceed lifts only that host, which gets no wallet provider                     | Pass         |   7.4 s |
| Phishing form         | `scenarios/phishing.spec.ts:434`          | A form from another tab reaches a host the user proceeded to once                                          | Not recorded |       — |
| Phishing race         | `scenarios/phishing.spec.ts:462`          | Warn on a link clicked while the service worker runs; the warning page stays (#320)                        | Pass         |   5.8 s |
| Phishing rule status  | `scenarios/phishing.spec.ts:493`          | The wallet pages report the installed block rule                                                           | Not recorded |       — |
| Phishing invalid name | `scenarios/phishing.spec.ts:510`          | No Proceed for a denylisted name outside DNS syntax, and the warning says why                              | Not recorded |       — |
| Phishing rule missing | `scenarios/phishing.spec.ts:525`          | Warn before a denylisted page runs script while the block rule is missing                                  | Not recorded |       — |
| Phishing lookalike    | `scenarios/phishing.spec.ts:575`          | Warn before a `qbit.<tld>` lookalike outside the denylist runs script; Proceed loads it without a provider | Not recorded |       — |
| Phishing back button  | `scenarios/phishing.spec.ts:612`          | Back from the warning for a lookalike opened by its address returns to the page before                     | Not recorded |       — |
| Provider ready        | `scenarios/provider-ready.spec.ts:240`    | A page that listens before the wallet loads hears it is ready, and a late listener can ask                 | Not recorded |       — |
| Provider ready frames | `scenarios/provider-ready.spec.ts:261`    | A frame of another origin gets its own event and announcement; a sandboxed frame gets neither              | Not recorded |       — |
| Wipe/restore          | `scenarios/recovery.spec.ts:88`           | Passphrase separation; exact addresses, balances, floors, and warnings after restore                       | Pass         | 126.0 s |
| Lock                  | `scenarios/lock.spec.ts:27`               | Wrong password, unlock, persisted state, and browser restart                                               | Pass         |  33.4 s |
| Auto-lock             | `scenarios/lock.spec.ts:95`               | Onboarding keepalive stays bounded across an MV3 service-worker restart                                    | Pass         |  56.1 s |
| Window close          | `scenarios/lock.spec.ts:166`              | Closing the last normal window locks the wallet; a wallet popup and a reopened window show the lock screen | Not recorded |       — |
| Lock after onboarding | `scenarios/lock.spec.ts:264`              | The creating page shows the lock screen on a lock and an auto-lock; a page left on Welcome does on a lock  | Not recorded |       — |
| Biometric B1          | `scenarios/biometric-unlock.spec.ts:42`   | Onboarding enrollment, TouchID unlock, and password-change re-wrap                                         | Pass         |  16.8 s |
| Biometric B2          | `scenarios/biometric-unlock.spec.ts:126`  | Settings enrollment with step-up, persistence across restart, and disable                                  | Pass         |  19.8 s |
| Unlock in a tab       | `scenarios/unlock-history.spec.ts:59`     | In a tab opened locked, the unlock leaves Home as the tab's one wallet entry; Back leaves the wallet       | Not recorded |       — |
| Back from Home        | `scenarios/unlock-history.spec.ts:76`     | In a tab opened unlocked, Back from Home leaves the wallet instead of landing on Home again                | Not recorded |       — |
| Unlock after a lock   | `scenarios/unlock-history.spec.ts:88`     | A lock from Settings and an unlock leave Settings, then Home; Back shows Settings, not the unlock screen   | Not recorded |       — |
| Home lock button      | `scenarios/unlock-history.spec.ts:117`    | Home's lock button leaves one unlock entry in Home's place; the unlock puts Home back; Back leaves         | Not recorded |       — |
| Lock on Home          | `scenarios/unlock-history.spec.ts:139`    | A lock from outside the page while Home shows: one unlock entry in Home's place, then Home back            | Not recorded |       — |
| Lock on the send form | `scenarios/unlock-history.spec.ts:159`    | A lock while the send form shows: the unlock shows the form with what was typed; Back gives Home           | Not recorded |       — |
| Switch account        | `scenarios/switch-account.spec.ts:145`    | The card names the wallet; two taps switch wallets; Add account and search                                 | Not recorded |       — |
| Rename wallet         | `scenarios/switch-account.spec.ts:371`    | Rename Wallet, Edit Name and Change Color persist after the popup is reopened                              | Not recorded |       — |
| Remove wallet         | `scenarios/switch-account.spec.ts:441`    | Remove Wallet, new wallets named "Wallet N"; the last wallet opens the reset, and Cancel keeps it          | Not recorded |       — |
| Read-only wallet      | `scenarios/switch-account.spec.ts:534`    | Read Only, no Add Account; its account and wallet total show `--` and get no statistics read               | Not recorded |       — |
| Switcher zeros        | `scenarios/switch-account.spec.ts:655`    | On an empty chain every account row and every wallet total shows 0 with the unit                           | Not recorded |       — |
| Switcher funded       | `scenarios/switcher-totals.spec.ts:88`    | Funded accounts show their totals, wallets the sum of theirs; the current row equals the home total        | Not recorded |       — |
| Switcher after a send | `scenarios/switcher-totals.spec.ts:116`   | A send between two accounts: their kept totals go out of date; reopened, both rows and the sum show it     | Not recorded |       — |
| Switcher reopen       | `scenarios/switch-account.spec.ts:672`    | Reopened within a minute, in the page and in a new one, it shows the amounts and reads no statistics       | Not recorded |       — |
| Switcher hidden       | `scenarios/switch-account.spec.ts:738`    | With balances hidden every total shows `****` and no statistics are read; shown again, they are            | Not recorded |       — |
| Switcher layout       | `scenarios/switch-account.spec.ts:774`    | At 357 px, 20-character names, 20,999,999.99999999: amount whole, no overlap, header 48, row ≥ 52 px       | Not recorded |       — |
| Switcher unknown      | `scenarios/switch-account.spec.ts:847`    | Statistics reads that fail with nothing measured before: the row and the wallet total show `--`            | Not recorded |       — |
| Switcher stale        | `scenarios/switch-account.spec.ts:874`    | Reads failing after an earlier total: it stays, dimmed, with the stale name and the wallet total note      | Not recorded |       — |
| Reset wallet          | `scenarios/reset-wallet.spec.ts:382`      | Reset only with the password; Welcome keeps language and theme; new wallet: new password, no old data      | Not recorded |       — |
| Reset last wallet     | `scenarios/reset-wallet.spec.ts:614`      | Remove on the last wallet opens the reset, no toast; Cancel keeps it; with two wallets it removes one      | Not recorded |       — |
| Reset everywhere      | `scenarios/reset-wallet.spec.ts:658`      | An untouched second window opens on Welcome; a connected site is disconnected and must ask again           | Not recorded |       — |
| Security phrase/pass  | `scenarios/reset-wallet.spec.ts:725`      | Security shows the current wallet's phrase after the password; Change Password works, Back returns         | Not recorded |       — |
| Reset re-read         | `scenarios/reset-wallet.spec.ts:770`      | Remove Wallet reads the wallets again: one another window added makes it the ordinary removal              | Not recorded |       — |
| Reset race            | `scenarios/reset-wallet.spec.ts:800`      | A reset asked for as the last wallet is refused once another window added one; the toast says so           | Not recorded |       — |
| Upgrade from 1.0.5    | `scenarios/upgrade.spec.ts:166`           | 1.0.5's stored data unlocks with its accounts, settings, contacts, sites and saved UI state                | Not recorded |       — |
| Upgrade from 1.0.6    | `scenarios/upgrade.spec.ts:166`           | 1.0.6's stored data unlocks with its accounts, settings, contacts, sites and saved UI state                | Not recorded |       — |
| Upgrade from 1.0.7    | `scenarios/upgrade.spec.ts:166`           | 1.0.7's stored data unlocks with its accounts, settings, contacts, sites and saved UI state                | Not recorded |       — |
| Upgrade auto-lock     | `scenarios/upgrade.spec.ts:280`           | 1.0.7 data storing the earlier default 3 minutes starts at 5 minutes, saved before any action              | Not recorded |       — |

The dApp PSBT-signing and wipe/restore rows were previously blocked (a
`-32603: Not supported` provider rejection and a restore scan that never
reached the recovery report). Both pass now, and no product blocker is open.
The wipe/restore row keeps its explicit ten-minute report bound inside a
fifteen-minute scenario timeout; do not raise either without measured product
evidence.

The send-plan row signs 216 signatures in the browser, so it sets its own
twelve-minute timeout. Three consecutive local runs on 2026-11-12, headful
under Xvfb against the pinned images, passed on the first attempt in 243,
207 and 212 seconds, 11.4 minutes for the three with their regtest resets.
Funding the 214 outputs in one transaction took 9-11 seconds; signing, from
the confirmation to the signed payment, 174-204 seconds (0.81-0.94 seconds
a signature); and the payment reached the mempool 10-14 seconds after the
block that confirmed the merges. The gate's runners sign at about 1.25
seconds a signature, so the row should take about 6 minutes there. It sets
the longest auto-lock, 6 hours, first: an auto-lock that fell due in the row
would take the progress screen to the unlock screen at a point that depends
on the runner's pace. The default 30 minutes outlasts the row's timeout, so
the row does not depend on the default either.

The lock-after-onboarding row locks the send form through the auto-lock's
own timer. The shortest auto-lock is 5 minutes, so the row sets 15 minutes
and first makes the service worker's timers of 15 minutes last 30 seconds,
from the test's side, and checks right after the tap on Send that the
auto-lock's timer was shortened. The timer, the lock, its broadcast and the
unlock screen are the wallet's own; only the wait is shorter. The auto-lock row
leaves the default 30 minutes in place, so the lock it waits for is the
onboarding keepalive's own.

### Consolidation

The consolidation row mines one coinbase output per block to the account, as
a miner's payout address receives them, and matures them all. It turns the
wallet's lock on computer lock off: under `xvfb-run`, Xvfb's screen saver
starts ten minutes after the server last reset, since Playwright's input is
no X input, and Chrome then reports the computer locked. The two plans:

| Plan    | Funded outputs | Batches, in order      | Inputs consolidated | Confirmed outputs after |
| ------- | -------------: | ---------------------- | ------------------: | ----------------------: |
| `short` |            610 | 106, then 9            |                 115 |                     497 |
| `full`  |            940 | 106, 106, 106, 106, 30 |                 454 |                     491 |

Past 500 outputs the regtest explorer answers `/address/:address/utxo` with
HTTP 400 and `Too many unspent transaction outputs (>500). Contact support to
raise limits.`, while `/address/:address` still counts every output. The row
asserts that answer over HTTP before the wallet reads it, so a change in the
explorer's refusal fails here and not as a missing button. The send screen
must then offer Consolidate, and the consolidation screen must state the
count and the limit, refuse batch sizes 1 and 107, and preview the fee of a
full batch.

Each batch is prepared, reviewed, signed and broadcast through the screens,
the first at 106 and the last at the plan's smaller size, whose fee preview
and cost note the row checks. On chain, each batch must spend exactly the
inputs its summary names, all the account's and none spent before, into one
output back to the account, for the fee the screens showed. After every
batch, "Consolidate next batch" must open the screen again at the size just
sent, with the batch pending. Each batch is mined before the next is
prepared, so the screen's count must then drop by n - 1 for a batch of n
inputs. The explorer lets each reply be reused for 10 s, and the row changes
the chain faster than a person could, so after the funding, after each batch
reaches the explorer's mempool and after each block it drops the browser's
HTTP cache: the wallet's next read must show the new state at once, in one
read.

Both plans end at or under 500 confirmed outputs, and the explorer still
refuses the listing with the same answer: electrs never lists an address
again once it passed its limit (see
[Explorer UTXO listing limit](explorer-utxo-limit.md)). The row ends there:
the wallet must still offer Consolidate, show the new count and build a
batch, which it leaves unsigned, and a send to another address, its outputs
read from the account's history, must pay the recipient and the fee it
showed.

## Failure Evidence

Playwright writes the HTML report to `playwright-report` and per-test evidence
to `test-results/playwright`. CI uploads both directories for 14 days, excluding
the ephemeral Chromium profile, once per shard: the artifact
`playwright-release-gate-<run ID>-<attempt>-shard-<n>` holds the report and
evidence of the tests in shard `n` of that attempt. A failed row contains:

- `test-failed-*.png`, `trace.zip`, and retained video;
- `page-console.log` and `extension-service-worker.log` attachments;
- `network-requests.json` and the strict `network-audit.json` attachment;
- `regtest-state.json` with chain, height, mempool, and tracked state;
- `failing-identifiers.json` with the extension, account, and transaction IDs;
- `pqc-sign-durations.json` for the row.

The phishing, provider-ready, reset-wallet, switch-account and upgrade rows use
their own fixtures and run without regtest, so the regtest, network-audit and
PQC attachments above do not apply to them; a failed row of any of them
attaches the extension service-worker log. A failed reset-wallet or
switch-account row also attaches `empty-regtest-explorer.log`. A reset-wallet
row also fails when a wallet page or the service worker logs an error, or a
wallet page shows the refusal a call that waited for a reset gets, and then
attaches them as `wallet-errors.log`; console lines that only mention that
refusal are attached as `reset-refusal-notes.log`.

The approval-hierarchy row also attaches `connect-approval-<theme>.png`,
`message-approval-<theme>.png`, and `psbt-approval-<theme>.png` at 360x600 for
`light` and `dark` on every run, so the compact warning and payload-first
order can be reviewed without reproducing the scenario.
Its PSBT step is a `window.qbit.sendQbit` request, so the production Send
action is what is asserted: the title and the requested destination and amount
rows must be fully inside the first 360x600 viewport. The row rejects that
request and then asserts the regtest mempool is still empty.

The send-plan row attaches `send-plan-<screen>.png` at the popup's 357x600 on
every run: the send screen's card, the review, signing, the home screen's
card, waiting for the merges and the success screen. Each is taken after
asserting that the screen's key content is whole in that first viewport,
except the send screen's Next, which follows the form's other fields below
the fold at that size, as for any send. The row also attaches
`send-plan-timings.json` with its funding, signing and payment times.

The run-level PQC canary is
`test-results/playwright/pqc-sign-durations.jsonl`; in CI each shard's
artifact holds the samples of its own tests. Samples from the run above
were 4,463.36 ms for a one-input send, 6,977.43 ms for a three-input send,
6,442.15 ms for its three-input RBF bump, and 1,590.42 ms for a P2MR dApp
message signature. In passing gate runs from 2026-10-23 to 2026-10-27,
before and after the SDK moved to npm, they ranged over 3.9-5.1 s, 5.4-7.6 s,
5.4-7.3 s and 0.8-1.6 s. Treat large movement as a regression signal, not as
a fixed cross-machine threshold. The send-plan row adds one
`wallet-send-plan-sign` sample of 216 inputs, from the confirmation to the
signed payment: 174,477.62-203,590.26 ms in the local runs above, not yet
recorded in CI.

The network audit allows only configured Qbit chain/explorer URL prefixes. A
dApp fixture may add only its own loopback HTTP origin. Add intentional chain
endpoints with `QBIT_E2E_ALLOWED_NETWORK_ENDPOINTS` as a comma-separated list;
never add a broad hostname exception just to clear a failure.

The one other URL it allows is exact: `https://qbit.org/wallet/version.json`,
the latest-version document the wallet fetches 30 to 60 seconds after its
background starts and then daily. No browser of the gate can reach it:
`ExtensionSession` launches every one with qbit.org unresolvable
(`support/qbit-org-unresolvable.ts`), the release-storage capture too. One
`--host-resolver-rules` switch carries `MAP qbit.org ~NOTFOUND` first and
then the launcher's own rules, since Chromium keeps only the last such
switch and the first matching MAP rule decides; a launcher's EXCLUDE rule
that matches qbit.org, which would cancel the MAP, is refused. The switches
also include `--no-proxy-server` and refuse a proxy switch, because a request
sent through a proxy is resolved by the proxy and no resolver rule applies.
The rule names that exact host: `mempool.qbit.org`, the loopback regtest
indexer and the fixture servers resolve as before. The wallet's request then
fails in the browser at once with `net::ERR_NAME_NOT_RESOLVED`, for the
service worker as for the pages, which the wallet treats as no answer: no
scenario contacts qbit.org, none shows the update banner whatever the
extension's version, and a check under way when a scenario ends leaves no
request open. Nothing is intercepted, and the HTTP cache stays on.

Every G3 browser runs with no proxy (`--no-proxy-server`), because
host-resolver rules do not apply to a request sent through a proxy, which
resolves the host itself. CI runners set no proxy, so on CI the gate's
conditions are what they were before the check existed. A local run on a
host with an environment proxy now goes direct where its browsers used that
proxy before. On a host whose proxy Chrome refuses (one that asks for
credentials), public explorer reads that used to fail at once now reach
`mempool.qbit.org` and `mempool-testnet.qbit.org`, so rows that make them
take longer: on 2026-12-15 the send row went from 43 s to 72 s and the
recovery row from 43 s to 90 s, against 67.7 s and 126 s on CI.

The audit still sees the attempted request, and allows that URL alone, not
qbit.org: anything else on the host, the same path with a query included,
is still a violation. It allows only an attempt that fails: a response of
any status for that URL means qbit.org resolved, and is a violation too
(`NetworkAudit.inspectResponse`). So a launcher that let qbit.org resolve
fails the gate instead of reading the live document, which no scenario may
see. G3 runs the code the store ships, rather than a build that leaves the
check out. No scenario may answer the document with a fixed version, which a
version bump could cross (see `docs/ci-docs-only.md`).

## Retry, Flake, and Quarantine Policy

- Local runs have no retries. CI has exactly one retry to collect a second set
  of evidence, and `failOnFlakyTests` keeps any retry-pass blocking.
- Reproduce a failure against a fresh regtest reset before classifying it. Use
  traces, network/service-worker logs, regtest state, and tracked identifiers to
  distinguish product defects from harness defects.
- Fix synchronization with observable UI, provider, transaction, or backend
  conditions. Arbitrary sleeps, broader network exceptions, weakened equality
  assertions, and increased retry counts are prohibited.
- Quarantine requires a dedicated PR, a linked issue, a named owner, a removal
  condition, and an expiry no later than seven days. The quarantined row must
  continue running in a visible non-blocking job; it may not be silently
  skipped or excluded from reports.
- No quarantine is active. A quarantined release-critical row means the G3
  release gate is incomplete and cannot authorize a release.
