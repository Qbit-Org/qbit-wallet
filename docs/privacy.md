# Qbit Wallet privacy and network behavior

Last reviewed against the production source on 2026-09-04. The local-storage, audit-scope and reporting sections were rechecked on 2026-10-23. The "Account switcher balances" section was added on 2026-11-16, checked against the source of that change only. The "Buy tab" section, and what the other sections say of the Buy tab, were added on 2026-12-23, checked against the source of the Buy tab only. The "Latest-version check" section, and what the other sections say of that check, were added on 2026-12-14 and rechecked against the merged source on 2026-12-23.

This is an engineering description of what the browser extension does today. It is not a promise that a website, browser, extension store, chain API, explorer, or other service outside this repository follows the same practices.

## Summary

Qbit Wallet does not send analytics, crash reports, device identifiers, wallet-identifier telemetry headers, remote notification read receipts, or website-safety queries. It sends no install pings, apart from one request a day for a public document on qbit.org that names the latest released version (see "Latest-version check" below): that request carries no wallet data and not the installed version, and besides the IP address it shows qbit.org only the headers the browser adds, which in one case include the extension's id. Wallet configuration and website-safety policy are bundled with each extension release.

The wallet still needs network access for chain data and transaction broadcast, and the Buy tab contacts qbit.org for a market price and for quotes. All of these requests expose ordinary network metadata, including the user's IP address, to the operator of the endpoint they go to. A request to the chain API may also carry address, transaction, outpoint, public-key, recipient, amount, fee, or raw-transaction data when required by the requested wallet action. A quote request to qbit.org carries the amount typed on the Buy tab and the coin or bridge direction chosen there, and nothing else from the wallet. Seed phrases, private keys, the wallet password, and signing keys are not sent to any of those endpoints.

## Automatic network destinations

The production chain matrix is defined in `packages/wallet-shared/src/constants/common.ts`.

| Network | Chain API base | Explorer base |
| --- | --- | --- |
| Qbit Mainnet | `https://mempool.qbit.org/api` | `https://mempool.qbit.org` |
| Qbit Testnet4 | `https://mempool-testnet.qbit.org/api` | `https://mempool-testnet.qbit.org` |
| Qbit Regtest | `http://127.0.0.1:3002` (optional, off by default; see below) | None |

Two features have a destination of their own, the same on every network:

| Feature | Endpoints |
| --- | --- |
| Buy tab (see below) | `https://qbit.org/wallet/buy.json` and `https://qbit.org/wallet/quote.json` |
| Latest-version check (see below) | `https://qbit.org/wallet/version.json` |

The repository configures Mainnet at `mempool.qbit.org`, Testnet4 at `mempool-testnet.qbit.org` and the Buy tab and the latest-version check at `qbit.org`, but does not establish the legal operator, production logging, or retention policy for any of these destinations. That is a deployment-level privacy uncertainty and must be resolved separately from the client-side controls documented here.

Normal automatic wallet requests stay below the selected chain API base, except the Buy tab's two and the latest-version check's one, which go to qbit.org (see below). Those below the chain API base include the requests needed for balances, UTXOs, history, fee estimates, transaction status, block data used by the UI, and transaction broadcast. Mainnet and Testnet4 use the configured mempool-qbit API; Regtest uses the loopback Esplora API, and only after the optional local connection has been enabled (see below).

Explorer URLs are opened only after a user action, such as viewing an address, block, or transaction. The identifier being viewed is part of the explorer URL.

### Buy tab

While the Buy tab is open, the wallet is unlocked and the page is visible, the wallet page itself sends two kinds of request to qbit.org. Neither waits for a click, and both are sent whatever network is selected, Testnet4 and Regtest included.

- **Market price:** `GET https://qbit.org/wallet/buy.json`, as the tab opens, again one minute after the previous request ended, and whenever the page becomes visible again. The request carries no data: no parameter and no body.
- **Quote:** `POST https://qbit.org/wallet/quote.json`, only once a valid amount above zero is typed. It is sent 550 milliseconds after the last change of the amount, the coin, the bridge direction or the Swap and Bridge selection, again 30 seconds after the previous request ended, and 550 milliseconds after the page becomes visible again. Its JSON body has two fields: `amount`, the amount typed, and either `coin`, the code of the coin to pay with and its network, such as `usdc-ethereum`, or `direction`, `withdraw` or `deposit`, for the bridge.

