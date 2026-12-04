import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { type QbitSendPlanStepStatus, type QbitSendPlanView } from '@qbit/wallet-shared'

import { I18nContext } from '../../src/context/I18nContext'
import { useQbitSendPlanEntryLogic } from '../../src/ui-hooks/useQbitSendPlanEntryLogic'
import { useQbitSendPlanScreenLogic } from '../../src/ui-hooks/useQbitSendPlanScreenLogic'
import { useTxSuccessScreenLogic } from '../../src/ui-hooks/useTxSuccessScreenLogic'
import { qbitSendPlanShownScreen } from '../../src/utils/qbit-send-plan-screen'
import { PLAN_ACCOUNT, PLAN_CHAIN, planView } from './sendPlanFixtures'
import { createHookTestHarness, createNavigationMock } from './testHelpers'

// A plan can complete without every merge confirmed: a transaction made
// elsewhere that paid the recipient in its place completes it, and its
// merges stay as they were. "Transaction Sent" still shows every stage
// done, but counts the merges as confirmed only when every one has: through
// each screen that opens it, and through the plan's own read.

const T = '11'.repeat(32)

/** Plan `plan-1` completed, its merges at `merges`, its payment sent. */
function completedView(merges: QbitSendPlanStepStatus[]): QbitSendPlanView {
  return planView({
    phase: 'completed',
    actions: ['dismiss'],
    signing: undefined,
    sent: true,
    paymentTxid: T,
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

/** The route state the plan's own screen opens "Transaction Sent" with, for `plan`. */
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

/** The route state Home's card opens "Transaction Sent" with, for `plan`. */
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

/** The route state an unlock that returns to the plan opens "Transaction Sent" with. */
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

const ALL_DONE = ['signing:done', 'combining:done', 'paying:done', 'done:done']
const NO_MERGES = ['signing:done', 'paying:done', 'done:done']

function summary(stages: { key: string; state: string }[]): string[] {
  return stages.map(stage => `${stage.key}:${stage.state}`)
}

function combiningDetail(stages: { key: string; detail?: string }[]): string | undefined {
  return stages.find(stage => stage.key === 'combining')?.detail
}

const OPENERS: [string, (plan: QbitSendPlanView) => Promise<RouteState>][] = [
  ["the plan's own screen", fromPlanScreen],
  ["Home's card", fromHomeCard],
  ['an unlock that returns to the plan', fromUnlock],
]

describe('the merges "Transaction Sent" counts as confirmed', () => {
  describe.each(OPENERS)('opened by %s', (_name, open) => {
    it('shows combining done without a count when a merge has not confirmed', async () => {
      for (const merges of [
        ['confirmed', 'broadcast'],
        ['confirmed', 'unknown'],
        ['planned', 'planned'],
        ['confirmed', 'signed'],
      ] as QbitSendPlanStepStatus[][]) {
        const route = await open(completedView(merges))
        expect(route.sendPlanStages).toMatchObject({
          planId: 'plan-1',
          merges: 2,
          mergesConfirmed: false,
        })
        const stages = firstPaintStages(route)
        expect(summary(stages)).toEqual(ALL_DONE)
        expect(combiningDetail(stages)).toBeUndefined()
      }
    })

    it('counts the merges when every one has confirmed', async () => {
      const route = await open(completedView(['confirmed', 'confirmed']))
      expect(route.sendPlanStages).toMatchObject({
        planId: 'plan-1',
        merges: 2,
        mergesConfirmed: true,
      })
      const stages = firstPaintStages(route)
      expect(summary(stages)).toEqual(ALL_DONE)
      expect(combiningDetail(stages)).toBe('send_plan_combine_progress:2,2')
    })

    it('shows three stages for a plan without merges', async () => {
      const route = await open(completedView([]))
      expect(summary(firstPaintStages(route))).toEqual(NO_MERGES)
    })
  })

  describe("through the plan's own read", () => {
    it('shows combining done without a count when a merge has not confirmed', async () => {
      const stages = await followedStages(completedView(['confirmed', 'broadcast']))
      expect(summary(stages)).toEqual(ALL_DONE)
      expect(combiningDetail(stages)).toBeUndefined()
    })

    it('counts the merges when every one has confirmed', async () => {
      const stages = await followedStages(completedView(['confirmed', 'confirmed']))
      expect(combiningDetail(stages)).toBe('send_plan_combine_progress:2,2')
    })

    it('shows three stages for a plan without merges', async () => {
      expect(summary(await followedStages(completedView([])))).toEqual(NO_MERGES)
    })

    it('wins over carried stages that count the merges, once a merge reads unconfirmed', async () => {
      const navigation = createNavigationMock({
        txid: T,
        sendPlanId: 'plan-1',
        sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true },
      })
      const harness = createHookTestHarness({ navigation })
      harness.wallet.getQbitSendPlan.mockResolvedValue(completedView(['confirmed', 'unknown']))
      const { result } = renderHook(() => useTxSuccessScreenLogic(), {
        wrapper: keysI18n(harness.wrapper),
      })
      expect(combiningDetail(result.current.sendPlanStages)).toBe('send_plan_combine_progress:2,2')
      await waitFor(() => expect(combiningDetail(result.current.sendPlanStages)).toBeUndefined())
      expect(summary(result.current.sendPlanStages)).toEqual(ALL_DONE)
    })
  })

  it('reads stages an earlier build carried, without mergesConfirmed, as not counted', () => {
    const stages = firstPaintStages({
      txid: T,
      sendPlanId: 'plan-1',
      sendPlanStages: { planId: 'plan-1', merges: 2 },
    })
    expect(summary(stages)).toEqual(ALL_DONE)
    expect(combiningDetail(stages)).toBeUndefined()
  })

  it('counts the merges only for mergesConfirmed exactly true', () => {
    for (const mergesConfirmed of ['true', 1, null, {}]) {
      const stages = firstPaintStages({
        txid: T,
        sendPlanId: 'plan-1',
        sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed },
      })
      expect(summary(stages)).toEqual(ALL_DONE)
      expect(combiningDetail(stages)).toBeUndefined()
    }
  })
})
