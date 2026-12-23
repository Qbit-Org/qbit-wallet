import { beforeEach, describe, expect, it, vi } from 'vitest'

import { KeyringType } from '@qbit/keyring-service/types'
import type { Account, WalletKeyring } from '@qbit/wallet-shared'
import { ChainType } from '@qbit/wallet-types'
import { WalletController } from '../src/controllers/wallet'
import { keyringService, preferenceService, sessionService } from '../src/services'

vi.mock('../src/services', () => ({
  keyringService: {
    getQbitReceiveState: vi.fn(),
    recordQbitReceiveActivity: vi.fn(),
    setQbitReceiveIntent: vi.fn(),
    rearmQbitRestoreFloorsForKeyring: vi.fn(),
    restorePqcSignatureCounterFloors: vi.fn(),
    keyrings: [{ type: KeyringType.QbitHdKeyring }],
  },
  preferenceService: {
    getChainType: vi.fn(() => ChainType.QBIT_TESTNET4),
    getCurrentAccount: vi.fn(),
    setCurrentAccount: vi.fn(),
    setCurrentKeyringIndex: vi.fn(),
    persist: vi.fn(async () => undefined),
  },
  sessionService: { broadcastEvent: vi.fn() },
  contactBookService: {},
  permissionService: {},
}))

vi.mock('../src/services/approval', () => ({
  default: {},
}))

type Network = 'mainnet' | 'testnet4' | 'regtest'
type Ledger = { currentIndex: number | null; issuedIndexes: number[]; usedIndexes: number[] }

const LIMIT = 1 << 30

function account(
  index: number,
  state: 'normal' | 'warning' | 'critical' | 'exhausted' = 'normal',
  provenance: 'local' | 'restored-floor' = 'local',
  pubkeyPrefix = 'pub'
): Account {
  const remaining = state === 'exhausted' ? 0 : state === 'critical' ? 1 : LIMIT - index
  const count = LIMIT - remaining
  return {
    type: KeyringType.QbitHdKeyring,
    pubkey: `${pubkeyPrefix}-${index}`,
    address: `tq-${index}`,
    index,
    key: `keyring_0#${index}`,
    flag: 0,
    p2mr: {
      pubkey: `${pubkeyPrefix}-${index}`,
      path: `m/87'/1'/0'/0/${index}`,
      scriptPubKey: `script-${index}`,
      leafScript: `leaf-${index}`,
      addresses: {
        mainnet: `qb-${index}`,
        testnet4: `tq-${index}`,
        signet: `tqs-${index}`,
        regtest: `qbrt-${index}`,
      },
      hkdf: { account: 0, change: 0, index },
      signatureCounter: { count, limit: LIMIT, remaining, state, provenance },
    },
  }
}

function walletKeyring(accounts: Account[]): WalletKeyring {
  return {
    key: 'keyring_0',
    index: 0,
    type: KeyringType.QbitHdKeyring,
    addressType: 9,
    accounts,
    alianName: 'Qbit Wallet #1',
    hdPath: "m/87'/1'/0'/0",
  }
}

function emptyLedger(): Ledger {
  return { currentIndex: null, issuedIndexes: [], usedIndexes: [] }
}