Neither request carries a wallet address, public key, balance, account or device identifier, or the selected network. Both are sent without cookies or other credentials and without a referrer, are not cached, and fail instead of following a redirect. The browser adds its normal headers, which can include an `Origin` that names the extension. qbit.org therefore sees the user's IP address, when the Buy tab is open, and the amounts and coins or directions asked about, also those the user only typed in passing. A price request is given up after 8 seconds and a quote request after 10. Leaving the tab, hiding the page or locking the wallet cancels the request in flight and stops further ones; a request already sent may still reach qbit.org. The prices, quotes and typed amounts stay in the memory of the open page and are never written to storage.

Of qbit.org, the extension-page CSP names these two URLs and the latest-version document below, and nothing else, and the manifest asks for no host permission for it.

### Latest-version check

Besides the chain API, the background makes one other automatic request: `GET https://qbit.org/wallet/version.json` (`LATEST_VERSION_URL` in `packages/wallet-shared/src/constants/common.ts`), to learn the latest released version of the extension and offer the update on the home screen (`LatestVersionService` in `@qbit/wallet-background`).

- **When**: 30 to 60 seconds after the background starts, then once a day (24 hours plus up to one hour). After a request that gets no answer, the next goes 2, 4, 8 and then 16 hours later, then daily again, so no more than four go in a day. The time of each request is stored before it goes, so a background that restarts does not ask again early. Reset Wallet erases that record with the other preferences, so the next start of the background asks once more.
- **What it sends**: a plain GET with no query string, no header of the wallet's own, no cookies or other credentials, no referrer, and no cached copy used. It carries nothing about the wallet, its accounts, addresses or network, or the installed version. The browser adds its standard headers: `User-Agent`, `Accept`, `Accept-Language` (the browser's language preference), `Accept-Encoding`, `Pragma: no-cache` and `Cache-Control: no-cache` (because no cached copy is used), and `Sec-Fetch-Site`, `Sec-Fetch-Mode: cors` and `Sec-Fetch-Dest: empty`. While the wallet's site access in Chrome covers qbit.org, as it does once installed (its content script runs on all sites), the request goes with `Sec-Fetch-Site: none` and no `Origin` header. When the user restricts the wallet's site access so that it does not cover qbit.org, Chrome sends it as a cross-origin request, with `Sec-Fetch-Site: cross-site` and `Origin: chrome-extension://<extension id>`. That id is the same for every installation from the Chrome Web Store: it tells qbit.org that the request comes from Qbit Wallet, not from which installation. A build loaded unpacked or from a ZIP, in developer mode, has an id derived from the folder it was loaded from, which stays the same for that installation, so its daily requests can be linked to one another across IP addresses. These are the headers a loopback HTTPS server received from Chrome for Testing 149 on 2026-12-15, in both cases; another Chrome version may add or drop standard headers. As for any request, the operator of qbit.org also sees the IP address and the time, and the daily request shows that an installation is running there.
- **What it reads**: one version number, `x.y.z`, from a JSON document with `"schema": 1`. Anything else, a redirect, an error status, a body over 4 KB or no answer within 10 seconds, counts as no answer and is not shown to the user. Whether that version is newer than the installed one is worked out on the device. The banner's words and the page its Update button opens are in the extension; the document carries no text or URL. The button opens Qbit Wallet's Chrome Web Store listing (`CHROME_WEB_STORE_LISTING_URL`, `https://chromewebstore.google.com/detail/qbit-wallet/cokokejgpemlpcpgkogdefcifipdpbhm`), on an origin qbit.org does not control, so whoever controls qbit.org cannot choose the page it opens.
- **Why**: the browser updates extensions on its own schedule. The banner says that a release is out and links to the store listing; the update itself is still left to the browser's extension-store mechanism.

### Account switcher balances

