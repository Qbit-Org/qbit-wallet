import { describe, expect, it } from 'vitest'

import { ChainType } from '@qbit/wallet-types'

import { qbitSendPlanShownScreen } from '../src/utils/qbit-send-plan-screen'
import { PLAN_ACCOUNT, PLAN_CHAIN, planView, unreadablePlanView } from './ui-hooks/sendPlanFixtures'

describe('qbitSendPlanShownScreen', () => {
  it.each(['signing', 'waiting', 'sending', 'paused', 'cancelling'] as const)(
    'names the plan’s own screen for a plan %s',
    phase => {
      expect(qbitSendPlanShownScreen(planView({ phase }), PLAN_CHAIN, PLAN_ACCOUNT)).toEqual({
        screen: 'QbitSendPlanScreen',
      })
    }
  )

  it('names the "Transaction Sent" screen of the payment once the plan completed', () => {
    const plan = planView({ phase: 'completed', sent: true, paymentTxid: 'ee'.repeat(32) })

    expect(qbitSendPlanShownScreen(plan, PLAN_CHAIN, PLAN_ACCOUNT)).toEqual({
      screen: 'TxSuccessScreen',
      state: {
        txid: 'ee'.repeat(32),
        sendPlanId: 'plan-1',
        // The plan's stages, for the success screen's first paint: this plan
        // had one merge, not confirmed (planned), so not counted as confirmed.
        sendPlanStages: { planId: 'plan-1', merges: 1, mergesConfirmed: false, signed: 0 },
      },
    })
  })

  it('carries the stages of a completed plan without merges as none to combine', () => {
    const plan = planView({
      phase: 'completed',
      sent: true,
      paymentTxid: 'ee'.repeat(32),
      steps: [
        {
          kind: 'payment',
          txid: 'ee'.repeat(32),
          inputCount: 50,
          fee: 190_000,
          status: 'confirmed',
        },
      ],
    })

    expect(qbitSendPlanShownScreen(plan, PLAN_CHAIN, PLAN_ACCOUNT)).toEqual({
      screen: 'TxSuccessScreen',
      state: {
        txid: 'ee'.repeat(32),
        sendPlanId: 'plan-1',
        sendPlanStages: { planId: 'plan-1', merges: 0, mergesConfirmed: true, signed: 1 },
      },
    })
  })

  it('names the plan’s own screen for a stored plan the background cannot read, as the card does', () => {
    expect(qbitSendPlanShownScreen(unreadablePlanView(), PLAN_CHAIN, PLAN_ACCOUNT)).toEqual({
      screen: 'QbitSendPlanScreen',
    })
  })

  it('names none without a plan, or for a plan of another account or network', () => {
    expect(qbitSendPlanShownScreen(null, PLAN_CHAIN, PLAN_ACCOUNT)).toBeNull()
    expect(qbitSendPlanShownScreen(planView(), PLAN_CHAIN, 'qb1zotheraccount')).toBeNull()
    expect(qbitSendPlanShownScreen(planView(), ChainType.QBIT_TESTNET4, PLAN_ACCOUNT)).toBeNull()
  })

  it.each([
    ['nothing', undefined],
    ['a plan without its steps', { ...planView(), steps: undefined }],
    ['text', 'plan-1'],
  ])('cannot read %s', (_label, answer) => {
    expect(qbitSendPlanShownScreen(answer, PLAN_CHAIN, PLAN_ACCOUNT)).toBeUndefined()
  })
})
