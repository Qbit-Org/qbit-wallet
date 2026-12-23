# @qbit/keyring-service

## 3.0.0

### Major Changes

- 15f1911: Breaking change: `KeyringService` and `QbitHdKeyring` drop `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning`, and the `Keyring` interface their optional members: nothing calls them since 1.0.14 removed the home-screen recovery warning. Vaults that recorded an `acknowledgement` or `warningDismissed` load and save them unchanged. A restored-floor challenge's budget now names the status it was issued under: `restoredFloorRisk.recoveryStatus` is `'migrating'` for a migrating key's challenge, reused ones included, and stays `'seed-only-restored'` for one a key whose counter metadata cannot be read was given; the challenge, its confirmation and its checks are unchanged.

### Minor Changes

- 15f1911: A seed-only restored key, and a clean key whose counter came from a restored floor, sign with no restored-floor challenge: their budgets carry no `restoredFloorRisk`, and a stale challenge id in an approved budget no longer blocks them. SLH-DSA is stateless, so the counter only bounds a key at 2^30 signatures. A migrating key still signs only under a confirmed challenge, an archived key signs nothing, and a key whose counter metadata cannot be read still needs a challenge. As a defensive guard the signing gates also refuse a recovery status they do not know; stored vaults never reach it, since loading normalises any other stored status to `seed-only-restored`. The status is read again under the signing lock, so an approval taken while seed-only restored is refused once a migration starts or archives the key. A migration does not start while the source's floor scan is pending (`PQC_FLOORS_PENDING`, before anything is written). A displayed Qbit keyring carries `qbitFloorsPending: true` while its restore floor scan has not completed.

### Patch Changes

- Updated dependencies [15f1911]
- Updated dependencies [15f1911]
  - @qbit/wallet-shared@4.1.0
  - @qbit/wallet-core@1.1.10
  - @qbit/wallet-storage@0.3.5

## 2.1.1

### Patch Changes

- Updated dependencies [305d25a]
  - @qbit/wallet-shared@4.0.1
  - @qbit/wallet-core@1.1.9
  - @qbit/wallet-storage@0.3.4

## 2.1.0

### Minor Changes

