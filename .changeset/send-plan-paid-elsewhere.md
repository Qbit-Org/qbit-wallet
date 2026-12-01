---
'@qbit/wallet-shared': patch
---

`QbitSendPlanView` gains an optional `paidElsewhere: true`, set when another transaction paid the recipient in the plan's place, so the payment it lists was not signed by this wallet.
