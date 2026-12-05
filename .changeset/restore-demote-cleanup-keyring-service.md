---
'@qbit/keyring-service': major
---

Breaking change: `KeyringService` and `QbitHdKeyring` drop `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning`, and the `Keyring` interface their optional members: nothing calls them since 1.0.14 removed the home-screen recovery warning. Vaults that recorded an `acknowledgement` or `warningDismissed` load and save them unchanged.
