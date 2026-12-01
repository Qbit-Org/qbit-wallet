import { createElement, type ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  type QbitSendPlanPhase,
  type QbitSendPlanStepStatus,
  type QbitSendPlanView,
} from '@qbit/wallet-shared'

import { I18nContext } from '../../src/context/I18nContext'
import { useQbitSendPlanScreenLogic } from '../../src/ui-hooks/useQbitSendPlanScreenLogic'
import { planView } from './sendPlanFixtures'
import { createHookTestHarness } from './testHelpers'

// Combining your funds stays active while the plan signs (or sends) after a
// merge confirmed, until every merge has: a merge can confirm while the
// plan still signs later ones, and the step does not fall back to pending
// then. A paused or cancelling plan reads as it always did.

/** A plan in `phase` whose merges stand at `statuses`, then its payment, not signed yet. */
function planWithMerges(
  phase: QbitSendPlanPhase,
  statuses: QbitSendPlanStepStatus[]
): QbitSendPlanView {
  return planView({
    phase,
    steps: [
      ...statuses.map((status, index) => ({
        kind: 'merge' as const,
        txid: String(index).repeat(64),
        inputCount: 106,
        fee: 1_000,
        status,
      })),
      { kind: 'payment', txid: 'bb'.repeat(32), inputCount: 4, fee: 1_000, status: 'planned' },
    ],
    signing: phase === 'signing' ? { step: statuses.length - 1, signed: 0, total: 106 } : undefined,
    signaturesDone: phase === 'signing' ? 106 : 106 * statuses.length + 4,
    signaturesTotal: 106 * statuses.length + 4,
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

async function combiningOf(plan: QbitSendPlanView) {
  const harness = createHookTestHarness()
  harness.wallet.getQbitSendPlan.mockResolvedValue(plan)
  const { result, unmount } = renderHook(() => useQbitSendPlanScreenLogic(), {
    wrapper: keysI18n(harness.wrapper),
  })
  await waitFor(() => expect(result.current.ready).toBe(true))
  const logic = result.current
  if (!logic.ready) throw new Error('the plan is not shown')
  const combining = logic.stages.find(stage => stage.key === 'combining')
  unmount()
  return combining
}

const PHASES: QbitSendPlanPhase[] = [
  'signing',
  'waiting',
  'sending',
  'completed',
  'paused',
  'cancelling',
]

const STATUS_LISTS: QbitSendPlanStepStatus[][] = [
  ['planned', 'planned'],
  ['signed', 'planned'],
  ['confirmed', 'planned'],
  ['confirmed', 'signed'],
  ['confirmed', 'planned', 'planned'],
  ['confirmed', 'broadcast'],
  ['confirmed', 'unknown'],
  ['broadcast', 'planned'],
  ['unknown', 'signed'],
  ['broadcast', 'broadcast'],
  ['confirmed', 'confirmed'],
]

/** The stage's state as the rule before #188's live merge count gave it. */
function earlierState(phase: QbitSendPlanPhase, statuses: QbitSendPlanStepStatus[]): string {
  if (statuses.every(status => status === 'confirmed')) return 'done'
  if (
    phase === 'waiting' ||
    statuses.some(status => status === 'broadcast' || status === 'unknown')
  ) {
    return 'active'
  }
  return 'pending'
}

describe('the combining stage of a send plan', () => {
  it.each<[string, QbitSendPlanPhase, QbitSendPlanStepStatus[], string, string]>([
    [
      'stays active while the next merge signs after the first confirmed',
      'signing',
      ['confirmed', 'planned', 'planned'],
      'active',
      '1,3',
    ],
    [
      'is active with one merge confirmed and one in the network',
      'signing',
      ['confirmed', 'broadcast', 'planned'],
      'active',
      '1,3',
    ],
    [
      'is active with a merge whose broadcast ended without a verdict',
      'signing',
      ['unknown', 'planned'],
      'active',
      '0,2',
    ],
    ['is pending before any merge is sent', 'signing', ['planned', 'planned'], 'pending', '0,2'],
    [
      'is pending while a merge is only signed, not sent',
      'signing',
      ['signed', 'planned'],
      'pending',
      '0,2',
    ],
    [
      'is done once every merge has confirmed',
      'signing',
      ['confirmed', 'confirmed'],
      'done',
      '2,2',
    ],
    [
      'is active while waiting for the merges',
      'waiting',
      ['broadcast', 'broadcast'],
      'active',
      '0,2',
    ],
    [
      'is pending on a plan paused after a merge confirmed, the next not sent',
      'paused',
      ['confirmed', 'planned'],
      'pending',
      '1,2',
    ],
    [
      'is active on a paused plan with a merge in the network',
      'paused',
      ['confirmed', 'broadcast'],
      'active',
      '1,2',
    ],
    [
      'is pending on a cancelling plan after a merge confirmed, the next not signed',
      'cancelling',
      ['confirmed', 'planned'],
      'pending',
      '1,2',
    ],
    [
      'is pending on a cancelling plan after a merge confirmed, the next only signed',
      'cancelling',
      ['confirmed', 'signed'],
      'pending',
      '1,2',
    ],
  ])('%s', async (_name, phase, statuses, state, counts) => {
    const combining = await combiningOf(planWithMerges(phase, statuses))
    expect(combining).toMatchObject({
      state,
      detail: `send_plan_combine_progress:${counts}`,
    })
  })

  it('reads as before in every phase and state, but stays active while signing or sending after a merge confirmed', async () => {
    const differences: string[] = []
    for (const phase of PHASES) {
      for (const statuses of STATUS_LISTS) {
        const confirmedOnly =
          statuses.includes('confirmed') &&
          !statuses.every(status => status === 'confirmed') &&
          !statuses.some(status => status === 'broadcast' || status === 'unknown')
        const expected =
          (phase === 'signing' || phase === 'sending') && confirmedOnly
            ? 'active'
            : earlierState(phase, statuses)
        const combining = await combiningOf(planWithMerges(phase, statuses))
        if (combining?.state !== expected) {
          differences.push(
            `${phase} [${statuses.join(', ')}]: ${combining?.state}, not ${expected}`
          )
        }
      }
    }
    expect(differences).toEqual([])
    // 66 renders of the screen.
  }, 60_000)
})
