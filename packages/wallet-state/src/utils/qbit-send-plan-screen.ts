import {
  qbitSendPlanCarriedStages,
  readQbitSendPlanView,
  type QbitSendPlanCarriedStages,
} from './qbit-send-plan'

/**
 * The screen that shows an open send plan (#188), as the home screen's card
 * opens it (useQbitSendPlanEntryLogic): the plan's own screen while it runs,
 * is paused or is being cancelled, and once the payment went out the
 * "Transaction Sent" screen of that payment, which follows the plan. That
 * screen is opened with the plan's stages (`sendPlanStages`: the plan they
 * belong to, how many merge transactions it had and whether every one has
 * confirmed, `qbitSendPlanCarriedStages`), as the card and the plan's own
 * screen carry them, so it shows them all done from its first paint.
 */
export type QbitSendPlanShownScreen =
  | { readonly screen: 'QbitSendPlanScreen' }
  | {
      readonly screen: 'TxSuccessScreen'
      readonly state: {
        readonly txid: string
        readonly sendPlanId: string
        readonly sendPlanStages: Readonly<QbitSendPlanCarriedStages>
      }
    }

/**
 * The screen of the open send plan in `answer`, an answer of
 * `getQbitSendPlan`, for a page that shows the account `address` on the
 * network `chain`. Null when the answer names no plan, or a plan of another
 * account or network; undefined when it is no answer that can be read, as
 * for a read that failed.
 */
export function qbitSendPlanShownScreen(
  answer: unknown,
  chain: string,
  address: string
): QbitSendPlanShownScreen | null | undefined {
  const plan = readQbitSendPlanView(answer)
  if (plan === undefined) return undefined
  if (plan === null || plan.chain !== chain || plan.address !== address) return null
  if (plan.phase === 'completed') {
    return {
      screen: 'TxSuccessScreen',
      state: {
        txid: plan.paymentTxid,
        sendPlanId: plan.id,
        sendPlanStages: qbitSendPlanCarriedStages(plan),
      },
    }
  }
  return { screen: 'QbitSendPlanScreen' }
}
