import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QbitHdKeyring } from '@qbit/keyring-service/qbit-hd-keyring'
import { KeyringType } from '@qbit/keyring-service/types'
import { bgI18n, type WalletKeyring } from '@qbit/wallet-shared'
import { AddressType } from '@qbit/wallet-types'
import log from 'loglevel'
import { WalletController } from '../src/controllers/wallet'
import { keyringService, preferenceService } from '../src/services'

// A restore from the seed phrase scans from index 0 and stops after 20 unused
// addresses in a row, or at 100 addresses. Add Account must not create an
// account past that, unless one of the next 20 addresses has activity, or of
// the next 100 once the wallet has 100 accounts. These run the real keyring
// service and preferences, over memory storage, with the explorer's address
// statistics stubbed. Nothing here signs, so the wallets, of up to 100
// accounts, take stand-in keys: deriving the real ones takes most of a second
// for every ten.

class MemoryStorage {
  readonly values = new Map<string, any>()

  async get(key: string): Promise<any> {
    return this.values.get(key)
  }

  async set(key: string, value: any): Promise<void> {
    this.values.set(key, value)
  }
}

class JsonEncryptor {
  async encrypt(password: string, data: any): Promise<string> {
    return JSON.stringify({ password, data })
  }

  async decrypt(password: string, encryptedData: string): Promise<any> {
    const parsed = JSON.parse(encryptedData)
    if (parsed.password !== password) throw new Error('bad password')
    return parsed.data
  }
}

class DiskAdapter {
  disk = new Map<string, string>()

  async createPersistentProxy<T extends object>(name: string, template: T): Promise<T> {
    return { ...structuredClone(template), ...(await this.get(name)) }
  }

  async get(key: string): Promise<any> {
    const raw = this.disk.get(key)
    return raw === undefined ? undefined : JSON.parse(raw)
  }

  async set(key: string, value: any): Promise<void> {
    this.disk.set(key, JSON.stringify(value))
  }
}

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
const PASSWORD = 'password'
const MNEMONIC = 'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango'
const OTHER_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const QBIT_PATH = "m/87'/0'/0'/0"

let storage: MemoryStorage
let wallet: WalletController
/** Mainnet addresses the explorer shows activity on. */
let used: Set<string>
let getAddressStats: ReturnType<typeof vi.fn>

const counts = (count: number) => ({
  funded_txo_count: count,
  funded_txo_sum: count * 1000,
  spent_txo_count: 0,
  spent_txo_sum: 0,
  tx_count: count,
})

const raw = (index = 0) => keyringService.keyrings[index] as unknown as QbitHdKeyring

async function createWallet(accounts: number, mnemonic = MNEMONIC): Promise<WalletKeyring> {
  await wallet.createKeyringWithMnemonics(mnemonic, QBIT_PATH, '', AddressType.P2MR, accounts)
  return (await wallet.getKeyrings()).at(-1)!
}

const markUsed = (keyring: WalletKeyring, ...indexes: number[]) => {
  for (const index of indexes) used.add(keyring.accounts[index]!.p2mr!.addresses.mainnet)
}

const recordUsed = (keyring: WalletKeyring, ...indexes: number[]) =>
  keyringService.recordQbitReceiveActivity(keyring.accounts[0]!.pubkey, 'mainnet', indexes)

/** The mainnet address at an index of the wallet, which may have no account there. */
async function addressAt(index: number): Promise<string> {
  const derived = keyringService.createTmpKeyring(KeyringType.QbitHdKeyring, {
    mnemonic: MNEMONIC,
    activeIndexes: [index],
    hdPath: QBIT_PATH,
  }) as unknown as QbitHdKeyring
  return (await derived.getQbitAccounts())[0]!.addresses.mainnet
}

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(log, 'warn').mockImplementation(() => {})
  vi.spyOn(bgI18n, 't').mockImplementation((key, substitutions) =>
    [key, ...[substitutions ?? []].flat()].join(' | ')
  )
  await preferenceService.init({ storage: new DiskAdapter() as any, logger })
  storage = new MemoryStorage()
  await keyringService.init({
    storage: storage as any,
    encryptor: new JsonEncryptor(),
    logger,
    t: (key: string) => key,
    eventBus: { emit: vi.fn() } as any,
  })
  await keyringService.boot(PASSWORD)
  vi.spyOn(
    keyringService.getKeyringClassForType(KeyringType.QbitHdKeyring)!.prototype,
    '_derivePqcKey'
  ).mockImplementation(async function (this: QbitHdKeyring, index: number) {
    const seed = `${this.mnemonic} ${this.hdPath} ${index}`
    return {
      sk64: new Uint8Array(64),
      pk32: new Uint8Array(createHash('sha256').update(seed).digest()),
    }
  })
  wallet = new WalletController()
  used = new Set()
  getAddressStats = vi.fn(async (address: string) => ({
    address,
    chain_stats: counts(used.has(address) ? 1 : 0),
    mempool_stats: counts(0),
  }))
  vi.spyOn(wallet as any, 'getQbitApiClient').mockReturnValue({
    getAddressStats,
    // For the floor scan of a restored wallet, whose addresses spent nothing.
    getTipHash: async () => 'ab'.repeat(32),
    getAddressHistory: async () => ({ confirmed: [], mempool: [] }),
    getAddressMempoolTxs: async () => [],
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('no network')
    })
  )
  vi.spyOn(keyringService, 'addNewAccount')
  vi.spyOn(keyringService, 'rearmQbitRestoreFloorsForKeyring')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Add Account is refused with `message`, and the wallet and its vault stay as they were. */
