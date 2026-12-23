---
'@qbit/wallet-background': patch
---

A recovery migration reads the live activity of the destination's accounts before it allocates a destination index, so a sweep no longer lands on an index paid since the receive ledger last recorded activity, and a failed read plans nothing. A source paired with an index past the reach of a restore gets one within reach for a new sweep, while any is left. Once all 100 indexes a restore scans are funded, a sweep pays the oldest unpaid index after them, not the next one never issued. `deriveNewAccountFromMnemonic` looks for activity in the next 100 indexes once a wallet has 100 accounts, counts recorded activity with the live one, and names an account whose address Receive offers, or says that there is none. When storing the account of a restored wallet fails, it attempts the floor scan before it passes the error on, so signing does not stay locked.
