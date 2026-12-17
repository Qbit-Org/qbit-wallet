import { expect, type Locator, type Page } from '@playwright/test'

import { AccountSwitcherSheet, shortAddress, type WalletTag } from './account-switcher-sheet'
import { ExtensionPageObject } from './base-page'

/** The networks the switcher offers, by chain type, with the name the switcher shows. */
const NETWORK_LABELS = {
  QBIT_MAINNET: 'Mainnet',
  QBIT_TESTNET4: 'Testnet4',
  QBIT_REGTEST: 'Regtest',
} as const

export type Network = keyof typeof NETWORK_LABELS

/** The eye the balance card shows while balances are hidden, as an image or as a mask. */
const BALANCE_HIDDEN_ICON = '[src*="balance-eyes-closed"], [style*="balance-eyes-closed"]'

export class WalletHomePage extends ExtensionPageObject {
  constructor(page: Page) {
    super(page)
  }

  get balanceCard(): Locator {
    return this.byTestId('wallet-balance-card')
  }

  get networkIndicator(): Locator {
    return this.byTestId('wallet-network')
  }

  async waitUntilReady(): Promise<void> {
    await this.waitForHashRoute('/main')
    await expect(this.byTestId('receive-button')).toBeVisible()
    await expect(this.balanceCard).toBeVisible()
  }

  async switchToRegtest(): Promise<void> {
    await this.switchNetwork('QBIT_REGTEST')
  }

  /** Switch through Settings, then return to Home on the selected network. */
  async switchNetwork(network: Network): Promise<void> {
    await this.waitUntilReady()
    const label = NETWORK_LABELS[network]
    if ((await this.networkLabel()) === label) return

    await this.openSettings()
    const switcher = this.byTestId('switch-network-bar')
    await switcher.click()
    await this.clickTestId(`chain-item-${network}`)
    await expect(switcher).toContainText(label)
    await this.clickTestId('tab-home')
    await this.waitUntilReady()
    await expect(this.networkIndicator).toHaveText(label)
  }

  async networkLabel(): Promise<string> {
    return (await this.networkIndicator.textContent())?.trim() ?? ''
  }

  async balanceText(): Promise<string> {
    await expect(this.balanceCard).toBeVisible()
    return (await this.balanceCard.innerText()).replace(/\s+/g, ' ').trim()
  }

  /**
   * The total the balance card shows, as it shows it: the amount with commas
   * and five decimals, without the unit ("0.25000", "1,234.56789",
   * "<0.00001"); "" while it shows none. The card sets the whole part and
   * the decimals apart, so they are joined. The exact amount a screen reader
   * reads after it has eight decimals, which this does not match.
   */
  async balanceAmount(): Promise<string> {
    await expect(this.balanceCard).toBeVisible()
    if ((await this.byTestId('balance-loading').count()) > 0) return ''
    if (!(await this.balanceFigure.count())) return ''
    const text = (await this.balanceFigure.innerText()).replace(/\s+/g, '')
    return text.match(/<0\.00001|\d{1,3}(?:,\d{3})*\.\d{5}(?!\d)/)?.[0] ?? ''
  }

  /** The balance card's total as it shows it, while it shows an amount. */
  get balanceFigure(): Locator {
    return this.balanceCard.getByTestId('wallet-balance-figure')
  }

  /**
   * The exact total the balance card gives on hover, with its eight decimals
   * and the unit ("0.25000000 QBT"). Fails while the card shows no amount
   * (loading, hidden, unknown).
   */
  async balanceExactAmount(): Promise<string> {
    await expect(this.balanceFigure).toBeVisible()
    const exact = await this.balanceFigure.getAttribute('title')
    if (!exact) throw new Error("the balance card's figure gives no exact amount")
    return exact
  }

  /**
   * Whether the balance card's breakdown (Available and Unavailable) is
   * open: closed until the user opens it, by a click on the card. Read from
   * the card's own state, so a card with nothing to break down (the load
   * error) still says what it would show.
   */
  async balanceDetailOpen(): Promise<boolean> {
    await expect(this.balanceCard).toBeVisible()
    return (await this.balanceCard.getAttribute('data-detail-open')) === 'true'
  }

  /** The balance card's eye, which hides or shows the balances. */
  get balanceVisibilityToggle(): Locator {
    return this.byTestId('balance-visibility-toggle')
  }

  /** Whether the balance card hides the balances, as its eye shows. */
  async balancesHidden(): Promise<boolean> {
    await expect(this.balanceVisibilityToggle).toBeVisible()
    return (await this.balanceVisibilityToggle.locator(BALANCE_HIDDEN_ICON).count()) > 0
  }

  /** Hides or shows the balances with the card's eye, unless they already are. */
  async setBalancesHidden(hidden: boolean): Promise<void> {
    if ((await this.balancesHidden()) !== hidden) await this.balanceVisibilityToggle.click()
    await expect(this.balanceVisibilityToggle.locator(BALANCE_HIDDEN_ICON)).toHaveCount(
      hidden ? 1 : 0
    )
  }

