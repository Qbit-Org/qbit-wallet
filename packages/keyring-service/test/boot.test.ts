import { describe, expect, it } from 'vitest'

import { AddressType } from '@qbit/wallet-types'
import { KeyringService } from '../src/keyring-service'
import type { Encryptor } from '../src/types'

const password = 'boot-password'
const otherPassword = 'other-password'
const sampleMnemonic =
  'finish oppose decorate face calm tragic certain desk hour urge dinosaur mango'

class RecordingStorage {
  readonly values = new Map<string, any>()
  readonly keyringStateWrites: any[] = []

  async get(key: string): Promise<any> {
    const value = this.values.get(key)
    return value === undefined ? undefined : structuredClone(value)
  }

  async set(key: string, value: any): Promise<void> {
    const snapshot = structuredClone(value)
    this.values.set(key, snapshot)
    if (key === 'keyringState') {
      this.keyringStateWrites.push(snapshot)
    }
  }
}

class JsonEncryptor implements Encryptor {
  async encrypt(secret: string, data: any): Promise<string> {
    return JSON.stringify({ password: secret, data })
  }

  async decrypt(secret: string, encryptedData: string): Promise<any> {
    const parsed = JSON.parse(encryptedData)
    if (parsed.password !== secret) {
      throw new Error('bad password')
    }
    return parsed.data
  }
}

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
}

async function createService(storage = new RecordingStorage()) {
  const service = new KeyringService()
  await service.init({
    storage: storage as any,
    encryptor: new JsonEncryptor(),
    logger,
    t: (key: string) => key,
  })
  return { service, storage }
}

async function createWallet() {
  const { service, storage } = await createService()
  await service.boot(password)
  await service.createKeyringWithMnemonics(
    sampleMnemonic,
    "m/84'/0'/0'/0",
    '',
    AddressType.P2WPKH,
    1
  )
  return { service, storage }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve()
  }
}

