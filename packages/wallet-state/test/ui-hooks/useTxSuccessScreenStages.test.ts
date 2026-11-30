import { createElement, type ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type QbitSendPlanView } from '@qbit/wallet-shared'

import { I18nContext } from '../../src/context/I18nContext'
import { QBIT_SEND_PLAN_POLL_MS } from '../../src/hooks/sendPlan'
import { useTxSuccessScreenLogic } from '../../src/ui-hooks/useTxSuccessScreenLogic'
import { planView } from './sendPlanFixtures'
import { createHookTestHarness, createNavigationMock } from './testHelpers'

// The success screen of a send plan's payment shows the stages that plan
// went through, all done, above the result: from its first paint when the
// screen that opens it carries them, else once the plan is read. The plan's
// own read decides them once it lands; stages carried for another plan, or
// malformed by an earlier version, are never shown.

const T = '11'.repeat(32)

const MERGE = {
  kind: 'merge',
  txid: 'aa'.repeat(32),
  inputCount: 106,
  fee: 398_827,
  status: 'confirmed',
} as const

/** Plan `id` completed with `merges` merge transactions, its payment not confirmed yet. */
function completedView(id: string, merges: number, revision = 3): QbitSendPlanView {
  return planView({
    id,
    phase: 'completed',
    revision,
    actions: ['dismiss'],
    signing: undefined,
    signaturesDone: 156,
    sent: true,
    paymentTxid: T,
    steps: [
      ...Array.from({ length: merges }, (_, index) => ({
        ...MERGE,
        txid: String(index).repeat(64),
      })),
      { kind: 'payment', txid: T, inputCount: 50, fee: 3_000, status: 'broadcast' },
    ],
  })
}

/** The plan reopened as paused. */
function reopenedView(revision: number): QbitSendPlanView {
  return planView({
    phase: 'paused',
    pause: { reason: 'interrupted' },
    revision,
    actions: ['continue'],
    signing: undefined,
    sent: true,
    paymentMayConfirm: true,
  })
}

const ALL_DONE_WITH_MERGES = [
  { key: 'signing', label: 'send_plan_stage_signing', state: 'done' },
  { key: 'combining', label: 'send_plan_stage_combining', state: 'done' },
  { key: 'paying', label: 'send_plan_stage_paying', state: 'done' },
  { key: 'done', label: 'send_plan_stage_done', state: 'done' },
]

const ALL_DONE_WITHOUT_MERGES = ALL_DONE_WITH_MERGES.filter(stage => stage.key !== 'combining')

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

/** Time passes for the page's reads, and they land. */
async function reads(times = 1): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(QBIT_SEND_PLAN_POLL_MS * times)
  })
}

