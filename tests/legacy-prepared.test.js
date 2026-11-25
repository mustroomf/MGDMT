/**
 * A pre-picks save keeps its spellbook.
 *
 * Before the leveling screen handed out spells, `doc.prepared` was a flat array
 * of spell ids — the whole list, for the whole character. Then the picks model
 * arrived and the array stayed behind, untouched, because it is still a valid
 * list of spell ids.
 *
 * The result on a real character (a Sorcerer 18 that had been played through
 * every level): the array held sixteen spells chosen on the old screen, the
 * picks held eighteen chosen later on the leveling screen, and the spellbook
 * showed the sixteen. The player's newer, deliberate choice was invisible, which
 * is what "the spellbook doesn't show what I prepared" actually was.
 *
 * The rule this pins down: an array is a *snapshot*; where the picks supply a
 * list, the picks are the record — they are the same decision, made later. Where
 * they supply nothing (a character from before the leveling screen), the array is
 * all there is, and it stays.
 *
 * The fixture is a Sorcerer because that is the character that broke.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const { loadContent } = await import('../dev/load.js')
const { blankCharacter } = await import('../app/create.js')
const { applyPick } = await import('../engine/choices.js')
const { preparedByClass, preparedLevelled, preparedSpells, unprepareSpell } = await import('../engine/magic.js')
const { migrateCharacter } = await import('../engine/migrate.js')

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const P = 'srd-5.2.1'
const SORC = `${P}:sorcerer`

/** A sorcerer with picks, then the old flat array bolted back on. */
function sorcerer({ level = 18, picks = {}, legacy = null } = {}) {
  let doc = blankCharacter(content, {
    name: 'Da Mustroomf',
    classes: [{ classId: SORC, level }],
    speciesId: `${P}:dragonborn`,
    backgroundId: `${P}:sage`,
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 10, cha: 20 },
  })
  for (const [nodeId, ids] of Object.entries(picks)) {
    doc = applyPick(doc, nodeId, ids, content)
  }
  return legacy ? { ...doc, prepared: legacy } : doc
}

const names = (spells) => spells.map((spell) => spell.name).sort()
const ids = (spells) => spells.map((spell) => spell.$id).sort()

// ───────────────────────────────── the picks are the record, not the array

test('legacy prepared: the leveling picks win over the old flat array', () => {
  const doc = sorcerer({
    picks: {
      'sorcerer.l1.prepared': ['magic_missile', 'mage_armor'],
      'sorcerer.l3.prepared': ['hold_person', 'misty_step'],
      'sorcerer.l5.prepared': ['fireball', 'major_image'],
    },
    // The old screen's list: two spells the player no longer has picked, and one
    // that is still picked — so "shows the array" and "shows the picks" both have
    // something to show.
    legacy: [`${P}:magic_missile`, 'srd-5.1:shield_spell', 'srd-5.1:sleep'],
  })

  const [sorcery] = preparedLevelled(doc, content).byClass
  assert.deepEqual(names(sorcery.spells), [
    'Fireball', 'Hold Person', 'Mage Armor', 'Magic Missile', 'Major Image', 'Misty Step',
  ], 'the six spells the player actually prepared while leveling')
  assert.equal(sorcery.spells.some((spell) => spell.name === 'Sleep'), false, 'not the old array')
  assert.equal(sorcery.spells.some((spell) => spell.name === 'Shield'), false, 'not the old array')
})

test('legacy prepared: a stale array is not even a map entry any more', () => {
  const doc = sorcerer({
    picks: { 'sorcerer.l1.prepared': ['magic_missile'] },
    legacy: ['srd-5.1:sleep'],
  })
  // null, not `{}`: "the player has never chosen a list" is the state that lets
  // the default (the picks) fill in, and lets prepare/unprepare edit that list.
  assert.equal(preparedByClass(doc, content), null)
})

test('legacy prepared: the array still shows on a character with no picks', () => {
  // Before the leveling screen: no spell picks at all, so the array is the only
  // record of what this character had.
  const doc = sorcerer({ level: 3, legacy: [`${P}:magic_missile`, `${P}:shield_spell`] })
  assert.deepEqual(names(preparedSpells(doc, content)), ['Magic Missile', 'Shield'])
})

test('legacy prepared: preparing a spell afterwards starts from the picks', () => {
  const doc = sorcerer({
    picks: { 'sorcerer.l1.prepared': ['magic_missile', 'mage_armor'] },
    legacy: ['srd-5.1:sleep'],
  })
  const out = unprepareSpell(doc, content, SORC, `${P}:mage_armor`)
  assert.deepEqual(out.prepared[SORC], [`${P}:magic_missile`],
    'the list it edits is the picked one, not a bucket that started empty')
})

// ──────────────────────────────────── the old spelling is the evidence

test('legacy prepared: migration leaves the array spelling alone, on purpose', () => {
  // `srd-5.1:` on a prepared spell is the one thing in a document that says
  // "this list was written before b53". Renaming it in the migration would erase
  // that and hand the player back the stale list this file exists to bury. The
  // ids still resolve through the pack alias.
  const doc = migrateCharacter(sorcerer({ level: 1, legacy: ['srd-5.1:sleep', 'srd-5.1:shield_spell'] }))
  assert.deepEqual(doc.prepared, ['srd-5.1:sleep', 'srd-5.1:shield_spell'])
})

test('legacy prepared: a loadout spelled with the current pack is honoured', () => {
  // The other side of the same rule: an array written by a build that already
  // had picks means what it says — today's list, not a relic.
  const doc = sorcerer({
    picks: { 'sorcerer.l1.prepared': ['magic_missile', 'mage_armor'] },
    legacy: [`${P}:magic_missile`],
  })
  assert.deepEqual(names(preparedSpells(doc, content)), ['Magic Missile'])
})
