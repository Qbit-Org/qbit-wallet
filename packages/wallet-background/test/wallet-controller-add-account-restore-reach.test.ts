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
// account past that. These run the real keyring service and preferences, over
// memory storage, with the explorer's address statistics stubbed. Nothing here
// signs, so the wallets, of up to 100 accounts, take stand-in keys: deriving
// the real ones takes most of a second for every ten.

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
  vi.spyOn(wallet as any, 'getQbitApiClient').mockReturnValue({ getAddressStats })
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

    vi.mocked(keyringService.addNewAccount).mockClear()
    const [full] = await wallet.getKeyrings()
    await recordUsed(full!, 99)
    await expectRefused(full!, 'add_account_limit_reached | 100')
    expect(getAddressStats).not.toHaveBeenCalled()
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