Opening the account switcher asks the chain API of the active network for the address statistics of every account of every wallet the switcher lists, including the accounts a search hides. A wallet whose accounts cannot be listed is skipped, and so is every address that is not a P2MR address of the active network, such as the Bitcoin-style addresses of a developer-mode read-only wallet: those accounts show `--` and are never sent to the chain API by the switcher. For each other account the background sends one `GET <chain API base>/address/<address>?qbit_fresh=<nonce>` request, to show each account's total and each wallet's sum. The open page has at most four of these reads out at a time and asks for the next one only when one settles; reads it has not asked for yet when the switcher closes are not made in that opening. The background sends at most four of them at a time to one explorer, so over HTTP/1.1, where a browser opens at most six connections to one host, these reads never hold more than four of them; the wallet's other requests to that host, the balance read's included, share the six. The `qbit_fresh` parameter is a random value no other request carries, and the request is sent with `cache: 'no-store'`, so neither the browser's cache nor a cache in front of the explorer can answer it with an earlier reply, and it never shares a request with the wallet's other reads of that address. A request that fails with a network error, a timeout or an HTTP 429, 500, 502, 503 or 504 reply is retried up to twice within the read's 8-second deadline. The current account's total also comes from the home screen's balance read, which the wallet makes whether or not the switcher is open.

The background keeps each total for 60 seconds, counted from when its answer arrived, or, for a total the home screen's balance read measured, from when that read began; the switcher opened again within that time sends no request for that account. After a failed read, no new request for that address is sent for 10 seconds, unless that read began before the wallet's latest submission of a transaction or while one was under way: then the next opening reads it again. When the wallet submits a transaction to the explorer, every total it keeps for that explorer stops being fresh, so the next opening asks again for every account, and a read that began before the submission does not answer a request for a total made after it. A total from a read of its own that arrives while the submission is under way is not fresh, and one whose read began within 30 seconds after the submission settled is fresh for 10 seconds only. A total the home screen's balance read measures is not kept at all when that read began before the submission or within those 30 seconds, or when it settles while a submission is under way; the switcher then reads that account itself. When a read's answer is not fresh, because it may be from before a transaction the wallet submitted, or when the latest read failed, the switcher shows the total dimmed and says that it may be out of date; opened again in the same page, it keeps the total dimmed until a read of it answers or the background has a fresh total for it. While balances are hidden, the switcher sends none of these requests.

The endpoint operator therefore sees the addresses of all of the user's accounts on that network requested together, from one IP address, each time the switcher reads them, which lets it link those addresses to one another. On Regtest the requests go to the local service.

The totals are kept in memory only: in the background, and in the open wallet page while it is open. They are never written to storage. When the wallet locks, when Reset Wallet erases the wallet, when a wallet is removed and when the network changes, the background forgets them, and its list of the wallet's own addresses, and cancels the reads still waiting, which then send nothing, and those in flight; a request already sent may still reach the endpoint. After a wallet's removal, the reads that were cancelled for the accounts of the wallets that stay are made once more, so those accounts' addresses can be requested a second time.

The extension code does not add persistent device IDs or wallet-specific `x-address`, `x-channel`, `x-client`, `x-udid`, `x-udid2`, or `x-version` telemetry headers. Standard browser networking still exposes an IP address and may add normal browser headers.

## Optional local Regtest connection

Regtest is a developer testing network whose coins have no monetary value. The Chrome Web Store build does not have access to the local Regtest service by default:

- Apart from the domains on the bundled phishing denylist (see "Bundled phishing policy and updates"), the manifest lists only the Mainnet and Testnet4 explorer origins as required host permissions. The loopback origin `http://127.0.0.1:3002/*` is declared as an *optional* host permission (`optional_host_permissions`) and the extension-page CSP `connect-src` names the exact origin `http://127.0.0.1:3002`. The CSP `connect-src` also names three exact URLs on qbit.org, `https://qbit.org/wallet/version.json` for the latest-version check and the Buy tab's `https://qbit.org/wallet/buy.json` and `https://qbit.org/wallet/quote.json`; qbit.org is not a host permission. No other wildcard hosts, no other loopback ports, and no `localhost` hostname are declared.
- The browser permission is requested only when the user selects the **Local Regtest** network row in Network settings, or **Local Regtest → Enabled** in Advanced settings, reads the explanation, ticks the acknowledgement, and presses **Enable**. Opening settings never triggers a prompt, and a website or dapp cannot trigger one: a dapp `switchChain`/`switchNetwork` request for regtest is rejected with "Regtest access has not been enabled" while the feature is off.
- The acknowledgement is stored as a version tag (`regtest_access_ack_v1`) in extension-local storage. It is consent bookkeeping only; the wallet re-reads `chrome.permissions.contains()` every time regtest is entered.
- Before switching, at startup with a persisted regtest selection, and on explicit retry, the background performs a bounded read-only identity check against the fixed origin: `GET /block-height/0` must return, as `text/plain`, the reviewed Qbit regtest genesis hash, and `GET /blocks/tip/height` must return a block height. The probe uses a short timeout, a small response-size cap, no credentials and no redirects, and sends no addresses, keys, or transaction data. A wrong or missing answer keeps the wallet on its current public network.
- While Regtest is the active network, the normal wallet requests described above (balances, UTXOs, history, fee estimates, transaction status and broadcast) go to the local service instead of a public explorer, so the local process can observe the addresses, outpoints, and raw transactions involved. Seed phrases, private keys, the wallet password, and signing keys are never sent to it.
- Testnet4 and Regtest share a derivation path, so a Testnet4 wallet restore reconstructs its signature-counter floors from both histories when it can. The Regtest history is consulted only when the local connection is enabled and the identity check above has just passed; otherwise the restore uses Testnet4 alone and sends nothing to the loopback port. Mainnet restores never consult it.
- Choosing **Disabled** under **Local Regtest** in Advanced settings switches back to Mainnet and clears the acknowledgement; from then on regtest is locked and every entry re-asks for consent. It does not call `chrome.permissions.remove()`: Chrome rejects removing this origin through the API because the extension's content script matches `<all_urls>`, which makes the loopback pattern a required scriptable host. The granted permission therefore stays listed in Chrome's extension settings until the user removes it there. Removing it there locks the wallet's regtest access as well: the wallet returns to Mainnet immediately and no client remains bound to the loopback endpoint.