  async openReceive(): Promise<void> {
    await this.clickTestId('receive-button')
    await this.waitForHashRoute('/wallet/receive')
  }

  async openSend(): Promise<void> {
    await this.clickTestId('send-button')
    await this.waitForHashRoute('/wallet/tx/create')
  }

  async openHistory(): Promise<void> {
    await this.clickTestId('history-button')
    await this.waitForHashRoute('/wallet/history')
  }

  /** The account card: which wallet and account are open. A tap opens the account switcher. */
  get accountCard(): Locator {
    return this.byTestId('account-select')
  }

  /** The wallet name labels the group for assistive technology. */
  get cardWalletName(): Locator {
    return this.byTestId('account-select-wallet-name')
  }

  get cardAccountName(): Locator {
    return this.byTestId('account-select-account-name')
  }

  /** The card's short address, which copies the address when tapped. */
  get cardAddress(): Locator {
    return this.byTestId('account-select-copy')
  }

  get cardWalletTile(): Locator {
    return this.byTestId('account-select-wallet-tile')
  }

  cardTag(tag: WalletTag): Locator {
    return this.byTestId(`account-select-tag-${tag}`)
  }

  /**
   * The card shows wallet tags beside the account name. Include all matching
   * test ids so this also reports tags unknown to the page object.
   */
  async cardTags(): Promise<string[]> {
    const prefix = 'account-select-tag-'
    const testIds = await this.page
      .locator(`[data-testid^="${prefix}"]`)
      .evaluateAll(tags => tags.map(tag => tag.getAttribute('data-testid') ?? ''))
    return testIds.map(testId => testId.slice(prefix.length))
  }

  /**
   * Waits until the card shows this wallet, account and address, by their
   * text, which is the same in every locale.
   */
  async expectCurrentAccount(expected: {
    walletName?: string
    accountName?: string
    address?: string
  }): Promise<void> {
    if (expected.walletName !== undefined) {
      await expect(this.cardWalletName).toHaveText(expected.walletName)
    }
    if (expected.accountName !== undefined) {
      await expect(this.cardAccountName).toHaveText(expected.accountName)
    }
    if (expected.address !== undefined) {
      await expect(this.cardAddress).toHaveText(shortAddress(expected.address))
    }
  }

  /** Taps the account card, which opens the Switch Account sheet. */
  async openAccountSwitcher(): Promise<AccountSwitcherSheet> {
    await expect(this.accountCard).toBeVisible()
    await this.accountCard.click()
    const sheet = new AccountSwitcherSheet(this.page)
    await sheet.waitUntilOpen()
    return sheet
  }

  /** Selects the account at `address`, in any wallet: the card, then the account's row. */
  async switchAccount(address: string): Promise<void> {
    const sheet = await this.openAccountSwitcher()
    await sheet.selectAccount(address)
    await this.waitUntilReady()
    await this.expectCurrentAccount({ address })
  }

  /** "Add or import wallet" in the account switcher, which opens the new wallet screen. */
  async openAddWallet(): Promise<void> {
    const sheet = await this.openAccountSwitcher()
    await sheet.addOrImportWallet()
  }

  async openSettings(): Promise<void> {
    await this.clickTestId('wallet-menu-button')
    await this.clickTestId('wallet-menu-settings')
    await this.waitForHashRoute('/settings')
  }

  /** A seed-only restored wallet gets no recovery card on home. */
  async expectNoRecoveryCard(): Promise<void> {
    await expect(this.balanceCard).toBeVisible()
    await expect(this.byTestId('qbit-recovery-warning')).toHaveCount(0)
    await expect(this.byTestId('qbit-recovery-migrating')).toHaveCount(0)
    await expect(this.byTestId('qbit-recovery-archived')).toHaveCount(0)
  }

  /** "Move funds to a new wallet" in the wallet's menu in the account switcher. */
  async openRecoveryMigrationFromWalletMenu(keyringKey: string): Promise<void> {
    const sheet = await this.openAccountSwitcher()
    await sheet.chooseWalletMenuItem(keyringKey, 'move-funds')
    await this.waitForHashRoute('/wallet/qbit-recovery-migration')
  }

  async expectArchivedRecoveryWarning(): Promise<void> {
    await this.waitForHashRoute('/main')
    await expect(this.balanceCard).toBeVisible()
    await expect(this.byTestId('qbit-recovery-archived')).toBeVisible()
    await expect(this.byTestId('qbit-recovery-resume-button')).toBeVisible()
    // Archived wallets stay read-only for receiving but keep the send and
    // history actions so stranded or newly detected funds can be moved out.
    await expect(this.byTestId('receive-button')).toHaveCount(0)
    await expect(this.byTestId('send-button')).toBeVisible()
    await expect(this.byTestId('history-button')).toBeVisible()
  }
}
