import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { init } from '@qbit-oss/pqc'
import { QbitHdKeyring, QbitPqcFloorsPendingError } from '@qbit/keyring-service/qbit-hd-keyring'
import { KeyringType } from '@qbit/keyring-service/types'
import { bgI18n } from '@qbit/wallet-shared'
import { AddressType, ChainType } from '@qbit/wallet-types'
import log from 'loglevel'
import { WalletController } from '../src/controllers/wallet'
import { keyringService, preferenceService } from '../src/services'
import regtestAccessService from '../src/services/regtestAccess'
import { discoverQbitActiveIndexes } from '../src/utils/qbit-api'

vi.mock('../src/services', () => ({
  keyringService: {
    createTmpKeyring: vi.fn(),
    createKeyringWithMnemonics: vi.fn(),
    addDiscoveredQbitKeyring: vi.fn(),
    addNewAccount: vi.fn(),
    rearmQbitRestoreFloorsForKeyring: vi.fn(),
    removePreMnemonics: vi.fn(),
    displayForKeyring: vi.fn(),
    restorePqcSignatureCounterFloors: vi.fn(),
    recordQbitReceiveActivity: vi.fn(),
    keyrings: [] as any[],
  },
  preferenceService: {
    getChainType: vi.fn(() => ChainType.QBIT_MAINNET),
    getKeyringAlianName: vi.fn(() => ''),
    setKeyringAlianName: vi.fn(),
    setKeyringColor: vi.fn(),
  },
  sessionService: {
    broadcastEvent: vi.fn(),
  },
  contactBookService: {
    listAlias: vi.fn(() => []),
  },
  permissionService: {},
}))

vi.mock('../src/services/approval', () => ({
  default: {},
}))

vi.mock('../src/utils/qbit-api', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/utils/qbit-api')>()
  return {
    ...actual,
    discoverQbitActiveIndexes: vi.fn(),
    observeQbitPqcSignatureActivity: vi.fn(),
  }
})

const mnemonic = 'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango'

function pendingQbitKeyring(pubkey: string, pending = true) {
  return {
    type: KeyringType.QbitHdKeyring,
    activeIndexes: [0],
    pqcFloorsPending: pending,
    getAccounts: vi.fn(async () => [pubkey]),
  }
}

function fakeTmpKeyring() {
  return {
    type: KeyringType.QbitHdKeyring,
    activeAccounts: vi.fn(),
    getQbitAccounts: vi.fn(async () => []),
  }
}

