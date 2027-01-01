import type {ReleaseHighlight, ReleaseNote} from './changelog'

export const WHATS_NEW_SEEN_KEY = 'qiguang:whats_new_seen'

export interface ActiveWhatsNew {
  version: string
  date: string
  highlight: ReleaseHighlight
}

export function compareSemver(a: string, b: string): number {
  const pa = a.trim().replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0)
  const pb = b.trim().replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

export function readSeenWhatsNewVersion(): string {
  try {
    return (typeof localStorage !== 'undefined' ? localStorage.getItem(WHATS_NEW_SEEN_KEY) : '') || ''
  } catch {
    return ''
  }
}

export function markWhatsNewSeen(version: string): void {
  if (!version) return
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WHATS_NEW_SEEN_KEY, version)
    }
  } catch {
    // Restricted storage environment — ignore gracefully
  }
}

export function isReturningDevice(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || k === WHATS_NEW_SEEN_KEY) continue
      if (/^(?:smart-home:|qiguang|hassTokens)/.test(k)) return true
    }
  } catch {
    return false
  }
  return false
}

export function findPendingHighlight(
  releases: readonly ReleaseNote[],
  currentVersion: string,
  seenVersion: string,
  returningDevice: boolean
): ActiveWhatsNew | null {
  const latest = releases.find(
    r => r.highlight && r.highlight.items.length > 0 && compareSemver(r.version, currentVersion) <= 0
  )
  if (!latest?.highlight) return null

  if (seenVersion) {
    return compareSemver(latest.version, seenVersion) > 0
      ? {version: latest.version, date: latest.date, highlight: latest.highlight}
      : null
  }

  // First time this key is checked on a device:
  // - Returning users upgrading to a release with a highlight see it once.
  // - Brand-new users never get an irrelevant upgrade modal on day one.
  if (returningDevice && compareSemver(latest.version, currentVersion) === 0) {
    return {version: latest.version, date: latest.date, highlight: latest.highlight}
  }
  return null
}

export function resolvePendingWhatsNew(
  releases: readonly ReleaseNote[],
  currentVersion: string
): ActiveWhatsNew | null {
  const seen = readSeenWhatsNewVersion()
  const pending = findPendingHighlight(releases, currentVersion, seen, isReturningDevice())
  if (!pending && !seen && currentVersion) {
    markWhatsNewSeen(currentVersion)
  }
  return pending
}