async function expectRefused(keyring: WalletKeyring, message: string) {
  const vault = storage.values.get('keyringState')
  const selected = preferenceService.getCurrentAccount()
  await expect(wallet.deriveNewAccountFromMnemonic(keyring, 'Savings')).rejects.toThrow(message)
  expect(keyringService.addNewAccount).not.toHaveBeenCalled()
  expect(raw(keyring.index).activeIndexes).toHaveLength(keyring.accounts.length)
  expect(storage.values.get('keyringState')).toEqual(vault)
  expect(preferenceService.getCurrentAccount()).toEqual(selected)
}

describe('Add Account within the reach of a restore', () => {
  it('adds the 20th account of an unfunded wallet without a network request, and refuses the 21st', async () => {
    await wallet.deriveNewAccountFromMnemonic(await createWallet(19))
    expect(raw().activeIndexes).toHaveLength(20)
    expect(getAddressStats).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()

    vi.mocked(keyringService.addNewAccount).mockClear()
    const [full] = await wallet.getKeyrings()
    await expectRefused(full!, 'add_account_receive_first | Account 20')
  })

  it('goes on from recorded activity without a network request', async () => {
    const keyring = await createWallet(20)
    await recordUsed(keyring, 0)

    await wallet.deriveNewAccountFromMnemonic(keyring)

    expect(raw().activeIndexes).toHaveLength(21)
    expect(getAddressStats).not.toHaveBeenCalled()
  })

  it("reads the picked wallet's activity where the recorded activity is not enough", async () => {
    const picked = await createWallet(21)
    await recordUsed(picked, 0)
    markUsed(picked, 0, 1)
    // The current wallet is another one, with no activity.
    await createWallet(1, OTHER_MNEMONIC)

    await wallet.deriveNewAccountFromMnemonic(picked)
    expect(raw().activeIndexes).toHaveLength(22)
    expect(getAddressStats).toHaveBeenCalledTimes(21)

    vi.mocked(keyringService.addNewAccount).mockClear()
    const [full] = await wallet.getKeyrings()
    await expectRefused(full!, 'add_account_receive_first | Account 22')
  })

  it('does not count a used account that a restore does not reach', async () => {
    const keyring = await createWallet(46)
    await recordUsed(keyring, 0, 30)
    markUsed(keyring, 0, 30)

    // A restore stops at index 20, the 21st account, and never sees index 30.
    await expectRefused(keyring, 'add_account_receive_first | Account 21')

    // Receiving where the refusal says to is what lets the account be added.
    markUsed(keyring, 20)
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(47)
  })

  it('stops at the 100 addresses a restore scans', async () => {
    const keyring = await createWallet(99)
    await recordUsed(keyring, ...keyring.accounts.keys())
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(100)

    expect(getAddressStats).not.toHaveBeenCalled()

    vi.mocked(keyringService.addNewAccount).mockClear()
    const [full] = await wallet.getKeyrings()
    await recordUsed(full!, 99)
    await expectRefused(full!, 'add_account_limit_reached | 100 | 100')
  })

  // A restore that stopped at the limit says to add accounts for the rest, and
  // no payment moves the limit further.
  it.each([
    [125, true],
    [199, true],
    [200, false],
  ])(
    'looks at the next 100 addresses from 100 accounts on: activity at index %i, added: %s',
    async (index, added) => {
      const keyring = await createWallet(100)
      await recordUsed(keyring, 99)
      used.add(await addressAt(index))

      if (added) await wallet.deriveNewAccountFromMnemonic(keyring)
      else await expectRefused(keyring, 'add_account_limit_reached | 100 | 100')
      expect(raw().activeIndexes).toHaveLength(added ? 101 : 100)
      expect(raw().getIndexByAddress(await addressAt(index))).toBeNull()
    }
  )

  it('counts recorded activity the explorer omits', async () => {
    const keyring = await createWallet(41)
    await recordUsed(keyring, 0, 20)
    // The explorer lags: it shows index 40, and not index 20.
    markUsed(keyring, 0, 40)
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(42)
  })

  it('does not name an account with recorded activity the explorer omits', async () => {
    const keyring = await createWallet(41)
    await recordUsed(keyring, 0, 20)
    markUsed(keyring, 0)

    await expectRefused(keyring, 'add_account_receive_first | Account 41')
  })

  /** A migration of another wallet into `keyring`, with a plan paying each of `indexes`. */
  const planSweepsInto = async (keyring: WalletKeyring, indexes: number[]) => {
    await createWallet(1, OTHER_MNEMONIC)
    const { pubkey, p2mr } = keyring.accounts[0]!
    vi.spyOn(raw(1), 'getQbitRecoveryState').mockReturnValue({
      networks: {
        mainnet: {
          migration: {
            destinationPubkey: pubkey,
            destinationAddress: p2mr!.addresses.mainnet,
            plans: indexes.map(destinationIndex => ({ destinationIndex })),
          },
        },
      },
    } as any)
  }

  it('names an account whose address Receive offers', async () => {
    const keyring = await createWallet(20)
    // Accounts 18 to 20 wait for the funds of another wallet, and account 17
    // has no signatures left.
    await planSweepsInto(keyring, [17, 18, 19])
    const { signatureCounter } = keyring.accounts[16]!.p2mr!
    raw().pqcSignatureCounters[keyring.accounts[16]!.pubkey] = signatureCounter.limit
    ;(raw() as any)._index2account = {}
    keyringService.invalidateDisplayedKeyrings()

    await expectRefused(keyring, 'add_account_receive_first | Account 16')

    // Receiving there is enough for one more account.
    markUsed(keyring, 15)
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(21)
  })

  it('names no account when a migration pays every address that would help', async () => {
    const keyring = await createWallet(20)
    await planSweepsInto(keyring, [...keyring.accounts.keys()])

    await expectRefused(keyring, 'add_account_receive_unavailable')

    // The sweeps extend the reach themselves once they show.
    markUsed(keyring, 0)
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(21)
  })

  it('still reaches funds that a restore stopped before, and refuses again past them', async () => {
    // A restore of a wallet used at indexes 0 and 30 lists index 0 alone.
    const keyring = await createWallet(21)
    await recordUsed(keyring, 0)
    markUsed(keyring, 0)
    used.add(await addressAt(30))

    for (let accounts = 22; accounts <= 31; accounts += 1) {
      await wallet.deriveNewAccountFromMnemonic((await wallet.getKeyrings())[0]!)
      expect(raw().activeIndexes).toHaveLength(accounts)
      // The addresses only looked at stay unknown to the wallet's keyring.
      expect(raw().getIndexByAddress(await addressAt(accounts))).toBeNull()
    }

    vi.mocked(keyringService.addNewAccount).mockClear()
    const [reached] = await wallet.getKeyrings()
    expect(used).toContain(reached!.accounts[30]!.address)
    await expectRefused(reached!, 'add_account_receive_first | Account 21')
  })

  it.each([
    [40, true],
    [41, false],
  ])('looks at the next 20 addresses: activity at index %i, added: %s', async (index, added) => {
    const keyring = await createWallet(21)
    markUsed(keyring, 0)
    used.add(await addressAt(index))

    if (added) await wallet.deriveNewAccountFromMnemonic(keyring)
    else await expectRefused(keyring, 'add_account_receive_first | Account 21')
    expect(raw().activeIndexes).toHaveLength(added ? 22 : 21)
  })

  it('refuses when the next addresses cannot be read', async () => {
    const keyring = await createWallet(21)
    markUsed(keyring, 0)
    const read = getAddressStats.getMockImplementation()!
    const own = new Set(keyring.accounts.map(account => account.address))
    getAddressStats.mockImplementation(async address => {
      if (!own.has(address)) throw new Error('offline')
      return read(address)
    })

    await expectRefused(keyring, 'add_account_activity_check_failed')
  })

  it('refuses when the activity cannot be read', async () => {
    const keyring = await createWallet(20)
    getAddressStats.mockRejectedValue(new Error('offline'))

    await expectRefused(keyring, 'add_account_activity_check_failed')
  })
})