describe('WalletController qbit restore with floors', () => {
  let controller: WalletController
  let tmpKeyring: ReturnType<typeof fakeTmpKeyring>
  let adoptedKeyring: ReturnType<typeof pendingQbitKeyring>

  beforeEach(() => {
    vi.clearAllMocks()
    controller = new WalletController()
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_MAINNET)
    ;(keyringService.keyrings as any[]).length = 0
    tmpKeyring = fakeTmpKeyring()
    adoptedKeyring = pendingQbitKeyring('pubkey-a')
    vi.mocked(keyringService.createTmpKeyring).mockReturnValue(tmpKeyring as any)
    vi.mocked(keyringService.addDiscoveredQbitKeyring).mockImplementation(async () => {
      ;(keyringService.keyrings as any[]).push(adoptedKeyring)
      return adoptedKeyring as any
    })
    vi.mocked(keyringService.displayForKeyring).mockResolvedValue({} as any)
    vi.spyOn(controller, 'displayedKeyringToWalletKeyring').mockReturnValue({
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [],
    } as any)
    vi.spyOn(controller as any, 'selectKeyring').mockResolvedValue(undefined as any)
    vi.spyOn(log, 'warn').mockImplementation(() => {})
  })

  it('restores every discovered index and completes the floor scan', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [0, 2],
      highestActiveIndex: 2,
      scannedCount: 23,
      truncated: false,
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      adoptedKeyring.pqcFloorsPending = false
      return {
        floors: [
          { pubkey: 'pubkey-a', observedCounter: 3, newCounter: 3, counterProvenance: 'restored-floor' },
          { pubkey: 'pubkey-b', observedCounter: 0, newCounter: 0, counterProvenance: 'local' },
          { pubkey: 'pubkey-c', observedCounter: 2, newCounter: 2, counterProvenance: 'restored-floor' },
        ],
        gapIndexesWithActivity: [],
        possibleConcurrentInstance: false,
      } as any
    })

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(keyringService.addDiscoveredQbitKeyring).toHaveBeenCalledWith(tmpKeyring, 3, true, 'mainnet')
    expect(keyringService.recordQbitReceiveActivity).toHaveBeenCalledWith(
      'pubkey-a',
      'mainnet',
      [0, 2]
    )
    expect(report).toMatchObject({
      network: 'mainnet',
      accountsRestored: 3,
      floorsCompleted: true,
      discovery: { highestActiveIndex: 2, truncated: false },
      floorScan: {
        network: 'mainnet',
        keyringsScanned: 1,
        accountsScanned: 3,
        totalObservedSignatures: 5,
        restoredFloorCount: 2,
        possibleConcurrentInstance: false,
      },
    })
  })

  it.each([
    ['completes', 'complete'],
    ['fails', 'fail'],
    ['resolves without lifting the gate', 'gate'],
  ] as const)(
    'names the wallet it added in the report when its floor scan %s, whatever is selected meanwhile',
    async (_name, outcome) => {
      const otherWallet = pendingQbitKeyring('pubkey-other', false)
      ;(keyringService.keyrings as any[]).push(otherWallet)
      const restoredWallet = {
        index: 1,
        type: KeyringType.QbitHdKeyring,
        addressType: AddressType.P2MR,
        accounts: [{ pubkey: 'anchor-restored' }],
      }
      const switchedTo = {
        index: 0,
        type: KeyringType.QbitHdKeyring,
        addressType: AddressType.P2MR,
        accounts: [{ pubkey: 'pubkey-other' }],
      }
      vi.mocked(controller.displayedKeyringToWalletKeyring).mockReturnValue(restoredWallet as any)
      // What the current selection reads: the restored wallet until another
      // window switches away from it during the scan.
      let current = restoredWallet
      vi.spyOn(controller, 'getCurrentKeyring').mockImplementation(async () => current as any)
      // The shared module mock has no such methods; add them for this test
      // only (clearAllMocks would not take them away).
      const stubbed = preferenceService as any
      stubbed.getCurrentKeyringIndex = vi.fn(() => current.index)
      stubbed.getCurrentAccount = vi.fn(() => current.accounts[0])
      try {
        vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
          activeIndexes: [0],
          highestActiveIndex: 0,
          scannedCount: 21,
          truncated: false,
        })
        vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
          current = switchedTo
          if (outcome === 'fail') throw new Error('esplora unreachable')
          if (outcome === 'complete') adoptedKeyring.pqcFloorsPending = false
          return {
            floors: [],
            gapIndexesWithActivity: [],
            possibleConcurrentInstance: false,
          } as any
        })

        const report = await controller.restoreQbitKeyringWithFloors(
          mnemonic,
          "m/87'/0'/0'/0",
          '',
          AddressType.P2MR
        )

        // The selection did move: a report filled from it would name the other wallet.
        expect((await controller.getCurrentKeyring())!.accounts[0]!.pubkey).toBe('pubkey-other')
        expect(report.floorsCompleted).toBe(outcome === 'complete')
        expect(report.restoredKeyring).toEqual({ index: 1, anchorPubkey: 'anchor-restored' })
      } finally {
        delete stubbed.getCurrentKeyringIndex
        delete stubbed.getCurrentAccount
      }
    }
  )

  it('leaves the wallet out of the report when it has no anchor account to name it by', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [],
      highestActiveIndex: -1,
      scannedCount: 20,
      truncated: false,
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      adoptedKeyring.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(report).not.toHaveProperty('restoredKeyring')
  })

  it('persists a truncated discovery as incomplete without rejecting the partial restore', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [0, 2],
      highestActiveIndex: 2,
      scannedCount: 40,
      truncated: true,
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      adoptedKeyring.pqcFloorsPending = false
      return {
        floors: [],
        gapIndexesWithActivity: [],
        possibleConcurrentInstance: false,
      } as any
    })

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(keyringService.addDiscoveredQbitKeyring).toHaveBeenCalledWith(tmpKeyring, 3, false, 'mainnet')
    expect(keyringService.keyrings).toEqual([adoptedKeyring])
    expect(report).toMatchObject({
      accountsRestored: 3,
      floorsCompleted: true,
      discovery: { highestActiveIndex: 2, truncated: true },
    })
  })

  it('restores a single account when the seed shows no activity', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [],
      highestActiveIndex: -1,
      scannedCount: 20,
      truncated: false,
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      adoptedKeyring.pqcFloorsPending = false
      return {
        floors: [],
        gapIndexesWithActivity: [],
        possibleConcurrentInstance: false,
      } as any
    })

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(keyringService.addDiscoveredQbitKeyring).toHaveBeenCalledWith(tmpKeyring, 1, true, 'mainnet')
    expect(report.accountsRestored).toBe(1)
    expect(report.floorsCompleted).toBe(true)
    expect(keyringService.recordQbitReceiveActivity).not.toHaveBeenCalled()
  })

  it('keeps the wallet sign-locked when the floor scan fails', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [0],
      highestActiveIndex: 0,
      scannedCount: 21,
      truncated: false,
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockRejectedValue(
      new Error('qbit address history changed while scanning qb1x')
    )

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(report.floorsCompleted).toBe(false)
    expect(report).toMatchObject({
      floorError: expect.stringContaining('history changed'),
    })
    // The keyring stays in place with its gate closed; only a completed scan lifts it.
    expect(adoptedKeyring.pqcFloorsPending).toBe(true)
    expect(await controller.getQbitRestoreFloorsPending()).toBe(true)
  })

  it('reports an incomplete restore when the scan resolves without lifting the gate', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [0],
      highestActiveIndex: 0,
      scannedCount: 21,
      truncated: false,
    })
    // Scan resolves but never flips the keyring's pending flag.
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockResolvedValue({
      floors: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false,
    } as any)

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(report.floorsCompleted).toBe(false)
    expect(report).toMatchObject({
      floorError: expect.stringContaining('signing gate'),
    })
    expect(await controller.getQbitRestoreFloorsPending()).toBe(true)
  })

  it('does not persist the temporary keyring when discovery fails', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockRejectedValue(
      new Error('qbit discovery history request failed')
    )

    await expect(
      controller.restoreQbitKeyringWithFloors(
        mnemonic,
        "m/87'/0'/0'/0",
        '',
        AddressType.P2MR
      )
    ).rejects.toThrow('discovery history request failed')

    expect(keyringService.addDiscoveredQbitKeyring).not.toHaveBeenCalled()
    expect(keyringService.removePreMnemonics).not.toHaveBeenCalled()
    expect(keyringService.keyrings).toHaveLength(0)
  })

  it('normalizes omitted options serialized as null before discovery', async () => {
    vi.mocked(discoverQbitActiveIndexes).mockImplementation(
      async (_client, _deriveAddresses, options) => {
        expect(options).toBeUndefined()
        throw new Error('stop after transport normalization')
      }
    )

    await expect(
      controller.restoreQbitKeyringWithFloors(
        mnemonic,
        "m/87'/0'/0'/0",
        '',
        AddressType.P2MR,
        null
      )
    ).rejects.toThrow('stop after transport normalization')

    expect(keyringService.addDiscoveredQbitKeyring).not.toHaveBeenCalled()
  })

  it('refuses restore orchestration for non-P2MR types', async () => {
    await expect(
      controller.restoreQbitKeyringWithFloors(mnemonic, "m/44'/0'/0'/0", '', AddressType.P2WPKH)
    ).rejects.toThrow()
    expect(keyringService.createTmpKeyring).not.toHaveBeenCalled()
  })

  it('scans only keyrings whose floors are pending', async () => {
    const pending = pendingQbitKeyring('pubkey-pending')
    const settled = pendingQbitKeyring('pubkey-settled', false)
    const foreign = { type: KeyringType.HdKeyring, getAccounts: vi.fn(async () => ['x']) }
    ;(keyringService.keyrings as any[]).push(settled, pending, foreign)
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockResolvedValue({
      floors: [
        { pubkey: 'pubkey-pending', observedCounter: 1, newCounter: 1, counterProvenance: 'restored-floor' },
      ],
      gapIndexesWithActivity: [7],
      possibleConcurrentInstance: true,
    } as any)

    const summary = await controller.runQbitRestoreFloorScan({ lookahead: 5 })

    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledTimes(1)
    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledWith(
      'pubkey-pending',
      expect.any(Function),
      { lookahead: 5 }
    )
    expect(summary).toMatchObject({
      keyringsScanned: 1,
      possibleConcurrentInstance: true,
      gapIndexesWithActivity: [7],
    })
  })

  it('builds an observer bound to the active network address and script', async () => {
    const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
    vi.mocked(observeQbitPqcSignatureActivity).mockResolvedValue({
      observedSignatures: 4,
      hasActivity: true,
    })
    const pending = pendingQbitKeyring('pubkey-a')
    ;(keyringService.keyrings as any[]).push(pending)
    let capturedObserve: ((account: any) => Promise<any>) | undefined
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (_address, observe) => {
        capturedObserve = observe as any
        return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
      }
    )

    await controller.runQbitRestoreFloorScan()
    expect(capturedObserve).toBeDefined()

    await expect(
      capturedObserve!({
        addresses: { mainnet: 'qb1qmainnetaddr' },
        scriptPubKey: `5220${'22'.repeat(32)}`,
      })
    ).resolves.toEqual({ observedSignatures: 4, hasActivity: true, floorSource: 'history' })
    expect(observeQbitPqcSignatureActivity).toHaveBeenCalledWith(
      expect.anything(),
      'qb1qmainnetaddr',
      `5220${'22'.repeat(32)}`,
      // Per-address bounded retries so a moving snapshot does not fail the scan.
      { stabilityRetries: 4, retryBaseDelayMs: 1_000, tipAdvanceSettleMs: 10_000 }
    )

    await expect(
      capturedObserve!({ addresses: { testnet4: 'qb1qtestnetonly' }, scriptPubKey: '5220ab' })
    ).rejects.toThrow('missing a mainnet address')
  })

  it('aggregates every network that shares the active restored HD path', async () => {
    const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    vi.mocked(observeQbitPqcSignatureActivity)
      .mockResolvedValueOnce({ observedSignatures: 4, hasActivity: true })
      .mockResolvedValueOnce({ observedSignatures: 2, hasActivity: false })
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    let capturedObserve: ((account: any) => Promise<any>) | undefined
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (_address, observe) => {
        capturedObserve = observe as any
        return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
      }
    )

    await controller.runQbitRestoreFloorScan()
    await expect(
      capturedObserve!({
        addresses: {
          testnet4: 'tb1qtestnetaddr',
          regtest: 'bcrt1qregtestaddr',
        },
        scriptPubKey: `5220${'33'.repeat(32)}`,
      })
    ).resolves.toEqual({ observedSignatures: 6, hasActivity: true, floorSource: 'history' })

    expect(observeQbitPqcSignatureActivity).toHaveBeenNthCalledWith(
      1,
      expect.anything(),
      'tb1qtestnetaddr',
      `5220${'33'.repeat(32)}`,
      { stabilityRetries: 4, retryBaseDelayMs: 1_000, tipAdvanceSettleMs: 10_000 }
    )
    expect(observeQbitPqcSignatureActivity).toHaveBeenNthCalledWith(
      2,
      expect.anything(),
      'bcrt1qregtestaddr',
      `5220${'33'.repeat(32)}`,
      { stabilityRetries: 4, retryBaseDelayMs: 1_000, tipAdvanceSettleMs: 10_000 }
    )
  })

  it('reports which read set each scanned account floor', async () => {
    const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    vi.mocked(observeQbitPqcSignatureActivity).mockImplementation(async (_client, address) =>
      address === 'bcrt1qregtestaddr'
        ? { observedSignatures: 2, hasActivity: true, floorSource: 'address-stats' }
        : { observedSignatures: 4, hasActivity: true, floorSource: 'history' }
    )
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    let capturedObserve: ((account: any) => Promise<any>) | undefined
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (_address, observe) => {
        capturedObserve = observe as any
        return {
          floors: [
            {
              pubkey: 'pubkey-a',
              observedCounter: 4,
              newCounter: 4,
              counterProvenance: 'restored-floor',
            },
            {
              pubkey: 'pubkey-d',
              observedCounter: 6,
              newCounter: 6,
              counterProvenance: 'restored-floor',
            },
          ],
          floorSources: [
            { index: 0, pubkey: 'pubkey-a', source: 'history' },
            { index: 3, pubkey: 'pubkey-d', source: 'address-stats' },
          ],
          gapIndexesWithActivity: [],
          possibleConcurrentInstance: false,
        } as any
      }
    )

    const summary = await controller.runQbitRestoreFloorScan()
    expect(summary.floorSources).toEqual([
      { index: 0, pubkey: 'pubkey-a', source: 'history' },
      { index: 3, pubkey: 'pubkey-d', source: 'address-stats' },
    ])

    // One network read from statistics marks the account's whole floor.
    await expect(
      capturedObserve!({
        index: 3,
        addresses: { testnet4: 'tb1qtestnetaddr', regtest: 'bcrt1qregtestaddr' },
        scriptPubKey: `5220${'33'.repeat(32)}`,
      })
    ).resolves.toEqual({ observedSignatures: 6, hasActivity: true, floorSource: 'address-stats' })
    expect(log.warn).toHaveBeenCalledWith(
      'qbit restore floor for account 3 on regtest read from address statistics: its history is too long to enumerate'
    )
  })

  describe('a floor summed across Testnet4 and regtest', () => {
    const threshold = 1 << 28
    const testnetPath = "m/87'/1'/0'/0"
    const summedSubject = (index: number) =>
      `qbit account ${index} floors summed across networks claim ${threshold} signatures, at or above the ${threshold}-signature warning threshold`
    // A refusal as the translation spy below renders it: each key with the
    // values the background gave it, counts in the locale's digit groups.
    type Share = ['stats' | 'history', number]
    const share = (network: 'testnet4' | 'regtest', [source, count]: Share) =>
      `qbit_restore_summed_floor_share_${network}_${source}(${count.toLocaleString()})`
    const refusal = (
      key: 'testnet4' | 'testnet4_own_share_larger' | 'regtest' | 'regtest_own_share_larger',
      index: number,
      testnet4: Share,
      regtest: Share
    ) =>
      `qbit_restore_summed_floor_${key}(${index}, ${share('testnet4', testnet4)}, ${share('regtest', regtest)}, ${threshold.toLocaleString()})`
    type FloorRead = { observedSignatures: number; floorSource: 'address-stats' | 'history' }
    const stats = (observedSignatures: number): FloorRead => ({
      observedSignatures,
      floorSource: 'address-stats',
    })
    const history = (observedSignatures: number): FloorRead => ({
      observedSignatures,
      floorSource: 'history',
    })

    beforeEach(async () => {
      await init()
      vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
      vi.spyOn(bgI18n, 't').mockImplementation((key, substitutions) =>
        substitutions === undefined ? key : `${key}(${[substitutions].flat().join(', ')})`
      )
      // The keyring service hands each pending keyring's scan to the keyring
      // itself; a scan that passes no lookahead probes no gap indexes.
      vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
        async (pubkey, observe, options) => {
          for (const keyring of keyringService.keyrings as QbitHdKeyring[]) {
            if ((await keyring.getAccounts())[0] === pubkey) {
              return keyring.scanPqcSignatureCounterFloors(observe, options ?? { lookahead: 0 })
            }
          }
          throw new Error(`no pending keyring holds ${pubkey}`)
        }
      )
    })

    afterEach(() => {
      vi.mocked(bgI18n.t).mockRestore()
    })

    async function restoredKeyring(activeIndexes: number[], seed = mnemonic) {
      const keyring = new QbitHdKeyring({
        mnemonic: seed,
        activeIndexes,
        hdPath: testnetPath,
        pqcFloorsPending: true,
      })
      return { keyring, accounts: await keyring.getQbitAccounts() }
    }

    /** Answers each address with its own read, and every other one with no history. */
    async function observeByAddress(reads: Record<string, FloorRead>) {
      const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
      vi.mocked(observeQbitPqcSignatureActivity).mockImplementation(async (_client, address) => {
        const read = reads[address]
        return read
          ? { ...read, hasActivity: read.observedSignatures > 0 }
          : { observedSignatures: 0, hasActivity: false, floorSource: 'history' }
      })
      return vi.mocked(observeQbitPqcSignatureActivity)
    }

    it('refuses statistics floors whose sum across networks reaches the warning threshold', async () => {
      const { keyring, accounts } = await restoredKeyring([0])
      const [account] = accounts
      vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
        activeIndexes: [0],
        highestActiveIndex: 0,
        scannedCount: 21,
        truncated: false,
      })
      vi.mocked(keyringService.addDiscoveredQbitKeyring).mockImplementation(async () => {
        ;(keyringService.keyrings as any[]).push(keyring)
        return keyring as any
      })
      // Each network's statistics floor stays below the threshold on its own.
      const observeEach = (testnet4: number, regtest: number) =>
        observeByAddress({
          [account!.addresses.testnet4!]: stats(testnet4),
          [account!.addresses.regtest!]: stats(regtest),
        })

      const observe = await observeEach(threshold / 2, threshold / 2)
      const report = await controller.restoreQbitKeyringWithFloors(
        mnemonic,
        testnetPath,
        '',
        AddressType.P2MR
      )

      // The restore report carries the refusal the restore screen shows.
      expect(report).toMatchObject({
        floorsCompleted: false,
        floorError: refusal('testnet4', 0, ['stats', threshold / 2], ['stats', threshold / 2]),
      })
      expect(observe.mock.calls.map(([, address]) => address)).toEqual([
        account!.addresses.testnet4,
        account!.addresses.regtest,
      ])
      expect(keyring.pqcFloorsPending).toBe(true)
      expect(await controller.getQbitRestoreFloorsPending()).toBe(true)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(0)
      await expect(
        keyring.assertPqcSignatureCounterAvailable(account!.pubkey)
      ).rejects.toBeInstanceOf(QbitPqcFloorsPendingError)
      expect(log.warn).toHaveBeenCalledWith(
        `qbit restore floor for account 0 summed across testnet4 ${threshold / 2} (address-stats) and regtest ${threshold / 2} (address-stats) reaches the warning threshold; signing stays locked`,
        expect.objectContaining({ message: summedSubject(0) })
      )

      // A retry while the local service still answers is refused the same way.
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('testnet4', 0, ['stats', threshold / 2], ['stats', threshold / 2])
      )
      expect(keyring.pqcFloorsPending).toBe(true)

      await observeEach(threshold / 2, threshold / 2 - 1)
      await expect(controller.runQbitRestoreFloorScan()).resolves.toMatchObject({
        totalObservedSignatures: threshold - 1,
      })
      expect(keyring.pqcFloorsPending).toBe(false)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(threshold - 1)
    })

    it('words a Testnet4 refusal by whose share is the larger, read from statistics or history', async () => {
      const { keyring, accounts } = await restoredKeyring([0])
      const [account] = accounts
      ;(keyringService.keyrings as any[]).push(keyring)

      // Most of the sum is the local service's: stopping it is the way out.
      await observeByAddress({
        [account!.addresses.testnet4!]: stats(100),
        [account!.addresses.regtest!]: stats(threshold - 100),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('testnet4', 0, ['stats', 100], ['stats', threshold - 100])
      )

      // Most of the sum is Testnet4's own, and regtest history adds the
      // rest: the refusal shows the Testnet4 count too.
      await observeByAddress({
        [account!.addresses.testnet4!]: stats(threshold - 10),
        [account!.addresses.regtest!]: history(10),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('testnet4_own_share_larger', 0, ['stats', threshold - 10], ['history', 10])
      )
      expect(keyring.pqcFloorsPending).toBe(true)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(0)
    })

    it('words a regtest refusal by whose share is the larger, read from statistics or history', async () => {
      vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_REGTEST)
      const { keyring, accounts } = await restoredKeyring([0])
      const [account] = accounts
      ;(keyringService.keyrings as any[]).push(keyring)

      // An even split leaves the guidance on the optional Testnet4 explorer.
      const observe = await observeByAddress({
        [account!.addresses.testnet4!]: stats(threshold / 2),
        [account!.addresses.regtest!]: stats(threshold / 2),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('regtest', 0, ['stats', threshold / 2], ['stats', threshold / 2])
      )
      expect(observe.mock.calls.map(([, address]) => address)).toEqual([
        account!.addresses.testnet4,
        account!.addresses.regtest,
      ])

      // Most of the sum is the local service's own: the refusal points at it
      // and shows its count, not only the Testnet4 history's.
      await observeByAddress({
        [account!.addresses.testnet4!]: history(5),
        [account!.addresses.regtest!]: stats(threshold - 5),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('regtest_own_share_larger', 0, ['history', 5], ['stats', threshold - 5])
      )
      expect(keyring.pqcFloorsPending).toBe(true)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(0)
    })

    it('keeps observing regtest for later keyrings, accounts and lookahead probes after a refusal', async () => {
      const laterSeed =
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
      const refused = await restoredKeyring([0, 1])
      const later = await restoredKeyring([0], laterSeed)
      const [laterAccount0] = later.accounts
      // The later keyring restores only its index 0; its index 1 is the gap
      // the lookahead probes.
      const [, laterGap] = (await restoredKeyring([0, 1], laterSeed)).accounts
      ;(keyringService.keyrings as any[]).push(refused.keyring, later.keyring)
      const observe = await observeByAddress({
        [refused.accounts[0]!.addresses.testnet4!]: stats(threshold / 2),
        [refused.accounts[0]!.addresses.regtest!]: stats(threshold / 2),
        [refused.accounts[1]!.addresses.regtest!]: history(50),
        [laterAccount0!.addresses.regtest!]: history(50),
        [laterGap!.addresses.regtest!]: history(3),
      })

      await expect(controller.runQbitRestoreFloorScan({ lookahead: 1 })).rejects.toThrow(
        refusal('testnet4', 0, ['stats', threshold / 2], ['stats', threshold / 2])
      )

      // The refused keyring stays locked with no account advanced.
      expect(refused.keyring.pqcFloorsPending).toBe(true)
      for (const account of refused.accounts) {
        expect(await refused.keyring.getPqcSignatureCounter(account.pubkey)).toBe(0)
      }
      // Regtest still answered for the keyring scanned after the refusal: its
      // history raised the floor, and its gap activity latched the hint.
      expect(later.keyring.pqcFloorsPending).toBe(false)
      expect(await later.keyring.getPqcSignatureCounter(laterAccount0!.pubkey)).toBe(50)
      expect(later.keyring.pqcConcurrentInstanceHint).toBe(true)
      const observed = observe.mock.calls.map(([, address]) => address)
      expect(observed).toEqual(
        expect.arrayContaining([laterAccount0!.addresses.regtest, laterGap!.addresses.regtest])
      )
      expect(observed).not.toContain(refused.accounts[1]!.addresses.regtest)
      expect(log.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('history is unavailable'),
        expect.anything()
      )
    })

    it('completes on the Testnet4 floor once the local regtest service stops answering', async () => {
      const { keyring, accounts } = await restoredKeyring([0])
      const [account] = accounts
      ;(keyringService.keyrings as any[]).push(keyring)
      const observe = await observeByAddress({
        [account!.addresses.testnet4!]: stats(threshold / 2),
        [account!.addresses.regtest!]: stats(threshold / 2),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('testnet4', 0, ['stats', threshold / 2], ['stats', threshold / 2])
      )

      const stopped = new Error('local regtest history is unavailable')
      const answer = observe.getMockImplementation()!
      observe.mockImplementation(async (...args) => {
        if (args[1] === account!.addresses.regtest) throw stopped
        return answer(...args)
      })
      await expect(controller.runQbitRestoreFloorScan()).resolves.toMatchObject({
        totalObservedSignatures: threshold / 2,
      })
      expect(keyring.pqcFloorsPending).toBe(false)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(threshold / 2)
      expect(log.warn).toHaveBeenCalledWith(
        'optional regtest qbit restore history is unavailable; continuing with the active network',
        stopped
      )
    })

    it('completes on the Testnet4 floor once Local Regtest is turned off', async () => {
      const { keyring, accounts } = await restoredKeyring([0])
      const [account] = accounts
      ;(keyringService.keyrings as any[]).push(keyring)
      const observe = await observeByAddress({
        [account!.addresses.testnet4!]: stats(threshold / 2),
        [account!.addresses.regtest!]: stats(threshold / 2),
      })
      await expect(controller.runQbitRestoreFloorScan()).rejects.toThrow(
        refusal('testnet4', 0, ['stats', threshold / 2], ['stats', threshold / 2])
      )

      observe.mockClear()
      const isSupported = vi.spyOn(regtestAccessService, 'isSupported').mockReturnValue(true)
      const refresh = vi
        .spyOn(regtestAccessService, 'refresh')
        .mockResolvedValue({ state: 'locked' } as any)
      try {
        await expect(controller.runQbitRestoreFloorScan()).resolves.toMatchObject({
          totalObservedSignatures: threshold / 2,
        })
      } finally {
        isSupported.mockRestore()
        refresh.mockRestore()
      }
      expect(observe.mock.calls.map(([, address]) => address)).toEqual([
        account!.addresses.testnet4,
      ])
      expect(keyring.pqcFloorsPending).toBe(false)
      expect(await keyring.getPqcSignatureCounter(account!.pubkey)).toBe(threshold / 2)
    })
  })

  it('does not require local regtest history to complete a Testnet4 floor scan', async () => {
    const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    vi.mocked(observeQbitPqcSignatureActivity).mockImplementation(async (_client, address) => {
      if (address === 'bcrt1qregtestaddr') {
        throw new Error('local regtest history is unavailable')
      }
      return { observedSignatures: 4, hasActivity: true }
    })
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    let capturedObserve: ((account: any) => Promise<any>) | undefined
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (_address, observe) => {
        capturedObserve = observe as any
        return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
      }
    )

    await controller.runQbitRestoreFloorScan()
    const account = {
      addresses: {
        testnet4: 'tb1qtestnetaddr',
        regtest: 'bcrt1qregtestaddr',
      },
      scriptPubKey: `5220${'44'.repeat(32)}`,
    }
    await expect(capturedObserve!(account)).resolves.toEqual({
      observedSignatures: 4,
      hasActivity: true,
      floorSource: 'history',
    })
    await expect(capturedObserve!(account)).resolves.toEqual({
      observedSignatures: 4,
      hasActivity: true,
      floorSource: 'history',
    })

    expect(observeQbitPqcSignatureActivity).toHaveBeenCalledTimes(3)
    expect(
      vi
        .mocked(observeQbitPqcSignatureActivity)
        .mock.calls.filter(([, address]) => address === 'bcrt1qregtestaddr')
    ).toHaveLength(1)
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('optional regtest qbit restore history is unavailable'),
      expect.objectContaining({ message: 'local regtest history is unavailable' })
    )
  })

  it('still fails a Testnet4 floor scan when active Testnet4 history is unavailable', async () => {
    const { observeQbitPqcSignatureActivity } = await import('../src/utils/qbit-api')
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    vi.mocked(observeQbitPqcSignatureActivity).mockImplementation(async (_client, address) => {
      if (address === 'tb1qtestnetaddr') {
        throw new Error('Testnet4 history is unavailable')
      }
      return { observedSignatures: 2, hasActivity: false }
    })
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    let capturedObserve: ((account: any) => Promise<any>) | undefined
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (_address, observe) => {
        capturedObserve = observe as any
        return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
      }
    )

    await controller.runQbitRestoreFloorScan()
    await expect(
      capturedObserve!({
        addresses: {
          testnet4: 'tb1qtestnetaddr',
          regtest: 'bcrt1qregtestaddr',
        },
        scriptPubKey: `5220${'55'.repeat(32)}`,
      })
    ).rejects.toThrow('Testnet4 history is unavailable')
  })

  it('serializes discovery, insertion, and floor reconstruction with chain changes', async () => {
    let releaseDiscovery!: () => void
    const discoveryGate = new Promise<void>(resolve => {
      releaseDiscovery = resolve
    })
    let reportDiscoveryStarted!: () => void
    const discoveryStarted = new Promise<void>(resolve => {
      reportDiscoveryStarted = resolve
    })
    vi.mocked(discoverQbitActiveIndexes).mockImplementation(async () => {
      reportDiscoveryStarted()
      await discoveryGate
      return {
        activeIndexes: [],
        highestActiveIndex: -1,
        scannedCount: 20,
        truncated: false,
      }
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      adoptedKeyring.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })
    const performSetChainType = vi
      .spyOn(controller as any, 'performSetChainType')
      .mockResolvedValue(undefined)

    const restore = controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )
    await discoveryStarted
    const networkChange = controller.setChainType(ChainType.QBIT_TESTNET4)
    await Promise.resolve()
    expect(performSetChainType).not.toHaveBeenCalled()

    releaseDiscovery()
    await expect(restore).resolves.toMatchObject({ floorsCompleted: true })
    await networkChange
    expect(performSetChainType).toHaveBeenCalledTimes(1)
  })

  it('reports the persisted concurrent-instance hint across keyrings', async () => {
    expect(await controller.getQbitConcurrentInstanceHint()).toBe(false)
    ;(keyringService.keyrings as any[]).push(
      { type: KeyringType.HdKeyring, pqcConcurrentInstanceHint: true },
      { type: KeyringType.QbitHdKeyring, pqcConcurrentInstanceHint: false }
    )
    expect(await controller.getQbitConcurrentInstanceHint()).toBe(false)
    ;(keyringService.keyrings as any[]).push({
      type: KeyringType.QbitHdKeyring,
      pqcConcurrentInstanceHint: true,
    })
    expect(await controller.getQbitConcurrentInstanceHint()).toBe(true)
  })

  it("answers for the restored wallet's own hint when asked by its identity", async () => {
    ;(keyringService.keyrings as any[]).push(
      { type: KeyringType.QbitHdKeyring, pqcConcurrentInstanceHint: true },
      { type: KeyringType.QbitHdKeyring, pqcConcurrentInstanceHint: false }
    )
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([
      { index: 0, type: KeyringType.QbitHdKeyring, accounts: [{ pubkey: 'anchor-earlier' }] },
      { index: 1, type: KeyringType.QbitHdKeyring, accounts: [{ pubkey: 'anchor-restored' }] },
    ] as any)

    // Another wallet's latched hint says nothing about this phrase.
    expect(
      await controller.getQbitConcurrentInstanceHint({ index: 1, anchorPubkey: 'anchor-restored' })
    ).toBe(false)
    expect(
      await controller.getQbitConcurrentInstanceHint({ index: 0, anchorPubkey: 'anchor-earlier' })
    ).toBe(true)
    // By its anchor, not its index; a wallet no longer listed has none.
    expect(
      await controller.getQbitConcurrentInstanceHint({ index: 1, anchorPubkey: 'anchor-earlier' })
    ).toBe(true)
    expect(
      await controller.getQbitConcurrentInstanceHint({ index: 0, anchorPubkey: 'anchor-gone' })
    ).toBe(false)
    // Without an identity, as before: any Qbit wallet's hint. Over the port a
    // missing argument arrives as null, which means the same.
    expect(await controller.getQbitConcurrentInstanceHint()).toBe(true)
    expect(await controller.getQbitConcurrentInstanceHint(null as any)).toBe(true)
    // An identity that was given but is malformed answers for no wallet.
    expect(await controller.getQbitConcurrentInstanceHint({} as any)).toBe(false)
    expect(await controller.getQbitConcurrentInstanceHint('anchor-earlier' as any)).toBe(false)
    expect(
      await controller.getQbitConcurrentInstanceHint({ index: 0, anchorPubkey: 5 } as any)
    ).toBe(false)
  })

  it.each([
    ['another pending wallet', 'pubkey-other', false],
    ['the restored wallet itself', 'pubkey-a', true],
  ])(
    "reports concurrent use found by %s's scan only when it is the restored wallet's",
    async (_name, concurrentPubkey, expected) => {
      const otherPending = pendingQbitKeyring('pubkey-other')
      ;(keyringService.keyrings as any[]).push(otherPending)
      vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
        activeIndexes: [0],
        highestActiveIndex: 0,
        scannedCount: 21,
        truncated: false,
      })
      vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
        async (address: string) => {
          otherPending.pqcFloorsPending = false
          adoptedKeyring.pqcFloorsPending = false
          const concurrent = address === concurrentPubkey
          return {
            floors: [],
            gapIndexesWithActivity: concurrent ? [5] : [],
            possibleConcurrentInstance: concurrent,
          } as any
        }
      )

      const report = await controller.restoreQbitKeyringWithFloors(
        mnemonic,
        "m/87'/0'/0'/0",
        '',
        AddressType.P2MR
      )

      expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledTimes(2)
      expect(report).toMatchObject({
        floorsCompleted: true,
        floorScan: {
          keyringsScanned: 2,
          possibleConcurrentInstance: expected,
          gapIndexesWithActivity: expected ? [5] : [],
        },
      })
    }
  )

  it("keeps the restored wallet's concurrent use when a lock and unlock replaced its keyring object", async () => {
    vi.mocked(discoverQbitActiveIndexes).mockResolvedValue({
      activeIndexes: [0],
      highestActiveIndex: 0,
      scannedCount: 21,
      truncated: false,
    })
    // A lock and unlock between adding the wallet and scanning it: the live
    // keyrings are new objects, the restored one with the same anchor.
    const replacement = pendingQbitKeyring('PUBKEY-A')
    vi.mocked(keyringService.recordQbitReceiveActivity).mockImplementation(async () => {
      const keyrings = keyringService.keyrings as any[]
      keyrings[keyrings.indexOf(adoptedKeyring)] = replacement
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(
      async (address: string) => {
        replacement.pqcFloorsPending = false
        return {
          floors: [],
          gapIndexesWithActivity: address === 'PUBKEY-A' ? [5] : [],
          possibleConcurrentInstance: address === 'PUBKEY-A',
        } as any
      }
    )

    const report = await controller.restoreQbitKeyringWithFloors(
      mnemonic,
      "m/87'/0'/0'/0",
      '',
      AddressType.P2MR
    )

    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledWith(
      'PUBKEY-A',
      expect.anything(),
      undefined
    )
    expect(report).toMatchObject({
      floorsCompleted: true,
      floorScan: { possibleConcurrentInstance: true, gapIndexesWithActivity: [5] },
    })
  })

  it('kicks a deferred floor scan only when a restore is still pending', async () => {
    const scanSpy = vi
      .spyOn(controller as any, 'performQbitRestoreFloorScan')
      .mockResolvedValue(undefined as any)

    ;(controller as any).kickPendingQbitRestoreFloorScan()
    await (controller as any).chainStateChangeTail
    expect(scanSpy).not.toHaveBeenCalled()
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    ;(controller as any).kickPendingQbitRestoreFloorScan()
    await (controller as any).chainStateChangeTail
    expect(scanSpy).toHaveBeenCalledTimes(1)

    // A failing deferred scan must not throw out of the unlock path.
    scanSpy.mockRejectedValueOnce(new Error('offline'))
    ;(controller as any).kickPendingQbitRestoreFloorScan()
    await (controller as any).chainStateChangeTail
  })

  it('runs a deferred floor scan only after an in-flight chain change settles', async () => {
    ;(keyringService.keyrings as any[]).push(pendingQbitKeyring('pubkey-a'))
    let releaseChainChange!: () => void
    const chainChangeGate = new Promise<void>(resolve => {
      releaseChainChange = resolve
    })
    let reportChainChangeStarted!: () => void
    const chainChangeStarted = new Promise<void>(resolve => {
      reportChainChangeStarted = resolve
    })
    vi.spyOn(controller as any, 'performSetChainType').mockImplementation(async () => {
      reportChainChangeStarted()
      await chainChangeGate
    })
    const scanSpy = vi
      .spyOn(controller as any, 'performQbitRestoreFloorScan')
      .mockResolvedValue(undefined)

    const networkChange = controller.setChainType(ChainType.QBIT_TESTNET4)
    await chainChangeStarted
    ;(controller as any).kickPendingQbitRestoreFloorScan()
    expect(scanSpy).not.toHaveBeenCalled()

    releaseChainChange()
    await networkChange
    await (controller as any).chainStateChangeTail
    expect(scanSpy).toHaveBeenCalledTimes(1)
  })

  it('re-arms and rescans a restored keyring when an account is derived manually', async () => {
    const restored = pendingQbitKeyring('pubkey-a', false) as any
    restored.pqcRestoredFromMnemonic = true
    ;(keyringService.keyrings as any[]).push(restored)
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      restored.pqcFloorsPending = true
      return true
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      restored.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-restored-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    await expect(controller.deriveNewAccountFromMnemonic(walletKeyring as any)).resolves.toEqual({
      floorScanPending: false,
    })

    expect(keyringService.rearmQbitRestoreFloorsForKeyring).toHaveBeenCalledWith(
      'qb1-restored-anchor'
    )
    expect(keyringService.addNewAccount).toHaveBeenCalledWith(restored)
    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledWith(
      'pubkey-a',
      expect.any(Function),
      undefined
    )
    // The sign-lock must land before the account exists with a zero floor,
    // and the scan that lifts it runs only after activation.
    const [rearmOrder] = vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mock
      .invocationCallOrder
    const [addOrder] = vi.mocked(keyringService.addNewAccount).mock.invocationCallOrder
    const [scanOrder] = vi.mocked(keyringService.restorePqcSignatureCounterFloors).mock
      .invocationCallOrder
    expect(rearmOrder).toBeLessThan(addOrder!)
    expect(addOrder).toBeLessThan(scanOrder!)
  })

  it('queues a manual derive behind an in-flight floor scan so the scan cannot consume its re-arm', async () => {
    const restored = pendingQbitKeyring('pubkey-a') as any
    restored.pqcRestoredFromMnemonic = true
    ;(keyringService.keyrings as any[]).push(restored)
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      restored.pqcFloorsPending = true
      return true
    })
    let releaseScan!: () => void
    const scanGate = new Promise<void>(resolve => {
      releaseScan = resolve
    })
    let reportScanStarted!: () => void
    const scanStarted = new Promise<void>(resolve => {
      reportScanStarted = resolve
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      reportScanStarted()
      await scanGate
      restored.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })

    // A deferred crash-recovery scan is already draining this keyring's gate.
    ;(controller as any).kickPendingQbitRestoreFloorScan()
    await scanStarted

    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-restored-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])
    const derive = controller.deriveNewAccountFromMnemonic(walletKeyring as any)
    await Promise.resolve()
    // The re-arm must not land while the in-flight scan could still clear it
    // and report completion without having covered the new account.
    expect(keyringService.rearmQbitRestoreFloorsForKeyring).not.toHaveBeenCalled()
    expect(keyringService.addNewAccount).not.toHaveBeenCalled()

    releaseScan()
    await derive

    // The derive re-armed the gate after the first scan settled, and its own
    // scan (the second) lifted it again with the new account in range.
    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledTimes(2)
    expect(restored.pqcFloorsPending).toBe(false)
    const [rearmOrder] = vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mock
      .invocationCallOrder
    const [addOrder] = vi.mocked(keyringService.addNewAccount).mock.invocationCallOrder
    const [, secondScanOrder] = vi.mocked(keyringService.restorePqcSignatureCounterFloors).mock
      .invocationCallOrder
    expect(rearmOrder).toBeLessThan(addOrder!)
    expect(addOrder).toBeLessThan(secondScanOrder!)
  })

  it('derives without a floor rescan when the qbit keyring was created locally', async () => {
    const local = pendingQbitKeyring('pubkey-a', false)
    ;(keyringService.keyrings as any[]).push(local)
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-local-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    await expect(controller.deriveNewAccountFromMnemonic(walletKeyring as any)).resolves.toEqual({
      floorScanPending: false,
    })

    expect(keyringService.addNewAccount).toHaveBeenCalledWith(local)
    expect(keyringService.rearmQbitRestoreFloorsForKeyring).not.toHaveBeenCalled()
    expect(keyringService.restorePqcSignatureCounterFloors).not.toHaveBeenCalled()
  })

  it('resolves a derive with floorScanPending when the in-band scan fails after the account is committed', async () => {
    const restored = pendingQbitKeyring('pubkey-a', false) as any
    restored.pqcRestoredFromMnemonic = true
    ;(keyringService.keyrings as any[]).push(restored)
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      restored.pqcFloorsPending = true
      return true
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockRejectedValueOnce(
      new Error('qbit address history changed while scanning qb1x')
    )
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-restored-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    // The account was committed and selected before the scan ran; rejecting
    // here would report a failure for an account that exists (issue #228).
    await expect(controller.deriveNewAccountFromMnemonic(walletKeyring as any)).resolves.toEqual({
      floorScanPending: true,
      floorScanError: 'qbit address history changed while scanning qb1x',
    })
    expect(keyringService.addNewAccount).toHaveBeenCalledTimes(1)
    expect((controller as any).selectKeyring).toHaveBeenCalledTimes(1)
    // Only a completed scan clears the gate.
    expect(restored.pqcFloorsPending).toBe(true)
    expect(await controller.getQbitRestoreFloorsPending()).toBe(true)
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining('signing stays locked'),
      expect.objectContaining({ message: expect.stringContaining('history changed') })
    )
  })

  it('resolves a derive with floorScanPending when the in-band scan resolves without lifting the gate', async () => {
    const restored = pendingQbitKeyring('pubkey-a', false) as any
    restored.pqcRestoredFromMnemonic = true
    ;(keyringService.keyrings as any[]).push(restored)
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      restored.pqcFloorsPending = true
      return true
    })
    // Scan resolves but never flips the keyring's pending flag.
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockResolvedValueOnce({
      floors: [],
      gapIndexesWithActivity: [],
      possibleConcurrentInstance: false,
    } as any)
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-restored-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    await expect(controller.deriveNewAccountFromMnemonic(walletKeyring as any)).resolves.toEqual({
      floorScanPending: true,
      floorScanError: expect.stringContaining('signing gate'),
    })
    expect(restored.pqcFloorsPending).toBe(true)
  })

  it('derives on the identity-matched keyring when compaction staled the captured index', async () => {
    const local = pendingQbitKeyring('pubkey-a', false)
    ;(keyringService.keyrings as any[]).push(local)
    const capturedKeyring = {
      index: 4,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-local-anchor', pubkey: 'pubkey-a' }],
    }
    // A removal queued ahead of this derive compacted the wallet down to
    // index 0 before the queued derivation ran.
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([
      { ...capturedKeyring, index: 0 } as any,
    ])

    await controller.deriveNewAccountFromMnemonic(capturedKeyring as any)

    expect(keyringService.addNewAccount).toHaveBeenCalledWith(local)
  })

  it('rejects a second derive for the same keyring while one is still in flight', async () => {
    const restored = pendingQbitKeyring('pubkey-a', false) as any
    restored.pqcRestoredFromMnemonic = true
    ;(keyringService.keyrings as any[]).push(restored)
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      restored.pqcFloorsPending = true
      return true
    })
    let releaseScan!: () => void
    const scanGate = new Promise<void>(resolve => {
      releaseScan = resolve
    })
    let reportScanStarted!: () => void
    const scanStarted = new Promise<void>(resolve => {
      reportScanStarted = resolve
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      reportScanStarted()
      await scanGate
      restored.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-restored-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    const first = controller.deriveNewAccountFromMnemonic(walletKeyring as any)
    await scanStarted
    expect(keyringService.addNewAccount).toHaveBeenCalledTimes(1)

    // The UI's in-flight lock only spans one screen mount, so a remounted
    // screen or a second window can re-submit the same keyring (here with a
    // stale captured index) while the floor scan is still running. The queue
    // would serialize a second derivation, not deduplicate it.
    await expect(
      controller.deriveNewAccountFromMnemonic({ ...walletKeyring, index: 3 } as any, 'Dup')
    ).rejects.toThrow('account_creation_already_in_progress')

    releaseScan()
    await first
    expect(keyringService.addNewAccount).toHaveBeenCalledTimes(1)

    // The lock lifts once the derivation settles.
    await controller.deriveNewAccountFromMnemonic(walletKeyring as any)
    expect(keyringService.addNewAccount).toHaveBeenCalledTimes(2)
  })

  it('releases the derive lock when the derivation fails', async () => {
    const local = pendingQbitKeyring('pubkey-a', false)
    ;(keyringService.keyrings as any[]).push(local)
    vi.mocked(keyringService.addNewAccount).mockRejectedValueOnce(new Error('persist failed'))
    const walletKeyring = {
      index: 0,
      type: KeyringType.QbitHdKeyring,
      addressType: AddressType.P2MR,
      accounts: [{ address: 'qb1-local-anchor', pubkey: 'pubkey-a' }],
    }
    vi.spyOn(controller, 'getKeyrings').mockResolvedValue([walletKeyring as any])

    await expect(controller.deriveNewAccountFromMnemonic(walletKeyring as any)).rejects.toThrow(
      'persist failed'
    )

    await controller.deriveNewAccountFromMnemonic(walletKeyring as any)
    expect(keyringService.addNewAccount).toHaveBeenCalledTimes(2)
  })
})
