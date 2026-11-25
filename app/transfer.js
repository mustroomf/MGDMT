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

/** A stable, boring filename: no spaces, sorts by date. */
export function transferFilename(at = Date.now()) {
  const stamp = new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return `goobable-characters-${stamp}.json`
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
