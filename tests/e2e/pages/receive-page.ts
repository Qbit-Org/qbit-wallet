import { expect, type Locator, type Page } from '@playwright/test'

import { ExtensionPageObject } from './base-page'
import { WalletHomePage } from './wallet-home-page'

// The screen badges only a budget that is running out and only a count that
// was rebuilt after a restore; a normal budget and a local count show nothing.
export type SignatureBudgetState = 'warning' | 'critical' | 'exhausted'
export type SignatureCounterProvenance = 'restored-floor'

export class ReceivePage extends ExtensionPageObject {
  constructor(page: Page) {
    super(page)
  }

  get currentAddressButton(): Locator {
    return this.page.locator('.receive-address-button')
  }

  async waitUntilReady(timeout?: number): Promise<void> {
    await this.waitForHashRoute('/wallet/receive')
    await expect(this.currentAddressButton).toBeVisible(
      timeout === undefined ? undefined : { timeout }
    )
    await expect(this.byTestId('receive-qr')).toBeVisible()
  }

  async currentAddress(timeout?: number): Promise<string> {
    await this.waitUntilReady(timeout)
    const address = await this.requiredAttribute(this.currentAddressButton, 'data-qbit-address')
    if (!/^qb(?:rt)?1[0-9a-z]+$/i.test(address)) {
      throw new Error(`receive page exposed an invalid Qbit address: ${address}`)
    }
    return address
  }

  /** Create and select an account through the account selector, then open Receive. */
  async rotateAddress(timeout?: number): Promise<{ previous: string; current: string }> {
    const previous = await this.currentAddress()
    await expect(this.byTestId('new-address')).toHaveCount(0)
    await this.page.goto(this.page.url().replace(/#.*$/, '#/main'))
    const home = new WalletHomePage(this.page)
    await home.waitUntilReady()
    const sheet = await home.openAccountSwitcher()
    const group = sheet.root.locator('[data-testid^="wallet-group-"]').filter({
      has: sheet.accountRow(previous),
    })
    const groupId = await this.requiredAttribute(group, 'data-testid')
    await sheet.addAccount(groupId.slice('wallet-group-'.length))
    await sheet.newAccountCreateButton.click()
    await expect(sheet.newAccountDialog).toHaveCount(
      0,
      timeout === undefined ? undefined : { timeout }
    )
    await sheet.waitUntilClosed()
    await home.openReceive()
    const current = await this.currentAddress(timeout)
    expect(current).not.toBe(previous)
    return { previous, current }
  }

  private async expandPreviousAddresses(): Promise<void> {
    const toggle = this.byTestId('previous-addresses-toggle')
    if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false') {
      await toggle.click()
    }
  }

  async previousAddresses(timeout?: number): Promise<string[]> {
    await this.waitUntilReady(timeout)
    await this.expandPreviousAddresses()
    const cards = this.page.locator('.receive-address-card[data-qbit-address]')
    const addresses: string[] = []
    for (let index = 0; index < (await cards.count()); index += 1) {
      addresses.push(await this.requiredAttribute(cards.nth(index), 'data-qbit-address'))
    }
    return addresses
  }

  async expectBudgetState(state: SignatureBudgetState): Promise<void> {
    await expect(this.byTestId(`budget-state-${state}`).first()).toBeVisible()
  }

  async expectCounterProvenance(provenance: SignatureCounterProvenance): Promise<void> {
    await expect(this.byTestId(`counter-provenance-${provenance}`).first()).toBeVisible()
  }

  async expectCurrentAddressUsed(): Promise<void> {
    await expect(this.page.locator('.receive-hero .receive-badge.used')).toBeVisible()
    await expect(this.byTestId('current-address-used-warning')).toBeVisible()
  }

  async expectPreviousAddressUsed(address: string): Promise<void> {
    await this.expandPreviousAddresses()
    const card = this.page.locator(`.receive-address-card[data-qbit-address="${address}"]`)
    await expect(card.locator('.receive-badge.used')).toBeVisible()
  }

  async expectNoSafetyWarnings(): Promise<void> {
    await expect(this.byTestId('activity-cached-warning')).toHaveCount(0)
    await expect(this.byTestId('floors-pending-warning')).toHaveCount(0)
    await expect(this.byTestId('concurrent-instance-warning')).toHaveCount(0)
    await expect(this.byTestId('gap-limit-warning')).toHaveCount(0)
  }
}
