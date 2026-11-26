/**
 * Spell prose.
 *
 * The spell chapter is the one part of the pack that is *generated*: nobody
 * types a description, `dev/gen-spells.py` cuts the book into blocks and the
 * body text falls out of the split. That makes the block boundary the thing
 * worth testing, because it is the one place the generator can be wrong in a way
 * that still loads clean.
 *
 * It was wrong. `stream()` splits a line where a stat header begins, and the
 * text *before* that header — the previous spell's last line, with this spell's
 * name sitting at the end of it — was appended to the previous spell's body.
 * The name was read back out of it to name the new spell, and then left where it
 * was, so every description ended with the title of the spell below it on the
 * page: 338 of 339, all but the last.
 *
 * Order matters to the test: the artefact is specifically the *next* spell's
 * name, and `content.list` returns pack file order, so naming the successor is
 * exact. A prose sentence that merely mentions a spell is not a failure.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))
const spells = content.list('spell')
const body = (entry) => (typeof entry === 'string' ? entry : entry.text ?? '')

test('prose: a description ends at its own full stop, not at the next spell’s title', () => {
  const bleeding = []
  for (let i = 0; i < spells.length - 1; i++) {
    const last = body(spells[i].entries.at(-1) ?? '').trimEnd()
    const next = spells[i + 1]
    if (last.endsWith(` ${next.name}`)) bleeding.push(`${spells[i].id} → '${next.name}'`)
  }
  assert.deepEqual(bleeding, [], 'no body ends with the name of the spell after it')
})

test('prose: the boundary lands on the sentence', () => {
  const get = (id) => content.get(`srd-5.2.1:${id}`)
  assert.equal(
    body(get('acid_arrow').entries.at(-1)),
    'The damage (both initial and later) increases by 1d4 for each spell slot level above 2.',
    'the upcast clause keeps its own full stop and nothing after it',
  )
  assert.equal(
    body(get('acid_splash').entries.at(-1)),
    'The damage increases by 1d6 when you reach levels 5 (2d6), 11 (3d6), and 17 (4d6).',
    'and so does a cantrip’s upgrade clause',
  )
  assert.equal(get('acid_splash').entries.at(-1).label, 'Cantrip Upgrade',
    'the run-in label still runs in — the fix trimmed the tail, not the shape')
})

test('prose: no body ends with any spell’s title, whatever the order', () => {
  // The stronger, order-independent form of the first test: if a description
  // ever picks up a title again, this notices even if the chapter is re-sorted.
  const names = new Set(spells.map((spell) => spell.name))
  const bleeding = []
  for (const spell of spells) {
    const last = body(spell.entries.at(-1) ?? '').trimEnd()
    for (const name of names) {
      if (name !== spell.name && last.endsWith(` ${name}`)) bleeding.push(`${spell.id} → '${name}'`)
    }
  }
  assert.deepEqual(bleeding, [], 'no title is welded onto the end of a body')
})

test('prose: every spell body is whole', () => {
  for (const spell of spells) {
    assert.ok(spell.entries.length > 0, `${spell.id} has a body`)
    for (const entry of spell.entries) {
      assert.ok(body(entry).trim().length > 0, `${spell.id} has no empty paragraph`)
    }
    assert.ok(spell.name.trim().length > 0, `${spell.id} is named`)
  }
  assert.equal(new Set(spells.map((spell) => spell.id)).size, spells.length, 'ids are unique')
})

test('prose: a table row sits inside its table, not after the paragraphs below it', () => {
  // `dev/srd-columns.py` sorts a page's blocks by their bounding box, and a box
  // that has swallowed a table row starts *above* the row — so the row was read
  // after the paragraphs printed beneath it, or fell off the end of the spell
  // altogether. The sort now uses the first line's baseline. These five are the
  // whole population of that defect: a row that had a sentence after it.
  const whole = (id) => content.get(`srd-5.2.1:${id}`).entries.map(body).join(' ')
  const before = (text, early, late, why) => {
    assert.ok(text.includes(early), `'${early}' is present`)
    assert.ok(text.includes(late), `'${late}' is present`)
    assert.ok(text.indexOf(early) < text.indexOf(late), why)
  }

  before(whole('augury'), 'Good and bad Indifference Neither good nor bad',
    'The spell doesn’t account', 'the fourth omen row closes the table the paragraph then explains')
  before(whole('creation'), 'Adamantine or mithral 1 minute',
    'Using a Higher-Level Spell Slot', 'the fifth material row is above the upcast clause, not after it')
  before(whole('scrying'), 'bit of nail −10',
    'On a successful save', 'the last connection row closes the second table before the save text')
  before(whole('reincarnate'), 'Orc Gnome Tiefling',
    'The reincarnated creature', 'the last species row is in the table')
  before(whole('confusion'), '9–10 The target chooses its behavior',
    'At the end of each of its turns', 'the tenth behaviour row is in the table')

  assert.doesNotMatch(body(content.get('srd-5.2.1:confusion').entries.at(-1)), /9–10/,
    'and the upcast clause carries only the clause')
})

test('prose: one spell was named by half its title, and every old spelling still resolves', () => {
  // Same reader: `trailing_name` walks backwards over the line above the stat
  // block, and `into` was not one of the words it accepts, so `Meld into Stone`
  // shipped as `stone` / "Stone" — the right body under the wrong name.
  const spell = content.get('srd-5.2.1:meld_into_stone')
  assert.equal(spell.name, 'Meld into Stone')
  assert.equal(spell.id, 'meld_into_stone')
  assert.doesNotMatch(spell.entries.map(body).join(' '), /Meld into\s*$/,
    'and no body keeps the cut-off title at its end')

  // Old saves hold the bad id, so the old spelling resolves to the same entity.
  for (const old of ['stone', 'srd-5.2.1:stone', 'srd-5.1:stone']) {
    assert.equal(content.get(old)?.$id, 'srd-5.2.1:meld_into_stone', `${old} still resolves`)
  }
})
