---
'@qbit/wallet-state': minor
---

`WalletContext` drops `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning`, and the navigation route list gains `QbitRecoveryMigrationScreen` with its `sourceKeyringIndex` and `sourceAnchorPubkey`, so the account switcher can open it.
