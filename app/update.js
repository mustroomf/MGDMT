/**
 * Update check: one GET on boot, a slow repeat while the window stays open, and
 * an on-demand check from the dev screen. Silent when offline or unconfigured.
 *
 * The shape is Simple Mod Framework's `updateCheck`: one static JSON document
 * says what the newest build is and where its archive lives. No API, no auth.
 *
 * The manifest is `{ build, version, notes, url, sha256, macos? }`. Only `build` and
 * `url` are required; `url` must be http(s) and is opened in the real browser
 * rather than fetched here, because this window must never replace its own
 * files while it is running. `macos` is the exception to "one archive": the
 * same build ships two folders, and `{ url, sha256 }` under that key is the
 * one this machine should be offered.
 */
import { h } from './dom.js'
import { BUILD } from './build.js'

const DISMISS_KEY = 'goobable/update/dismissed'
const DEFAULT_TIMEOUT = 3000

/** `b68 · 2026-11-27` -> 68. Anything else -> null. */
export function buildNumber(text) {
  const match = /(?:^|[^a-z0-9])b(\d+)\b/i.exec(String(text ?? ''))
  return match ? Number(match[1]) : null
}

/** The endpoint named by `<meta name="goobable-update-url">`, or null. */
export function manifestUrl(doc = globalThis.document) {
  const meta = doc?.querySelector?.('meta[name="goobable-update-url"]')
  const url = meta?.getAttribute?.('content')?.trim()
  return url || null
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * Which archive this window should be offered.
 *
 * One shell runs on two platforms: WebView2 says "Windows NT" in the user agent,
 * WKWebView says "Macintosh". Nothing here needs to be cleverer than that — the
 * only thing it decides is which of two files a banner links to, and a wrong
 * guess costs a person one wasted download, not a broken app.
 */
export function osName(agent = globalThis.navigator?.userAgent ?? '') {
  const text = String(agent)
  if (text.includes('Macintosh')) return 'macos'
  if (text.includes('Windows')) return 'windows'
  return 'other'
}

/**
 * The `{ url, sha256 }` for this platform, out of one manifest.
 *
 * `url` stays the default archive (Windows) so a client written before `macos`
 * existed keeps working unchanged. A `macos` entry that is missing, or whose url
 * fails the same https rule as everything else, falls back to the default rather
 * than offering a link nobody can verify.
 */
export function pickDownload(doc, os = 'other') {
  const alternate = os === 'macos' ? doc?.macos : null
  if (alternate && isSecureUrl(alternate.url)) {
    return {
      url: String(alternate.url),
      sha256: typeof alternate.sha256 === 'string' ? alternate.sha256 : null,
    }
  }
  return {
    url: String(doc?.url ?? ''),
    sha256: typeof doc?.sha256 === 'string' ? doc.sha256 : null,
  }
}

/**
 * The manifest must be https. An unsigned http manifest is trivially spoofed,
 * and a page served from a secure origin cannot fetch it anyway (mixed
 * content). Loopback stays allowed so local testing needs no certificate.
 */
function isSecureUrl(value) {
  try {
    // A relative path is same-origin (the shipped folder) and therefore as
    // secure as the page itself; resolve against a dummy https base so the
    // protocol check still applies to absolute http URLs.
    const url = new URL(String(value), 'https://base.invalid/')
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && LOOPBACK.has(url.hostname)
  } catch {
    return false
  }
}

/**
 * Fetch and validate the manifest. Never throws: the result is a small state
 * object so boot can ignore every failure quietly.
 *
 *   { state: 'unconfigured' }
 *   { state: 'unavailable', reason }
 *   { state: 'current', build }
 *   { state: 'update', build, version, notes, url, sha256 }
 */
export async function checkForUpdate({
  url = manifestUrl(),
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT,
  localBuild = buildNumber(BUILD),
  now = () => Date.now(),
  os = osName(),
} = {}) {
  if (!url) return { state: 'unconfigured' }
  if (!isSecureUrl(url)) return { state: 'unavailable', reason: 'insecure (https required)' }
  if (typeof fetchImpl !== 'function') return { state: 'unavailable', reason: 'no fetch' }

  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const response = await fetchImpl(`${url}${url.includes('?') ? '&' : '?'}t=${now()}`, {
      cache: 'no-store',
      signal: controller?.signal,
      headers: { accept: 'application/json' },
    })
    if (!response?.ok) return { state: 'unavailable', reason: `http ${response?.status ?? '?'}` }
    const doc = await response.json()
    const remote = Number.isInteger(doc?.build) ? doc.build : buildNumber(doc?.build)
    if (!remote) return { state: 'unavailable', reason: 'no build number' }
    if (!isSecureUrl(doc?.url)) return { state: 'unavailable', reason: 'insecure url' }
    if (localBuild != null && remote <= localBuild) {
      return { state: 'current', build: remote }
    }
    const download = pickDownload(doc, os)
    return {
      state: 'update',
      build: remote,
      version: typeof doc.version === 'string' ? doc.version : null,
      notes: typeof doc.notes === 'string' ? doc.notes : null,
      url: download.url,
      sha256: download.sha256,
    }
  } catch (err) {
    return { state: 'unavailable', reason: err?.name === 'AbortError' ? 'timeout' : 'offline' }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Dismissal is per offered build, so a later build still announces itself. */
function isDismissed(build, storage = globalThis.sessionStorage) {
  try {
    return storage?.getItem(`${DISMISS_KEY}/${build}`) === '1'
  } catch {
    return false
  }
}

function dismiss(build, storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(`${DISMISS_KEY}/${build}`, '1')
  } catch {
    // private mode / quota: the banner simply comes back next launch
  }
}

/**
 * A single unobtrusive strip above the app. It only links to the archive; the
 * actual replacement stays a deliberate, user-run step (git pull or unzip).
 */
export function updateBanner(info, { doc = globalThis.document, storage = globalThis.sessionStorage } = {}) {
  if (!info || info.state !== 'update' || isDismissed(info.build, storage)) return null
  const label = `Update b${info.build} available`
  return h('div', { class: 'updatebanner', role: 'status' },
    h('span', { class: 'updatebanner__text' },
      h('b', {}, label),
      info.notes ? h('span', { class: 'updatebanner__notes' }, ` — ${info.notes}`) : null),
    h('a', {
      class: 'updatebanner__action',
      href: info.url,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: info.sha256 ? `sha256 ${info.sha256}` : 'Download the new build',
    }, 'Download'),
    h('button', {
      class: 'updatebanner__dismiss',
      type: 'button',
      'aria-label': 'Dismiss update notice',
      onClick: (event) => {
        dismiss(info.build, storage)
        event.currentTarget.closest('.updatebanner')?.remove()
      },
    }, '×'))
}

/** Boot helper: fire-and-forget check, banner only when something is newer. */
export function installUpdateCheck(options = {}) {
  const doc = options.doc ?? globalThis.document
  return checkForUpdate(options)
    .then((result) => {
      const banner = updateBanner(result, { doc })
      if (banner) doc.body.append(banner)
      return result
    })
    .catch(() => ({ state: 'unavailable', reason: 'unexpected' }))
}

/**
 * Keep checking while the window stays open. Launch-only was not enough: a
 * session can run for hours, and the endpoint is only reachable when the host
 * is actually serving it. The interval is long on purpose — this is a notice,
 * not a heartbeat, and the per-build dismissal stops it from nagging.
 */
export function startUpdateLoop({ intervalMs = 6 * 60 * 60 * 1000, ...options } = {}) {
  const first = installUpdateCheck(options)
  const timer = setInterval(() => void installUpdateCheck(options), intervalMs)
  return { first, stop: () => clearInterval(timer) }
}

/** One line for the dev screen: what the last check found, in plain words. */
export function describeResult(result, { localBuild = buildNumber(BUILD) } = {}) {
  switch (result?.state) {
    case 'update':
      return `Update b${result.build} available`
    case 'current':
      return `Up to date (b${localBuild})`
    case 'unconfigured':
      return 'No update manifest configured'
    case 'unavailable':
      return `Could not check (${result.reason ?? 'unknown'})`
    default:
      return 'Not checked yet'
  }
}