This check detects an accidental wrong service and basic impersonation. It is not authentication: another local process could emulate the API and the expected genesis response.

## Local-only features

The following features do not make a remote request:

- Website-safety and phishing-list checks.
- Wallet feature configuration and release flags.
- Discovery catalog, banners, and application summaries.
- Version-detail notices, the bundled "what's new" copy. Extension updates are left to the browser's extension-store mechanism; the latest-version check above only reads a version number for the update banner, and the update link is opened only when selected by the user.
- Locale-file and WASM loading, which use resources bundled inside the extension.
- Dapp icons shown in approval and connected-site UI; the wallet displays its bundled icon instead of loading a URL supplied by a website.

The content script does not wrap or inspect a page's `fetch` or `XMLHttpRequest` traffic. It communicates provider requests and local phishing decisions through extension messaging.

## Website-safety decisions

Approval flows use three explicit verdicts:

- `blocked`: the normalized hostname exactly matches, or is a subdomain of, an entry in the bundled denylist, or it is `qbit.<tld>` under any top-level domain other than `org` (a lookalike of the official website), or a subdomain of one. Approval cannot continue.
- `clear`: the input is a well-formed public HTTPS origin, the local detector completed, and the bundled policy does not cover the hostname. Its reason is `trusted` for the exact origin `https://qbit.org`, the official Qbit website, and `not-listed` for every other site.
- `unverified`: the input is malformed, uses credentials/path/query/fragment where an origin is required, uses non-HTTPS transport, is localhost or a literal/private/special network target, uses a private-network suffix, times out, or cannot be evaluated because the detector failed.

An `unverified` result is not represented as safe. Connect, message-signing, PSBT-signing, and `sendQbit` approvals show a warning with Retry and Reject actions. Continuing requires an explicit acknowledgement. A `blocked` result has no continue action. If a check times out, a later clear result cannot silently replace the warning; a late blocked result still upgrades the prompt to blocked.

A `trusted` result still asks for every approval. The connect and signing screens mark the site as the official Qbit website, and a batch of messages or PSBTs from it can be signed at once without the per-site "sign all at once" opt-in. Subdomains of qbit.org, other ports, and `http://qbit.org` are not trusted.

The content-script navigation warning has a separate local user bypass list. That list does not turn an approval verdict into `clear` and does not override the approval guard.

### Bundled phishing policy and updates

The policy is bundled in `packages/phishing-detect/src/static-policy.ts`. Policy version `qbit-static-v2` is Qbit's own and targets sites that imitate the official website, https://qbit.org. It covers `qbit.<tld>` under every top-level domain other than `org`, and their subdomains; special-use names such as `qbit.localhost` and `qbit.test` are left to the origin checks. `qbit` must be the label right before the top-level domain, so names under a second-level registry, such as `qbit.co.uk`, and sites under their own domain, such as `qbit.example.com`, are not covered. The denylist names the lookalikes that the browser's network rules stop before the page loads: `qbit.ca`, `qbit.com`, `qbit.io` and `qbit.me`. The 29 third-party domains of the earlier `qbit-static-v1` policy are gone.

