---
'@qbit/wallet-shared': minor
---

`QbitRestoreReport` gains an optional `restoredKeyring` (`QbitRestoredKeyringIdentity`: the restored wallet's index and anchor pubkey), and `WalletKeyring` an optional `qbitFloorsPending: true` for a restored Qbit wallet that cannot sign until its floor scan completes.
