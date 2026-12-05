---
'@qbit/wallet-shared': minor
---

`QbitSignatureBudgetImpact.restoredFloorRisk.recoveryStatus` may now be `'migrating'` as well as `'seed-only-restored'`: the keyring names a migrating key's challenge so, and keeps `'seed-only-restored'` for a key whose counter metadata cannot be read. Documents that such a challenge goes only to those two kinds of key; that `QbitRecoveryState.acknowledgement` is no longer asked of the user, and reads `'accepted'` for a clean wallet and once a migration archives; and that `warningDismissed` is only as an earlier release recorded it.
