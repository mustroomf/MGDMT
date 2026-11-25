/**
 * Document migration (the id namespace, not the shape).
 *
 * b53 renamed the content pack `srd-5.1` -> `srd-5.2.1`, because the content is
 * the 5.2.1 SRD and the old name was a lie in every place it appeared. Pack ids
 * are part of an entity's identity (`srd-5.2.1:fighter`), and a character stores
 * those ids: its class, its species, its background, every item it carries.
 *
 * `content.get` forgives the old spelling so a stale id still *resolves*. That
 * is not enough, because the app also compares ids to each other — "is this node
 * mine?", "is this class already taken?" — and a stale id compares unequal to
 * its own entity. The leveling screen asked `node.$def === classId` and lost ten
 * of eleven nodes on every character made before b53.
 *
 * So the repair happens once, at the storage seam: a document read from disk is
 * canonical, and a document written to disk stays canonical. Nothing downstream
 * has to know that the pack was ever called something else.
 *
 * This deliberately does not touch `ruleset`. That field records the rules a
 * character was *built* under; renaming a pack is not a rules change, and old
 * characters keep saying 5.1 until something actually migrates them.
 */

/** The pack id that documents no longer use. Kept here, used by the tests. */
export const LEGACY_PACK = 'srd-5.1'

/** Where that pack's entities live now. Mirrors the alias in `engine/packs.js`. */
export const CURRENT_PACK = 'srd-5.2.1'

const rename = (id, pack) =>
  (typeof id === 'string' && id.startsWith(`${LEGACY_PACK}:`)
    ? `${pack}:${id.slice(LEGACY_PACK.length + 1)}`
    : id)

/**
 * Rewrite pack-namespaced ids to the current pack. Bare ids — every pick value
 * (`champion`) — are not namespaced and pass through untouched.
 *
 * `doc.prepared` is deliberately left alone, spelling and all. The old flat
 * array still says `srd-5.1:fire_bolt`, and that spelling is the only evidence a
 * document carries that the list predates b53 — the spellbook reads it to decide
 * whether the list is a snapshot of a replaced decision or today's loadout
 * (`isPreRenameSnapshot` in `engine/magic.js`). Renaming here would erase the
 * evidence and hand the player back their stale list. The ids still resolve:
 * `content.get` forgives the old pack.
 *
 * Pure: the same document in, an equal document out when nothing is stale.
 */
export function migrateCharacter(doc, { pack = CURRENT_PACK } = {}) {
  if (!doc || typeof doc !== 'object') return doc
  return {
    ...doc,
    species: rename(doc.species, pack),
    background: rename(doc.background, pack),
    classes: Array.isArray(doc.classes)
      ? doc.classes.map((entry) => ({ ...entry, classId: rename(entry.classId, pack) }))
      : doc.classes,
    items: Array.isArray(doc.items)
      ? doc.items.map((item) => ({ ...item, itemId: rename(item.itemId, pack) }))
      : doc.items,
  }
}

/** True when a document still carries an id from the old pack. */
export const needsMigration = (doc) =>
  doc?.classes?.some((entry) => typeof entry.classId === 'string' && entry.classId.startsWith(`${LEGACY_PACK}:`)) ?? false
