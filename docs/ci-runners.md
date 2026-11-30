# CI Runners

The Linux jobs that build, test, lint or check, and read no secret but the
workflow's own token, run on the organization's self-hosted runners (labels
`self-hosted`, `linux`, `x64`, `qbit-trusted-ci`). Every other job runs where
it did before.

| Key                                           | Workflow                      | Job                                                                    |
| --------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| `ci-lint`                                     | `ci.yml`                      | `Lint` (`lint`)                                                        |
| `ci-dependency-policy`                        | `ci.yml`                      | `Dependency policy` (`dependency-policy`)                              |
| `ci-verify-extension-tests`                   | `ci.yml`                      | `Unit tests: qbit-extension` (`verify-extension-tests`)                |
| `ci-verify-wallet-background-tests`           | `ci.yml`                      | `Unit tests: wallet-background` (`verify-wallet-background-tests`)     |
| `ci-verify-workspace`                         | `ci.yml`                      | `Typecheck, security checks and other unit tests` (`verify-workspace`) |
| `ci-verify-package`                           | `ci.yml`                      | `Build and reproduce the extension` (`verify-package`)                 |
| `playwright-release-gate-playwright-g3-shard` | `playwright-release-gate.yml` | `Playwright G3 shard <n> of 5` (`playwright-g3-shard`)                 |
| `qbit-conformance-conformance-smoke`          | `qbit-conformance.yml`        | `conformance-smoke`                                                    |
| `pqc-pqc`                                     | `pqc.yml`                     | `Verify @qbit-oss/pqc` (`pqc`)                                         |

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
so cancel its run and run it again. Remove the key, or the variable, to bring
the jobs back.

**What differs there.** Each job gets a fresh container, removed after it,
with its own Docker daemon. Steps run as root, without `sudo`, and the image
has no Node.js or browsers: `actions/setup-node` and
`playwright install --with-deps` install them, as on Blacksmith.
`actions/cache` uses GitHub's cache there, not Blacksmith's, so the pnpm store
counts against the repository's cache quota, as the tree pass markers do; an
evicted marker only means a full run. The store's path is given to it relative
to the workspace there, since its absolute path differs per runner and the
cache keeps one entry per path. A job sees far more cores than it may
use, so the step `Cap Vitest workers on self-hosted runners` gives Vitest at
most 8 workers there (2 per package in `verify-workspace`, where pnpm runs
four packages at once), only when `QBIT_RUNNER_ISOLATED` is 1. `node --test`
(a process per test file) and webpack's minifier (a worker per chunk) are not
capped: only their command line or the build configuration sets that number.
