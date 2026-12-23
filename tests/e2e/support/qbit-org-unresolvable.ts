/**
 * The launch arguments that keep every browser the tests start with the
 * built wallet away from qbit.org, where the background's daily
 * latest-version check fetches its document (LATEST_VERSION_URL in
 * @qbit/wallet-shared). The Buy tab's two endpoints are on that host too.
 *
 * qbit.org does not resolve (`MAP qbit.org ~NOTFOUND`), so the check fails
 * with a network error, which the wallet treats as no answer: no update is
 * offered, whatever version the build has, and a version bump changes
 * nothing a scenario shows. The rule names the exact host: mempool.qbit.org
 * and every other host resolve as the launcher's own rules say. Nothing is
 * intercepted: the request fails in the browser's own resolver, at once, so
 * a check under way when a browser closes leaves nothing open.
 *
 * Resolver rules do not apply to a request sent through a proxy, which
 * resolves the host itself, so the arguments also turn proxies off, and
 * refuse a launcher that sets one.
 */

export const LATEST_VERSION_URL = 'https://qbit.org/wallet/version.json'

export const QBIT_ORG_UNRESOLVABLE_RULE = 'MAP qbit.org ~NOTFOUND'

const RESOLVER_RULES = '--host-resolver-rules='
const PROXY_SWITCH = /^--(?:proxy-server|proxy-pac-url|proxy-auto-detect)(?:=|$)/
const NO_PROXY = '--no-proxy-server'

/** Whether Chromium's host pattern `pattern` (`*` and `?` wildcards) matches `host`. */
function hostPatternMatches(pattern: string, host: string): boolean {
  const source = pattern
    .toLowerCase()
    .split('')
    .map(char =>
      char === '*' ? '.*' : char === '?' ? '.' : char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    )
    .join('')
  return new RegExp(`^${source}$`).test(host)
}

/**
 * `args` with qbit.org unresolvable: every `--host-resolver-rules` switch in
 * them merged into one, since Chromium keeps only the last, with
 * QBIT_ORG_UNRESOLVABLE_RULE first, since the first MAP rule that matches a
 * host decides; and proxies off. Throws for an EXCLUDE rule that matches
 * qbit.org, which would cancel the MAP whatever its place, and for a proxy
 * switch.
 */
export function withQbitOrgUnresolvable(args: readonly string[]): string[] {
  const rest: string[] = []
  const rules: string[] = []
  for (const arg of args) {
    if (arg.startsWith(RESOLVER_RULES)) {
      rules.push(
        ...arg
          .slice(RESOLVER_RULES.length)
          .split(',')
          .map(rule => rule.trim())
          .filter(Boolean)
      )
    } else if (PROXY_SWITCH.test(arg)) {
      throw new Error(`a proxy would resolve qbit.org itself; ${arg} is refused`)
    } else if (arg !== NO_PROXY) {
      rest.push(arg)
    }
  }
  for (const rule of rules) {
    const exclude = /^EXCLUDE\s+(\S+)$/i.exec(rule)
    if (exclude?.[1] !== undefined && hostPatternMatches(exclude[1], 'qbit.org')) {
      throw new Error(`host-resolver rule "${rule}" would let qbit.org resolve`)
    }
  }
  return [
    ...rest,
    NO_PROXY,
    `${RESOLVER_RULES}${[QBIT_ORG_UNRESOLVABLE_RULE, ...rules].join(', ')}`,
  ]
}
