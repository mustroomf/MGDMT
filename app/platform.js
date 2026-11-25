/**
 * The storage seam (§3.2). App code only ever talks to this interface; the
 * browser build uses localStorage and file download, Electron will use fs.
 *
 * Widened from the proposal's save/load: a document library needs to enumerate
 * and delete documents, and §5 needs to re-link a character that was deleted.
 */

import { migrateCharacter } from '../engine/migrate.js'

const NS = 'goobable/v1'

/**
 * Bump when the stored document shape changes. Anything older is dropped on
 * boot rather than half-read: a stale character renders as an empty sheet and
 * looks like a bug, which is worse than an empty library.
 *
 *   1 -> first browser build (tab names sheet/build/play, no portrait)
 *   2 -> leveling/inventory/spellbook, per-class levels, portrait
 *   4 -> 5.2.1 origin: the species no longer carries ability scores, the
 *        background does. Every saved score would shift, so old saves archive
 *        instead of being silently reinterpreted.
 */
export const DATA_VERSION = 4
const META_KEY = `${NS}/meta`

/** Run before anything reads the library. Returns what it retired. */
export function enforceDataVersion(storage = globalThis.localStorage) {
  if (!storage) return { wiped: false, retired: 0, reason: 'no storage' }
  try {
    const meta = JSON.parse(storage.getItem(META_KEY) ?? 'null')
    if (meta?.version === DATA_VERSION) return { wiped: false, retired: 0 }

    const stale = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && key.startsWith(`${NS}/`) && key !== META_KEY) stale.push(key)
    }
    // Archive before dropping: a version bump must be reversible, because the
    // only copy of someone's characters is this browser.
    if (stale.length) {
      const archiveKey = `${NS}/archive/v${meta?.version ?? 0}`
      const archived = {}
      for (const key of stale) {
        try {
          archived[key] = storage.getItem(key)
        } catch {
          // unreadable entry: nothing to preserve
        }
      }
      try {
        storage.setItem(archiveKey, JSON.stringify({ at: new Date().toISOString(), entries: archived }))
      } catch {
        // out of quota — the wipe still has to happen or the app cannot run
      }
    }
    for (const key of stale) storage.removeItem(key)
    storage.setItem(META_KEY, JSON.stringify({ version: DATA_VERSION, at: new Date().toISOString() }))
    return { wiped: stale.length > 0, retired: stale.length, from: meta?.version ?? null }
  } catch {
    return { wiped: false, retired: 0, reason: 'storage unreadable' }
  }
}

export function createPlatform(storage = globalThis.localStorage) {
  const keyFor = (kind, id) => `${NS}/${kind}/${id}`

  /**
   * Every document crossing this seam is canonical, on the way in and on the way
   * out. Ids carry a pack name, the pack was renamed in b53, and code compares
   * ids as strings — so the old spelling has to disappear before anything reads
   * a document, not be forgiven at each comparison.
   */
  const settle = (kind, doc) => (kind === 'character' ? migrateCharacter(doc) : doc)

  function keys(kind) {
    const prefix = `${NS}/${kind}/`
    const out = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key && key.startsWith(prefix)) out.push(key.slice(prefix.length))
    }
    return out
  }

  return {
    available: Boolean(storage),

    /** Index of documents of one kind, newest first. No bodies read. */
    async list(kind) {
      const out = []
      for (const id of keys(kind)) {
        try {
          const doc = JSON.parse(storage.getItem(keyFor(kind, id)))
          out.push({ id, name: doc.name ?? id, updatedAt: doc.updatedAt ?? 0 })
        } catch {
          out.push({ id, name: `${id} (unreadable)`, updatedAt: 0, broken: true })
        }
      }
      return out.sort((a, b) => b.updatedAt - a.updatedAt)
    },

    async load(kind, id) {
      const raw = storage.getItem(keyFor(kind, id))
      if (raw == null) return null
      return settle(kind, JSON.parse(raw))
    },

    async save(kind, doc) {
      if (!doc?.id) throw new Error('platform.save: document needs an id')
      const stamped = { ...settle(kind, doc), updatedAt: Date.now() }
      storage.setItem(keyFor(kind, doc.id), JSON.stringify(stamped))
      return stamped
    },

    async remove(kind, id) {
      storage.removeItem(keyFor(kind, id))
    },

    async rename(kind, id, name) {
      const doc = await this.load(kind, id)
      if (!doc) return null
      return this.save(kind, { ...doc, name })
    },

    /** One file holding every document — the browser's idea of a backup. */
    async exportAll() {
      const bundle = { format: 'goobable-bundle/1', exportedAt: Date.now(), kinds: {} }
      for (const kind of ['character', 'session']) {
        bundle.kinds[kind] = []
        for (const { id } of await this.list(kind)) {
          bundle.kinds[kind].push(await this.load(kind, id))
        }
      }
      return JSON.stringify(bundle, null, 2)
    },

    async importAll(text) {
      const bundle = JSON.parse(text)
      if (bundle.format !== 'goobable-bundle/1') throw new Error('not a Goobable bundle')
      const counts = {}
      for (const [kind, docs] of Object.entries(bundle.kinds ?? {})) {
        counts[kind] = 0
        for (const doc of docs) {
          if (doc?.id) {
            await this.save(kind, doc)
            counts[kind]++
          }
        }
      }
      return counts
    },
  }
}

/**
 * Trigger a download of `text` as `filename`. Browser-only escape hatch.
 *
 * Two details are load-bearing in a WebView (and in Safari): the anchor has to
 * be *in* the document when it is clicked — a detached element's click is
 * dropped — and the blob URL has to live past the click. Revoking on the same
 * tick cancels the transfer that was just started.
 */
export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
