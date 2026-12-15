# qbit-wallet threat model

Status: internal adversarial review, 2026-07-24

Baseline: `origin/main` at
`c25ad3053f27750844350af00ef9ca03df7d1e37`, including Playwright/E2E PR #148.
This document covers the wallet repository and its pinned Qbit SDK npm
packages (`@qbit-oss/pqc`, `@qbit-oss/protocol`, `@qbit-oss/api`).
It is not an external review, legal opinion, or organizational sign-off.

## Review method

### Severity

| Severity | Release meaning |
| --- | --- |
| P0 | Broad or imminent key/fund loss, unauthorized signing, practical PQC counter safety failure, or release supply-chain compromise with little or no user interaction. Stop release immediately. |
| P1 | A plausible attacker can cross a wallet trust boundary and cause targeted fund loss, sign bytes materially different from the approval, bypass origin/approval policy, expose custody secrets, reuse unsafe counter state, or execute unreviewed release code. Fix before release. |
| P2 | Material defense, privacy, integrity, or availability weakness with meaningful prerequisites or a compensating user/human control. Requires an explicit disposition and owner. |
| P3 | Hardening, evidence, documentation, or low-impact availability issue. Track; it does not independently stop release. |

### Evidence required for a finding

A finding needs:

1. an affected commit and exact code, configuration, or package path;
2. attacker prerequisites and the trust boundary crossed;
3. the violated security invariant and credible impact;
4. a deterministic test, minimal private reproduction, or exact artifact
   inspection;
5. for approval findings, the displayed intent and exact bytes submitted to
   the signer;
6. for PQC counter findings, the before/after persisted counter and crash,
   retry, or restore state; and
7. for release findings, input commits/tool versions, package file list,
   per-entry SHA-256, and whole-ZIP SHA-256.

Registry severity without reachability analysis is evidence, not by itself a
wallet severity. Conversely, an internal invariant violation may be P0/P1 even
when no registry advisory exists.

### Fix boundary

- Minimal qbit-wallet P0/P1 fixes belong in isolated security commits in this
  PR when they do not change protocol consensus or recovery semantics.
- Changes to qbit Core or qbit-electrs belong in separate PRs on the public
  `Qbit-Org` repositories, and changes to qbit-js or qbit-pqc in separate
  `Qbit-Org` PRs and signed releases, followed by reviewed pin updates here.
- Protocol migrations, new recovery trust models, repository visibility, GitHub
  branch-protection settings, release publication, and external review are
  human/organizational gates. This review may report or prepare their scope,
  but does not perform them.

## Assets, actors, and boundaries

Primary assets are mnemonic/private/PQC secret material, encrypted vaults and
password-verification material, approved transaction/message intent, exact
PSBT/sighash bytes, per-key PQC signature counters and cached signatures,
open send plans and their signed payments, provider permissions, trusted
network/chain selection, bundled WASM, and release provenance.

Untrusted inputs include:

- arbitrary top-level pages, iframes, origins, page metadata, and provider RPC
  payloads;
- PSBTs, messages, approval-window lifetime changes, and caller-controlled
  retry sequences;
- indexer, fee API, RPC, network, and DNS responses;
- mnemonic backups and restore observations that may be stale or incomplete;
- npm registry packages, GitHub Actions, build hosts, caches, and the public
  `Qbit-Org` Core/electrs sources; and
- files accidentally introduced into the extension package.

Privileged components include the MV3 background service worker, content
script bridge, approval UI, wallet/keyring services, PQC/protocol modules,
extension storage, and release workflows. The browser/OS cryptographic
implementation, reviewed pinned commits, GitHub organization access, and
release operators are assumed trusted but fallible.

Important flows:

```text
untrusted page
  -> pageProvider (page world)
  -> per-document content-script port
  -> background provider session + permission
  -> approval UI snapshot
  -> wallet/keyring signer
  -> exact signed PSBT/message proof

indexer/network -> parsed, cross-checked wallet model -> approval -> signer

mnemonic restore -> address/history discovery -> persisted counter floors
                 -> signing gate opens only after durable scan

pinned source + lockfile + pinned toolchains -> deterministic bundle
  -> package policy -> per-entry manifest + ZIP SHA-256
```

## Vault and key handling

Threats:

- offline theft of extension storage followed by password guessing;
- plaintext mnemonic, password, private key, or PQC key leakage through logs,
  errors, browser storage, source maps, or package contents;
- unlocked state publication before recovery/counter checks complete;
- partially applied password or vault writes after a crash;
- secret buffers surviving avoidably in WASM or JavaScript memory; and
- an unlocked wallet left behind when the user steps away from the computer.

Controls and evidence:

- persisted keyrings are encrypted before the storage adapter receives them;
  a security test records every storage write and logger call and rejects the
  test mnemonic/password in either channel;
- every new encrypted field uses AES-256-GCM with a random 32-byte salt,
  random 16-byte IV, and PBKDF2-SHA-256 at 900,000 iterations; earlier
  10,000-round fields are authenticated and atomically re-encrypted before
  unlock is published;
- production package policy rejects source maps, TypeScript, tests, environment
  files, private-key-like files, and unmanifested entries;
- failed pre-unlock work clears decrypted state and does not publish the unlock
  event;
- keyring persistence rolls memory back when durable storage fails;
- PQC and derived classical secret byte arrays are zeroed in `finally` blocks;
  the PQC WASM tests also inspect scratch zeroization on failure; and
- the signing-source guard prevents transitive `elliptic`/Bitcore ECDSA from
  replacing the reviewed `tiny-secp256k1` wallet-signing route;
- the auto-lock (5 minutes to 6 hours, 30 minutes by default) runs on a timer
  and on a wall-clock deadline: a timer does not count the time the computer
  sleeps, so a screen action after the deadline, or any change of the
  computer's idle state such as waking, locks instead of extending the
  session. Any lock ends the auto-lock time, so an old timer cannot lock a
  later unlock;
- the auto-lock time is stored as the id of an offered time. A time that
  1.0.10 no longer offers is stored again at start-up as the time that
  replaced it (30 seconds, 1 minute and 3 minutes became 5 minutes,
  10 minutes became 15 minutes, 4 hours became 3 hours), and a value that is
  no id at all (anything but a whole number of zero or more) as the
  shortest, 5 minutes. An id this build does not know, which a later build
  may have stored, stays on disk, so going back to this build and updating
  again keeps that choice, and is used as 5 minutes meanwhile: an unreadable
  setting never locks later than the user may have chosen. The background
  refuses to save a time it does not offer, and the setting and the running
  time then stay as they were;
