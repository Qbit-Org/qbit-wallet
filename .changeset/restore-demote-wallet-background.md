---
'@qbit/wallet-background': minor
---

The wallet controller drops `acknowledgeQbitRecoveryRisk` and `dismissQbitRecoveryWarning` and takes them off the UI-port allowlist: a seed-only restored wallet no longer has a home warning to acknowledge or dismiss. Stored vaults keep their `acknowledgement` and `warningDismissed` fields, which `getQbitRecoveryState` still reports.
