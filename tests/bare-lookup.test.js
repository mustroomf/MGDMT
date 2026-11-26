/**
 * Looking an entity up by its bare id.
 *
 * Picks store bare ids on purpose (`picks['fighter.l1.fighting_style'] =
 * ['defense']`), and so does `items[].itemId` until a save rewrites it, so
 * `content.get('club')` is a call the screens make all the time. `extends` is
 * merged once at load precisely so that call can never return a half-entity —
 * `engine/packs.js` says so where it does the merging: "nothing downstream ever
 * sees a half-entity".
 *
 * It could, for one call shape. The bare-id index was built *before* the merge,
 * so it kept pointing at the pre-merge objects: every field an entity declared
 * itself was there, and everything it inherited was not. A Club looked like a
 * club and had no description, because the description lives on `prose_haft`.
 * Namespaced lookups (`content.get('srd-5.2.1:club')`) were correct, which is
 * why the prose tests passed — they ask by namespace.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { loadContent } from '../dev/load.js'

const content = loadContent(join(import.meta.dirname, '..', 'packs'))

test('bare: an inherited field is there when asked by bare id', () => {
  const club = content.get('club')
  assert.ok(club, 'the club resolves')
  assert.equal(club.$base, 'srd-5.2.1:prose_haft', 'and it is the merged entity, not the raw one')
  assert.match(club.description, /seasoned wood/, 'the description came from the template')
})

test('bare: bare and namespaced lookups agree', () => {
  for (const id of ['club', 'longsword', 'greatsword', 'handaxe']) {
    const bare = content.get(id)
    const named = content.get(`srd-5.2.1:${id}`)
    assert.equal(bare.$base, named.$base, `${id} merges the same way either way`)
    assert.equal(bare.description, named.description, `${id} reads the same either way`)
  }
})

test('bare: a pick resolves to the merged entity', () => {
  // Item pickers offer bare ids (`optionsFor` uses `entity.id`), so this is the
  // exact path an inventory add takes.
  const viaPick = content.optionEntity('club', 'srd-5.2.1')
  assert.ok(viaPick.description, 'the entity a pick points at is whole')
})

test('bare: a template still resolves to itself', () => {
  const template = content.get('prose_haft')
  assert.equal(template.$base, undefined, 'no parent to name')
  assert.match(template.description, /seasoned wood/)
})