describe('KeyringService.boot', () => {
  it('keeps a chosen password and generated phrase off disk until the first wallet is saved', async () => {
    const { service, storage } = await createService()
    await service.boot(password)
    await service.generatePreMnemonic(128)
    await flushMicrotasks()
    expect(service.isBooted()).toBe(true)
    expect(service.hasVault()).toBe(false)
    expect(storage.keyringStateWrites).toEqual([])
    const restarted = (await createService(storage)).service
    expect(restarted.isBooted()).toBe(false)
    expect(restarted.password).toBeNull()
    expect(restarted.memStore.getState().preMnemonics).toBe('')
  })

  it('saves the password verifier together with the first seed and unlocks after restart', async () => {
    const { service, storage } = await createWallet()
    await flushMicrotasks()
    expect(storage.keyringStateWrites.length).toBeGreaterThan(0)
    expect(storage.keyringStateWrites.every(state => state.booted && state.vault)).toBe(true)
    const restarted = (await createService(storage)).service
    await expect(restarted.submitPassword(password)).resolves.toMatchObject({ isUnlocked: true })
    expect(restarted.hasVault()).toBe(true)
    await expect(restarted.keyrings[0]!.serialize()).resolves.toMatchObject({ mnemonic: sampleMnemonic })
    expect(service.isBooted()).toBe(true)
  })

  it('does not turn a failed first wallet save or its empty rollback into a saved password', async () => {
    class FailingStorage extends RecordingStorage {
      fail = true
      async set(key: string, value: any) {
        if (key === 'keyringState' && this.fail) throw new Error('disk full')
        return super.set(key, value)
      }
    }
    const storage = new FailingStorage()
    const { service } = await createService(storage)
    await service.boot(password)
    const save = () => service.createKeyringWithMnemonics(sampleMnemonic, "m/84'/0'/0'/0", '', AddressType.P2WPKH, 1)
    await expect(save()).rejects.toThrow('disk full')
    expect(service.hasVault()).toBe(false)
    expect(service.keyrings).toHaveLength(0)
    expect(storage.keyringStateWrites).toEqual([])
    storage.fail = false
    await save()
    expect(service.hasVault()).toBe(true)
    const restarted = (await createService(storage)).service
    await expect(restarted.submitPassword(password)).resolves.toMatchObject({ isUnlocked: true })
  })

  it('ignores a legacy password-only record and lets a fresh password protect the first wallet', async () => {
    const storage = new RecordingStorage()
    storage.values.set('keyringState', {
      booted: await new JsonEncryptor().encrypt(password, 'old-boost'), boostValue: 'old-boost', vault: null,
    })
    const { service } = await createService(storage)
    expect(service.isBooted()).toBe(false)
    await service.boot(otherPassword)
    await service.createKeyringWithMnemonics(sampleMnemonic, "m/84'/0'/0'/0", '', AddressType.P2WPKH, 1)
    const restarted = (await createService(storage)).service
    await expect(restarted.verifyPassword(password)).resolves.toBe(false)
    await expect(restarted.submitPassword(otherPassword)).resolves.toMatchObject({ isUnlocked: true })
  })

  it('discards an abandoned session but never discards a completed wallet', async () => {
    const { service, storage } = await createService()
    await service.boot(password)
    await service.generatePreMnemonic(128)
    await service.discardPendingBoot()
    expect(service.password).toBeNull()
    expect(service.isBooted()).toBe(false)
    expect(service.memStore.getState().preMnemonics).toBe('')
    expect(storage.keyringStateWrites).toEqual([])
    await service.boot(otherPassword)
    await service.createKeyringWithMnemonics(sampleMnemonic, "m/84'/0'/0'/0", '', AddressType.P2WPKH, 1)
    await service.discardPendingBoot()
    expect(service.hasVault()).toBe(true)
    await expect(service.verifyPassword(otherPassword)).resolves.toBe(true)
  })

  it('refuses to boot over an existing vault and leaves all state untouched', async () => {
    const { service, storage } = await createWallet()
    await flushMicrotasks()
    const previousDurableState = structuredClone(storage.values.get('keyringState'))
    const previousStoreState = structuredClone(service.store.getState())
    const previousKeyring = service.keyrings[0]
    const writeCount = storage.keyringStateWrites.length

    await expect(service.boot(otherPassword)).rejects.toThrow('wallet_already_initialized')
    await flushMicrotasks()

    expect(storage.keyringStateWrites).toHaveLength(writeCount)
    expect(storage.values.get('keyringState')).toEqual(previousDurableState)
    expect(service.store.getState()).toEqual(previousStoreState)
    expect(service.password).toBe(password)
    expect(service.keyrings[0]).toBe(previousKeyring)

    const reopened = new KeyringService()
    await reopened.init({
      storage: storage as any,
      encryptor: new JsonEncryptor(),
      logger,
      t: (key: string) => key,
    })
    await expect(reopened.submitPassword(password)).resolves.toMatchObject({ isUnlocked: true })
    await expect(reopened.keyrings[0]!.serialize()).resolves.toMatchObject({
      mnemonic: sampleMnemonic,
    })
  })

  it('allows re-booting with a different password while no vault exists', async () => {
    const { service } = await createService()
    await service.boot(password)
    await expect(service.boot(otherPassword)).resolves.toBeUndefined()

    await expect(service.verifyPassword(otherPassword)).resolves.toBe(true)
    await expect(service.verifyPassword(password)).resolves.toBe(false)
    await service.createKeyringWithMnemonics(
      sampleMnemonic,
      "m/84'/0'/0'/0",
      '',
      AddressType.P2WPKH,
      1
    )
    expect(service.hasVault()).toBe(true)
  })

  it('allows booting again after a full reset', async () => {
    const { service } = await createWallet()
    await service.resetAllData()

    await expect(service.boot(otherPassword)).resolves.toBeUndefined()
    await service.createKeyringWithMnemonics(
      sampleMnemonic,
      "m/84'/0'/0'/0",
      '',
      AddressType.P2WPKH,
      1
    )
    await expect(service.verifyPassword(otherPassword)).resolves.toBe(true)
  })
})
