import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { type QbitSendPlanStepStatus, type QbitSendPlanView } from '@qbit/wallet-shared'

import { I18nContext } from '../../src/context/I18nContext'
import { useQbitSendPlanEntryLogic } from '../../src/ui-hooks/useQbitSendPlanEntryLogic'
import { useQbitSendPlanScreenLogic } from '../../src/ui-hooks/useQbitSendPlanScreenLogic'
import { useTxSuccessScreenLogic } from '../../src/ui-hooks/useTxSuccessScreenLogic'
import { qbitSendPlanSignedCount, readQbitSendPlanView } from '../../src/utils/qbit-send-plan'
import { qbitSendPlanShownScreen } from '../../src/utils/qbit-send-plan-screen'
import { PLAN_ACCOUNT, PLAN_CHAIN, planView } from './sendPlanFixtures'
import { createHookTestHarness, createNavigationMock } from './testHelpers'

// "Transaction Sent" of a send plan says beside Signing how many of the
// plan's listed transactions it signed ("X signed"): its merges from
// `signed` on, and its payment unless another transaction paid in the
// plan's place (`paidElsewhere`), which this wallet never signed. The count
// travels with the other stages through every screen that opens it, and
// the plan's own read wins once it lands.

const T = '11'.repeat(32)

/** Plan `plan-1` completed, its merges at `merges`, its payment listed as sent. */
function completedView(
  merges: QbitSendPlanStepStatus[],
  { paidElsewhere = false }: { paidElsewhere?: boolean } = {}
): QbitSendPlanView {
  return planView({
    phase: 'completed',
    actions: ['dismiss'],
    signing: undefined,
    sent: true,
    paymentTxid: T,
    ...(paidElsewhere ? { paidElsewhere: true as const } : {}),
    steps: [
      ...merges.map((status, index) => ({
        kind: 'merge' as const,
        txid: String(index).repeat(64),
        inputCount: 106,
        fee: 1_000,
        status,
      })),
      { kind: 'payment', txid: T, inputCount: 4, fee: 1_000, status: 'broadcast' },
    ],
  })
}

function keysI18n(baseWrapper: ({ children }: { children: ReactNode }) => any) {
  const t = (key: string, substitutions?: string | string[]): string =>
    substitutions === undefined
      ? key
      : `${key}:${(Array.isArray(substitutions) ? substitutions : [substitutions]).join(',')}`
  return ({ children }: { children: ReactNode }) =>
    createElement(
      I18nContext.Provider,
      {
        value: {
          t,
          locale: 'en',
          supportedLocales: [],
          localeNames: {},
          changeLocale: async () => {},
          isSpecialLocale: false,
        },
      },
      createElement(baseWrapper, { children })
    )
}

type RouteState = Record<string, unknown>

