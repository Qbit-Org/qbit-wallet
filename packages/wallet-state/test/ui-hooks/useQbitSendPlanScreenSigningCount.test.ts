import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { BUS_METHODS, type QbitSendPlanView } from '@qbit/wallet-shared'

import { I18nContext } from '../../src/context/I18nContext'
import {
  useQbitSendPlanScreenLogic,
  type QbitSendPlanScreenLogic,
} from '../../src/ui-hooks/useQbitSendPlanScreenLogic'
import { uiEventBus } from '../../src/utils/eventBus'
import { planView } from './sendPlanFixtures'
import { createHookTestHarness } from './testHelpers'

// The background looks up the merges a plan has sent while it is still
// signing, and writes one that confirmed (a newer revision, announced). The
// plan's screen counts it among the funds combined at once, with the
// signing still under way: the count follows the view, whatever the phase.

/** Keys with their substitutions, so a test reads what the copy was built from. */
function recordingI18n(baseWrapper: ({ children }: { children: ReactNode }) => any) {
  const t = vi.fn(
    (key: string, substitutions?: string | string[] | Record<string, string | number>) =>
      substitutions === undefined
        ? key
        : `${key}:${(Array.isArray(substitutions) ? substitutions : [substitutions]).join(',')}`
  )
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

/** A plan of two merges of 106 and a payment of 4, signing its second merge. */
function secondMergeSigning(
  first: QbitSendPlanView['steps'][number]['status'],
  revision: number
): QbitSendPlanView {
  return planView({
    steps: [
      { kind: 'merge', txid: 'a1'.repeat(32), inputCount: 106, fee: 398_827, status: first },
      { kind: 'merge', txid: 'a2'.repeat(32), inputCount: 106, fee: 398_827, status: 'planned' },
      { kind: 'payment', txid: 'bb'.repeat(32), inputCount: 4, fee: 11_000, status: 'planned' },
    ],
    sent: true,
    signing: { step: 1, signed: 30, total: 106 },
    signaturesDone: 136,
    signaturesTotal: 216,
    revision,
  })
}

/** The signing stage's state, and the funds combined as the combining stage counts them. */
function stagesOf(logic: QbitSendPlanScreenLogic): (string | undefined)[][] {
  if (!logic.ready) throw new Error('the plan is not shown')
  const [signing, combining] = logic.stages
  return [
    [signing?.key, signing?.state],
    [combining?.key, combining?.detail],
  ]
}

describe('the funds combined, counted while the plan signs', () => {
  it('counts a merge that confirmed while the next merge is still being signed', async () => {
    const harness = createHookTestHarness()
    harness.wallet.getQbitSendPlan.mockResolvedValue(secondMergeSigning('broadcast', 2))
    const { result } = renderHook(() => useQbitSendPlanScreenLogic(), {
      wrapper: recordingI18n(harness.wrapper),
    })
    await waitFor(() => expect(result.current.ready).toBe(true))
    expect(stagesOf(result.current)).toEqual([
      ['signing', 'active'],
      ['combining', 'send_plan_combine_progress:0,2'],
    ])

    harness.wallet.getQbitSendPlan.mockResolvedValue(secondMergeSigning('confirmed', 3))
    await act(async () => {
      uiEventBus.emit(BUS_METHODS.QBIT_SEND_PLAN_CHANGED, { planId: 'plan-1', revision: 3 })
    })

    await waitFor(() =>
      expect(stagesOf(result.current)).toEqual([
        ['signing', 'active'],
        ['combining', 'send_plan_combine_progress:1,2'],
      ])
    )
  })
})
