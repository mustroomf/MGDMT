/**
 * Feats, and the thing that makes them more than prose.
 *
 * A feat is content: an entity with `effects`, `nodes`, or `uses`. This file
 * pins three rules the operator asked for in one sentence — "isn't that what I
 * asked you to do in the first place":
 *
 *   1. a taken feat that asks a question opens **choice nodes**, the same
 *      mechanism a species or a subclass uses, so nothing about feats is special;
 *   2. a feat is either machine-readable or explicitly `proseOnly` — it may not
 *      be silently inert;
 *   3. whatever a feat grants shows up in the numbers *and* in the registry, so
 *      the explanation and the total cannot disagree.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'
import { derive } from '../engine/derive.js'
import { allNodes, applyPick, pendingNodes, picksOf } from '../engine/choices.js'

const PACKS = join(import.meta.dirname, '..', 'packs')
const content = loadContent(PACKS)
const FIGHTER = 'srd-5.2.1:fighter'
const ROGUE = 'srd-5.2.1:rogue'

const flat = (sheet, scope) =>
  sheet.modifiers
    .filter((m) => m.scope === scope && m.kind === 'flat')
    .reduce((total, m) => total + m.value, 0)

/** A fighter at `level`, with only the picks this test needs. */
function fighter(level, picks = {}) {
  return {
    id: 'f',
    name: 'F',
    ruleset: '5.1',
    level,
    classes: [{ classId: FIGHTER, level }],
    species: 'srd-5.2.1:human',
    background: 'srd-5.2.1:soldier',
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 13, cha: 8 },
    picks: {
      'fighter.l1.skills': ['perception', 'survival'],
      'fighter.l1.fighting_style': ['defense'],
      'soldier.l1.ability': ['two_one'],
      'soldier.l1.ability/two_one/plus2': ['str'],
      'soldier.l1.ability/two_one/plus1': ['con'],
      ...picks,
    },
    items: [{ uid: 'i', itemId: 'srd-5.2.1:longsword', qty: 1 }],
    equipped: { main_hand: 'i' },
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
}

/** The child nodes a taken feat opened, keyed by their own id suffix. */
function childOf(doc, parentId) {
  return allNodes(doc, content).filter((n) => n.id.startsWith(`${parentId}/`))
}

// ------------------------------------------------------------- the invariant

test('every feat is machine-readable, or says out loud that it is prose', () => {
  const feats = content.list('feat')
  // A vacuous pass is worse than a failure: this test once "passed" against an
  // empty list because it asked for the wrong kind name. The printed 5.2.1
  // chapter is 4 origin feats, Grappler, and the 7 Epic Boons; the 5.1 leftovers
  // are deprecated and therefore not listed.
  assert.equal(feats.length, 12, `expected the printed feat list, got ${feats.length}`)
  const offenders = []
  for (const feat of feats) {
    const hasNumbers = feat.effects && Object.keys(feat.effects).length > 0
    const hasNodes = (feat.nodes?.length ?? 0) > 0 || Boolean(feat.node)
    const hasUses = Boolean(feat.uses)
    if (hasNumbers || hasNodes || hasUses || feat.proseOnly === true) continue
    offenders.push(feat.id)
  }
  assert.deepEqual(
    offenders, [],
    `feats that do nothing and do not admit it: ${offenders.join(', ')}`,
  )
})

test('a feature or feat that is prose-only carries a reason', () => {
  for (const feat of content.list('feat')) {
    if (feat.proseOnly !== true) continue
    assert.equal(typeof feat.proseOnlyReason, 'string', `${feat.id} needs proseOnlyReason`)
    assert.ok(feat.proseOnlyReason.length > 10, `${feat.id}'s reason is a sentence`)
  }
})

// ----------------------------------------------------------- feats that ask

test('Skilled opens its own three-skill choice, like any other node', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['skilled'] })
  const opened = childOf(doc, 'fighter.l4.asi/feat/skilled')
  assert.equal(opened.length, 1, 'one child question')
  assert.equal(opened[0].count, 3, 'three skills')

  const pending = pendingNodes(doc, content).find((n) => n.id === opened[0].id)
  assert.ok(pending, 'and it is pending until answered')

  const answered = applyPick(doc, opened[0].id, ['arcana', 'history', 'medicine'], content)
  const sheet = derive(answered, content)
  for (const skill of ['arcana', 'history', 'medicine']) {
    assert.equal(sheet.skills[skill].proficient, true, `${skill} is proficient`)
  }
  assert.equal(flat(sheet, 'check:arcana'), sheet.skills.arcana.mod, 'and the registry agrees')
})

// --------------------------------------------------------------- Expertise

test('Expertise doubles proficiency instead of granting it', () => {
  const rogue = {
    id: 'r',
    name: 'R',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: ROGUE, level: 1 }],
    species: 'srd-5.2.1:human',
    background: 'srd-5.2.1:criminal',
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 12, cha: 10 },
    picks: {
      'rogue.l1.skills': ['stealth', 'sleight_of_hand', 'perception', 'acrobatics'],
      'rogue.l1.expertise': ['stealth', 'sleight_of_hand'],
    },
    items: [],
    equipped: {},
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(rogue, content)
  // DEX 16 (+3) + proficiency 2 + expertise 2
  assert.equal(sheet.skills.stealth.mod, 3 + 2 + 2)
  assert.equal(sheet.skills.stealth.proficient, true)
  assert.equal(sheet.skills.stealth.expertise, true)
  assert.equal(flat(sheet, 'check:stealth'), sheet.skills.stealth.mod)
  // a skill that was not expertised is untouched
  assert.equal(sheet.skills.perception.mod, 1 + 2)
  assert.ok(!sheet.skills.perception.expertise)
})

