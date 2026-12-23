---
'@qbit/wallet-background': patch
---

`deriveNewAccountFromMnemonic` refuses, and creates nothing, when the account it would add to a Qbit wallet lies past the last index a default restore from the seed phrase reaches on the active network. The Receive gap plan uses the same bound (`lastQbitRestoreIndex`): it stops at the first full gap of unused indexes, even below a used one, and at the 100 indexes a restore scans.
