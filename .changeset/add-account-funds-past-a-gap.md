---
'@qbit/wallet-background': patch
---

`deriveNewAccountFromMnemonic` adds an account past the reach of a restore when one of the next 20 addresses has activity, past the 100th account too, so funds that a restore stopped before stay reachable. Its refusal no longer asks to fund a wallet that is migrating or archived. Receive neither offers nor lists an unused address past that reach, even one already issued. A recovery migration picks its destination indexes with `lastQbitRestoreIndex`, so a sweep no longer lands past a full gap of unused indexes below a funded one.
