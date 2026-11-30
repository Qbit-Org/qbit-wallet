---
'@qbit/wallet-background': patch
---

A send plan looks up the merges it has sent while it is still signing, so a merge that confirmed shows as confirmed within a lookup interval instead of only once the signing ends.
