import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BUS_METHODS, NO_LATEST_VERSION, PlatformEnv } from '@qbit/wallet-shared'

import { useSkipVersionCallback, useVersionInfo } from '../../src/hooks/settings'
import { settingsActions, type SettingsState } from '../../src/reducers/settings'
import { AccountUpdater } from '../../src/updater/accounts'
import { uiEventBus } from '../../src/utils/eventBus'
import { createHookTestHarness, createWalletMock } from '../ui-hooks/testHelpers'

const NEWER = { latestVersion: '1.0.14', updateAvailable: true }

function harness(wallet: Record<string, unknown> = {}) {
  return createHookTestHarness({ wallet: { ...createWalletMock(), ...wallet } as any })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the latest version an open page learns of', () => {
  it('takes each status the background sends, and reads anything else as none', () => {
    const { store, wrapper } = harness()
    renderHook(() => AccountUpdater(), { wrapper })
    expect(store.getState().settings.latestVersionStatus).toEqual(NO_LATEST_VERSION)

    act(() => {
      uiEventBus.emit(BUS_METHODS.LATEST_VERSION_CHANGED, NEWER)
    })
    expect(store.getState().settings.latestVersionStatus).toEqual(NEWER)

    act(() => {
      uiEventBus.emit(BUS_METHODS.LATEST_VERSION_CHANGED, {
        latestVersion: '1.0.14 <script>',
        updateAvailable: true,
      })
    })
    expect(store.getState().settings.latestVersionStatus).toEqual(NO_LATEST_VERSION)
  })

  it('closes the banner when it was closed in another window', () => {
    const { store, wrapper } = harness()
    store.dispatch((settingsActions as any).updateSettings({ latestVersionStatus: NEWER }))
    const { result } = renderHook(
      () => {
        AccountUpdater()
        return useVersionInfo()
      },
      { wrapper }
    )
    expect(result.current.skipped).toBe(false)

    act(() => {
      uiEventBus.emit(BUS_METHODS.SKIPPED_VERSION_CHANGED, '1.0.14')
    })
    expect(store.getState().settings.skippedVersion).toBe('1.0.14')
    expect(result.current.skipped).toBe(true)

    // Anything but a version string is ignored.
    act(() => {
      uiEventBus.emit(BUS_METHODS.SKIPPED_VERSION_CHANGED, { version: '9.9.9' })
    })
    expect(store.getState().settings.skippedVersion).toBe('1.0.14')
  })

  it('stops listening when the page goes', () => {
    const { store, wrapper } = harness()
    const view = renderHook(() => AccountUpdater(), { wrapper })
    view.unmount()

    act(() => {
      uiEventBus.emit(BUS_METHODS.LATEST_VERSION_CHANGED, NEWER)
      uiEventBus.emit(BUS_METHODS.SKIPPED_VERSION_CHANGED, '1.0.14')
    })
    expect(store.getState().settings.latestVersionStatus).toEqual(NO_LATEST_VERSION)
    expect(store.getState().settings.skippedVersion).toBe('')
  })
})

describe('useVersionInfo', () => {
  function versionInfo(settings: Partial<SettingsState>) {
    const { store, wrapper } = harness()
    store.dispatch((settingsActions as any).updateSettings(settings))
    return renderHook(() => useVersionInfo(), { wrapper }).result.current
  }

  it('offers nothing before the background knows a latest version', () => {
    expect(versionInfo({})).toMatchObject({ newVersion: '', latestVersion: '', skipped: true })
  })

  it('offers nothing when the latest version is not newer than the one installed', () => {
    expect(
      versionInfo({ latestVersionStatus: { latestVersion: '1.0.13', updateAvailable: false } })
    ).toMatchObject({ newVersion: '', latestVersion: '', skipped: true })
  })

  it('offers a newer version, with the installed one beside it', () => {
    expect(versionInfo({ latestVersionStatus: NEWER })).toEqual({
      currentVesion: PlatformEnv.VERSION,
      newVersion: '1.0.14',
      latestVersion: '1.0.14',
      skipped: false,
    })
  })

  it('hides the banner of exactly the version closed, and shows it for a later one', () => {
    expect(versionInfo({ latestVersionStatus: NEWER, skippedVersion: '1.0.14' })).toMatchObject({
      latestVersion: '1.0.14',
      skipped: true,
    })
    expect(
      versionInfo({
        latestVersionStatus: { latestVersion: '1.0.15', updateAvailable: true },
        skippedVersion: '1.0.14',
      })
    ).toMatchObject({ latestVersion: '1.0.15', skipped: false })
  })

  it('shows the corrected version after a mistaken announcement that was closed is taken back', () => {
    // 10.0.15 announced by mistake and closed, then corrected to 1.0.15.
    expect(
      versionInfo({
        latestVersionStatus: { latestVersion: '10.0.15', updateAvailable: true },
        skippedVersion: '10.0.15',
      })
    ).toMatchObject({ latestVersion: '10.0.15', skipped: true })
    expect(
      versionInfo({
        latestVersionStatus: { latestVersion: '1.0.15', updateAvailable: true },
        skippedVersion: '10.0.15',
      })
    ).toMatchObject({ latestVersion: '1.0.15', skipped: false })
    // Closed for 1.0.15, then taken back to 1.0.14, still newer than installed: shown.
    expect(versionInfo({ latestVersionStatus: NEWER, skippedVersion: '1.0.15' })).toMatchObject({
      latestVersion: '1.0.14',
      skipped: false,
    })
  })

  it('shows the banner when what was closed is not a version', () => {
    expect(versionInfo({ latestVersionStatus: NEWER, skippedVersion: '' })).toMatchObject({
      skipped: false,
    })
    expect(versionInfo({ latestVersionStatus: NEWER, skippedVersion: 'v9.9.9' })).toMatchObject({
      skipped: false,
    })
  })

  it('offers nothing for a status with a version that is not one', () => {
    expect(
      versionInfo({ latestVersionStatus: { latestVersion: null, updateAvailable: true } })
    ).toMatchObject({ newVersion: '', skipped: true })
  })
})

describe('useSkipVersionCallback', () => {
  it('hides the banner at once and keeps the version in the background', async () => {
    const setSkippedVersion = vi.fn().mockResolvedValue(undefined)
    const { store, wrapper } = harness({ setSkippedVersion })
    store.dispatch((settingsActions as any).updateSettings({ latestVersionStatus: NEWER }))
    const { result } = renderHook(
      () => ({ skip: useSkipVersionCallback(), info: useVersionInfo() }),
      {
        wrapper,
      }
    )

    act(() => result.current.skip('1.0.14'))

    expect(store.getState().settings.skippedVersion).toBe('1.0.14')
    expect(result.current.info.skipped).toBe(true)
    expect(setSkippedVersion).toHaveBeenCalledExactlyOnceWith('1.0.14')
  })

  it('keeps the banner closed in the page when the background cannot keep it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const setSkippedVersion = () => Promise.reject(new Error('port closed'))
    const { store, wrapper } = harness({ setSkippedVersion })
    const { result } = renderHook(() => useSkipVersionCallback(), { wrapper })

    act(() => result.current('1.0.14'))
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })

    expect(store.getState().settings.skippedVersion).toBe('1.0.14')
    expect(warn).toHaveBeenCalledOnce()
  })
})
