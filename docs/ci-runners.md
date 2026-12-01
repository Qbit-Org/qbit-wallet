# CI Runners

The jobs below build, test, lint or check on Linux, or gather the results of
jobs that do, and read no secret but the workflow's own token. They run on the
organization's self-hosted runners (labels `self-hosted`, `linux`, `x64`,
`qbit-trusted-ci`). Every other job, the G3 shards and qbit Core conformance
included, runs where it did before.

| Key                                               | Workflow                      | Job                                                                    |
| ------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| `ci-lint`                                         | `ci.yml`                      | `Lint` (`lint`)                                                        |
| `ci-dependency-policy`                            | `ci.yml`                      | `Dependency policy` (`dependency-policy`)                              |
| `ci-verify-extension-tests`                       | `ci.yml`                      | `Unit tests: qbit-extension` (`verify-extension-tests`)                |
| `ci-verify-wallet-background-tests`               | `ci.yml`                      | `Unit tests: wallet-background` (`verify-wallet-background-tests`)     |
| `ci-verify-workspace`                             | `ci.yml`                      | `Typecheck, security checks and other unit tests` (`verify-workspace`) |
| `ci-verify-package`                               | `ci.yml`                      | `Build and reproduce the extension` (`verify-package`)                 |
| `ci-verify`                                       | `ci.yml`                      | `Typecheck, test, and build` (`verify`)                                |
| `playwright-release-gate-playwright-release-gate` | `playwright-release-gate.yml` | `Playwright G3 scenarios` (`playwright-release-gate`)                  |
| `pqc-pqc`                                         | `pqc.yml`                     | `Verify @qbit-oss/pqc` (`pqc`)                                         |

**When.** A job in the table runs self-hosted for a push, a schedule, a run
started by hand, a merge queue (no workflow here has one yet) and a pull
request from a branch of this repository. A pull request from a fork, and any
other event, runs it on `blacksmith-2vcpu-ubuntu-2404`. That is only a second
line: a fork's pull request can change the workflow itself, so what keeps its
code off the self-hosted runners is that its workflows wait for a
maintainer's approval, as far as the repository's settings require one.

**Sending jobs back.** Set the variable `CI_POOL_OFF` to `all`, or to keys
from the table separated by commas with no spaces, and the jobs it names run
on `blacksmith-2vcpu-ubuntu-2404` without a commit
(`gh variable set CI_POOL_OFF --repo Qbit-Org/qbit-wallet --body 'ci-lint,pqc-pqc'`).
It is read through `vars`, so it can be a repository or an organization
variable; the repository's takes precedence. A key matches only whole, and a
key with a space next to it matches nothing. Runs that start afterwards take
the new value; a job already waiting for a self-hosted runner keeps waiting,
so cancel its run and run it again (for the two jobs that gather results,
see below). Remove the key, or the variable, to bring the jobs back.

**What differs there.** Each job gets a fresh container, removed after it,
with its own Docker daemon. Steps run as root, without `sudo`, and the image
has no Node.js: `actions/setup-node` installs it, as on Blacksmith.
`actions/cache` uses GitHub's cache there, not Blacksmith's, so the pnpm store
counts against the repository's cache quota, as the tree pass markers do; an
evicted marker only means a full run. The store's absolute path differs from
one runner to another, and the cache keeps an entry per path, so one key can
have several entries there. A job sees far more cores than it may use, so
the step `Cap Vitest workers on self-hosted runners` gives Vitest at most 8
workers there (2 per package in `verify-workspace`, where pnpm runs four
packages at once), only when `QBIT_RUNNER_ISOLATED` is 1. `node --test` (a
process per test file) and webpack's minifier (a worker per chunk) are not
capped: only their command line or the build configuration sets that number.

**The jobs that gather results.** `Typecheck, test, and build` and
`Playwright G3 scenarios` are required checks that only read the results and
outputs of the jobs they need, in a few lines of shell, with no checkout, no
token and no Node.js. Each starts once those jobs finish, so its wait for a
runner adds to the time before the check reports. While no self-hosted runner
is available the check waits, even when every job it gathers ran elsewhere, so
when the self-hosted runners are down, name its key too (`ci-verify` with the
four `ci-verify-*` keys) or use `all`. Both run even in a cancelled run
(`if: ${{ always() }}`), so a cancelled run still takes a runner for them.
Each workflow lets one run per branch or pull request be in progress, so the
newer run that cancelled it can stay pending until that run finishes. If one
of them keeps waiting for a runner after its run was cancelled, a plain cancel
may not stop it: force-cancel the run, which GitHub documents as overriding
`always()`
(`gh api -X POST repos/Qbit-Org/qbit-wallet/actions/runs/<run ID>/force-cancel`).
If a newer run of the same branch or pull request is waiting, let it proceed
and never re-run the cancelled one, whose re-run would cancel the newer run
and check an older commit; otherwise run it again. `Playwright G3 scenarios`
judges the five G3 shards, which stay on `blacksmith-2vcpu-ubuntu-2404`,
exactly as before.
