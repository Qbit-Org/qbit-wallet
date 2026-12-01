import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { globalActions } from '../../src/reducers/global'
import { useTxSuccessScreenLogic } from '../../src/ui-hooks/useTxSuccessScreenLogic'

import { createHookTestHarness, createNavigationMock } from './testHelpers'

// A page whose store has the wallet set up, unlocked or locked.
function harnessShowingPlanResult(unlocked: boolean) {
  const navigation = createNavigationMock({ txid: 'cd'.repeat(32), sendPlanId: 'plan-1' })
  const harness = createHookTestHarness({ navigation })
  harness.store.dispatch(globalActions.update({ isBooted: true, isUnlocked: unlocked }))
  return harness
}

// What a microtask after the screen went, and the background's answer, take.
const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 20)))

describe('the "Transaction Sent" screen of a send plan around a lock (#188)', () => {
  it('keeps the plan when a lock takes the screen away', async () => {
    const harness = harnessShowingPlanResult(true)
    const { unmount } = renderHook(() => useTxSuccessScreenLogic(), { wrapper: harness.wrapper })

    // The lock reaches the page's store; the page then goes to the unlock screen.
    act(() => {
      harness.store.dispatch(globalActions.update({ isUnlocked: false }))
    })
    unmount()
    await settle()

    expect(harness.wallet.dismissQbitSendPlan).not.toHaveBeenCalled()
  })

  it('keeps the plan when the screen, shown locked, goes to the unlock screen again', async () => {
    const harness = harnessShowingPlanResult(false)
    const { unmount } = renderHook(() => useTxSuccessScreenLogic(), { wrapper: harness.wrapper })

    unmount()
    await settle()

    expect(harness.wallet.dismissQbitSendPlan).not.toHaveBeenCalled()
  })

  it('removes the plan once the user leaves the screen shown again after the unlock', async () => {
    const harness = harnessShowingPlanResult(true)
    const first = renderHook(() => useTxSuccessScreenLogic(), { wrapper: harness.wrapper })
    act(() => {
      harness.store.dispatch(globalActions.update({ isUnlocked: false }))
    })
    first.unmount()
    act(() => {
      harness.store.dispatch(globalActions.update({ isUnlocked: true }))
    })
    const second = renderHook(() => useTxSuccessScreenLogic(), { wrapper: harness.wrapper })

    act(() => {
      second.result.current.onClickDone()
    })
    second.unmount()

    await waitFor(() => expect(harness.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'))
    expect(harness.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1)
  })

  it('removes the plan when the user leaves the unlocked screen, also as the wallet locks after', async () => {
    const harness = harnessShowingPlanResult(true)
    const { result, unmount } = renderHook(() => useTxSuccessScreenLogic(), {
      wrapper: harness.wrapper,
    })

    act(() => {
      result.current.onClickDone()
    })
    unmount()
    // The lock lands after the screen went: the user had left it.
    act(() => {
      harness.store.dispatch(globalActions.update({ isUnlocked: false }))
    })

    await waitFor(() => expect(harness.wallet.dismissQbitSendPlan).toHaveBeenCalledWith('plan-1'))
    expect(harness.wallet.dismissQbitSendPlan).toHaveBeenCalledTimes(1)
  })
})
