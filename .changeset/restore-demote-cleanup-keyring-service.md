---
'@qbit/keyring-service': major
---

Breaking change: `KeyringService` and `QbitHdKeyring` drop `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning`, and the `Keyring` interface their optional members: nothing calls them since 1.0.14 removed the home-screen recovery warning. Vaults that recorded an `acknowledgement` or `warningDismissed` load and save them unchanged. A restored-floor challenge's budget now names the status it was issued under: `restoredFloorRisk.recoveryStatus` is `'migrating'` for a migrating key's challenge, reused ones included, and stays `'seed-only-restored'` for one a key whose counter metadata cannot be read was given; the challenge, its confirmation and its checks are unchanged.
