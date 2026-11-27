/**
 * Moving characters between browsers.
 *
 * `localStorage` is per origin, so the same person on the same machine with a
 * different hostname has a different library. Export writes one JSON file with
 * every character; import reads it back. Nothing is overwritten: an id that
 * already exists here is imported under a fresh id, so a round trip can never
 * destroy the copy you were looking at.
 */

export const TRANSFER_KIND = 'goobable/characters'
export const TRANSFER_VERSION = 1

/** Every character, as one document worth saving to a file. */
export async function exportCharacters(platform, { at = Date.now() } = {}) {
  const list = await platform.list('character')
  const characters = []
  for (const meta of list) {
    const doc = await platform.load('character', meta.id)
    if (doc) characters.push(doc)
  }
  return {
    kind: TRANSFER_KIND,
    version: TRANSFER_VERSION,
    exportedAt: new Date(at).toISOString(),
    characters,
  }
}

/**
 * One character, in the *same* file shape as the library export.
 *
 * Same `kind`, same `characters` array — deliberately not a new format: the file
 * that leaves here has to be a file the library's own Import button accepts, or
 * "export one character" means "export something nothing can read back". Returns
 * null when the id is not there, so the caller can say so instead of writing an
 * empty file.
 */
export async function exportCharacter(platform, id, { at = Date.now() } = {}) {
  const doc = await platform.load('character', id)
  if (!doc) return null
  return {
    kind: TRANSFER_KIND,
    version: TRANSFER_VERSION,
    exportedAt: new Date(at).toISOString(),
    characters: [doc],
  }
}

const stampOf = (at) => new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, '-')

/** A stable, boring filename: no spaces, sorts by date. */
export function transferFilename(at = Date.now()) {
  return `goobable-characters-${stampOf(at)}.json`
}

/**
 * `goobable-vesna-the-bold-2026-11-26-09-04-05.json` — the name is in the file
 * because a folder of `goobable-character-….json` is a folder you cannot search.
 * Anything that is not a letter, a digit or a space becomes a dash, and runs and
 * edges collapse, so the name survives a filesystem without being trusted by it.
 */
export function characterFilename(doc, at = Date.now()) {
  const slug = String(doc?.name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/[\s-]+/g, '-')
  return `goobable-${slug || 'character'}-${stampOf(at)}.json`
}

const freshId = (taken, base) => {
  let id = base
  let n = 2
  while (taken.has(id)) id = `${base}-${n++}`
  taken.add(id)
  return id
}

/**
 * Read a transfer file into the library. Returns what happened rather than
 * throwing on a bad entry: one corrupt character must not cost you the other
 * eleven.
 */
export async function importCharacters(platform, text, { validate = null } = {}) {
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    return { error: 'that file is not JSON' }
  }

  const incoming = Array.isArray(payload) ? payload : payload?.characters
  if (!Array.isArray(incoming)) return { error: 'that file has no characters in it' }
  if (payload?.kind && payload.kind !== TRANSFER_KIND) {
    return { error: `that is a '${payload.kind}' file, not a character export` }
  }

  const taken = new Set((await platform.list('character')).map((meta) => meta.id))
  const added = []
  const skipped = []
  for (const doc of incoming) {
    if (!doc || typeof doc !== 'object' || !doc.id) {
      skipped.push({ reason: 'no id' })
      continue
    }
    if (validate) {
      try {
        validate(doc)
      } catch (error) {
        skipped.push({ name: doc.name ?? doc.id, reason: error.message })
        continue
      }
    }
    const doc2 = { ...doc, id: freshId(taken, String(doc.id)) }
    await platform.save('character', doc2)
    added.push({ name: doc2.name ?? doc2.id, id: doc2.id })
  }
  return { added, skipped }
}