test('Expertise picks do not quietly hand out proficiency', () => {
  const doc = {
    id: 'r2',
    name: 'R2',
    ruleset: '5.1',
    level: 1,
    classes: [{ classId: ROGUE, level: 1 }],
    species: 'srd-5.2.1:human',
    background: null,
    abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 12, cha: 10 },
    picks: {
      'rogue.l1.skills': ['stealth', 'sleight_of_hand'],
      // nature was never granted, so expertising it must not make it proficient
      'rogue.l1.expertise': ['nature'],
    },
    items: [],
    equipped: {},
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    config: { feats: true, multiclassing: false, hpMode: 'average' },
  }
  const sheet = derive(doc, content)
  assert.equal(sheet.skills.nature.proficient, false)
  assert.ok(!sheet.skills.nature.expertise, 'expertise without proficiency is not a double')
})

// ------------------------------------------------------- flat grants that work

test('Alert adds five to initiative, in the total and in the registry', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['alert'] })
  const sheet = derive(doc, content)
  assert.equal(sheet.initiative, 1 + 5)
  assert.equal(flat(sheet, 'initiative'), sheet.initiative)
  assert.ok(
    sheet.modifiers.some((m) => m.scope === 'initiative' && /alert/i.test(m.source)),
    'the +5 names Alert',
  )
})

test('Grappler marks where advantage would apply and changes no number', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['grappler'] })
  const before = derive(fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['alert'] }), content)
  const sheet = derive(doc, content)

  const marker = sheet.modifiers.find((m) => m.scope === 'attack' && m.kind === 'advantage')
  assert.ok(marker, 'an advantage marker exists')
  assert.match(marker.condition, /grappled/i)
  // the attack roll itself is untouched by the marker
  const plain = before.attacks[0].toHit.total
  assert.equal(sheet.attacks[0].toHit.total, plain)
  assert.equal(flat(sheet, 'attack'), sheet.attacks[0].toHit.total)
})

test('Lucky turns its uses into a resource you can actually spend', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['lucky'] })
  const sheet = derive(doc, content)
  const lucky = sheet.resources.find((r) => /luck/i.test(r.id) || /luck/i.test(r.name))
  assert.ok(lucky, `expected a luck pool, got: ${sheet.resources.map((r) => r.id).join(', ')}`)
  assert.equal(lucky.max, 3)
  assert.equal(lucky.reset, 'long_rest')
})

test('Resilient raises the ability and grants the save, as two answers', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['resilient'] })
  const opened = childOf(doc, 'fighter.l4.asi/feat/resilient')
  assert.equal(opened.length, 2, 'which ability, and which save')

  const abilityNode = opened.find((n) => n.id.endsWith('/ability'))
  const saveNode = opened.find((n) => n.id.endsWith('/save'))
  let answered = applyPick(doc, abilityNode.id, ['wis'], content)
  answered = applyPick(answered, saveNode.id, ['wis'], content)

  const sheet = derive(answered, content)
  assert.equal(sheet.abilities.wis.score, 14, 'WIS 13 + 1')
  assert.equal(sheet.saves.wis.proficient, true, 'WIS save proficiency from the feat')
  assert.equal(flat(sheet, 'save:wis'), sheet.saves.wis.mod)
})

// --------------------------------------------------------------- Epic Boons

test('an Epic Boon opens a +1 ability question capped at 30', () => {
  const doc = fighter(19, { 'fighter.l19.epic_boon': ['epic_boon_combat_prowess'] })
  const opened = childOf(doc, 'fighter.l19.epic_boon/epic_boon_combat_prowess')
  assert.equal(opened.length, 1, 'one question: which ability')
  assert.equal(opened[0].apply?.max, 30, 'and the cap is printed on it')

  const answered = applyPick(doc, opened[0].id, ['str'], content)
  const sheet = derive(answered, content)
  // STR 16, +2 from the Soldier background, +1 from the boon
  assert.equal(sheet.abilities.str.score, 19, 'STR 16 + Soldier 2 + boon 1')
  assert.equal(sheet.abilities.str.capped, false)
})

test('a boon that prints Truesight puts it on the senses', () => {
  const doc = fighter(19, { 'fighter.l19.epic_boon': ['epic_boon_truesight'] })
  const opened = childOf(doc, 'fighter.l19.epic_boon/epic_boon_truesight')
  const answered = applyPick(doc, opened[0].id, ['wis'], content)
  const sheet = derive(answered, content)
  assert.equal(sheet.senses.truesight, 60)
  assert.equal(sheet.abilities.wis.score, 14)
})

// -------------------------------------------------------- what a feat owns

test('a feat question lives under the node that took it, so rewinding is clean', () => {
  const doc = fighter(4, { 'fighter.l4.asi': ['feat'], 'fighter.l4.asi/feat': ['skilled'] })
  const node = childOf(doc, 'fighter.l4.asi/feat/skilled')[0]
  const answered = applyPick(doc, node.id, ['arcana', 'history', 'medicine'], content)
  assert.deepEqual(picksOf(answered, node.id), ['arcana', 'history', 'medicine'])

  // clear the feat and the questions go with it
  const cleared = applyPick(answered, 'fighter.l4.asi/feat', [], content)
  assert.equal(childOf(cleared, 'fighter.l4.asi/feat').length, 0, 'no orphaned questions')
})
