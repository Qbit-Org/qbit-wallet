---
'@qbit/wallet-background': patch
---

The auto-lock locks no sooner than a minute (`AUTO_LOCK_SIGNING_HANDOFF_MS`) after a send plan's hold on it ends past the deadline or less than a minute before it, and no sooner than a minute after a send plan completes while the wallet is unlocked (`QbitSendPlanEngineHost.completed`, a new required host method the engine calls once when a plan is stored completed), never later than the limit the signings already had: `AUTO_LOCK_SIGNING_GRACE_MS` past the deadline, or the plan's ceiling when its signing held the auto-lock. A wall clock moved back, before or after the deadline, no longer makes the auto-lock lock later: the deadline's timer, armed with each deadline, is re-armed by nothing until the deadline starts over, and locks when nothing holds the auto-lock; every minute owed, a page's or the send plans', ends by its own timer.