The policy is not refreshed at runtime. A change requires a reviewed source update, tests, and a new extension release. Reserved remote-policy keys are normalized to `null` during detector initialization and are never used for decisions.

The Chrome MV3 manifest requests host access to each denylisted domain and its subdomains (`*://*.<entry>/*`), generated at build from this list. The wallet uses it for one thing: a browser `declarativeNetRequest` rule that sends a top-level page on those domains to the wallet's local warning page before the browser contacts the site. The wallet makes no requests to those hosts and reads nothing from them. The warning page receives the blocked URL locally; it is not sent anywhere. While the user withholds the wallet's site access in the browser's extension settings, the rule is removed and the browser's own blocked page appears instead.

A browser network rule cannot name a domain under every top-level domain, and host access to all of them would be needed for the warning redirect, so the other lookalikes are not in the network rules. The browser loads such a page, and the content script stops it before any of its script runs and asks the background for the same warning page. Approvals block it, and it gets no wallet provider. Where the user withholds the wallet's site access, the content script does not run there either, so no warning appears, but the page still gets no wallet provider.

### Known limits

- `clear` means only that the local checks above completed; it is not a guarantee that a website is trustworthy.
- The bundled policy can become stale between extension releases and does not cover every malicious or newly registered domain. It covers only `qbit.<tld>` lookalikes: other impersonations, such as `qbit-org.com` or `qbit.org.example.com`, are not in it.
- Matching is deterministic exact-host/subdomain matching. There is no fuzzy or visual-homograph detection.
- The detector performs no DNS lookup. A public-looking hostname that later resolves to a private address, or changes address through DNS rebinding, is not classified from its DNS result.
- The local/private checks cover literal IP ranges and selected special-use suffixes; an organization can use other internal naming schemes that the wallet cannot identify locally.

## Local storage

The extension uses browser extension-local storage, not browser sync storage, for wallet state and preferences. The keyring vault, including software-wallet secret material, is encrypted with the wallet password before persistence. Other local records include connected-site permissions and origins, account preferences, contacts, cached public chain data, and the navigation-warning bypass list. The preferences also keep the latest-version check's record, `latestVersionCheck`: when the last request went, how many failed since the last answer, and the version that answer named, with the time it arrived. Whether the banner was closed, and for which version, is kept as `skippedVersion`. Two records that earlier versions wrote stay in place until the storage cleanup in [#30](https://github.com/Qbit-Org/qbit-wallet/issues/30), which should remove both: `openapi` and `notifications`, the notification store those versions kept. Versions 1.0.2 to 1.0.7 set `openapi` to `null` at every start, which also cleared whatever 1.0.0 or 1.0.1 had kept there. Since 1.0.8 the extension no longer writes it, so an installation that updates from 1.0.1 or earlier straight to 1.0.8 or later keeps that earlier `openapi` record. Both records stay on the device: no wallet code uses either one, and neither is sent anywhere.

