---
'@qbit/wallet-state': patch
---

A lock no longer removes a completed send plan whose "Transaction Sent" screen it took the page away from, and `qbitSendPlanShownScreen` names the screen that shows an account's open send plan, so that an unlock can open it.
