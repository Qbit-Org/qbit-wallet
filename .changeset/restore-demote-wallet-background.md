---
'@qbit/wallet-background': minor
---

The wallet controller drops `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning` and takes them off the UI-port allowlist: a seed-only restored wallet no longer has a home warning to acknowledge or dismiss. Stored vaults keep their `acknowledgement` and `warningDismissed` fields, which `getQbitRecoveryState` still reports. `restoreQbitKeyringWithFloors` names the wallet it added in its report (`restoredKeyring`: index and anchor pubkey), and its scan's concurrent-use fields are that wallet's own. `getQbitConcurrentInstanceHint` takes an optional restored-wallet identity and then answers for that wallet only. A wallet keyring carries `qbitFloorsPending: true` while its floor scan has not completed.