- 44e0ee3: `KeyringService.hasPersistedVault()` answers whether storage holds a vault, which is what the next start reads, where `hasVault()` answers from memory. A reset stores the erased state before it changes memory, so a reset that fails between the two leaves memory holding a vault that storage no longer has; the send plans ask storage after such a reset (#206).

### Patch Changes

- c278cd8: Sign a provider PSBT whose outputs exceed its inputs, a draft other inputs can complete later, when every input the account signs names SIGHASH_ALL|ANYONECANPAY (0x81) or SIGHASH_SINGLE|ANYONECANPAY (0x83). Such a draft is refused before approval and before any signature counter moves when an input the account signs uses the default type, when the account's signer is not in this wallet, or when `autoFinalized` is `true`; with `autoFinalized` omitted or `false` it comes back signed and never finalized. `p2mrSigningOptionsFor` adds `allowOutputsAboveInputs` only when every key names 0x81 or 0x83, and the keyring service reads the PSBT with that option for its size floor, spent outputs and cache keys. The provider still verifies every returned signature, reading the draft with the plan's option. Local signing refuses such bytes unless they are a website's, admitted for its open approval and prepared to come back unfinalized, and finalizing, extracting or broadcasting one is still refused. `DecodedPsbt.fundingShortfall` and `PsbtLocalInfo.fundingShortfall` report the gap for the outputs currently shown, excluding any network fee, when every input's value is known; such a PSBT is not completed and has no fee. `summarizeQbitPsbtSpend` takes `fundingShortfall` and then reports `netSpend` without judging a fee.
- 96fd314: Sign a provider PSBT input under the sighash type its `PSBT_IN_SIGHASH_TYPE` names, when that type is 0x81 or 0x83. The approval shows each input signed on its own and what the signature locks in (every output for 0x81, one output for 0x83), and no longer counts as the wallet's change or receipts the outputs a 0x83 signature leaves open, nor, under 0x81, any output a 0x83 signature of the same request does not lock in: another approval's input can pay for it. A partial type is signed only for an input that spends the account's own output. A recovery migration still signs only under the default type, every other type is still refused, and an input that names none still signs with the default. An address row flagged `warning` no longer counts as a recipient the wallet named.
- c278cd8: Update the protocol SDK to 0.1.2 in its wallet consumers and the companion API to 0.1.2 in the background service.
- fa23068: Remove `KeyringService` methods nothing calls: `getMemStore`, `getKeyringByType`, `unlockKeyrings`, `restoreKeyring` (`_restoreKeyring` stays), `getAllVisibleAccountsArray`, `getAllPubkeys`, `hasPubkey` and `clearKeyrings`.
- Updated dependencies [9231628]
- Updated dependencies [26065a5]
- Updated dependencies [041fbaf]
- Updated dependencies [5df0946]
- Updated dependencies [c278cd8]
- Updated dependencies [96fd314]
- Updated dependencies [c278cd8]
- Updated dependencies [d6e03ce]
- Updated dependencies [5b98b06]
- Updated dependencies [44e0ee3]
- Updated dependencies [d33eca0]
- Updated dependencies [4ff73ed]
- Updated dependencies [fa23068]
- Updated dependencies [22a64e1]
  - @qbit/wallet-shared@4.0.0
  - @qbit/wallet-core@1.1.8
  - @qbit/wallet-storage@0.3.3

## 2.0.0

### Major Changes

- de81656: Sign every entry of an approved batch of P2MR PSBTs, in any order (#152). Each entry's budget is prepared before any entry signs, so once one entry had signed, `signP2mrPsbtWithCounter` refused every later entry that needed new signatures with "P2MR signature budget changed after approval". `KeyringService.openP2mrPsbtSigningBatch(address, inputs, { reuseScope? })` now opens a batch of the PSBTs one approval covers, each input with the `approvedBudget` its approval disclosed, and returns the batch's id and the whole batch's budget: every distinct signature its entries need, counted once, with the signatures remaining before the batch and after all its entries. A `reuseScope` reopens the batch open in that scope only for the same approval: the same bytes with the same approved budgets. A review whose budgets were prepared again, after an entry spent, gets a batch of its own. `signP2mrPsbtWithCounter` takes the entry's `{ id, index }` as its fourth argument, in place of the `approvedBatchDuplicate` flag. An entry signs in its batch only with the budget it was approved with; any other, even one that matches the counter now, is refused rather than checked on its own. The budget check then accepts exactly what the batch's other entries spent since the approval, measured under the counter lock: the counter they advanced and the signatures of this entry they signed and cached, as long as the batch stays within its approved total. It still refuses a signature made outside the batch, an entry signed twice, an entry of another account or PSBT, and any other drift. A replayed entry is refused as already signed, whatever budget it carries. A batch whose entry failed partway counts what that entry spent. Restored-floor challenges are still checked per entry. Opening a batch checks every entry's approved budget against the counter, so a signature made between preparing and opening refuses the batch before its approval shows. `releaseP2mrPsbtSigningBatches(ids)` closes batches, and `hasOpenP2mrPsbtSigningBatches(ids)` tells whether they are still open. Locking the wallet closes them all, and a lock while a batch opens leaves none stored. A website request's batch (opened without a `reuseScope`) closes when its request is answered or fails, and is never evicted while its request is open: with 64 batches open, opening another evicts the oldest local batch, and while only requests' batches are open it is refused ("Too many signing requests are waiting"). A local batch closes only on a lock or when it is evicted. An entry of a batch that is no longer open, closed by a lock, its request or an eviction, is refused ("This batch approval was interrupted…") instead of being checked on its own, where the first entry would sign alone and the rest would be refused.

  Three cases still fail closed, as they did before batches: an entry whose signing failed cannot be retried within its batch, since its own spend is not counted and it is marked signed once its signatures are made, before the signed PSBT is assembled; a batch with duplicates that needs more than 16 signatures from one key can be refused depending on the order its entries sign in, since the keyring caches 16 signatures per key; and an entry approved as finding some of its signatures cached (with fewer `required` than it has signatures, down to none) is refused when another entry's signing fills the key's cache and evicts them, since it would then sign them anew past its approval, again depending on the order the entries sign in. None signs past the approved budget.

### Minor Changes

- de81656: Sign every reviewed plan of a recovery migration in one press (#156). `KeyringService.openQbitRecoveryMigrationSigningBatch(address, inputs)` opens the signature batch of one source key's plans that a migration review shows; every entry must be a prepared plan of a migration of that key. The same plans with the same approved budgets and restored-floor challenges reopen the same batch, so a review prepared again does not open another. Such a batch is never evicted, so a burst of other signing requests cannot close it while its review is open: with 64 batches open and none of them a local batch, opening another is refused. It closes when its review releases the restored-floor challenge of any of its plans (`releaseQbitRestoredFloorSigningChallenges`, as a review that ends or is replaced does), on a lock, and when a later batch opens for the same key's plans before any entry of it signed. A batch none of whose plans can sign any more is closed lazily: the next time any signature batch opens, or an entry of one signs. Its last plan's signing therefore closes it at once, while a batch whose remaining plans' challenges have all expired, as after a review left without releasing them, stays open until then, refusing those plans. A challenge consumed as its plan signs leaves the batch open for the other plans, and releasing a challenge closes no other kind of batch. The result's `created` tells a batch opened by the call from one it reopened. The scope these batches use is reserved: `openP2mrPsbtSigningBatch` refuses it. An entry of a batch that is no longer open is now refused with `QbitSignatureBatchInterruptedError` (code `QBIT_SIGNATURE_BATCH_INTERRUPTED`, exported as `QBIT_SIGNATURE_BATCH_INTERRUPTED_CODE`; message unchanged), thrown before any of the entry is signed. The code of `QbitRestoredFloorConfirmationError` is exported as `QBIT_RESTORED_FLOOR_CONFIRMATION_REQUIRED_CODE`, from `@qbit/keyring-service/types` too, so a UI can select behavior by it without bundling the service.
- 002b24e: The restored-floor signing challenge's lifetime is exported as `QBIT_RESTORED_FLOOR_CHALLENGE_TTL_MS`, so a caller can keep a review from outliving the challenge it carries (#188).
- 5d1f01d: Report and stop a P2MR PSBT signing (#171). `signP2mrPsbtWithCounter` takes an optional fifth argument, `{ onProgress, signal }` (`QbitP2mrSigningOptions`, now exported). `onProgress` (`QbitSigningProgressListener`) is called with `(signed, total, cached)`: with 0 once the checks pass, then after every input, a cached signature included, with `cached` counting the inputs whose signature came from the cache. It stops at an input that fails and reports nothing for a PSBT refused before signing. A listener that throws does not stop the signing. Once `signal` is aborted, the signing stops before its next input with `QbitSigningAbortedError` (`QBIT_SIGNING_ABORTED_CODE`); the inputs signed before keep their spent counters.

### Patch Changes

- de2dce5: `getAllDisplayedKeyrings` no longer keeps a list of the wallets that a change to the keyrings overtook. A read that started before a change (an account added or removed, a wallet added or removed, an address type, HD path, recovery, receive or signature-counter change, a lock, an unlock or a reset) and settled after it kept the wallets as they were before the change, although the change had cleared the list, and every later read returned them until the next change: an account just derived was missing, a removed wallet was still listed, and wallets were listed while locked. The forced read, `getAllDisplayedKeyrings(true)`, kept such a list too. A read now keeps its list only when no change landed while it read and no read that started after it has kept its own; an overtaken read still returns the wallets as it read them, and keeps nothing, so the next read reads them again. Every Qbit HD wallet in a list now shows its recovery state for the network the list is kept under, which the read takes when it starts: a network switch while the list was read could show some wallets for the new network in the list kept for the earlier one. `displayForKeyring` takes that network as an optional fourth argument, `{ network }`, and otherwise reads the active network as before. A signature-counter write that fails, and a counter reservation's rollback, now clear the list as well, since the live counters changed either way. `removeKeyring` takes an optional second argument, `{ beforeRemove }`: a check it runs right before it empties the wallet's slot, under the exclusion that every wallet addition and removal and every account or address type change takes, so that what the check reads still holds when the wallet goes. When the check throws, nothing is removed and its error is passed on; a lock while it runs refuses the removal as well.
- de81656: A lock that completes while a keyring is created or imported now wins. `createKeyringWithMnemonics`, `importPrivateKey`, `importPublicKeyOnly`, `importWatchAddress` and `addDiscoveredQbitKeyring` no longer publish the unlocked state (or broadcast UNLOCKED) once a lock has cleared the password: the keyring is still saved, and the wallet stays locked until the next unlock.
- de81656: `browser-passworder` and `patch-package` are no longer dependencies. Nothing imported `browser-passworder` at runtime: the vault-migration tests used it to build earlier-format fixtures, which they now build with `@metamask/browser-passworder` and check against a field that `browser-passworder` 2.0.3 wrote. `patch-package` was unused because pnpm applies the workspace patches itself. The package's runtime code does not change.
- 41ce38b: Require 6.1.8 of the PSBT and transaction library, which fixes the critical advisory GHSA-8vv3-6qpc-gpw6 (CVE-2026-107846, a recurrence of CVE-2012-2459): its block merkle-root check accepted a transaction list padded with a duplicate transaction. The wallet never parses or checks a block, and no wallet code path changes. The library's PSBT code in 6.1.8 is byte-identical to 6.1.6's, and the workspace patch applies to it unchanged.
- de81656: Unlock a vault that holds a keyring of a type this build does not ship. Unlocking used to throw `Unknown keyring type` and kept every wallet in the vault locked. Such an entry now loads as an inert `UnsupportedKeyring` placeholder: it keeps the entry's type and serialized data, so later vault writes carry them unchanged; it has no accounts; and it refuses every keyring operation. The wallet lists it as "Unsupported Wallet". An entry whose type is missing, empty or not a string still fails the unlock, and `addNewKeyring` and `createTmpKeyring` still refuse a type they do not know.
- Updated dependencies [de81656]
- Updated dependencies [de81656]
- Updated dependencies [de81656]
- Updated dependencies [de81656]
- Updated dependencies [de81656]
- Updated dependencies [34f14f2]
- Updated dependencies [f755b4e]
- Updated dependencies [de81656]
- Updated dependencies [de81656]
- Updated dependencies [3f369b4]
- Updated dependencies [002b24e]
- Updated dependencies [d139bd5]
- Updated dependencies [de81656]
- Updated dependencies [5d1f01d]
- Updated dependencies [41ce38b]
- Updated dependencies [5e032b2]
- Updated dependencies [de2dce5]
  - @qbit/wallet-shared@3.0.0
  - @qbit/wallet-core@1.1.7
  - @qbit/wallet-storage@0.3.2

## 1.4.1

### Patch Changes

- eb9f779: Refuse a restore floor read from address statistics that an explorer could have inflated. A restored address whose history is too long to enumerate takes its signature-counter floor from the explorer's address statistics, and inflated but self-consistent statistics could set that floor as high as the whole 2^30 budget. No path lowers a floor, so the account could not sign until the wallet was restored again. The statistics read now fails, as its other consistency checks do, when a scope lists more funded or spent outputs than its transactions can carry. A transaction fits in the 2,000,000-byte block, so it carries at most 46,511 outputs paying a P2MR address and 536 inputs spending one. The read also fails when the floor reaches the 2^28-signature warning threshold, and so does the restore floor scan when testnet4 and regtest floors, which share a counter, reach it together and either came from statistics. Either refusal fails the floor scan, so `pqcFloorsPending` stays set, signing stays locked and the scan can be retried against an honest explorer. A floor below the threshold, from statistics within those bounds, is accepted as before. `@qbit/keyring-service` now exports `PQC_WARNING_SIGNATURE_THRESHOLD`, so the wallet reads the threshold from one place. No vault field changes.
- eb9f779: Use `@qbit-oss/pqc` and `@qbit-oss/protocol` 0.1.1. Keys, addresses, signatures and PSBT bytes are unchanged: new derivation vectors, generated with 0.1.0 from public BIP39 test phrases with and without a passphrase on every network, pass unchanged. Signing now refuses a PSBT that qbit Core would refuse (no inputs or outputs, two inputs spending one output, an input spending the null outpoint, or a PSBT key with data after a type that must stand alone) before any signer call, so no signature counter is spent on it. A derived key's new `publicKey` and `secretKey` names are the same arrays as `pk32` and `sk64`, which the keyring zeroes after each use.
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
- Updated dependencies [eb9f779]
  - @qbit/wallet-shared@2.0.1
  - @qbit/wallet-core@1.1.6
  - @qbit/wallet-storage@0.3.1

## 1.4.0

### Minor Changes

- 4091176: Let a restored wallet lift its signing gate when an address's history is too long to enumerate (#61). `observeQbitPqcSignatureActivity` used to throw for an address with more than 6,400 transactions, so the restore floor scan never completed and `PQC_FLOORS_PENDING` locked every signature for good. It now reads such an address's floor from its statistics, `chain_stats.spent_txo_count + mempool_stats.spent_txo_count`. That is the count the full history read must match before it accepts a floor. The statistics read applies only when the statistics themselves show a history the scan does not enumerate: past the transaction cap or, on an Esplora surface, more pending transactions than its mempool listing returns (50; mempool-qbit pages them). It continues the tip-and-statistics bracket the cap check opened, so a block that lands meanwhile holds the retry for the tip-advance settle floor, and it retries per address like the full read. A walk that hits the client's page or transaction ceiling (`pagination_limit`) while the statistics say the history fits still fails, because the two disagree. The default page budget now follows the transaction cap (257 pages for 6,400), enough for an Esplora walk to reach it. It fails closed on invalid statistics, on statistics that list more transactions than outputs they fund or spend, and on statistics that spend more outputs or value than the address was paid. Every other failure still fails the observation. Any unstable floor observation during which the chain tip advanced, or after which the tip cannot be read, now waits out the tip-advance settle floor before its retry, whatever the instability was: moved statistics, a count mismatch, or a shifted history page. `observeQbitPqcSpentOutpoints` still requires the full history.

  `@qbit/wallet-shared` adds `QbitRestoreFloorSource` (`'history' | 'address-stats'`) and `QbitRestoreFloorSourceRecord` (index, pubkey, source). The result now says which read set the floor (`QbitPqcSignatureActivity.floorSource`). `@qbit/keyring-service` passes an observer's `floorSource` through as `QbitPqcRestoreFloorScan.floorSources`, and `QbitRestoreFloorScanSummary.floorSources` carries them to the restore report. The restore report names the accounts read from statistics. No vault field changes.

### Patch Changes

- 4091176: Let consolidation and recovery work for accounts the explorer cannot list (#25, #58). The consolidation walk (`continueQbitAddressOutputScan`) no longer stops at an empty page after a pending row. qbit-electrs answers a cursor that is the last pending row with an empty page instead of the confirmed rows after it, so an account with a whole page of pending transactions was told nothing was ready. The walk now steps back one row and reads on, and it ends only when that page holds the pending row alone. A page that does not start with that row throws `invalid_cursor`, and the walk starts over. `QbitAddressOutputScan` gains `beforeMempoolCursor` and `overlapTxid`.

  `prepareQbitRecoveryMigration` no longer fails the whole pass for a source whose history is longer than the 10,000 transactions the wallet reads (`QbitUtxoHistoryTooLargeError`). It plans the other sources and returns that source in the new `deferredSources` (`QbitRecoveryDeferredSource`), and the migration screen names it. Its funds keep the migration open. `advanceQbitRecoveryMigration` neither archives past such a source nor fails on it, and a check of an archived wallet that finds one reopens its migration. `keyringService.preflightP2mrPsbtSigning` takes `allowMigrationConsolidation`, which `createQbitConsolidationPsbt` passes for an account whose history is past the read limit (`isQbitHistoryOverReadLimit`, read from the same statistics as `qbitAddressOutputCounts`). While a migration is open, the keyring then signs that consolidation, but only if the batch pays everything it spends back to the same script, less a fee within the wallet's highest fee rate, and every input is its own, and only while no plan of the source is open. It checks the last condition again at signing. Every other signing during a migration stays limited to reviewed plans and protected-asset transfers.

- 4091176: Refuse a PQC signature, counter change or keyring change that a lock and unlock cut off from the live keyrings. A signature resolved its keyring before it waited for the account's counter lock. If the wallet was locked and unlocked meanwhile, it reserved its counter on the old keyring, and `persistAllKeyrings` then wrote the keyrings the unlock had loaded, which lacked the reservation, under the new session's password. The signature was released anyway, and the next signature on that account reused its count. Every counter operation (`signPqcDigestWithCounter`, `signP2mrMessageWithCounter`, `signP2mrPsbtWithCounter`, their preflights, `reservePqcSignatureCounter`, `applyPqcSignatureCounterFloor`, `restorePqcSignatureCounterFloors`, `rearmQbitRestoreFloors` and `rearmQbitRestoreFloorsForKeyring`) now checks, under the counter lock, that its keyring is still live, and fails without signing when it is not. `persistAllKeyrings(changedKeyrings)` now requires the keyrings whose changes the write commits (`[]` for a write with no change) and fails, without writing, when any of them is no longer live once the write reaches the persistence queue, so a signature is released only after the vault holds its reservation. `addKeyring` and the create and import paths, `addNewAccount`, `removeAccount`, `changeAddressType`, `removeKeyring`, `syncQbitHdPath`, the receive-state and recovery-state mutations and the migration keyring pass the keyrings they change, as do their failure rollbacks, so they now fail instead of reporting success when a lock and unlock lost their change, and a rollback no longer rewrites a session it did not change. A signature whose reservation was saved before a lock now fails when its signature-cache write lands after the lock. These failures report `The keyring was locked, removed or replaced while this operation was in progress`. No vault field changes.
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
- Updated dependencies [4091176]
  - @qbit/wallet-shared@2.0.0
  - @qbit/wallet-storage@0.3.0
  - @qbit/wallet-core@1.1.5

## 1.3.3

### Patch Changes

- 6f06a0b: Stop failed keyring mutations from rewinding persisted PQC signature counters (#263). When the vault write of `addKeyring`, `changeAddressType`, `syncQbitHdPath`, `setQbitReceiveIntent`, `markQbitReceiveIndexesIssued`, `recordQbitReceiveActivity` or `removeKeyring` failed, the rollback wrote back the vault captured before the mutation. A signature on another account that persisted its counter and signature cache in the meantime was then rewound, and a restart or a re-unlock before the next successful write reloaded the lower counter. Each of these mutations now undoes its own change on the live keyrings and re-persists them, so the vault keeps every counter advance. If that write fails too, the store keeps the newest vault a write built and the live keyrings stay authoritative for the next successful write. When `changeAddressType` cannot restore the HD path it still locks the wallet, but it first re-persists the vault with a copy of that keyring rebuilt from its state before the change. If the wallet locks while that copy is being built, the change now fails without changing anything. The rollbacks of these mutations, and of `addNewAccount` and `removeAccount`, no longer persist, change or lock a session that was locked and unlocked again while the failed write was in flight. `removeKeyring` now rejects an index with no keyring instead of corrupting the live keyring list.
- 6f06a0b: Choose Qbit send inputs by value and keep every transaction within the standard size (#275, #276). Sends now rank outputs by effective value (the value less the fee the 3,762 vB input adds at the chosen rate), skip outputs that cannot pay for themselves, and take the largest first. A send no longer spends every small output the explorer listed before one that covers the amount, and no longer reports `Insufficient balance.` when one output could pay. No transaction carries more than the 106 single-key inputs that fit qbit Core's 400,000 WU `MAX_STANDARD_TX_WEIGHT` (with no witness discount, the finalized size). An amount only more inputs could reach fails before any signature budget is preflighted and names the largest amount one transaction can send. Send-all spends the 106 largest outputs and reports the others in the new `ToSignData.leftBehindInputCount` and `leftBehindSats`. `@qbit/wallet-shared` adds `QBIT_MAX_STANDARD_TX_WEIGHT`, `isQbitStandardTxSize`, `qbitP2mrMaxStandardInputCount`, `qbitP2mrInputFee`, `sortQbitCoinsByValue` and the selectors `selectQbitP2mrSendCoins` and `selectQbitP2mrSendAllCoins`, which both the controller and the wallet-state previews (`estimateQbitP2mrSendPreflight`, `estimateQbitP2mrSendAllPreflight`) use, so a preview matches the transaction that is built. Confirmed outputs are still spent before the account's own unconfirmed change, so an earlier payment keeps no descendant and stays eligible for a fee bump: `getQbitAddressUtxos` marks that change with the new optional `UTXO.unconfirmed` / `UnspentOutput.unconfirmed`, and the selector ranks it after the confirmed outputs, by value alone only when that order cannot build a standard transaction. The send preview now also reports `exceedsStandardSize`, `maxInputCount` and `maxStandardAmount`, and the send-all preview `leftBehindInputCount` and `leftBehindSats`; the send screen explains both cases.

  Recovery sweeps plan one transaction per batch of at most 106 inputs, all paying the source's destination account. The inputs fill the fewest batches, spread so the batches are even in value as well as in size, and the inputs of a batch too small to pay a dust output join a batch with room or form full batches of their own. Preparation drops an unsigned plan that exceeds the standard size and plans its inputs again. `advanceQbitRecoveryMigration` drops a signed plan whose transaction is gone and whose rebroadcast fails when the node rejects it as `tx-size` or its bytes exceed the standard size, since the same bytes can never be accepted, so the next preparation plans those inputs again instead of every pass failing. Other rejections, `dust` included, still fail the pass as before. `keyringService.preflightP2mrPsbtSigning` and `signP2mrPsbtWithCounter` refuse a PSBT whose signed size would exceed the standard limit before any signature counter is reserved.

  Show accounts whose outputs the explorer will not list (#277). When the explorer answers HTTP 500 for an address's output list while its statistics show more than 500 confirmed unspent outputs (the electrs `--utxos-limit` default), `getAddressBalanceV2` reports the statistics total as unavailable with the new `QbitBalanceSummary.utxoLimitExceeded` instead of failing, so the balance card no longer shows 0. The card labels that total, and the send screen says the wallet cannot choose inputs for such an account. The recovery review lists each account mapping once when a source is swept by several plans. A failed balance poll no longer leaves an unhandled rejection.

- 6f06a0b: Take the Qbit SDK from npm. `@qbit/pqc`, `@qbit/protocol` and `@qbit/api` are now the npm packages `@qbit-oss/pqc`, `@qbit-oss/protocol` and `@qbit-oss/api` at exactly 0.1.0, published with provenance from the signed `v0.1.0` tags of Qbit-Org/qbit-pqc and Qbit-Org/qbit-js. Keys, addresses, descriptors, sighashes and signatures are unchanged. Through the new SDK the wallet refuses, before signing, a PSBT input that requests a sighash type other than `SIGHASH_DEFAULT`, a PSBT that pays an output qbit Core's restricted-output rule rejects, and a message with an unpaired UTF-16 surrogate. A finalized provider PSBT keeps the input fields qbit Core keeps, and one carrying another key's signature on the account's input now finalizes. P2MR message approvals and `verifyMessage` bind the proof to the expected address through `verifyP2mrMessageProof`'s new options, and only the canonical lowercase proof address verifies. A broadcast that `@qbit-oss/api` reports as `unknown_outcome` keeps its network, timeout, server or invalid-response reason and stays inconclusive; raw transaction bytes the client refuses make a fee bump `unverifiable`; and address-history reads pass twice the one-read budget, because the client reads an address again when its statistics move during the first read.
- 6f06a0b: Keep the persisted vault intact while an unlock rebuilds the keyrings (#260). `unlockKeyrings` now reads the vault under the persistence lock, decrypts and restores it into local arrays, and replaces the live keyrings in one step. It reads the vault again (up to three times) when a reset or rollback replaced it during the read. `submitPassword` loads the keyrings, sets the password and runs the encryption upgrades in that same locked section. A vault write that lands during an unlock now waits for the whole vault to be live instead of committing an empty or partial vault, which could erase every wallet on the next restart. A write still in flight when the wallet locks commits before the next unlock reads the vault, and one still in flight when the wallet is reset now fails instead of bringing the wiped vault back. `submitPassword` on an already-unlocked wallet that has live keyrings now only verifies the password and republishes the unlocked state; it no longer reloads the keyrings or runs `beforeUnlock`. It also no longer publishes an unlock when a reset cleared the session during `beforeUnlock`. `clearKeyrings` now locks the wallet instead of emptying the keyrings while the password stays set; prefer `setLocked`.
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
- Updated dependencies [6f06a0b]
  - @qbit/wallet-shared@1.2.0
  - @qbit/wallet-core@1.1.4
  - @qbit/wallet-storage@0.2.6

## 1.3.2

### Patch Changes

- Updated dependencies [5c63999]
  - @qbit/wallet-shared@1.1.1
  - @qbit/wallet-core@1.1.3
  - @qbit/wallet-storage@0.2.5

## 1.3.1

### Patch Changes

- Updated dependencies [8366980]
- Updated dependencies [0abd814]
- Updated dependencies [0a7576c]
  - @qbit/wallet-shared@1.1.0
  - @qbit/wallet-core@1.1.2
  - @qbit/wallet-storage@0.2.4

## 1.3.0

### Minor Changes

- a1458e0: Make mnemonic restore custody-safe: gap-limit-20 address discovery (including spent-only addresses) replaces the opt-in fixed-10 scan, restored keyrings refuse to sign until on-chain PQC signature-counter floors are reconstructed (serialized pqcFloorsPending gate with typed PQC_FLOORS_PENDING error, auto-retried at unlock and re-armed on cross-network HD path changes), and the restore flow ends in a recovery report with stale-backup, two-live-wallet, truncation, and wrong-network warnings.
- 213b242: Require software Qbit HD keyrings for signing and return the typed
  `hardware_wallet_not_supported` error for cold-wallet creation and account derivation. The
  extension explains the current signing requirement, with hardware integration tracked in #44.
- a63aaf3: Add durable, network-scoped P2MR receive intents with gap-limit-20 rotation, counter-provenance and exhaustion safety, previous-address custody status, and amount/label `qbit:` URI sharing.

### Patch Changes

- f1bb656: Match qbit Core P2MR transaction sizing and its 2,855-sat dust policy across address decoding, sends, and transaction UTXO helpers; expose the shared estimator; and add an explicit ESM Qbit keyring entry for the live conformance runner.
- Updated dependencies [a1458e0]
- Updated dependencies [f1bb656]
- Updated dependencies [b2a1b1a]
- Updated dependencies [688e9cb]
- Updated dependencies [213b242]
- Updated dependencies [3f39e95]
- Updated dependencies [a63aaf3]
- Updated dependencies [a25cee5]
- Updated dependencies [3c57bcf]
- Updated dependencies [64cc0ee]
- Updated dependencies [c83de12]
- Updated dependencies [917a499]
- Updated dependencies [0cd8709]
  - @qbit/wallet-shared@1.0.0
  - @qbit/wallet-core@1.1.1
  - @qbit/wallet-storage@0.2.3

## 1.2.0

### Minor Changes

- release: minor wave for accumulated wallet toolkit updates since the previous package release.

### Patch Changes

- Updated dependencies
  - @qbit/wallet-shared@0.3.0
  - @qbit/wallet-storage@0.2.2

## 1.1.0

### Minor Changes

- release: minor wave for accumulated package updates.

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@1.1.0
  - @qbit/wallet-shared@0.2.0
  - @qbit/wallet-types@1.1.0
  - @qbit/wallet-storage@0.2.1

## 1.0.1

### Patch Changes

- release: publish unpublished packages and ship accumulated fixes/features since latest npm versions.
- Updated dependencies
  - @qbit/wallet-storage@0.2.0
  - @qbit/wallet-core@1.0.1
  - @qbit/wallet-shared@0.1.3
  - @qbit/wallet-types@1.0.1

## 1.0.0

### Major Changes

- release first major version

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@1.0.0
  - @qbit/wallet-types@1.0.0

## 0.2.2

### Patch Changes

- fix

## 0.2.1

### Patch Changes

- fix
- Updated dependencies
  - @qbit/wallet-types@0.2.1
  - @qbit/wallet-core@0.2.1

## 0.2.0

### Minor Changes

- reorg

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@0.2.0
  - @qbit/wallet-types@0.2.0

## 0.1.30

### Patch Changes

- fix
- Updated dependencies
  - @qbit/wallet-core@0.1.13

## 0.1.29

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@0.1.12

## 0.1.28

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@0.1.11

## 0.1.27

### Patch Changes

- Updated dependencies
  - @qbit/wallet-core@0.1.10

## 0.1.26

### Patch Changes

- fix: readonly keyring
- Updated dependencies
  - @qbit/wallet-core@0.1.9

## 0.1.25

### Patch Changes

- feat: add readonly keyring

## 0.1.24

### Patch Changes

- fix: export types

## 0.1.23

### Patch Changes

- fix keystong sdk