describe('WalletController qbit receive intents', () => {
  let controller: WalletController
  let keyring: WalletKeyring
  let ledgers: Record<Network, Ledger>
  let activeAddresses: string[]
  let selectedAccount: Account | undefined

  beforeEach(() => {
    vi.clearAllMocks()
    controller = new WalletController()
    keyring = walletKeyring([account(0)])
    ledgers = {
      mainnet: emptyLedger(),
      testnet4: emptyLedger(),
      regtest: emptyLedger(),
    }
    activeAddresses = []
    selectedAccount = keyring.accounts[0]
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_TESTNET4)
    vi.mocked(preferenceService.getCurrentAccount).mockImplementation(() => selectedAccount as any)
    vi.mocked(preferenceService.setCurrentAccount).mockImplementation(accountValue => {
      selectedAccount = accountValue as Account
    })
    ;(keyringService.keyrings as any[]).splice(0, Infinity, {
      type: KeyringType.QbitHdKeyring,
      pqcFloorsPending: false,
      pqcConcurrentInstanceHint: false,
    })
    vi.spyOn(controller, 'getCurrentKeyring').mockImplementation(async () => keyring)
    // The wallet list holds the same wallet: both read the keyring service.
    vi.spyOn(controller, 'getKeyrings').mockImplementation(async () => [keyring])
    vi.spyOn(controller, 'findActiveAddressGroups').mockImplementation(async groups => [
      {
        type: groups[0]!.type,
        address_arr: [...activeAddresses],
        pubkey_arr: [],
        satoshis_arr: activeAddresses.map(() => 0),
      },
    ])
    vi.mocked(keyringService.getQbitReceiveState).mockImplementation(async (_anchor, network) => {
      const ledger = ledgers[network as Network]
      return {
        currentIndex: ledger.currentIndex,
        issuedIndexes: [...ledger.issuedIndexes],
        usedIndexes: [...ledger.usedIndexes],
      }
    })
    vi.mocked(keyringService.recordQbitReceiveActivity).mockImplementation(
      async (_anchor, network, indexes) => {
        const ledger = ledgers[network as Network]
        ledger.usedIndexes = [...new Set([...ledger.usedIndexes, ...indexes])].sort(
          (left, right) => left - right
        )
      }
    )
    vi.mocked(keyringService.setQbitReceiveIntent).mockImplementation(
      async (_anchor, network, index) => {
        const ledger = ledgers[network as Network]
        ledger.currentIndex = index
        if (!ledger.issuedIndexes.includes(index)) ledger.issuedIndexes.push(index)
        let target = keyring.accounts.find(item => item.p2mr?.hkdf.index === index)
        if (!target) {
          target = account(index)
          keyring.accounts.push(target)
        }
        return target.p2mr
      }
    )
  })

  it('does not create another address across repeated renders or visits', async () => {
    await controller.ensureQbitReceiveIntent()
    await controller.getQbitReceiveState()
    await controller.getQbitReceiveState()
    await controller.ensureQbitReceiveIntent()
    await controller.ensureQbitReceiveIntent()

    expect(keyringService.setQbitReceiveIntent).toHaveBeenCalledTimes(1)
    expect(ledgers.testnet4).toEqual({
      currentIndex: 0,
      issuedIndexes: [0],
      usedIndexes: [],
    })
  })

  it('does not expose, adopt, or create persisted intents when live activity cannot be checked', async () => {
    keyring.accounts.push(account(1))
    ledgers.testnet4 = { currentIndex: 1, issuedIndexes: [0, 1], usedIndexes: [] }
    selectedAccount = keyring.accounts[0]
    const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')
    vi.mocked(controller.findActiveAddressGroups).mockRejectedValue(new Error('offline'))

    const ensured = await controller.ensureQbitReceiveIntent()
    const loaded = await controller.getQbitReceiveState()

    for (const state of [ensured, loaded]) {
      expect(state).toMatchObject({
        current: null,
        previous: [],
        activityStatus: 'cached',
        gap: {
          highestUsedIndex: -1,
          trailingUnusedCount: 2,
          remainingIntentCapacity: 18,
          canCreate: false,
        },
      })
    }
    expect(selectKeyring).not.toHaveBeenCalled()
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    expect(ledgers.testnet4).toEqual({
      currentIndex: 1,
      issuedIndexes: [0, 1],
      usedIndexes: [],
    })
    await expect(controller.createQbitReceiveIntent()).rejects.toThrow('Live activity')
  })

  it('creates exactly one durable intent for each explicit New Address action', async () => {
    await controller.ensureQbitReceiveIntent()
    const before = vi.mocked(keyringService.setQbitReceiveIntent).mock.calls.length

    const state = await controller.createQbitReceiveIntent()

    expect(vi.mocked(keyringService.setQbitReceiveIntent).mock.calls.length - before).toBe(1)
    expect(state.current?.index).toBe(1)
    expect(state.previous.map(item => item.index)).toEqual([0])
    expect(ledgers.testnet4.issuedIndexes).toEqual([0, 1])
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
    // The switch is saved at once: nothing re-selects the new account later.
    expect(preferenceService.persist).toHaveBeenCalledTimes(1)
  })

  it('keeps the New Address switch when saving the selection fails', async () => {
    await controller.ensureQbitReceiveIntent()
    vi.mocked(preferenceService.persist).mockRejectedValueOnce(new Error('quota'))

    const state = await controller.createQbitReceiveIntent()

    expect(state.current?.index).toBe(1)
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
  })

  it('keeps showing the selected address, marked used, once live activity is observed', async () => {
    keyring.accounts.push(account(1))
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    activeAddresses = ['tq-0']
    const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')

    const first = await controller.ensureQbitReceiveIntent()
    const second = await controller.ensureQbitReceiveIntent()

    for (const state of [first, second]) {
      expect(state.current).toMatchObject({ index: 0, used: true })
      expect(state.gap.canCreate).toBe(true)
    }
    expect(keyringService.recordQbitReceiveActivity).toHaveBeenCalledTimes(1)
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    expect(selectKeyring).not.toHaveBeenCalled()
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)
  })

  it('keeps the selected account when the latest intent belongs to another account', async () => {
    keyring.accounts.push(account(1))
    ledgers.testnet4 = { currentIndex: 1, issuedIndexes: [0, 1], usedIndexes: [] }
    selectedAccount = keyring.accounts[0]
    const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current?.index).toBe(0)
    expect(state.previous.map(item => item.index)).toEqual([1])
    expect(selectKeyring).not.toHaveBeenCalled()
    expect(sessionService.broadcastEvent).not.toHaveBeenCalled()
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)
    // The ledger's current intent follows the unused address on screen.
    expect(ledgers.testnet4).toEqual({ currentIndex: 0, issuedIndexes: [0, 1], usedIndexes: [] })
  })

  it('records a selected unused address as issued the first time it is shown', async () => {
    keyring.accounts.push(account(1))
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    selectedAccount = keyring.accounts[1]

    const first = await controller.ensureQbitReceiveIntent()
    const second = await controller.ensureQbitReceiveIntent()

    expect(first.current?.index).toBe(1)
    expect(second.current?.index).toBe(1)
    expect(keyringService.setQbitReceiveIntent).toHaveBeenCalledTimes(1)
    expect(ledgers.testnet4).toEqual({ currentIndex: 1, issuedIndexes: [0, 1], usedIndexes: [] })
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
  })

  describe('when another popup changes the selection during an operation', () => {
    const noActivity = (type: number) => [
      { type, address_arr: [], pubkey_arr: [], satoshis_arr: [] },
    ]

    it('records nothing for an account left during the activity check', async () => {
      keyring.accounts.push(account(1))
      vi.mocked(controller.findActiveAddressGroups).mockImplementationOnce(async groups => {
        selectedAccount = keyring.accounts[1]
        return noActivity(groups[0]!.type)
      })

      await expect(controller.ensureQbitReceiveIntent()).rejects.toThrow('account changed')
      expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    })

    it("does not mistake getCurrentKeyring's repair of the selection for a change", async () => {
      selectedAccount = account(3, 'normal', 'local', 'stale')
      vi.mocked(controller.getCurrentKeyring).mockImplementationOnce(async () => {
        selectedAccount = keyring.accounts[0]
        return keyring
      })

      const state = await controller.ensureQbitReceiveIntent()

      expect(state.current?.index).toBe(0)
    })

    it.each(['ensureQbitReceiveIntent', 'getQbitReceiveState'] as const)(
      '%s does not answer for an account left during the activity check',
      async method => {
        keyring.accounts.push(account(1))
        ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
        vi.mocked(controller.findActiveAddressGroups).mockImplementationOnce(async groups => {
          selectedAccount = keyring.accounts[1]
          return noActivity(groups[0]!.type)
        })

        await expect(controller[method]()).rejects.toThrow('account changed')
        expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
      }
    )

    it('refuses to show a recorded address once another wallet is selected', async () => {
      const other = walletKeyring([account(0, 'normal', 'local', 'other')])
      vi.mocked(keyringService.setQbitReceiveIntent).mockImplementationOnce(
        async (_anchor, network, index) => {
          const ledger = ledgers[network as Network]
          ledger.currentIndex = index
          ledger.issuedIndexes.push(index)
          keyring = other
          selectedAccount = other.accounts[0]
          return other.accounts[0]!.p2mr
        }
      )

      await expect(controller.ensureQbitReceiveIntent()).rejects.toThrow('account changed')
    })

    it('New Address issues nothing for a wallet left during its activity check', async () => {
      ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
      const other = walletKeyring([account(0, 'normal', 'local', 'other')])
      const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')
      vi.mocked(controller.findActiveAddressGroups).mockImplementationOnce(async groups => {
        keyring = other
        selectedAccount = other.accounts[0]
        return noActivity(groups[0]!.type)
      })

      await expect(controller.createQbitReceiveIntent()).rejects.toThrow('account changed')
      expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
      expect(selectKeyring).not.toHaveBeenCalled()
      expect(selectedAccount?.pubkey).toBe('other-0')
    })

    it('New Address keeps a wallet selected while its intent is written', async () => {
      ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
      const other = walletKeyring([account(0, 'normal', 'local', 'other')])
      const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')
      vi.mocked(keyringService.setQbitReceiveIntent).mockImplementationOnce(
        async (_anchor, network, index) => {
          const ledger = ledgers[network as Network]
          ledger.currentIndex = index
          ledger.issuedIndexes.push(index)
          keyring.accounts.push(account(index))
          keyring = other
          selectedAccount = other.accounts[0]
          return account(index).p2mr
        }
      )

      await expect(controller.createQbitReceiveIntent()).rejects.toThrow('account changed')
      expect(selectKeyring).not.toHaveBeenCalled()
      expect(selectedAccount?.pubkey).toBe('other-0')
    })

    it('New Address does not switch to a wallet selected and left during its recheck', async () => {
      ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
      const original = keyring
      const originalAccount = selectedAccount
      const other = walletKeyring([
        account(0, 'normal', 'local', 'other'),
        account(1, 'normal', 'local', 'other'),
      ])
      const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')
      vi.mocked(keyringService.setQbitReceiveIntent).mockImplementationOnce(
        async (_anchor, network, index) => {
          const ledger = ledgers[network as Network]
          ledger.currentIndex = index
          ledger.issuedIndexes.push(index)
          keyring.accounts.push(account(index))
          keyring = other
          selectedAccount = other.accounts[0]
          return account(index).p2mr
        }
      )
      vi.mocked(controller.findActiveAddressGroups)
        .mockImplementationOnce(async groups => noActivity(groups[0]!.type))
        .mockImplementationOnce(async groups => {
          keyring = original
          selectedAccount = originalAccount
          return noActivity(groups[0]!.type)
        })

      await expect(controller.createQbitReceiveIntent()).rejects.toThrow('account changed')
      expect(selectKeyring).not.toHaveBeenCalled()
      expect(selectedAccount?.pubkey).toBe('pub-0')
    })

    it('New Address keeps an account selected during its recheck', async () => {
      keyring.accounts.push(account(1))
      ledgers.testnet4 = { currentIndex: 1, issuedIndexes: [0, 1], usedIndexes: [] }
      selectedAccount = keyring.accounts[1]
      const selectKeyring = vi.spyOn(controller as any, 'selectKeyring')
      vi.mocked(controller.findActiveAddressGroups)
        .mockImplementationOnce(async groups => noActivity(groups[0]!.type))
        .mockImplementationOnce(async groups => {
          selectedAccount = keyring.accounts[0]
          return noActivity(groups[0]!.type)
        })

      await expect(controller.createQbitReceiveIntent()).rejects.toThrow('account changed')
      expect(selectKeyring).not.toHaveBeenCalled()
      expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)
    })
  })

  describe('with a recovery migration paying this wallet', () => {
    const migrationPaying = (address: string, status: string) => ({
      getQbitRecoveryState: () => ({
        networks: {
          testnet4: { migration: { plans: [{ status, destinationAddress: address }] } },
        },
      }),
    })

    beforeEach(() => {
      keyring.accounts.push(account(1))
      ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0, 1], usedIndexes: [] }
      selectedAccount = keyring.accounts[1]
    })

    it.each(['prepared', 'signed', 'broadcast', 'confirmed'])(
      'does not offer or list an unused address a %s plan pays',
      async status => {
        ;(keyringService.keyrings as any[]).push(migrationPaying('tq-1', status))

        const state = await controller.ensureQbitReceiveIntent()

        expect(state.current).toBeNull()
        expect(state.previous.map(item => item.address)).not.toContain('tq-1')
        expect(state.gap.canCreate).toBe(true)
        expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
        expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
      }
    )

    it('shows the address as used once the sweep has reached it', async () => {
      ;(keyringService.keyrings as any[]).push(migrationPaying('tq-1', 'broadcast'))
      activeAddresses = ['tq-1']

      const state = await controller.ensureQbitReceiveIntent()

      expect(state.current).toMatchObject({ index: 1, used: true })
    })

    it('keeps offering an address the migration does not pay', async () => {
      ;(keyringService.keyrings as any[]).push(migrationPaying('tq-0', 'prepared'))

      const state = await controller.ensureQbitReceiveIntent()

      expect(state.current?.index).toBe(1)
      expect(state.previous.map(item => item.address)).not.toContain('tq-0')
    })
  })

  describe("with a recovery migration whose reservations this wallet's ledger lacks", () => {
    // The destination ledger has not recorded the indexes these plans pay: the
    // destination wallet was removed and its seed imported again, or a
    // version-1 plan paid the anchor.
    const migrationInto = (
      anchorPubkey: string,
      anchorAddress: string,
      plans: { destinationAddress: string; destinationIndex?: number }[]
    ) => ({
      getQbitRecoveryState: () => ({
        networks: {
          testnet4: {
            migration: {
              destinationPubkey: anchorPubkey,
              destinationAddress: anchorAddress,
              plans: plans.map(plan => ({ status: 'prepared', ...plan })),
            },
          },
        },
      }),
    })

    it('New Address skips the indexes a re-imported wallet has not derived yet', async () => {
      ;(keyringService.keyrings as any[]).push(
        migrationInto('pub-0', 'tq-0', [
          { destinationAddress: 'tq-0', destinationIndex: 0 },
          { destinationAddress: 'tq-1', destinationIndex: 1 },
        ])
      )

      const shown = await controller.ensureQbitReceiveIntent()

      expect(shown.current).toBeNull()
      expect(shown.gap.canCreate).toBe(true)

      const created = await controller.createQbitReceiveIntent()

      expect(vi.mocked(keyringService.setQbitReceiveIntent).mock.calls).toEqual([
        [expect.any(String), 'testnet4', 2],
      ])
      expect(created.current).toMatchObject({ index: 2, used: false })
      expect(selectedAccount?.p2mr?.hkdf.index).toBe(2)
      expect(ledgers.testnet4).toEqual({ currentIndex: 2, issuedIndexes: [2], usedIndexes: [] })
    })

    it('New Address skips the anchor a version-1 plan pays', async () => {
      ;(keyringService.keyrings as any[]).push(
        migrationInto('pub-0', 'tq-0', [{ destinationAddress: 'tq-0' }])
      )

      const created = await controller.createQbitReceiveIntent()

      expect(vi.mocked(keyringService.setQbitReceiveIntent).mock.calls).toEqual([
        [expect.any(String), 'testnet4', 1],
      ])
      expect(created.current).toMatchObject({ index: 1, used: false })
      expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
      expect(ledgers.testnet4).toEqual({ currentIndex: 1, issuedIndexes: [1], usedIndexes: [] })
    })

    it('reports the gap limit when the reservations fill the restore gap', async () => {
      ;(keyringService.keyrings as any[]).push(
        migrationInto(
          'pub-0',
          'tq-0',
          Array.from({ length: 20 }, (_, index) => ({
            destinationAddress: `tq-${index}`,
            destinationIndex: index,
          }))
        )
      )

      const shown = await controller.ensureQbitReceiveIntent()

      expect(shown.current).toBeNull()
      expect(shown.gap).toMatchObject({ canCreate: false, remainingIntentCapacity: 0 })
      await expect(controller.createQbitReceiveIntent()).rejects.toThrow('gap limit (20)')
      expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
      expect(ledgers.testnet4).toEqual(emptyLedger())
    })

    it("does not reserve this wallet's indexes for another wallet's migration", async () => {
      ;(keyringService.keyrings as any[]).push(
        migrationInto('other-0', 'other-tq-0', [
          { destinationAddress: 'other-tq-0', destinationIndex: 0 },
          { destinationAddress: 'other-tq-1', destinationIndex: 1 },
        ])
      )

      const shown = await controller.ensureQbitReceiveIntent()
      const created = await controller.createQbitReceiveIntent()

      expect(shown.current?.index).toBe(0)
      expect(created.current?.index).toBe(1)
    })
  })

  it('does not offer an address past a gap that hides a used one from a restore', async () => {
    // Indexes 1 to 20 are unused, so a restore stops at 20 and finds neither
    // index 30, although it is used, nor index 45.
    keyring = walletKeyring(Array.from({ length: 46 }, (_, index) => account(index)))
    selectedAccount = keyring.accounts[45]
    activeAddresses = ['tq-0', 'tq-30']

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current).toBeNull()
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
  })

  it('neither offers nor lists an unused address past the reach of a restore, though issued', async () => {
    keyring = walletKeyring(Array.from({ length: 46 }, (_, index) => account(index)))
    selectedAccount = keyring.accounts[45]
    ledgers.testnet4 = { currentIndex: 45, issuedIndexes: [5, 20, 21, 45], usedIndexes: [] }
    activeAddresses = ['tq-0', 'tq-30']

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current).toBeNull()
    // Index 30 has activity already, so it stays listed.
    expect(state.previous.map(address => address.index)).toEqual([30, 20, 5, 0])
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
  })

  it('does not offer a never-issued selected address past the restore gap', async () => {
    keyring = walletKeyring(Array.from({ length: 21 }, (_, index) => account(index)))
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    selectedAccount = keyring.accounts[20]

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current).toBeNull()
    expect(state.gap.canCreate).toBe(true)
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(20)
  })

  it('records pre-existing activity on a newly activated index before exposing it', async () => {
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    activeAddresses = ['tq-0', 'tq-1']

    await expect(controller.createQbitReceiveIntent()).rejects.toThrow('already has activity')

    expect(keyringService.setQbitReceiveIntent).toHaveBeenCalledWith(
      expect.anything(),
      'testnet4',
      1
    )
    // The address activated for the new intent already carried history (for
    // example from another copy of the restored seed using the next index),
    // so it lands in usedIndexes instead of being offered as safe, and the
    // wallet stays on the selected account.
    expect(ledgers.testnet4.usedIndexes).toEqual([0, 1])
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)

    const next = await controller.createQbitReceiveIntent()

    expect(next.current).toMatchObject({ index: 2, used: false })
    expect(next.previous).toContainEqual(expect.objectContaining({ index: 1, used: true }))
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(2)
  })

  it('does not present a newly activated index as live-verified when the recheck fails', async () => {
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    activeAddresses = ['tq-0']
    vi.mocked(controller.findActiveAddressGroups)
      .mockImplementationOnce(async groups => [
        { type: groups[0]!.type, address_arr: ['tq-0'], pubkey_arr: [], satoshis_arr: [0] },
      ])
      .mockRejectedValueOnce(new Error('offline'))

    const state = await controller.createQbitReceiveIntent()

    expect(keyringService.setQbitReceiveIntent).toHaveBeenCalledWith(
      expect.anything(),
      'testnet4',
      1
    )
    expect(state).toMatchObject({ current: null, activityStatus: 'cached' })
    // Adoption is gated on a live-verified current address, so the failed
    // recheck must leave the wallet on its previous account.
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)
  })

  it('never offers an exhausted selected address, and New Address moves off it', async () => {
    keyring = walletKeyring([account(0, 'exhausted'), account(1, 'normal')])
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    selectedAccount = keyring.accounts[0]

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current).toBeNull()
    expect(state.gap.canCreate).toBe(true)
    expect(state.previous).toContainEqual(
      expect.objectContaining({
        index: 0,
        signatureCounter: expect.objectContaining({ state: 'exhausted', remaining: 0 }),
      })
    )
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(0)

    const created = await controller.createQbitReceiveIntent()

    expect(created.current).toMatchObject({ index: 1 })
    expect(selectedAccount?.p2mr?.hkdf.index).toBe(1)
  })

  it('offers no receive address while restored counter floors are pending', async () => {
    ;(keyringService.keyrings as any[])[0].pqcFloorsPending = true

    const state = await controller.ensureQbitReceiveIntent()

    expect(state).toMatchObject({ current: null, previous: [], floorsPending: true })
    expect(state.gap.canCreate).toBe(false)
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
    await expect(controller.createQbitReceiveIntent()).rejects.toThrow('Counter reconstruction')
  })

  it('returns no suggestion and refuses explicit rotation at the gap-limit boundary', async () => {
    keyring = walletKeyring(Array.from({ length: 20 }, (_, index) => account(index)))
    ledgers.testnet4 = {
      currentIndex: 19,
      issuedIndexes: Array.from({ length: 20 }, (_, index) => index),
      usedIndexes: [],
    }
    selectedAccount = keyring.accounts[19]

    const stable = await controller.ensureQbitReceiveIntent()
    expect(stable.current?.index).toBe(19)
    expect(stable.gap).toMatchObject({ canCreate: false, trailingUnusedCount: 20 })

    await expect(controller.createQbitReceiveIntent()).rejects.toThrow('gap limit (20)')
    expect(keyringService.setQbitReceiveIntent).not.toHaveBeenCalled()
  })

  it('rediscovers restored activity and shows the selected unused address', async () => {
    keyring = walletKeyring([account(0), account(1), account(2, 'warning', 'restored-floor')])
    activeAddresses = ['tq-2']

    const state = await controller.ensureQbitReceiveIntent()

    expect(state.current?.index).toBe(0)
    expect(state.previous).toContainEqual(expect.objectContaining({ index: 2, used: true }))
    expect(ledgers.testnet4).toEqual({
      currentIndex: 0,
      issuedIndexes: [0],
      usedIndexes: [2],
    })
    expect(keyring.accounts).toHaveLength(3)
  })

  it('keeps exact receive ledgers scoped while switching networks', async () => {
    await controller.ensureQbitReceiveIntent()
    vi.mocked(preferenceService.getChainType).mockReturnValue(ChainType.QBIT_MAINNET)

    const mainnet = await controller.ensureQbitReceiveIntent()

    expect(mainnet.network).toBe('mainnet')
    expect(mainnet.current?.address).toBe('qb-0')
    expect(ledgers.mainnet.issuedIndexes).toEqual([0])
    expect(ledgers.testnet4.issuedIndexes).toEqual([0])
    expect(vi.mocked(keyringService.setQbitReceiveIntent).mock.calls).toEqual([
      [expect.any(String), 'testnet4', 0],
      [expect.any(String), 'mainnet', 0],
    ])
  })

  it('re-arms and rescans restored floors when an intent activates a new index', async () => {
    const rawKeyring = (keyringService.keyrings as any[])[0]
    rawKeyring.pqcRestoredFromMnemonic = true
    rawKeyring.getAccounts = vi.fn(async () => ['pub-0'])
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      rawKeyring.pqcFloorsPending = true
      return true
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockImplementation(async () => {
      rawKeyring.pqcFloorsPending = false
      return { floors: [], gapIndexesWithActivity: [], possibleConcurrentInstance: false } as any
    })

    const state = await controller.createQbitReceiveIntent()

    expect(keyringService.rearmQbitRestoreFloorsForKeyring).toHaveBeenCalledWith('tq-0')
    expect(keyringService.restorePqcSignatureCounterFloors).toHaveBeenCalledWith(
      'pub-0',
      expect.any(Function),
      undefined
    )
    // The sign-lock lands with the activation and the covering scan lifts it
    // before the new address is exposed to the caller.
    const [intentOrder] = vi.mocked(keyringService.setQbitReceiveIntent).mock.invocationCallOrder
    const [rearmOrder] = vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mock
      .invocationCallOrder
    const [scanOrder] = vi.mocked(keyringService.restorePqcSignatureCounterFloors).mock
      .invocationCallOrder
    expect(intentOrder).toBeLessThan(rearmOrder!)
    expect(rearmOrder).toBeLessThan(scanOrder!)
    expect(state.floorsPending).toBe(false)
    expect(state.current?.index).toBe(1)
  })

  it('does not rescan floors when a restored keyring reuses an existing index', async () => {
    const rawKeyring = (keyringService.keyrings as any[])[0]
    rawKeyring.pqcRestoredFromMnemonic = true

    const state = await controller.createQbitReceiveIntent()

    expect(state.current?.index).toBe(0)
    expect(keyringService.setQbitReceiveIntent).toHaveBeenCalledTimes(1)
    expect(keyringService.rearmQbitRestoreFloorsForKeyring).not.toHaveBeenCalled()
    expect(keyringService.restorePqcSignatureCounterFloors).not.toHaveBeenCalled()
  })

  it('keeps an activated index sign-locked when the covering floor scan fails', async () => {
    const rawKeyring = (keyringService.keyrings as any[])[0]
    rawKeyring.pqcRestoredFromMnemonic = true
    rawKeyring.getAccounts = vi.fn(async () => ['pub-0'])
    ledgers.testnet4 = { currentIndex: 0, issuedIndexes: [0], usedIndexes: [] }
    vi.mocked(keyringService.rearmQbitRestoreFloorsForKeyring).mockImplementation(async () => {
      rawKeyring.pqcFloorsPending = true
      return true
    })
    vi.mocked(keyringService.restorePqcSignatureCounterFloors).mockRejectedValue(
      new Error('history unavailable')
    )

    await expect(controller.createQbitReceiveIntent()).rejects.toThrow('history unavailable')

    expect(rawKeyring.pqcFloorsPending).toBe(true)
    const state = await controller.getQbitReceiveState()
    expect(state).toMatchObject({ current: null, previous: [], floorsPending: true })
    expect(state.gap.canCreate).toBe(false)
  })

  it('preserves all four budget states and both provenance values', async () => {
    keyring = walletKeyring([
      account(0, 'normal', 'local'),
      account(1, 'warning', 'restored-floor'),
      account(2, 'critical', 'local'),
      account(3, 'exhausted', 'restored-floor'),
    ])
    ledgers.testnet4 = {
      currentIndex: 0,
      issuedIndexes: [0, 1, 2, 3],
      usedIndexes: [],
    }

    const state = await controller.getQbitReceiveState()
    const counters = [state.current!, ...state.previous]
      .sort((left, right) => left.index - right.index)
      .map(item => item.signatureCounter)

    expect(counters.map(counter => counter.state)).toEqual([
      'normal',
      'warning',
      'critical',
      'exhausted',
    ])
    expect(counters.map(counter => counter.provenance)).toEqual([
      'local',
      'restored-floor',
      'local',
      'restored-floor',
    ])
  })
})