function renderSuccess(route: Record<string, unknown>, plan: QbitSendPlanView | null) {
  const navigation = createNavigationMock(route)
  const harness = createHookTestHarness({ navigation })
  harness.wallet.getQbitSendPlan.mockResolvedValue(plan)
  const rendered = renderHook(() => useTxSuccessScreenLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  return { ...harness, ...rendered }
}

describe('the stages on the success screen of a send plan', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the stages carried from the plan screen, all done, before the plan is read', async () => {
    vi.useFakeTimers()
    const { result } = renderSuccess(
      {
        txid: T,
        sendPlanId: 'plan-1',
        sendPlanStages: { planId: 'plan-1', merges: 2, mergesConfirmed: true },
      },
      completedView('plan-1', 2)
    )
    // The first render, before any read has landed.
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
    expect(result.current.sendPlanStages[1].detail).toBe('send_plan_combine_progress:2,2')
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
  })

  it('shows no combining stage for a plan that had no merges', async () => {
    vi.useFakeTimers()
    const { result } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: { planId: 'plan-1', merges: 0 } },
      completedView('plan-1', 0)
    )
    expect(result.current.sendPlanStages).toEqual(ALL_DONE_WITHOUT_MERGES)
    await reads(0)
    // The plan's read adds how many transactions were signed beside Signing.
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITHOUT_MERGES)
  })

  it('shows none for an ordinary send or a consolidation batch, and reads no plan', async () => {
    vi.useFakeTimers()
    for (const route of [
      { txid: T },
      { txid: T, consolidation: true, consolidationMaxInputs: 100 },
      // Stages without the plan they belong to are not a plan's.
      { txid: T, sendPlanStages: { planId: 'plan-1', merges: 1 } },
    ]) {
      const { result, wallet, unmount } = renderSuccess(route, completedView('plan-1', 1))
      await reads(0)
      expect(result.current.sendPlanStages).toEqual([])
      expect(wallet.getQbitSendPlan).not.toHaveBeenCalled()
      unmount()
    }
  })

  it.each<[string, unknown]>([
    ['missing, as from an earlier version', undefined],
    ['null', null],
    ['a string', 'plan-1'],
    ['an array', ['plan-1', 1]],
    ['for another plan', { planId: 'plan-2', merges: 1 }],
    ['without a plan', { merges: 1 }],
    ['with a count that is not a number', { planId: 'plan-1', merges: '1' }],
    ['with a negative count', { planId: 'plan-1', merges: -1 }],
    ['with a fractional count', { planId: 'plan-1', merges: 1.5 }],
    ['with a count past the safe integers', { planId: 'plan-1', merges: Number.MAX_VALUE }],
  ])('shows none carried %s, and the plan read then decides them', async (_name, carried) => {
    vi.useFakeTimers()
    const { result } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: carried },
      completedView('plan-1', 1)
    )
    expect(result.current.sendPlanStages).toEqual([])
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
  })

  it("lets the plan's own read win over what was carried", async () => {
    vi.useFakeTimers()
    const { result } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: { planId: 'plan-1', merges: 0 } },
      completedView('plan-1', 3)
    )
    expect(result.current.sendPlanStages).toEqual(ALL_DONE_WITHOUT_MERGES)
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
    expect(result.current.sendPlanStages[1].detail).toBe('send_plan_combine_progress:3,3')
  })

  it("keeps what it was opened with when the read finds another plan, never that plan's stages", async () => {
    vi.useFakeTimers()
    const { result, navigation } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: { planId: 'plan-1', merges: 0 } },
      completedView('plan-2', 2)
    )
    await reads(0)
    expect(result.current.sendPlanStages).toEqual(ALL_DONE_WITHOUT_MERGES)
    expect(navigation.replace).not.toHaveBeenCalled()
  })

  it('shows no stages for a plan that reopened, and gives way to the plan screen', async () => {
    vi.useFakeTimers()
    const { result, wallet, navigation } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: { planId: 'plan-1', merges: 1 } },
      completedView('plan-1', 1)
    )
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)

    wallet.getQbitSendPlan.mockResolvedValue(reopenedView(4))
    await reads()
    expect(result.current.sendPlanStages).toEqual([])
    expect(navigation.replace).toHaveBeenCalledWith('QbitSendPlanScreen')
  })

  it('keeps the stages read once the plan is gone', async () => {
    vi.useFakeTimers()
    // Opened without carried stages, as by an earlier version's home card.
    const { result, wallet } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1' },
      completedView('plan-1', 1)
    )
    expect(result.current.sendPlanStages).toEqual([])
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)

    wallet.getQbitSendPlan.mockResolvedValue(null)
    await reads()
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
    expect(result.current.txid).toBe(T)
  })

  it('shows what it was opened with when the plan is gone from the first read', async () => {
    vi.useFakeTimers()
    const { result } = renderSuccess(
      { txid: T, sendPlanId: 'plan-1', sendPlanStages: { planId: 'plan-1', merges: 1 } },
      null
    )
    await reads(0)
    expect(result.current.sendPlanStages).toMatchObject(ALL_DONE_WITH_MERGES)
  })
})
