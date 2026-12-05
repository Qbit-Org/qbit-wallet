---
'@qbit/wallet-background': minor
---

The send plan engine no longer handles restored-floor challenges, which the keyring no longer issues for an ordinary send: `QbitSendPlanKeyring` drops `confirmQbitRestoredFloorSigning` and `releaseQbitRestoredFloorSigningChallenges`, a plan's review carries no `restoredFloorRisk`, and a start no longer waits for its first signature or undoes itself when that signature's challenge is refused. A review now lasts `QBIT_SEND_PLAN_DRAFT_TTL_MS`. A plan whose wallet begins moving its funds to a new wallet pauses at its next signature, which the keyring refuses, and signs nothing more. Stored plans are read as before; they never held a challenge.
