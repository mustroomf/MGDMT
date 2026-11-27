/**
 * Static server for the app, with an allowlist instead of the whole checkout.
 *
 * `python3 -m http.server` serves everything under the working directory —
 * docs, tests and the specimen pages included. Once the port is reachable from
 * outside, that is more than the app needs to hand out. Same zero-dependency
 * rule: node's own http module, no build step.
 *
 * The one deliberate exception is `/files`, a read-only browser for the checkout
 * itself: packing spells into YAML is only useful if the author can read the
 * result without shelling into the box. It is rooted here, lists no symlinks,
 * and hands out text only.
 */

import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extraPackRoots, packsIndexText, scanPackSources } from './packs-dir.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PORT = Number(process.env.PORT ?? 8931)
const HOST = process.env.HOST ?? '0.0.0.0'

/** Top-level entries the browser build actually needs. */
// `dev` holds the harness pages (seed.html, specimen.html, picker.html, browse.html)
// and the fixtures they read: the one deliberate exception to "only what index.html needs".
const ALLOW = new Set(['index.html', 'index-b2.html', 'BUILD.txt', 'app.css', 'app', 'engine', 'packs', 'assets', 'dev'])

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

/* ── the file browser ─────────────────────────────────────────────────────────
   Read-only, rooted at the checkout. `/api/tree` lists one directory,
   `/api/raw` returns one text file. Nothing outside ROOT resolves. */

const TEXT_EXT = new Set(['.yaml', '.yml', '.json', '.js', '.mjs', '.css', '.md', '.txt', '.html', '.sh', '.py', '.svg'])
const SKIP = new Set(['node_modules', '.git'])
const RAW_LIMIT = 1_000_000

function insideRoot(rel) {
  if (rel.includes('\0') || rel.startsWith('/')) return null
  const full = resolve(ROOT, normalize(rel))
  if (full !== ROOT.replace(/\/$/, '') && !full.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return null
  return full
}

function json(res, body, status = 200) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

async function apiTree(res, url) {
  const rel = url.searchParams.get('path') ?? ''
  const full = insideRoot(rel)
  if (!full) return json(res, { error: 'outside the checkout' }, 400)

  let entries
  try {
    entries = await readdir(full, { withFileTypes: true })
  } catch {
    return json(res, { error: 'no such directory' }, 404)
  }

  const rows = []
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue
    if (entry.isSymbolicLink()) continue
    const path = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      rows.push({ name: entry.name, path, dir: true })
    } else if (entry.isFile()) {
      const info = await stat(join(full, entry.name))
      rows.push({ name: entry.name, path, dir: false, size: info.size })
    }
  }
  rows.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))

  const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  return json(res, { path: rel, parent, entries: rows })
}

async function apiRaw(res, url) {
  const rel = url.searchParams.get('path') ?? ''
  const full = insideRoot(rel)
  if (!full) return json(res, { error: 'outside the checkout' }, 400)

  let info
  try {
    info = await stat(full)
  } catch {
    return json(res, { error: 'no such file' }, 404)
  }
  if (!info.isFile()) return json(res, { error: 'not a file' }, 400)

  const ext = extname(full).toLowerCase()
  if (!TEXT_EXT.has(ext)) {
    return json(res, { path: rel, size: info.size, binary: true, text: '' })
  }
  if (info.size > RAW_LIMIT) {
    return json(res, { path: rel, size: info.size, truncated: true, text: '' })
  }

  const buffer = await readFile(full)
  if (buffer.includes(0)) return json(res, { path: rel, size: info.size, binary: true, text: '' })
  return json(res, { path: rel, size: info.size, text: buffer.toString('utf8') })
}

/**
 * A tarball of the checkout. Excluded by default: `.git` (history is not what you
 * want on a laptop that is starting fresh) and `dev/shots` (evidence, not source).
 * Both come back with a query flag for the times you do want them.
 */
