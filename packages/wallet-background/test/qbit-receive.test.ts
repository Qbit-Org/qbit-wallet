import { describe, expect, it } from 'vitest'

import { discoverQbitActiveIndexes } from '../src/utils/qbit-api'
import {
  QBIT_RECEIVE_GAP_LIMIT,
  lastQbitRestoreIndex,
  planQbitReceiveIntent,
  type QbitReceiveAllocationAddress,
} from '../src/utils/qbit-receive'

function address(
  index: number,
  options: Partial<Omit<QbitReceiveAllocationAddress, 'index'>> = {}
): QbitReceiveAllocationAddress {
  return {
    index,
    issued: false,
    used: false,
    exhausted: false,
    ...options,
  }
}

describe('the last index a default restore reaches', () => {
  it.each([
    ['no activity', [], 19],
    ['one used index', [0], 20],
    ['the last index of the first window', [19], 39],
    ['indexes in any order', [25, 7], 45],
    ['a used index past a full gap', [0, 30], 20],
    ['a used index just within reach', [0, 20], 40],
    ['a used index just past the reach', [0, 21], 20],
    ['the 100-index cap', [10, 30, 50, 70, 90], 99],
    ['used indexes past the cap', [19, 39, 59, 79, 99, 110], 99],
  ])('%s', (_case, used, last) => {
    expect(lastQbitRestoreIndex(used)).toBe(last)
  })

  it('is where the restore scan itself stops', async () => {
    const counts = (count: number) => ({
      funded_txo_count: count,
      funded_txo_sum: count,
      spent_txo_count: 0,
      spent_txo_sum: 0,
      tx_count: count,
    })
    // Every pair of used indexes, and evenly spaced ones up to the cap.
    const patterns: number[][] = [[]]
    for (let low = 0; low < 105; low += 1) {
      for (let high = low; high < 105; high += 1) patterns.push([low, high])
    }
    for (let step = 1; step <= 25; step += 1) {
      patterns.push(Array.from({ length: Math.ceil(105 / step) }, (_, index) => index * step))
    }
    for (const pattern of patterns) {
      const used = new Set(pattern.map(index => `address-${index}`))
      const { scannedCount } = await discoverQbitActiveIndexes(
        {
          getAddressStats: async (address: string) => ({
            address,
            chain_stats: counts(used.has(address) ? 1 : 0),
            mempool_stats: counts(0),
          }),
        } as any,
        count => Array.from({ length: count }, (_, index) => `address-${index}`)
      )
      expect(lastQbitRestoreIndex(pattern), `used: ${pattern}`).toBe(scannedCount - 1)
    }
  })
})

describe('qbit receive gap planner', () => {
  it('adopts an existing unused index before activating another derivation', () => {
    expect(planQbitReceiveIntent([address(0)])).toMatchObject({
      nextIntent: { index: 0, activatesIndex: false },
    })
  })

  it('never selects used or exhausted addresses', () => {
    expect(
      planQbitReceiveIntent([
        address(0, { used: true }),
        address(1, { exhausted: true }),
        address(2),
      ])
    ).toMatchObject({ nextIntent: { index: 2, activatesIndex: false } })
  })

  it('stops after twenty unused intents when no activity has been observed', () => {
    const issued = Array.from({ length: QBIT_RECEIVE_GAP_LIMIT }, (_, index) =>
      address(index, { issued: true })
    )
    expect(planQbitReceiveIntent(issued)).toMatchObject({
      highestUsedIndex: -1,
      trailingUnusedCount: 20,
      remainingIntentCapacity: 0,
      nextIntent: null,
    })
  })

  it('advances the discoverable window when activity is observed', () => {
    const addresses = Array.from({ length: QBIT_RECEIVE_GAP_LIMIT }, (_, index) =>
      address(index, { issued: true, used: index === 0 })
    )
    expect(planQbitReceiveIntent(addresses)).toMatchObject({
      highestUsedIndex: 0,
      trailingUnusedCount: 19,
      remainingIntentCapacity: 1,
      nextIntent: { index: 20, activatesIndex: true },
    })
  })

  it('never selects a reserved index, derived or not, and counts it against the gap', () => {
    expect(planQbitReceiveIntent([address(0), address(1)], new Set([0, 2]))).toMatchObject({
      trailingUnusedCount: 3,
      remainingIntentCapacity: 17,
      nextIntent: { index: 1, activatesIndex: false },
    })
    expect(planQbitReceiveIntent([address(0)], new Set([0, 1]))).toMatchObject({
      nextIntent: { index: 2, activatesIndex: true },
    })
  })

  it('has no next intent once reservations fill the gap', () => {
    const reserved = new Set(Array.from({ length: QBIT_RECEIVE_GAP_LIMIT }, (_, index) => index))
    expect(planQbitReceiveIntent([address(0)], reserved)).toMatchObject({
      trailingUnusedCount: 20,
      remainingIntentCapacity: 0,
      nextIntent: null,
    })
  })

  it('uses restored gaps below the highest active index without widening the trailing gap', () => {
    expect(
      planQbitReceiveIntent([address(0, { used: true }), address(1), address(2, { used: true })])
    ).toMatchObject({
      highestUsedIndex: 2,
      nextIntent: { index: 1, activatesIndex: false },
    })
  })

  it('has no next intent past a full gap below a used index', () => {
    const addresses = Array.from({ length: 46 }, (_, index) =>
      address(index, { issued: true, used: index === 0 || index === 30 })
    )
    expect(planQbitReceiveIntent(addresses)).toMatchObject({
      highestUsedIndex: 30,
      lastDiscoverableIndex: 20,
      remainingIntentCapacity: 0,
      nextIntent: null,
    })
  })

  it('has no next intent past the last index a restore scans', () => {
    const addresses = Array.from({ length: 100 }, (_, index) =>
      address(index, { issued: true, used: true })
    )
    expect(planQbitReceiveIntent(addresses)).toMatchObject({
      lastDiscoverableIndex: 99,
      remainingIntentCapacity: 0,
      nextIntent: null,
    })
  })
})