- an auto-lock that falls due while the wallet signs a transaction, from the
  signing call's first check to its last input, waits for that signing,
  because a lock detaches the keyring and the signing would fail at its next
  input. It locks one minute after the last such signing ends, time for the
  page to start the broadcast or say what went wrong. The broadcast that
  follows holds it the same way, and the minute then runs from its verdict.
  A signing that succeeds less than a minute before the auto-lock falls due
  gets that minute too. It never locks later than ten minutes after it fell
  due, counted both by the wall clock and by the wait's own timer, so moving
  the clock back does not stretch it: a signing is not a screen action, so a
  batch of signings cannot stretch the wait, and a screen action after the
  deadline does not start the time over either, since the session's time has
  passed. The wait lasts only while the wallet page that asked for the
  signing stays open: closing that page stops the signing before its next
  input, since nothing can receive its signed bytes. The auto-lock then locks
  at once if its deadline has passed, and otherwise at its deadline, unless
  another page is still owed its minute. Past the ten minutes, or on waking
  from a sleep that outlasted them, the wallet locks and the signing stops
  with "The wallet locked before signing finished". The lock button, the
  computer locking and the last window closing never wait;
- with "Lock when the computer locks" on, the wallet locks when `chrome.idle`
  reports `locked`; with "Lock when all windows close" on, it locks when no
  `normal` browser window or installed web app (`app`) window remains, and
  its own approval popups do not count. Both are on by default, also for
  wallets set up before they existed, and both listeners are added as the
  service worker starts, so either event starts a stopped worker. A browser
  without the API (MV2 builds have no `idle`) shows no switch for it;
- a lock wins over an unlock that is still waiting its turn or running: the
  wallet notes the locks made since the unlock was called, and the unlock
  ends locked with "The wallet locked while unlocking" instead of opening
  the wallet. The recovery migration's keepalive runs only while its new
  mnemonic exists, and stops once the destination wallet is created, so the
  migration's signing gets the ordinary auto-lock and its wait for a
  signing. Neither can the onboarding and recovery keepalive undo a lock:
  a refresh never unlocks; and
- a lock forgets the keyring's secrets but not a broadcast already handed to
  the network, which still settles.

Residual risk:

- Existing weak-format vaults remain exposed to offline guessing until their
  first successful unlock completes the migration. The current passworder
  decrypts that earlier format. The earlier package that wrote it is no
  longer installed. Re-adding it would fail the license-baseline gate until
  its license is reviewed. The signing-source guard reads only git-tracked
  `.ts`, `.tsx`, `.js` and `.mjs` files under `packages/keyring-service/src/`,
  `packages/wallet-background/src/`, `packages/wallet-core/src/` and
  `apps/extension/src/background/`, and in them rejects only the bare name
  `browser-passworder`, in single or double quotes, directly after `from` and
  whitespace or directly after `require(`. Everything else passes it,
  including side-effect, dynamic and subpath imports, backtick-quoted
  `require` calls, other spacing, untracked files, other file types such as
  `.cjs`, `.mts`, `.cts` and `.jsx`, and tracked paths that `git ls-files`
  quotes, such as non-ASCII names. The migration tests build earlier-format
  fields with the current library and check them against one that the earlier
  package wrote.
- JavaScript garbage collection prevents a general proof that every immutable
  string copy is erased. The design minimizes lifetime and forbids logging but
  relies on the browser process boundary.
- The computer-lock signal is whatever the operating system reports to Chrome;
  a desktop that does not report its screen lock (some Linux desktops) gets
  only the auto-lock. Chrome on macOS and Windows also reports a running
  screen saver as locked, so the wallet locks then too. With both settings
  off, or with a long auto-lock and the computer left unlocked, the wallet
  stays unlocked until the auto-lock time: 30 minutes after the last screen
  action by default, and up to 6 hours.
- A local signing, and the broadcast that follows it, keep an overdue
  auto-lock waiting, with the signing's page open, for up to ten minutes. With the computer-lock setting off, a wallet
  left unlocked during a large signing can therefore stay unlocked up to ten
  minutes longer than the auto-lock alone would allow.
  Closing the last window matters where Chrome keeps running without one, as
  on macOS; where Chrome quits instead, the unlocked state ends with it.
  Windows the wallet cannot see, such as incognito windows while it is not
  allowed in incognito, do not keep it unlocked.
- During first-time onboarding, after the password is set and before the
  wallet's vault exists, neither event nor an overdue deadline locks: there
  would be nothing to unlock again, and creating or restoring the wallet
  would fail. The mnemonic shown then stays on screen while the user is
  away, bounded by the onboarding keepalive's ten minutes and the auto-lock
  timer.

## PQC counter custody and restoration

Threats:

- a crash after signing but before durable counter advancement;
- concurrent requests losing increments or consuming one counter twice;
- a lock and unlock replacing the live keyrings while a signature or keyring
  change waits, so its change lands on a keyring the vault never saves;
- retries signing identical bytes repeatedly;
- restore lowering a known floor, opening before the scan completes, or losing
  a partially observed floor;
- stale backups, incomplete/malicious indexer history, or two live wallet
  instances undercounting actual signatures; and
- signing after the `2^30` policy limit.

Controls and evidence:

- signing is serialized by P2MR pubkey; the counter is reserved and the
  encrypted vault persisted before the signer callback runs;
- each counter operation re-checks under its counter lock that its keyring is
  still live, and each vault write fails, without committing, when a keyring
  it changed is no longer live, so a lock and unlock fails the signature or
  keyring change instead of releasing or reporting it;
- identical `(pubkey, signing digest)` operations reuse a durably cached
  signature without another increment;
- a pre-sign persistence failure prevents signing; post-sign failure never
  rolls a released signature's counter backward;
- concurrent distinct digests persist distinct monotonic increments and retain
  them after a new service instance unlocks;
- mnemonic restore persists `pqcFloorsPending`; signing remains closed across a
  crash until every discovered account receives a monotonic on-chain floor;
- partial floors and the concurrent-instance hint are persisted on scan
  failure; path/network changes re-arm the gate; and
- exhausted counters fail closed.

Residual risk:

- chain observation cannot see message signatures, transactions that were
  signed but never broadcast, or transactions a fee bump replaced (each Speed
  up signs every input again, and the replaced transaction drops out of the
  history). A stale backup or maliciously incomplete indexer can therefore
  understate the restored usage floor. This is a bounded-signing budget and
  stale-backup risk, not evidence that the current SLH-DSA primitive reuses a
  stateful one-time key. SLH-DSA is stateless: a signature's leaf comes from
  the message and the secret key, never from the counter, which only stops a
  key at `2^30` signatures (about 20 years of continuous signing at 0.6 s
  each). An understated floor therefore matters only near that limit, and
  the release UX treats it so: the restore flow explains once that the count
  is rebuilt from chain history, and offers moving the funds to a new wallet
  (also reachable later from the wallet's menu in the account switcher, once
  the wallet can sign); a seed-only restored wallet gets no home-screen
  warning and no per-signature confirmation. The concurrent-use notice
  (activity found beyond the restored addresses, possibly another copy of the
  phrase) stays: on the restore report and again beside the offer to move
  the funds, and, for a hint a later scan latches, in the Receive screen's
  notice for that wallet. A migrating wallet keeps its confirmed challenge on every
  signature, since it authorises only reviewed migration plans, and an
  archived wallet signs nothing. A stronger multi-source/authenticated
  restore design requires protocol/product work.
