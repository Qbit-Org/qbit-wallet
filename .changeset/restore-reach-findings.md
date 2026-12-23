---
'@qbit/wallet-background': patch
---

A recovery migration reads the live activity of the destination's accounts before it allocates a destination index, so a sweep no longer lands on an account paid since the receive ledger last recorded activity. When that read fails, the pass plans only sources that keep an index they have, and rejects when there is none. A source paired with an index past the reach of a restore gets the lowest unpaid one for a new sweep, unless its own is lower or the new one lies past the 100 indexes a restore scans. Once those are all funded, a sweep pays the lowest unpaid index after them. `deriveNewAccountFromMnemonic` looks for activity in the next 100 indexes once a wallet has 100 accounts, counts recorded activity with the live one, and names an account whose address Receive offers, or says that there is none. When storing the account of a restored wallet fails, it attempts the floor scan before it passes the error on, so signing does not stay locked.
