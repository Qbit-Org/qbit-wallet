---
'@qbit/wallet-state': major
---

Breaking change: the send plan review drops its restored-floor warning, and `QbitSendPlanReviewReady` loses `restoredFloorRisk`, `riskAccepted` and `onRiskAcceptedChange`; Confirm starts the plan without confirming a challenge. A review a release before 1.0.14 left in the route state with a `restoredFloorRisk`, readable or not, is read without it rather than refused. Message signing drops its restored-floor card and gating: the keyring gives a message a challenge only for a key whose counter metadata cannot be read, which then fails at its signature, unconfirmed, and its request's challenge is released as the request fails.