describe('Add Account on a restored wallet', () => {
  const createRestoredWallet = async (accounts: number) => {
    const keyring = await createWallet(accounts)
    raw().pqcRestoredFromMnemonic = true
    raw().pqcFloorsPending = false
    return keyring
  }

  it.each([
    ['past the reach', async () => {}, 'add_account_receive_first | Account 20'],
    [
      'with its activity unread',
      async () => {
        getAddressStats.mockRejectedValue(new Error('offline'))
      },
      'add_account_activity_check_failed',
    ],
  ])('leaves signing unlocked when it refuses an account %s', async (_case, prepare, message) => {
    const keyring = await createRestoredWallet(20)
    await prepare()

    await expectRefused(keyring, message)

    expect(keyringService.rearmQbitRestoreFloorsForKeyring).not.toHaveBeenCalled()
    expect(raw().pqcFloorsPending).toBe(false)
  })

  it.each([
    ['migrating', 20, 20],
    ['migrated', 20, 20],
    ['migrated', 100, 100],
  ] as const)(
    'does not ask to fund a wallet that is %s to a new one, with %i accounts',
    async (status, accounts, lookedAt) => {
      const keyring = await createRestoredWallet(accounts)
      vi.spyOn(raw(), 'effectiveQbitRecoveryStatus').mockReturnValue(status)

      await expectRefused(keyring, `add_account_funds_moved | ${lookedAt}`)
    }
  )

  // The lock is stored before the account is added, and only a scan lifts it.
  it.each([
    ['unlocks signing again', async () => {}, false],
    [
      'keeps signing locked while the scan fails',
      async () => {
        getAddressStats.mockRejectedValue(new Error('offline'))
      },
      true,
    ],
  ])('%s when an account cannot be stored', async (_case, prepare, locked) => {
    const keyring = await createRestoredWallet(5)
    const write = storage.set.bind(storage)
    vi.spyOn(storage, 'set').mockImplementation(async (key, value) => {
      // The write that adds the account, not the ones of the lock and the scan.
      if (raw().activeIndexes.length > 5) throw new Error('disk full')
      await write(key, value)
    })
    await prepare()

    await expect(wallet.deriveNewAccountFromMnemonic(keyring)).rejects.toThrow('disk full')

    expect(keyringService.rearmQbitRestoreFloorsForKeyring).toHaveBeenCalledTimes(1)
    expect(raw().activeIndexes).toHaveLength(5)
    expect(raw().pqcFloorsPending).toBe(locked)
    // What a restart would read is the same.
    const [stored] = JSON.parse(storage.values.get('keyringState').vault).data
    expect(stored.data.pqcFloorsPending === true).toBe(locked)
    expect(stored.data.activeIndexes).toHaveLength(5)
  })

  it('names no account while the signature scan is pending, as Receive offers none', async () => {
    const keyring = await createRestoredWallet(20)
    raw().pqcFloorsPending = true

    await expectRefused(keyring, 'add_account_receive_unavailable')

    // The pending scan does not keep an account within reach from being added.
    await recordUsed(keyring, 0)
    await wallet.deriveNewAccountFromMnemonic(keyring)
    expect(raw().activeIndexes).toHaveLength(21)
  })

  it('adds nothing and does not lock signing when the wallet locks during the check', async () => {
    const keyring = await createRestoredWallet(20)
    markUsed(keyring, 0)
    const read = getAddressStats.getMockImplementation()!
    let release!: () => void
    const held = new Promise<void>(resolve => {
      release = resolve
    })
    getAddressStats.mockImplementation(async address => {
      await held
      return read(address)
    })

    const vault = storage.values.get('keyringState')
    const deriving = wallet.deriveNewAccountFromMnemonic(keyring)
    const outcome = expect(deriving).rejects.toThrow()
    await vi.waitFor(() => expect(getAddressStats).toHaveBeenCalled())
    await wallet.lockWallet()
    release()
    await outcome

    expect(storage.values.get('keyringState')).toEqual(vault)
  })
})

it('stops looking further on once the wallet locks', async () => {
  const keyring = await createWallet(100)
  const read = getAddressStats.getMockImplementation()!
  let release!: () => void
  const held = new Promise<void>(resolve => {
    release = resolve
  })
  getAddressStats.mockImplementation(async address => {
    await held
    return read(address)
  })

  const outcome = expect(wallet.deriveNewAccountFromMnemonic(keyring)).rejects.toThrow()
  await vi.waitFor(() => expect(getAddressStats).toHaveBeenCalledTimes(20))
  await wallet.lockWallet()
  release()
  await outcome

  expect(getAddressStats).toHaveBeenCalledTimes(20)
})

it('holds other queued changes back until the account it checked is added', async () => {
  const keyring = await createWallet(20)
  markUsed(keyring, 0)
  let activeAtChange: number | undefined

  const deriving = wallet.deriveNewAccountFromMnemonic(keyring)
  // Network switches, unlocks and other wallets' changes wait on this queue.
  const change = (wallet as any).enqueueChainStateChange(async () => {
    activeAtChange = raw().activeIndexes.length
  })
  await Promise.all([deriving, change])

  expect(activeAtChange).toBe(21)
})
