import { expect, type Locator, type Page } from '@playwright/test'

import { ExtensionPageObject } from './base-page'

export interface RecoveryReportSummary {
  accountsRestored: number
  network: string
}

export class RecoveryReportPage extends ExtensionPageObject {
  constructor(page: Page) {
    super(page)
  }

  get pageRoot(): Locator {
    return this.byTestId('restore-report-page')
  }

  async waitUntilReady(timeout = 10 * 60_000): Promise<void> {
    await expect(this.pageRoot).toBeVisible({ timeout })
    await expect(this.byTestId('restore-report')).toBeVisible()
  }

  async summary(timeout?: number): Promise<RecoveryReportSummary> {
    await this.waitUntilReady(timeout)
    const accountsText = (await this.byTestId('restore-report-accounts').innerText()).trim()
    const accountsRestored = Number(accountsText)
    if (!Number.isSafeInteger(accountsRestored) || accountsRestored < 1) {
      throw new Error(`restore report exposed an invalid account count: ${accountsText}`)
    }

    const network = (await this.byTestId('restore-report-network').innerText()).trim()
    if (!network) throw new Error('restore report did not identify its network')
    return { accountsRestored, network }
  }

  /** The report keeps to facts: no counter warning card. */
  async expectFactsOnly(): Promise<void> {
    await expect(this.pageRoot).toBeVisible()
    await expect(this.byTestId('restore-report-warning-counters')).toHaveCount(0)
  }

  /**
   * The report's concurrent-use notice, shown when the restore found activity
   * beyond the restored wallet's addresses.
   */
  async expectReportConcurrentUseNotice(shown: boolean): Promise<void> {
    // The wallet's hint is read after the report shows: wait for its answer.
    await expect(this.byTestId('restore-report-concurrent-checked')).toBeAttached()
    await expect(this.byTestId('restore-report-concurrent')).toHaveCount(shown ? 1 : 0)
  }

  get aboutRoot(): Locator {
    return this.byTestId('restore-about-page')
  }

  /** Continue on the report: the one page about restored wallets. */
  async continueToAboutRestoredWallets(): Promise<void> {
    await this.clickTestId('restore-report-continue')
    await expect(this.aboutRoot).toBeVisible()
  }

  /** Calm and neutral: nothing to tick, moving funds offered. */
  async expectAboutRestoredWallets(): Promise<void> {
    await expect(this.byTestId('restore-about')).toHaveText('About restored wallets')
    await expect(this.byTestId('restore-about-body')).toContainText(
      'after a restore that count is rebuilt from the blockchain'
    )
    await expect(this.aboutRoot.locator('input[type="checkbox"]')).toHaveCount(0)
    await expect(this.byTestId('restore-about-move-funds')).toBeVisible()
    await expect(this.byTestId('restore-about-move-funds-unavailable')).toHaveCount(0)
    await expect(this.byTestId('restore-about-later')).toBeVisible()
  }

  async expectNoConcurrentUseNotice(): Promise<void> {
    await expect(this.byTestId('restore-about-concurrent')).toHaveCount(0)
  }

  async isDiscoveryTruncated(): Promise<boolean> {
    return this.byTestId('restore-report-truncated').isVisible()
  }

  async hasNoActivityHint(): Promise<boolean> {
    return this.byTestId('restore-report-no-activity').isVisible()
  }

  async expectFloorsCompleted(): Promise<void> {
    await expect(this.byTestId('restore-report-floors-incomplete')).toHaveCount(0)
    await expect(this.byTestId('restore-retry-button')).toHaveCount(0)
  }

  async retryFloorScan(): Promise<void> {
    await this.clickTestId('restore-retry-button')
    await this.expectFloorsCompleted()
  }

  /** From the report, or from the page about restored wallets, to home. */
  async continueToWallet(): Promise<void> {
    if (!(await this.aboutRoot.isVisible())) {
      await this.continueToAboutRestoredWallets()
    }
    await this.clickTestId('restore-about-continue')
    await this.waitForHashRoute('/main')
  }
}