function downloadArchive(res, url) {
  const args = ['czf', '-', '--exclude=./node_modules']
  if (url.searchParams.get('git') !== '1') args.push('--exclude=./.git')
  if (url.searchParams.get('shots') !== '1') args.push('--exclude=./dev/shots')
  args.push('.')
  const stamp = url.searchParams.get('name') || 'goobable-dungeon-tool'
  const tar = spawn('tar', args, { cwd: ROOT })

  res.writeHead(200, {
    'content-type': 'application/gzip',
    'content-disposition': `attachment; filename="${stamp}.tar.gz"`,
    'cache-control': 'no-store',
  })
  tar.stdout.pipe(res)
  tar.stderr.resume()             // drain, so a warning cannot stall the pipe
  tar.on('error', () => {
    if (!res.headersSent) notFound(res)
    else res.destroy()
  })
  res.on('close', () => tar.kill())
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('not found')
}

/**
 * One file, or nothing. Returns false when it is not a regular file, so both callers
 * answer the same way.
 */
async function streamFile(res, file) {
  try {
    const info = await stat(file)
    if (!info.isFile()) return false
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': info.size,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    createReadStream(file).pipe(res)
    return true
  } catch {
    return false
  }
}

/** Scanned once per request-batch: `packs/` first, then `PACKS_EXTRA`. */
let packCache = null
let packCacheAt = 0
const packSourcesFor = async () => {
  const now = Date.now()
  if (packCache && now - packCacheAt < 500) return packCache
  packCache = await scanPackSources([join(ROOT, 'packs'), ...extraPackRoots()])
  packCacheAt = now
  return packCache
}

/** `/packs/<id>/<rest>` in an extra root, if that id lives there. */
function packFromExtra(rel) {
  const match = /^packs\/([^/]+)\/(.+)$/.exec(rel)
  if (!match) return null
  const [, id, rest] = match
  const pack = packCache?.find((entry) => entry.id === id)
  if (!pack) return null
  // A pack that lives in the repository is served by the static path below.
  if (pack.dir === ROOT || pack.dir.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return null
  return join(pack.dir, normalize(rest))
}

createServer(async (req, res) => {
  await packSourcesFor()
  let rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '')
  const url = new URL(req.url || '/', 'http://localhost')

  // `/vN/...` serves the same bytes under URLs no browser has ever cached.
  // A query string is not enough — proxies and heuristic freshness both key on
  // the path. Bumping N is the deploy button: /v3/ after a change, /v4/ next.
  const versioned = rel.match(/^v\d+(?:\/(.*))?$/)
  if (versioned) rel = versioned[1] ?? ''

  if (rel === 'files' || rel === 'files/') {
    const page = await readFile(join(ROOT, 'dev', 'browse.html'))
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': page.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    return res.end(page)
  }
  // `/download` — the whole checkout as a tarball, built on the fly so it can
  // never be a stale copy. `?shots=1` adds the screenshots, `?git=1` the history.
  if (rel === 'download') return downloadArchive(res, url)

  // `/packs/index.json` is generated from the directory, never committed: a pack is
  // a folder with a manifest, and the browser cannot list an HTTP directory. Drop
  // one in and reload — that is the whole install step for a homebrew pack.
  if (rel === 'packs/index.json') {
    const body = packsIndexText((await packSourcesFor()).map((pack) => pack.id))
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    return res.end(body)
  }

  if (rel === 'files/api/tree') return apiTree(res, url)
  if (rel === 'files/api/raw') return apiRaw(res, url)

  if (rel === '' || rel.endsWith('/')) rel += 'index.html'

  if (rel.includes('..') || rel.includes('\0')) return notFound(res)
  if (!ALLOW.has(rel.split('/')[0])) return notFound(res)

  // A pack from `PACKS_EXTRA` is served under `packs/<id>/…` like any other, so the
  // browser needs no second base URL: licensed content stays outside the repository
  // and inside the app at the same time.
  const fromExtra = packFromExtra(rel)
  if (fromExtra) return streamFile(res, fromExtra)

  if (!(await streamFile(res, join(ROOT, normalize(rel))))) notFound(res)
}).listen(PORT, HOST, () => {
  console.log(`serving ${ROOT} on ${HOST}:${PORT} (allowlist: ${[...ALLOW].join(', ')}, plus /files)`)
})