async function fromPlanScreen(plan: QbitSendPlanView): Promise<RouteState> {
  const harness = createHookTestHarness()
  harness.wallet.getQbitSendPlan.mockResolvedValue(plan)
  const { unmount } = renderHook(() => useQbitSendPlanScreenLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  await waitFor(() => expect(harness.navigation.replace).toHaveBeenCalled())
  unmount()
  const [screen, state] = harness.navigation.replace.mock.calls[0] as [string, RouteState]
  expect(screen).toBe('TxSuccessScreen')
  return state
}

async function fromHomeCard(plan: QbitSendPlanView): Promise<RouteState> {
  const harness = createHookTestHarness()
  harness.wallet.getQbitSendPlan.mockResolvedValue(plan)
  const { result, unmount } = renderHook(() => useQbitSendPlanEntryLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  await waitFor(() => expect(result.current).toBeDefined())
  act(() => result.current?.onClickOpen())
  unmount()
  const [screen, state] = harness.navigation.navigate.mock.calls[0] as [string, RouteState]
  expect(screen).toBe('TxSuccessScreen')
  return state
}

async function fromUnlock(plan: QbitSendPlanView): Promise<RouteState> {
  const shown = qbitSendPlanShownScreen(plan, PLAN_CHAIN, PLAN_ACCOUNT)
  if (!shown || shown.screen !== 'TxSuccessScreen') throw new Error('not the success screen')
  return { ...shown.state }
}

/** The stages "Transaction Sent" shows on its first paint for `route`, before any read lands. */
function firstPaintStages(route: RouteState) {
  const navigation = createNavigationMock(route)
  const harness = createHookTestHarness({ navigation })
  harness.wallet.getQbitSendPlan.mockReturnValue(new Promise(() => undefined))
  const { result, unmount } = renderHook(() => useTxSuccessScreenLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  const stages = result.current.sendPlanStages
  unmount()
  return stages
}

/** The stages "Transaction Sent" shows once the plan's own read of `plan` lands. */
async function followedStages(plan: QbitSendPlanView) {
  const navigation = createNavigationMock({ txid: T, sendPlanId: 'plan-1' })
  const harness = createHookTestHarness({ navigation })
  harness.wallet.getQbitSendPlan.mockResolvedValue(plan)
  const { result, unmount } = renderHook(() => useTxSuccessScreenLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  await waitFor(() => expect(result.current.sendPlanStages.length).toBeGreaterThan(0))
  const stages = result.current.sendPlanStages
  unmount()
  return stages
}

function signingDetail(stages: { key: string; detail?: string }[]): string | undefined {
  return stages.find(stage => stage.key === 'signing')?.detail
}

/** Every stage done, whatever the counts say. */
function expectAllDone(stages: { state: string }[]): void {
  expect(stages.length).toBeGreaterThan(0)
  expect(stages.every(stage => stage.state === 'done')).toBe(true)
}

const OPENERS: [string, (plan: QbitSendPlanView) => Promise<RouteState>][] = [
  ["the plan's own screen", fromPlanScreen],
  ["Home's card", fromHomeCard],
  ['an unlock that returns to the plan', fromUnlock],
]

/** [name, plan, signed count, the Signing detail shown] */
const CASES: [string, QbitSendPlanView, number, string | undefined][] = [
  [
    'its own payment and two merges',
    completedView(['confirmed', 'confirmed']),
    3,
    'send_plan_signed_count:3',
  ],
  ['its own payment and no merge', completedView([]), 1, 'send_plan_signed_count:1'],
  [
    'another transaction paid, merges confirmed, unknown and not signed',
    completedView(['confirmed', 'unknown', 'planned'], { paidElsewhere: true }),
    2,
    'send_plan_signed_count:2',
  ],
  [
    'another transaction paid, merges only signed and confirmed',
    completedView(['signed', 'confirmed'], { paidElsewhere: true }),
    2,
    'send_plan_signed_count:2',
  ],
  [
    'another transaction paid before any merge was signed',
    completedView(['planned'], { paidElsewhere: true }),
    0,
    undefined,
  ],
]

describe('the transactions "Transaction Sent" counts as signed', () => {
  it.each(CASES)('counts %s', (_name, plan, signed) => {
    expect(qbitSendPlanSignedCount(plan)).toBe(signed)
  })

  describe.each(OPENERS)('opened by %s', (_opener, open) => {
    it.each(CASES)('carries and shows the count of %s', async (_name, plan, signed, detail) => {
      const route = await open(plan)
      expect(route.sendPlanStages).toMatchObject({ planId: 'plan-1', signed })
      const stages = firstPaintStages(route)
      expectAllDone(stages)
      expect(signingDetail(stages)).toBe(detail)
    })
  })

  describe("through the plan's own read", () => {
    it.each(CASES)('shows the count of %s', async (_name, plan, _signed, detail) => {
      const stages = await followedStages(plan)
      expectAllDone(stages)
      expect(signingDetail(stages)).toBe(detail)
    })

    it('wins over a carried count once it lands', async () => {
      const navigation = createNavigationMock({
        txid: T,
        sendPlanId: 'plan-1',
        sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true, signed: 3 },
      })
      const harness = createHookTestHarness({ navigation })
      harness.wallet.getQbitSendPlan.mockResolvedValue(
        completedView(['confirmed', 'confirmed'], { paidElsewhere: true })
      )
      const { result } = renderHook(() => useTxSuccessScreenLogic(), {
        wrapper: keysI18n(harness.wrapper),
      })
      expect(signingDetail(result.current.sendPlanStages)).toBe('send_plan_signed_count:3')
      await waitFor(() =>
        expect(signingDetail(result.current.sendPlanStages)).toBe('send_plan_signed_count:2')
      )
    })
  })

  it('shows no count for stages an earlier build carried without one', () => {
    const stages = firstPaintStages({
      txid: T,
      sendPlanId: 'plan-1',
      sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true },
    })
    expectAllDone(stages)
    expect(signingDetail(stages)).toBeUndefined()
    // The combining count still reads as before.
    expect(stages.find(stage => stage.key === 'combining')?.detail).toBe(
      'send_plan_combine_progress:2,2'
    )
  })

  it.each<[string, unknown]>([
    ['a string', '3'],
    ['negative', -1],
    ['fractional', 1.5],
    ['more than the merges and the payment', 4],
    ['null, as NaN crosses a JSON port', null],
    ['a boolean', true],
    ['past the safe integers', Number.MAX_VALUE],
  ])('shows no count for a carried count that is %s', (_name, signed) => {
    const stages = firstPaintStages({
      txid: T,
      sendPlanId: 'plan-1',
      sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true, signed },
    })
    expectAllDone(stages)
    expect(signingDetail(stages)).toBeUndefined()
  })

  it('shows a carried count of every merge and the payment', () => {
    const stages = firstPaintStages({
      txid: T,
      sendPlanId: 'plan-1',
      sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true, signed: 3 },
    })
    expect(signingDetail(stages)).toBe('send_plan_signed_count:3')
  })
})

describe('readQbitSendPlanView reads paidElsewhere', () => {
  it('as true when the background says it', () => {
    expect(readQbitSendPlanView({ ...completedView([]), paidElsewhere: true })).toMatchObject({
      paidElsewhere: true,
    })
  })

  it.each<[string, unknown]>([
    ['a string', 'true'],
    ['a number', 1],
    ['null', null],
    ['false', false],
  ])('as absent when it is %s', (_name, value) => {
    const read = readQbitSendPlanView({ ...completedView([]), paidElsewhere: value })
    expect(read).toBeTruthy()
    expect(read).not.toHaveProperty('paidElsewhere')
  })

  it('as absent from a view an earlier version made, which reads as its own payment', () => {
    const read = readQbitSendPlanView(completedView(['confirmed']))
    expect(read).not.toHaveProperty('paidElsewhere')
    expect(qbitSendPlanSignedCount(read!)).toBe(2)
  })
})
