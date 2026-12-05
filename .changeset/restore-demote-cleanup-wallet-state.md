---
'@qbit/wallet-state': minor
---

The send plan review drops its restored-floor warning: `QbitSendPlanReviewReady` loses `restoredFloorRisk`, `riskAccepted` and `onRiskAcceptedChange`, and Confirm starts the plan without confirming a challenge. A review a release before 1.0.14 left in the route state with a `restoredFloorRisk`, readable or not, is read without it rather than refused. Message signing drops its restored-floor gating, which no message request reaches: a message is never given a challenge.
