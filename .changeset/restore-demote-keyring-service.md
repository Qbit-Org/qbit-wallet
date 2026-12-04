---
'@qbit/keyring-service': minor
---

A seed-only restored key, and a clean key whose counter came from a restored floor, sign with no restored-floor challenge: their budgets carry no `restoredFloorRisk`, and a stale challenge id in an approved budget no longer blocks them. SLH-DSA is stateless, so the counter only bounds a key at 2^30 signatures. A migrating key still signs only under a confirmed challenge, an archived key signs nothing, and a key whose counter metadata cannot be read, or whose recovery status is missing or unknown, still needs a challenge. The status is read again under the signing lock, so an approval taken while seed-only restored is refused once a migration starts or archives the key. A displayed Qbit keyring carries `qbitFloorsPending: true` while its restore floor scan has not completed.