- a lying or buggy indexer can also overstate the floor of an address whose
  history is too long to enumerate, since that floor is read from the
  address statistics. No path lowers a floor, so one near the 2^30 budget
  would keep the account from signing until the wallet is restored against
  an honest indexer or its descriptor is exported to Qbit Core. The wallet
  refuses statistics that list more outputs than their transactions can
  carry, and floors at or above the 2^28-signature warning threshold;
  self-consistent statistics below it are still accepted, so an inflated
  floor can still use up to a quarter of the budget. The threshold also
  bounds the floor summed across testnet4 and regtest, which share a
  counter, when either was read from statistics. That refusal shows both
  networks' counts; the user can stop the local Regtest service or turn off
  Local Regtest to restore without regtest, on a floor that then leaves out
  what regtest reported. If Testnet4's own count is the larger share, that
  floor can be up to just under the threshold, and it stands, as the
  quarter-budget residual above allows.

## Send plans

A payment that needs more outputs than one transaction carries runs as a
send plan (#188): merges that pay the account's own address, then one
payment, after one confirmation. The background carries the plan on with no
wallet window open, through a lock and through a restart.

Threats:

- a changed or replayed plan record in extension storage steering a
  signature or a payment;
- a stored signed payment sent other than as the user confirmed it;
- another spend (a send, a website request, consolidation, the recovery
  migration) taking a plan's outputs midway; and
- a long plan signing keeping the wallet unlocked.

Controls and evidence:

- the plan store (`QbitSendPlanStore`, `chrome.storage.local` key
  `qbitSendPlans`) is one versioned document. A document of another version
  is neither read nor written over, and an entry that fails validation stays
  as it was but is never read as a plan. The store holds, in the clear, the
  account's address and public key, the recipient, the amount, the change,
  the fee rate and fees, each transaction's unsigned PSBT (and so the
  account's outputs it spends, with their amounts), statuses and times, and
  the payment's signed PSBT until the plan completes. It holds no key
  material and no signed merge: merges are signed in memory and broadcast
  at once;
- the store is outside the vault on purpose. Every vault write re-encrypts
  the whole vault, and signing writes it twice per signature, so megabytes
  of transactions there would slow hundreds of signatures; and the vault
  cannot be read while the wallet is locked, which is when the payment may
  have to go out;
- nothing ties the record to the vault, so what a record changed on disk
  can do is bounded by what the background checks and what the user is
  shown. A signed transaction is valid only as signed, so the stored payment
  can only be a transaction the account's key signed, and it is sent only
  once its finalized bytes parse and carry the payment's recorded id. On
  load, on every write, and again before signing any transaction, the
  background checks the stored PSBT itself: a merge pays one output to the
  account's own script; the payment pays the recorded recipient the recorded
  amount, memo outputs of no value and any change to the account; the id is
  the step's; and the size and the fee are exactly what the wallet's own
  rules give for that transaction at its recorded rate, which is within the
  fee policy and no higher than the plan's rate. A merge's fee is its exact
  price; the payment's is its exact price, or, for an amount paid without
  change, that plus at most the remainder the planner itself would fold into
  it. A record that fails is not read as a plan: it is shown as one the
  wallet cannot read, with Cancel only, and nothing of it is signed. The
  store answers from memory, so a record changed on disk takes effect only
  after the service worker restarts, and after a restart nothing is signed
  until the user presses Continue on the progress screen, which shows the
  recipient, the amount and the total fee with its rate. Continue names
  what that screen shows: the page sends back the digest the background
  made of the terms of the view it shows (the plan, its account and network,
  the recipient, the target, the amount, the change, the fee rate, the total
  fee, the signatures and every transaction with its id, input count and
  fee), and the background refuses the Continue, before anything is
  authorised, written, held or signed, unless the record stored then states
  exactly those terms; the page then reads the plan again and shows the
  record stored, for the user to decide. Revisions order a page's views only
  within one run of the background, which every view and every change it
  announces names, so after a restart a page shows what is stored whatever
  revision it was stored at, and a record replaced at whatever revision
  that states other terms is never approved by a Continue of the view
  shown before it; one that states exactly the terms shown, the same
  transactions and figures, is continued as shown. Continue is offered
  and accepted only while the wallet is unlocked: the UI port carries no
  proof of the password, so a page left open on a locked wallet, or any
  other caller, cannot approve a changed record for the next unlock to sign
  unseen. A changed record
  can therefore show wrong progress, drop the plan's holds, end the plan, or
  put another recipient, another amount or another fee rate (within the
  policy, up to 10,000 bits/vB, with every transaction priced exactly at it)
  in front of the user before Continue; it cannot make the wallet sign
  without the user, and it cannot hide a fee above the rate shown. What the
  record shows is what its transactions pay: the stored payment, unsigned
  and signed, must pay the recorded recipient the recorded amount, or the
  record is unreadable. The fees an earlier version of the plan already paid
  are a displayed figure only and cannot be checked;
- a signed payment is a valid transaction for as long as the outputs it
  spends are unspent, wherever its bytes are. The wallet keeps them in the
  clear so that it can send them while locked, and deletes them when the
  plan completes or is cancelled; deleting them cannot void them. Someone
  who can read this browser profile's storage while a plan is waiting can
  copy the signed payment and broadcast it once the merges have confirmed,
  also after the user cancelled; and a copy of the whole record put back
  into storage after a cancel is, after the next restart of the service
  worker, a genuine plan to the wallet, which holds its outputs again and
  sends its payment when the merges are confirmed, with no Continue.
  Either way the transaction is the one the user confirmed: it pays that
  recipient that amount, once, and nothing else. A user who cancelled and
  must be sure the payment cannot happen has to spend one of the outputs it
  would spend; an ordinary send of the combined funds does that;
- every version of the payment that ever left the wallet without a verdict
  is remembered, since any of them may still confirm. While one may, the
  plan offers no new plan from other outputs; a spend of the payment's
  inputs by any version completes the plan. Nor is a cancel offered then,
  which would stop tracking that version and free its inputs for a second
  payment, and the progress screen says the payment may still go through.
  Cancel and a new plan come back once an input of the payment is spent by
  a transaction that is no version of it; removing or resetting the wallet
  ends such a plan all the same;
- a completed plan is watched until the transaction it names has confirmed
  (#217), by the same 15-second timer, with every page closed and the
  wallet locked, for as long as its record is kept: leaving its success
  screen, starting another plan for the account or Remove from home deletes
  it, as before, and nothing watches it then. Nothing about it changes on one explorer answer: the named
  transaction must be missed for the ten-minute grace within one run of the
  background, and every transaction the payment spends from must have been
  read since, each at most once in 15 seconds whatever reads the plan. Then
  what spends the payment's inputs decides. A version of the payment, or a
  transaction paying the recipient the amount, found pending or confirmed,
  is named, with its fee, and watched in turn. With nothing spending them,
  the plan reopens paused, saying the payment may still go through and
  offering only to send the same payment again, which spends the same
  inputs as every version, so at most one confirms. With an input spent
  elsewhere, it reopens for a new review or a cancel. A reopening signs and
  sends nothing; a plan whose transaction confirmed is final;
- a plan that a transaction made elsewhere with the same key ever
  completed, by paying the recipient in the payment's place, remembers that
  (`paidBy` while it names that transaction, otherwise the last such
  transaction's id, amount and fee in `extra.lastPaidBy` of the plan's
  record: no new record key and no key material) until the transaction the
  plan names has confirmed. From then on it offers a new plan, a cancel or a
  merge fee raise again only once every input of its payment is spent by a
  transaction found confirmed. Every transaction that paid
  in the payment's place spends at least one input of the payment, so none
  of them can confirm after that; a spender that is only pending proves
  nothing, since it can be dropped and the first sent again. Until then the
  plan shows the payment as made by that transaction, with Dismiss, or,
  with every input unspent, offers the same payment again, which conflicts
  with it. An entry that is stored but cannot be read counts as one, and
  names nothing: once such a plan's own payment cannot go it is paused with
  nothing offered until that rule is met, which may never be (the plan
  holds its own inputs, and an input the explorer cannot answer for decides
  nothing), so in practice removing or resetting the wallet ends it;
- Reset Wallet stops every plan before it locks the wallet and erases the
  keys. Once the keys begin to be erased the plans stay stopped for the rest
  of that run of the background unless every step of the clearing succeeds:
  the stored plans and what they hold are erased as one of those steps, and
  a clearing left incomplete is finished by the next Reset Wallet, the next
  start of the background or the next wallet set-up, before a wallet can be
  set up again. At start-up, stored plans found without a vault are erased
  before anything of them is held. The controller's older `resetAllData`,
  which no page can call and nothing in the wallet calls, keeps the same
  bound for any caller: once the keyring's reset erased the keys no stored
  plan goes on until the store holds none, with the erase tried again every
  15 seconds, and after a keyring reset that threw, whether the keys are
  gone is read from storage, as a restart reads it, the plans staying
  stopped while that cannot be read.
  Removing a wallet ends each of its plans as a cancel does; a write that
  storage refuses on the way stops none of the others, and what could not
  be ended is held back, nothing of it signed, broadcast or advanced, and
  ended again every 15 seconds. The holding back outlives a restart (#216):
  before it removes anything, a removal stores a record with the preferences
  (`qbitSendPlanRemovals`: the wallet's slot and keyring type, and the
  accounts whose plans end, as network and address; no key material), and is
  refused, nothing removed, when storage refuses that record. Until the
  record is forgotten on disk, nothing of those accounts' plans is signed,
  broadcast or advanced and no plan begins for them, in the run of the
  removal and from the start of every later one, before any plan advances.
  A record found at start-up is judged from the keyring at the first unlock,
  since a locked keyring names no wallet: the slot empty, the plans are
  ended and the record forgotten once nothing of them is left; the wallet
  still there (a removal that failed), the record is forgotten and the plans
  go on untouched. For those accounts this outranks the rule that a stored
  signed payment may go out while locked. A removal that fails once its
  last check passed may or may not have reached storage: it is settled in
  the same run by a vault write from memory that is known to have landed,
  tried at the failure, at every unlock and on a spaced timer, and its
  accounts stay held back until then. As no plan begins for an account
  while a record names it, ending what a record covers never ends a plan of
  a wallet added since, the same phrase added again included. When a
  removal leaves something, every open wallet page is told once, with two
  counts and a flag and nothing of the plans; a page opened later is not;
- while a plan is open, the send guard holds every input of its
  transactions and the outputs of its merges, restored from the store at
  start-up before anything can spend. Sends, website requests,
  consolidation and the recovery migration cannot spend them, Speed up
  cannot replace the plan's transactions, and a plan never starts over
  outputs something else holds;
- the stored signed payment may be broadcast while the wallet is locked, and
  the merges' confirmations are watched then too: the payment is exactly
  the transaction the user confirmed and cannot be altered. Signing never
  runs while locked. A lock stops the plan's signing before its next
  signature, and the plan carries on after the next unlock;
- an auto-lock that falls due while a plan signs waits for that signing.
  The signing belongs to no page, so closing the wallet window ends neither
  the signing nor the wait. When signing ends the wallet locks at once if
  the deadline has passed. The wait lasts at most ten minutes plus twice the
  time the signatures still to make are expected to take
  (`estimateQbitSendPlanSigningSeconds`) past the deadline, so a slow
  machine finishes and a stalled one locks in the end. The lock button, the
  computer locking and the last window closing still lock at once, and
  pause the plan's signing; and
- no permission is added: a 15-second timer in the service worker advances
  an open plan, and so do the service worker starting, an unlock and an
  open wallet page.

Residual risk:

- anyone who can read the extension's storage on disk learns an open plan's
  recipient, amount and the account's outputs, and a completed plan's until
  it leaves the home screen;
- cancelling deletes the stored signed payment, but a copy read from storage
  before then stays valid until something else spends one of the outputs it
  spends. It can only pay the recipient what the user confirmed;
- with the computer-lock setting off, a plan of 216 signatures keeps an
  overdue auto-lock waiting for up to about 19 minutes (ten minutes plus
  twice its 279-second estimate);
- someone who can write the extension's storage can add a removal record
  that holds any account's plans back, or one naming a live account with an
  empty slot, so that its plans are ended at the next unlock as a cancel
  ends them, or delete a record, which leaves that removal as it was before
  #216. None of these signs anything or moves funds. An earlier version of
  the wallet keeps such records and ignores them, and reads a plan reopened
  beside another transaction that paid as one whose payment never left; a
  plan made there for an account a record names is ended at the first
  unlock after the upgrade, when the record's slot is empty;
- the plan's own payment and its versions count as unable to confirm once
  another transaction the explorer holds spends one of their inputs, also
  one that is only pending, as every transaction the engine sends does. If
  that transaction is dropped later and someone relays the forgotten
  version again, it can confirm beside a new plan the user reviewed
  meanwhile. This needs a second signer with the account's key and is
  unchanged by #217, which applies the stricter rule only to a plan that a
  transaction made elsewhere completed. A reorganisation that removes a
  confirmed spender the stricter rule relied on leaves the same exposure;
- the engine believes its explorer on what spends an input of a plan's
  payment. It holds the explorer's answers against each other: a
  transaction named as spending an input counts, on every path that
  identifies one, only when the explorer's own read of that transaction
  lists the input. It checks no signature of such a transaction, and
  whether it is confirmed is the explorer's word. An allowed indexer that
  hides a payment it relayed and serves a transaction it made up, spending
  one of that payment's inputs and paying someone else, is therefore
  believed: the plan offers a new plan, as it always has before the plan
  completed and, since #217, also after it completed while its payment is
  not yet found confirmed. If the user reviews and confirms that new plan
  while the hidden payment confirms, the recipient is paid twice. One path
  reads no such transaction at all, as before #217: when a merge the plan
  sends again is refused for its inputs, or with no reason, the explorer's
  word that one of the merge's inputs is spent is enough to pause the plan
  with a new plan offered. The stricter rule for a plan that a transaction
  made elsewhere completed rests on the same word: one made-up transaction
  that lists every input of the payment and is called confirmed meets it.
  Checking the spender's signature over the account's own output would
  close the made-up case and is separate work; and
- if the browser stops the service worker anyway, the plan advances the next
  time the extension runs.

## WASM and extension supply chain

Threats:

- replacing `pqc.wasm` or its JavaScript loader after review;
- loading remote/dynamic JavaScript or WebAssembly;
- shipping source maps, test fixtures, secrets, build paths, or an unexpected
  executable;
- non-deterministic timestamps, file modes, ordering, or host toolchains
  changing the reviewed ZIP; and
- a compromised package, Action tag, submodule, or build cache.

Controls and evidence:

- the Qbit SDK packages are exact npm versions whose registry integrity and
  provenance (signed `Qbit-Org` tags), and `@qbit-oss/pqc`'s WASM digests, are
  pinned in `scripts/security/sdk-package-pins.json`;
- the packaged PQC WASM must match the package's `SHA256SUMS` entry and the
  pinned digest;
  tamper tests alter both package and content bytes and require rejection;
- the MV3 worker imports a statically bundled WASM loader. No production source
  loads remote JavaScript; page injection uses only
  `chrome.runtime.getURL('pageProvider.js')`;
- production source maps are disabled and forbidden by the package validator;
- the ZIP writer sorts bytewise paths, fixes timestamps/modes, emits no
  directory records, and writes a per-entry SHA-256 manifest plus whole-ZIP
  digest;
- Node and pnpm are exact pins; registry packages require SHA-512 lock
  integrity; GitHub Actions use full commit IDs; and
- CI performs a frozen install, package validation, and two-clean-build
  byte comparison.

Residual risk:

- CSP includes `'wasm-unsafe-eval'` because WebAssembly compilation requires
  it. It does not enable JavaScript `eval`, and remote code remains disallowed.
- Toolchain pinning and reproducibility can show that two builders produced the
  same bytes; they do not prove those bytes are benign.
- The completed canonical drill repeated two clean package builds on one
  pinned builder. A separately authorized builder/operator must reproduce the
  reviewed commit before release to reduce common-host compromise risk.
- Core/electrs executable inputs come from the public `Qbit-Org/qbit` (signed
  release tag, checksum signature, and archive hashes) and
  `Qbit-Org/qbit-electrs` (exact commit). Release readiness allows only
  those two repositories and rejects variable-selected sources; the pins limit
  substitution but do not prove the pinned bytes are benign.

## Provider, origin, and approval surfaces

Threats:

- a page supplying a forged origin, icon, name, chain, account, approval result,
  or private control field;
- two documents in one tab sharing a session;
- iframe/all-frame confusion, service-worker restart, disconnect cleanup, or a
  revoked permission bypass;
- the request, account, chain, or PSBT changing while approval is open; and
- returning a finalized or materially modified PSBT after a sign-only
  approval.

Controls and evidence:

- the background takes the security origin from `port.sender.origin` (the
  browser's origin for the sending document), not page metadata, rejects a
  check-in whose origin is missing, opaque (`null`) or disagrees with the
  sender URL, and keys sessions by the exact runtime `Port` (#300);
- concurrent documents in one tab have distinct sessions; disconnect removes
  only that port's session;
- the content script runs in every frame, so a child frame, such as an
  embedded token swap widget, gets its own provider. Its session carries the
  frame's own origin: it reads and asks under that origin's permission, and
  its approvals name that origin, not the page around it. Only a top-frame
  document becomes the tab's current site that the popup shows;
- public/internal provider methods are separate; only `requestAccounts` can
  initiate a connection; privileged methods recheck permission, account, and
  chain after approval;
- caller-controlled approval/private fields and unsupported message modes are
  rejected;
- the approval payload is snapshotted and compared again before execution; and
- approved PSBT validation binds the unsigned transaction, witness UTXOs,
  P2MR leaf/control data, sighash type, outputs/memo bytes, and intended
  finalization state to the bytes passed to signing/broadcast.

Residual risk:

- the content script intentionally runs on all page origins and in every
  frame so a website, or a widget embedded in one, can discover/request the
  provider. This broad observation surface is mitigated by per-document origin
  binding and explicit permission/approval, but any new message route must
  receive the same checks.
- a page can frame a site the user connected, whose frame then uses that
  site's permission inside the page, and can try to steer the user's clicks
  into the frame. The approval window is the wallet's own and names the
  frame's origin; a site that must not be framed has to say so itself
  (`frame-ancestors` or `X-Frame-Options`).

## Phishing navigation protection

Threats:

- a site that imitates the official website, https://qbit.org, under another
  top-level domain (`qbit.io`, `www.qbit.me`) being taken for it;
- a page on a host in the bundled denylist running script before the wallet's
  warning appears;
- the wallet provider being exposed to a denylisted page;
- a Proceed bypass that the network layer ignores (a warning loop), or that
  outlives the browser session or lifts unrelated hosts; and
- a crafted warning-page URL sending Proceed to another site or a script URL.

Controls and evidence:

- the bundled policy (`qbit-static-v2`) covers `qbit.<tld>` under every
  top-level domain other than `org`, and its subdomains, except special-use
  names such as `qbit.localhost`; `qbit` must be the label right before the
  top-level domain. The denylist names the lookalikes the network rules
  below stop: `qbit.ca`, `qbit.com`, `qbit.io` and `qbit.me`. Every other
  check, in the background (`checkPhishing`, `isDenylisted`,
  `checkWebsite`, Proceed) and in the content script
  (`findBundledPolicyMatch`), covers the whole policy, so a lookalike outside
  the denylist gets the page hold, the warning page, no provider and blocked
  approvals, but no network rule. Only the exact origin `https://qbit.org` is
  trusted: approvals show it as the official website and let a batch be
  signed at once without the per-site opt-in, and still ask for every
  approval;
- the background installs one dynamic `declarativeNetRequest` `block`
  rule whose `requestDomains` are the bundled denylist (each entry and its
  subdomains) for `main_frame` and `sub_frame` requests. A `block` rule needs
  only the `declarativeNetRequest` permission. One update replaces every
  earlier dynamic rule, including the redirect rules of 1.0.4 and earlier,
  which never fired for lack of host access. A denylist entry that a DNR rule cannot
  name (not ASCII, or not a canonical public hostname) is left out and logged,
  so it cannot fail the whole rule. When the update fails, the background
  removes the redirect rules of earlier releases on their own, keeps a block
  rule an earlier install left, and retries after 1, 4 and 15 seconds, then
  every minute while the service worker runs, up to ten attempts; a worker
  that stops starts over at its next start.
  `GET_PHISHING_STATS`, which only the wallet's own pages may send, reports
  the rule's health as `networkRules` (`installing`, `installed`, `retrying`,
  `failed`, `unknown` or, without the `declarativeNetRequest` API,
  `unsupported`, with the reason and the number of domains the browser
  holds), read back from the browser rather than assumed.
  A rule found missing at such a read reads as `retrying` and is installed
  again, and `FORCE_UPDATE_PHISHING_LIST` installs it again too. With DNR it
  also reports `protection`, the state of the network layer as a whole:
  `degraded` while the block rule is not installed or a redirect rule without
  host access may still be in place, `unknown` while either cannot be read
  or the redirect rule's state does not arrive within two seconds, and
  `full` otherwise, with the reasons and the redirect rule's own state
  (`installed`, `not-wanted`, `missing`, `removing`, `removal-failed` or
  `unknown`), its host access, last error and next retry; the block rule's
  health comes back whatever happens to that read. The read takes the
  redirect rule and host access from the browser as they stand: it does not
  wait for an update to that rule, and no update waits for it, so a read the
  browser holds up delays no removal. Concurrent requests share one read
  until a request gives up on it. A read that finds a redirect rule in place
  without host access, with no attempt scheduled or queued, starts its
  removal once its answer reaches a request still waiting for it; it
  neither clears a recorded failure nor supersedes a queued retry. The
  wallet's Security settings screen shows the block rule's state, or the
  overall state once that rule is installed, with the overall reasons and
  the block rule's health, and Retry now; it does not show the redirect
  rule's own state;
- above the block rule, a session `redirect` rule sends a top-level
  navigation to a denylisted host to the wallet's warning page before it
  reaches the network, however the tab got there: a link, a typed URL, a
  bookmark, another application, or a redirect chain such as a same-site
  302, `t.co` or a mail safe-link. A `redirect` fires only with host access to
  the request URL (not its initiator), so the manifest requests
  `*://*.<entry>/*` for each denylisted domain, generated at build from the
  bundled denylist and pinned by the package policy. The content script's
  `<all_urls>` match already brings the all-sites install warning, so these
  add none (`chrome.management.getPermissionWarningsByManifest` reports the
  same single warning with and without them). The rule's target is
  `phishing-warning.html`, the only web-accessible page, which a website
  cannot open or frame: it is reachable only under a per-session dynamic URL
  (`use_dynamic_url`). That page reads the blocked URL from its fragment,
  accepts only an http(s) URL with a host, and replaces itself with the
  warning screen for it: with the full URL up to 8192 characters, and with
  only its origin beyond that (where Proceed then goes). Anything
  else gets the warning without a site and without Proceed. It never
  navigates to the URL itself. Without
  host access a `redirect` rule does not fire but still outranks the block
  rule, so the page would load. The background therefore keeps the rule only
  while `chrome.permissions.contains` reports access to every denylisted
  domain, removes it when the user withholds site access
  (`permissions.onRemoved`), adds it back when access returns
  (`permissions.onAdded`), checks again at each service-worker start and on
  `FORCE_UPDATE_PHISHING_LIST`, retries a failed update after 1, 4 and 15
  seconds, then every minute while the service worker runs, up to ten
  attempts per change, or for as long as a removal fails, and treats a failed
  access check as no access until a retry gets an answer;
- while the redirect rule is not in place, a blocked navigation never
  reaches the network and its page never commits; the browser shows its own
  blocked-by-extension error page. When the navigation starts from a page
  the content script runs in, such as a link click, the content script also
  asks the background to open the wallet's warning page with the blocked
  URL. A click that would follow a denylisted
  link in the same tab is cancelled before the browser starts that
  navigation, so the blocked page cannot replace the warning page; for a host
  the user proceeded to, the content script then follows the link itself.
  While the redirect rule is in place, a link that opens a new tab or window
  (target `_blank`, or a Ctrl-, Cmd- or Shift-click) gets the warning in the
  new tab from that rule, and the background leaves the source tab and its
  page alone. It sends the source tab to the warning page as above unless it
  confirms within a second, from the browser's rules and host access, that
  the redirect rule is in place for that canonical host with no update to it
  queued or running.
  After any redirect to the warning page, the background waits for the tab to
  stop loading and redirects it once more if it shows neither one of the
  wallet's pages nor a page the content script runs on, which Chrome's
  blocked page never is, unless the user proceeded to the host in the
  meantime;
- on a top-frame page whose host the bundled denylist covers, the content
  script stops the page (`window.stop()`) at `document_start`, before any of
  the page's own script runs, and waits for the background. That covers a
  network layer that is missing, for example because its rule failed to
  install, on the sites the wallet may access: the browser runs no content
  script where the user withholds site access. A page the background sends
  to the warning page stays stopped. The warning page comes after it in the
  tab's history, so Back from the warning loads it again; the content script
  then says that it loaded from the history, and the background takes the tab
  back past it; before, it sent the page to the warning page again, every
  time. It does so only for the tab's top-frame page while that page, by its
  document, is still the one that asked and the tab has finished loading it,
  and the browser's own navigation is one that script on the page cannot
  cancel. A tab with no earlier page, such as one another application opened
  on the page, gets the warning page again, and so does a tab the background
  already took back since it last sent it to the warning page: the user went
  Forward, or the page before went forward by itself, which would otherwise
  repeat with no end. The background keeps that record only while its
  service worker runs, so after a restart one Forward goes back once more
  before the warning appears. A duplicated or reopened tab also loads as from
  the history, so a held page in one that never got its warning goes back. A
  page held as above
  whose check does not answer within 3 seconds, or whose warning page
  does not arrive, shows a notice with a retry instead of a blank page. A
  page the background lets through, because the user proceeded to it, is
  recorded in the page's own sessionStorage and reloaded once, with a GET:
  the content script first replaces the page's history entry with itself, so
  that a form POST that loaded the page, which its server already got, is
  not sent again. Later loads of
  that origin in the tab run, and are still checked. A page whose check finds
  it denylisted again loses that record. A page whose sessionStorage the
  content script cannot use, such as one its server sandboxes or one whose
  site data the user blocks, stays held even after Proceed and says why, so
  the server cannot turn the hold off. A page held again on a reload is not
  reloaded once more without the user asking, so a lost record cannot cause
  a reload loop;
- the content script checks the page's hostname before anything else and
  injects the provider only after the background answers that the host is not
  denylisted; it retries a failed check once. A denylisted page, including one
  the user proceeded to and one whose hostname is not valid DNS syntax (such as
  `a_b.<entry>`), or a page whose check still fails, gets no provider, and a
  denylisted page the user has not proceeded to is sent to the warning page
  with its URL;
- Proceed is accepted only from the wallet's own top-level pages and only for
  a well-formed hostname covered by the bundled denylist. It adds a session
  DNR `allow` rule for top-level pages of that host and its subdomains, at a
  higher priority than the block and redirect rules, and the warning page
  navigates only after the rule is in place. Frames from the host stay blocked, so other
  sites cannot embed it. The in-memory navigation bypass covers the same
  hosts and is restored from the session rules when the service worker
  restarts, so the content script's verdict agrees with the network layer.
  Session rules end with the browser session or an extension update;
- the warning screen offers Proceed only for a hostname that passes the same
  DNR hostname check (`parseDnrDomain`) as the background's; for any other,
  such as a denylisted name outside DNS syntax, it offers none and says that
  the site cannot be opened from there, as it does when the background
  refuses a Proceed it offered;
- the warning page returns only to an http(s) URL on the warned host, and
  otherwise to that host's HTTPS root;
- approval checks use the strict `checkWebsite()` verdict, which ignores
  navigation bypasses, so a host the user proceeded to still cannot obtain
  approvals. It blocks a denylisted host before any other origin check, so an
  HTTP origin or a label outside DNS syntax cannot soften the verdict to a
  warning; and
- `tests/e2e/scenarios/phishing.spec.ts` loads the MV3 build, maps two
  denylisted hosts and a link-wrapper host to a loopback server, and asserts
  that a direct navigation, a same-site 302 and a link wrapper's cross-site
  302 to a denylisted host each show the warning with the full URL without
  reaching the server, after which Proceed loads the site; that with site
  access withheld in the browser's extension settings a direct navigation
  fails with `net::ERR_BLOCKED_BY_CLIENT` without reaching the server, and
  shows the warning again once access is granted, while the reported
  protection stays `full` with the redirect rule `not-wanted` and then
  `installed`; that a link opening a new tab shows the warning in that tab
  while the source tab keeps its page; that the reported protection is
  `full` with both rules in place; that the warning screen for a denylisted
  name outside DNS syntax offers no Proceed and says why; and that a link
  click shows the warning with the full URL, also when the service worker is
  already running at the click, after which Proceed loads that URL once, without
  returning to the warning or exposing the provider, while the other host
  still gets the warning. With the block rule removed, a direct navigation
  shows the warning without running the page's inline script, the reported
  health is `retrying` until the rule is installed again, and Proceed then
  loads the page after one reload. After Proceed, a form that another tab
  posts to the host reaches the server once, and the page it loads is
  released with a GET.

Residual risk:

- a `qbit.<tld>` lookalike outside the denylist is in no network rule: the
  browser contacts the site, and the content script stops the page at
  `document_start`. A link to one that opens a new tab also sends the source
  tab to the warning page, as for a denylisted host the redirect rule does
  not cover. Where the user withholds the wallet's site access, the
  page loads with no warning (but no provider), and in a frame it runs its
  own script. Impersonations other than `qbit.<tld>`, such as
  `qbit-org.com`, `qbit.co.uk` or `qbit.org.example.com`, are not in the
  policy;
- while the user withholds the wallet's site access (Chrome's "On click" or
  "On specific sites"), the redirect rule is removed and a top-level
  navigation to a denylisted host, whether typed, bookmarked, opened from
  another application or reached through a redirect or link wrapper, ends on
  the browser's generic blocked page, which neither explains the verdict nor
  offers Proceed. The content script does not run on withheld sites either.
  Between the moment access is withheld and the background removing the
  rule, and for as long as that removal keeps failing, a navigation to a
  denylisted host is redirected nowhere and loads; `GET_PHISHING_STATS`
  reports that window as `protection` `degraded`, with the redirect rule
  `removing` or `removal-failed`. A
  denylisted page in a frame always gets the browser's blocked page;
- while the block rule is not installed (`installing`, `retrying` or
  `failed`) and the user withholds the wallet's site access on a denylisted
  site ("On click", or "On specific sites" without that site), nothing stops
  a page there unless an earlier block rule still names its domain: the
  redirect rule is removed, and the content script's hold
  does not run, so the page loads and runs its own script. The
  `GET_PHISHING_STATS` health reports this as `protection` `degraded` with
  `block-rule-not-installed`, or `block-rule-outdated` while a block rule
  from an earlier install still blocks some domains, and
  `site-access-withheld`, or `site-access-unknown` when the browser cannot
  say, and the wallet's Security settings screen shows those reasons;
- an enterprise policy that blocks the wallet on a denylisted host
  (`runtime_blocked_hosts`) was not tested. If Chrome still reports host
  access there through `permissions.contains`, the redirect rule stays in
  place without firing on that host, and its pages load. The user's own "not
  allowed on this site" list was tested and keeps the warning;
- after the browser starts, the session redirect rule is back once the
  service worker has started (the worker listens for the browser's start);
  a tab restored before then gets the browser's blocked page;
- the warning page's address carries the blocked URL, so it stays in the
  tab's history, as it did when the content script opened the warning. A
  browser that does not enforce `use_dynamic_url` lets a website open
  `phishing-warning.html` by its fixed URL; it then shows only the warning
  screen for the URL in its fragment, and Proceed is still accepted only for
  a denylisted host;
- the background's follow-up cannot see the tab's URL. If the user leaves the
  tab for a page the content script does not run on, such as a browser page
  or a PDF, before the warning page has loaded, the tab can be sent to the
  warning page once more;
- the record of a release lives in the page's own sessionStorage, so a page
  that has run script in a tab, because the user proceeded to it there or
  before its host was denylisted, can write it, also again after its check
  removed it, and skip the hold on its later loads in that tab; its check
  still sends it to the warning page. A page that has not run script in the
  tab cannot write it before it is held. A record that a restored tab brings
  back from an earlier browser session, whose Proceed has ended, likewise
  skips the hold until the check removes it. A page the user proceeded to
  whose sessionStorage cannot be used, for example because the user blocks
  cookies and site data, never loads;
- while the block rule is missing, a denylisted page in a frame runs its
  own script: the content script holds only top-level pages, and it only
  checks a frame's host, so the frame gets no provider but no warning
  either;
- after Proceed, the first load of each origin of the host in a tab is
  stopped and reloaded once. The server gets that request twice, so a
  one-time link is spent by the first load, and a form posted to it from
  another tab is sent again once the browser has asked to resubmit it;
- the denylist is fixed per release and matches exact hostnames and their
  subdomains only (see `docs/privacy.md`).

## Malicious indexer and network behavior

Threats:

- malformed JSON, oversized numbers, duplicate rows, mismatched address/txid,
  or contradictory transaction/output records;
- an indexer inventing value/script/UTXO ownership, hiding spent status,
  replaying stale history, or lying about fees;
- DNS/TLS/provider compromise causing privacy loss, denial of service,
  overpayment, or unsafe coin selection; and
- a transient error being treated as definitive transaction absence.

Controls and evidence:

- response parsers reject malformed types, unsafe integers, duplicates, wrong
  address/txid, missing outputs, value/script disagreement, and non-P2MR
  funding claims;
- spendability derives from complete stability-checked history snapshots and
  cross-checks claimed outputs against the exact transaction;
- outpoints selected by in-flight approved sends are claimed before signing
  and rechecked at broadcast admission; overlap and concurrency tests fail
  closed;
- approval shows the exact fee, inputs, outputs, and memo bytes; signed PSBT
  validation preserves that intent; and
- definitive 404, transient failure, stale unconfirmed status, and fee-bump
  eligibility have separate tests.

Residual risk:

- an allowed indexer can omit UTXOs/history or return plausible but biased fee
  estimates. That can deny service or influence a user-approved fee. The wallet
  cannot prove global chain completeness from one unauthenticated indexer.
  Multi-provider/Core-backed verification is separate architecture work.
- an allowed indexer can inflate the address statistics a restore floor is
  read from. Statistics that list more outputs than their transactions can
  carry, and floors at or above the 2^28-signature warning threshold, are
  refused; a smaller inflated floor stands, because floors only rise. See
  [PQC counter custody and restoration](#pqc-counter-custody-and-restoration).
- the explorer refuses to list the outputs of an address over its
  `--utxos-limit`: electrs' refusal states the limit, which mempool-qbit
  relays with HTTP 413, and for an older explorer's bare HTTP 500 the wallet
  assumes electrs' default of 500. An indexer can claim this refusal for any
  address. The wallet then reads the outputs from the address's history,
  which fails closed, or consolidates them in batches it verifies unspent. See
  [Explorer UTXO listing limit](./explorer-utxo-limit.md).
- an allowed indexer can hide a send plan's payment it relayed and show a
  made-up transaction spending one of that payment's inputs, or, for a merge
  it refuses, only say that one of the merge's inputs is spent. The plan
  then offers a new plan, and if the user confirms it the recipient can be
  paid twice. See the residual risks under [Send plans](#send-plans).
- network endpoints learn queried wallet addresses. This review does not claim
  network-level privacy.

### Latest-version document

Once a day the background fetches `https://qbit.org/wallet/version.json`
(`LatestVersionService` in `@qbit/wallet-background`) to offer an update on
the home screen.

Trust: whoever controls that answer, a compromised qbit.org included, can
show or hide the update banner and the About and Settings update marks, and
choose the version number they name. Nothing else: the page those marks open
is the Chrome Web Store listing, a bundled URL on an origin qbit.org does not
control, not a page qbit.org serves.

Controls and evidence:

- the request is a plain GET with no query, no header of the wallet's own,
  no credentials and no referrer, and carries nothing of the wallet. The
  browser adds its standard headers; when the user has restricted the
  wallet's site access so that it does not cover qbit.org, these include
  `Origin: chrome-extension://<extension id>`, which names Qbit Wallet (the
  same id for every Chrome Web Store installation) and, for a build loaded
  unpacked or from a ZIP, an id derived from its folder (see
  `docs/privacy.md`, "Latest-version check");
- the answer selects a version string only: the document must be JSON with
  `schema` 1 and an `x.y.z` version whose parts are at most 65535, and is
  otherwise no answer; the banner's words and its link are bundled, and no
  text or URL from the document is shown or opened. The link
  (`CHROME_WEB_STORE_LISTING_URL`) opens Qbit Wallet's Chrome Web Store
  listing, on chromewebstore.google.com;
- redirects are refused, the body is read up to 4 KB, and one 10-second
  deadline covers the headers and the body;
- nothing else depends on it: keys, signing, approvals, network selection
  and stored wallet data never read it; it writes only its own record in the
  preferences; and
- unit tests cover every refused answer, the deadline and the body cap, and
  the package policy pins the CSP entry.

Residual risk:

- a hostile answer can announce a version that does not exist, and can
  hide a real release. Closing the banner hides one version only, so
  whoever controls the document can name a different version each day and
  bring the banner back every day, and a sequence such as A, then B, then A
  shows again a version the user already closed. The About screen's update
  link and the Settings mark cannot be closed at all; they stay while the
  announced version is newer than the installed one. What bounds this: the
  banner is one neutral line with a bundled text, Update and the About link
  open the bundled Chrome Web Store listing, where the browser's store
  decides what is installed, and nothing else in the wallet follows from
  the answer.
- qbit.org's operator learns the IP address, the browser's standard headers
  and the daily timing of each installation that runs, and, where the
  wallet's site access does not cover qbit.org, the extension's id: a
  per-installation one for a build loaded unpacked or from a ZIP.

## Dependencies and build infrastructure

Threats:

- mutable dependency/Action references, lockfile bypass, compromised registry
  content, unreviewed licenses, source-map leakage, and build-host tampering;
- a release workflow cloning or downloading from an arbitrary repository
  selected by an Actions variable; and
- CODEOWNERS existing without enforceable main-branch protection.

Controls and evidence:

- frozen lockfile install, exact package-manager pin, SHA-512 registry
  integrity, dependency-specifier policy, commit-pinned Actions, and a
  production license allowlist run in CI;
- crypto/custody packages and the current advisory snapshot are documented in
  `docs/security/dependency-review.md`;
- configured remotes of the root and of every initialized submodule,
  recursively, must be owned by `Qbit-Org`; a future `upstream` with another
  owner is a hard failure;
- CODEOWNERS covers vault/keyring, PQC/protocol, signing, provider approvals,
  manifests/build tooling, and release workflows; and
- release readiness reports missing branch protection without changing
  settings.

Residual risk:

- the installed production closure has a substantial advisory backlog,
  primarily in older build/development tooling classified as production
  dependencies. Contextual reachability is recorded, not erased.
- `main` is protected by ruleset 21680057 (one approval, CODEOWNERS review
  and two required checks), but organization admins and the repository admin
  role can always bypass it, and recent merges to `main` did (AR-03). Review,
  CODEOWNERS and required checks are therefore not enforced for
  administrators.
- workflow/Core/electrs sources are limited to the exact public `Qbit-Org`
  allowlist described in `docs/security/release-readiness.md`.

## MV3 and package audit

Reviewed Chrome MV3 boundary:

| Surface | Reviewed value |
| --- | --- |
| Permissions | `storage`, `unlimitedStorage`, `declarativeNetRequest`, `sidePanel`, `idle` |
| Host permissions | two exact HTTPS qbit indexers; `*://*.<entry>/*` for each bundled phishing denylist domain, generated at build and pinned by the package policy, for the warning redirect; optional loopback regtest |
| Content scripts | all-origin provider bridge in every frame (`all_frames: true`), each frame bound to its own origin |
| Web-accessible resources | packaged `pageProvider.js`; `phishing-warning.html` under a per-session dynamic URL only |
| External connection | absent |
| CSP | self scripts plus `wasm-unsafe-eval`; `object-src 'none'`; exact connect allowlist: the two qbit indexers, three exact URLs on qbit.org (the latest-version document and the Buy tab's price and quote), and the loopback regtest origin |
| Remote/dynamic code | no remote JavaScript; packaged page-provider injection and bundled WASM only |
| Production source maps | disabled and package-forbidden |
| Package policy | sorted safe paths, no duplicates, required bundles/WASM, no secrets/tests/sources/maps, per-entry and whole-ZIP hashes |

`declarativeNetRequest` is used for the local phishing `block` rule, the
session `redirect` rule to the warning page, and the session `allow` rules
that Proceed adds; the denylist host permissions let only that redirect fire
(see "Phishing navigation protection");
`sidePanel` is used for the optional wallet panel; `idle` tells the background
when the computer locks, so the wallet can lock too (see "Vault and key
handling"); `storage` holds wallet state, open send plans included, which
need no other permission (see "Send plans");
and `unlimitedStorage` supports local wallet/index state. Permission expansion
requires CODEOWNERS review and a package-policy expectation change.

## Required release gates

The internally actionable test/build gates are automated. Release remains
blocked until:

1. strict repository readiness passes (the executable-source and anonymous
   submodule-fetch gates are closed; the branch-protection admin-enforcement
   gate remains);
2. a repository administrator removes or narrows the `main` ruleset's
   administrator bypass (CODEOWNERS review is required since 2026-10-21);
3. a current dependency advisory snapshot receives named human disposition;
4. a separately authorized clean builder reproduces the recorded local
   two-build ZIP/manifest hashes and attaches them to the release record; and
5. the separately prepared external-review scope receives an explicit human
   decision. No reviewer was contacted by this work.