A send plan, a payment that combines an account's outputs before it pays (#188), is kept in extension-local storage under `qbitSendPlans`, outside the vault and unencrypted, so that its payment can go out while the wallet is locked. The record holds the account's address and public key, the recipient, the amount, the change, the fee rate and fees, each transaction's unsigned PSBT (and so the account's outputs it spends, with their amounts), statuses and times, and, until the payment completes or the plan is cancelled, the signed payment. It holds no key material. A cancelled plan is removed at once, or once each of its transactions whose outcome was unknown is settled, and a completed one when the user leaves its success screen. Reset Wallet removes every stored plan. See [Send plans](threat-model.md#send-plans) in the threat model for what someone who can read this storage can do with the signed payment.

The wallet UI also writes the extension pages' `localStorage`, unencrypted and on the device only:

- `redux_localstorage_simple_ui`: two display preferences of the wallet state (`createAppStore` in `packages/wallet-state/src/index.ts`), whether balances are hidden and whether the balance card's breakdown is expanded. What is entered on the send screen (recipient address, amount, memo and fee-rate selection) is not written here: the wallet keeps it in the memory of the open wallet page, and clears it when another account or network is selected. The RBF choice is kept with the wallet's preferences in extension-local storage, as the default for the next send. Versions 1.0.8 and earlier also kept the send-screen draft here, with the address and amount inputs, the fee-rate selection and the navigation source; from 1.0.9, the first wallet page that opens replaces the record with the two preferences alone, or removes it if it cannot be rewritten, before it shows anything;
- `themeMode`: the light or dark theme;
- `i18nextLng` and `userSelectedLanguage`: the interface language and whether the user chose it;
- `version_detail`: the last extension version whose bundled version notice was seen or dismissed;
- `ecosystem_warning_acknowledged`: whether the ecosystem warning was acknowledged; and
- `wallet_data_owner`: which wallet the keys above belong to, as an opaque random identifier that is derived from no key, address or password, or `reset` after a Reset Wallet. A wallet page that starts after a reset it did not see removes what the erased wallet left among these keys, except the language and the theme.

Earlier versions could also leave `@announcement_dismissed_ids`, the announcements the user dismissed. No wallet code uses it any more, and it stays until the same cleanup.

None of these keys holds a seed phrase, private key or password.

The wallet password and decrypted key material exist in extension memory while needed for an unlocked wallet. Locking the wallet clears the in-memory password and unlocked keyrings. Besides the auto-lock time, the wallet locks when the computer locks and when the last browser window closes, unless the user turns these off in Security settings. For the first, the Chrome `idle` permission lets the background see whether the computer is locked, idle or active. Only `locked` triggers the computer-lock setting; any change of this state, waking included, also applies an auto-lock whose time has already passed, since the auto-lock timer does not count the time the computer sleeps. The wallet neither stores nor sends this state. Removing the extension or clearing its extension data is controlled by the browser; browser backups and device-level storage behavior are outside this repository.

## Dapps and user-initiated navigation

The extension runs a content script on web pages, including frames embedded in them such as token swap widgets, so a dapp can discover the Qbit provider and request access. A frame asks under its own origin, not that of the page around it. A dapp receives an account address only after the user approves connection. Requested messages, PSBTs, transaction parameters, and returned signatures are exchanged with that requesting page through extension messaging. Signing is local; broadcasting a signed transaction contacts the selected chain API.

The wallet contains explicit links to Qbit websites, configured explorers, the source repository, social/community sites, documentation, and a release-owned local dapp catalog. Following one of those links leaves the extension and gives the destination the normal data associated with a browser visit. The Buy tab's "Continue on qbit.org" link also puts the coin or bridge direction chosen there, and the amount if one is typed, in the URL it opens. Dapps can also make their own network requests independently of the wallet.

## Enforcement and audit scope

`apps/extension/scripts/privacy-source-guard.js` scans shipped app and package source and fails on disallowed remote website/config and phishing routes, notification/version/announcement routes, identifying header names, generated device-ID vocabulary, and dapp-controlled session-icon loading. Seeded tests prove every rule detects a violation.

`apps/extension/scripts/runtime-network-audit.test.js` drives one HTTP stack, the qbit-js chain client (`MempoolQbitClient` for Mainnet and Testnet4, `EsploraClient` for Regtest), through five calls on each network: address stats (balance), UTXOs, transaction status, fee estimates, and broadcast. It asserts exactly 15 requests, requires every request to remain beneath the exact configured chain API base, and checks the generated explorer address, block, and transaction URLs. It does not cover history or signing-support requests, or the Buy tab's requests to qbit.org. The `/v5/default/check-website` and `/v5/default/config` routes are rejected only by the static source guard above. A second test drives the latest-version check's request code with an injected fetch and asserts one GET of exactly `https://qbit.org/wallet/version.json`, with no query string, headers, body or credentials, and that the CSP `connect-src` names that URL.

Every browser the Playwright release gate and the release-storage capture start with the built wallet is launched with qbit.org unresolvable (`--host-resolver-rules=MAP qbit.org ~NOTFOUND`, with proxies off, from `tests/e2e/support/qbit-org-unresolvable.ts`), so the wallet's check fails in the browser with a name-resolution error and never reaches qbit.org; the gate's network audit allows that exact URL and nothing else of that host, so not the Buy tab's two URLs either. A capture refuses to write a fixture whose stored check holds an answer.

The audit is deterministic and does not contact live services. It verifies routing behavior in the wallet clients; it does not make claims about browser-store update traffic, a destination's server-side retention, user-selected websites, or requests made independently by a connected dapp.

Report security or privacy vulnerabilities privately as described in [SECURITY.md](../SECURITY.md), not in a public issue. Never include seed phrases, private keys, passwords, or other wallet secrets in a report.
