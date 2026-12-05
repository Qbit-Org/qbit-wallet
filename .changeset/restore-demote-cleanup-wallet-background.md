---
'@qbit/wallet-background': minor
---

The send plan engine no longer carries restored-floor challenges into a plan, which the keyring no longer issues for an ordinary send of a clean or seed-only restored key: `QbitSendPlanKeyring` drops `confirmQbitRestoredFloorSigning`, a plan's review carries no `restoredFloorRisk`, and a start no longer waits for its first signature or undoes itself when that signature's challenge is refused. A review now lasts `QBIT_SEND_PLAN_DRAFT_TTL_MS`. A preflight that still answers with a challenge (a key whose counter metadata cannot be read) has it released at once (`releaseQbitRestoredFloorSigningChallenges`) and is refused with the keyring's `QBIT_RESTORED_FLOOR_CONFIRMATION_REQUIRED` code, before any batch opens. A plan whose wallet begins moving its funds to a new wallet pauses at its next signature, which the keyring refuses, and signs nothing more. Stored plans are read as before; they never held a challenge.
