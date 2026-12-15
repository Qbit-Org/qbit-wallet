import { useCallback } from 'react'

import { CHAINS_MAP, PlatformEnv, ThemeMode, getExplorerUrl } from '@qbit/wallet-shared'
import { ChainType } from '@qbit/wallet-types'
import { useWallet } from '../context/WalletContext'

import { AppState } from '..'
import { settingsActions } from '../reducers/settings'
import { useAppDispatch, useAppSelector } from './base'

export function useSettingsState(): AppState['settings'] {
  return useAppSelector(state => state.settings)
}

export function useChainType() {
  const accountsState = useSettingsState()
  return accountsState.chainType
}

export function useChain() {
  const accountsState = useSettingsState()
  return CHAINS_MAP[accountsState.chainType]
}

export function useChangeChainTypeCallback() {
  const dispatch = useAppDispatch()
  const wallet = useWallet()
  return useCallback(
    async (type: ChainType) => {
      await wallet.setChainType(type)
      dispatch(
        (settingsActions as any).updateSettings({
          chainType: type,
        })
      )
    },
    [dispatch]
  )
}

export function useQbitUnit() {
  const chainType = useChainType()
  return CHAINS_MAP[chainType]!.unit
}

export function useTxExplorerUrl(txid: string) {
  const chain = useChain()!
  return getExplorerUrl(chain, 'tx', txid) ?? ''
}

export function useIconBaseUrl() {
  const chainType = useChainType()
  return CHAINS_MAP[chainType]!.iconBaseUrl
}

export function useWalletConfig() {
  const accountsState = useSettingsState()
  return accountsState.walletConfig
}

/**
 * The update the wallet can offer. `newVersion` (and `latestVersion`, the
 * same) is the latest release qbit.org announced when the background found
 * it newer than the version installed now, and '' otherwise: no answer yet,
 * the same or an older version, or an installed version that is not
 * `x.y.z`. `skipped` hides the home screen's update banner: there is no
 * update, or the user closed the banner for exactly that version
 * (`skippedVersion`). Any other version newer than the installed one shows it
 * again, a lower one too, so closing a version announced by mistake does not
 * hide the corrected one. The About screen's pill and the Settings tab's
 * badge go by `latestVersion` alone.
 */
export function useVersionInfo() {
  const settings = useSettingsState()
  const status = settings.latestVersionStatus
  const currentVesion = PlatformEnv.VERSION
  const newVersion =
    status?.updateAvailable === true && typeof status.latestVersion === 'string'
      ? status.latestVersion
      : ''
  const dismissed = newVersion !== '' && settings.skippedVersion === newVersion
  return {
    currentVesion,
    newVersion,
    latestVersion: newVersion,
    skipped: newVersion === '' || dismissed,
  }
}

/**
 * Close the update banner for `version`: the page hides it at once, and the
 * background keeps the version (`skippedVersion`) for the next pages.
 */
export function useSkipVersionCallback() {
  const wallet = useWallet()
  const dispatch = useAppDispatch()
  return useCallback(
    (version: string) => {
      dispatch((settingsActions as any).updateSettings({ skippedVersion: version }))
      wallet.setSkippedVersion(version).catch((error: unknown) => {
        console.warn('[Settings] the closed update banner could not be saved', error)
      })
    },
    [dispatch, wallet]
  )
}

export function useAutoLockTimeId() {
  const state = useSettingsState()
  return state.autoLockTimeId
}

export function useAddressTips() {
  return {
    homeTip: '',
    sendTip: '',
  }
}

export function useDeveloperMode() {
  const settings = useSettingsState()
  return settings.developerMode
}

export function useThemeMode() {
  const settings = useSettingsState()
  return settings.themeMode
}

export function useSetThemeModeCallback() {
  const dispatch = useAppDispatch()
  const wallet = useWallet()
  return useCallback(
    async (themeMode: ThemeMode) => {
      await wallet.setThemeMode(themeMode)
      dispatch(
        (settingsActions as any).updateSettings({
          themeMode,
        })
      )
    },
    [dispatch, wallet]
  )
}

export function useSetDeveloperModeCallback() {
  const dispatch = useAppDispatch()
  const wallet = useWallet()
  return useCallback(
    async (developerMode: boolean) => {
      await wallet.setDeveloperMode(developerMode)
      dispatch(
        (settingsActions as any).updateSettings({
          developerMode,
        })
      )
    },
    [dispatch, wallet]
  )
}
