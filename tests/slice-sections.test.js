/**
 * Cutting by section instead of by page.
 *
 * The two failure modes porter reported, reproduced as fixtures: a slice that opens with the
 * previous entry's tail, and a section whose content continues past a page break.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { sliceAll, sectionBounds } from '../dev/slice-sections.mjs'

const pages = [
  // 1: the end of the previous entry, then the start of ours
  'Devotion Spells\nAura of Devotion ends the charm.\nOath of Devotion ends here.\n\nOath of Glory\nYou and your companions are legend.\n',
  // 2: ours continues — a table that a page cut would split
  'Glory Spells\n3rd: Guiding Bolt\n5th: Enhance Ability\n',
  // 3: the next entry begins on the same page
  'Oath of the Ancients\nKindle the light.\n',
]

test('slice: a section starts at its heading, not at the page break', () => {
  const bounds = sectionBounds(pages, { name: 'Oath of Glory', startPage: 1 }, { name: 'Oath of the Ancients' })
  assert.ok(!bounds.error, bounds.error)
  const text = pages.join('\n').slice(bounds.from, bounds.to)
  assert.match(text, /^Oath of Glory/, 'the previous entry’s tail is gone')
  assert.doesNotMatch(text, /Devotion ends here/, 'and nothing of it leaks in')
  assert.match(text, /Glory Spells\n3rd: Guiding Bolt/, 'the table that crossed the page break survives')
  assert.doesNotMatch(text, /Oath of the Ancients/, 'and the next entry does not')
})

test('slice: a heading the TOC spells differently is an error, not a guess', () => {
  const bounds = sectionBounds(pages, { name: 'Oath of the Watchers', startPage: 1, endPage: 2 })
  assert.match(bounds.error ?? '', /heading not found on pages 1–2/)
})

test('slice: every section in a TOC either cuts cleanly or names why not', () => {
  const slices = sliceAll(pages, [
    { name: 'Oath of Glory', startPage: 1, endPage: 2 },
    { name: 'Oath of the Ancients', startPage: 3 },
    { name: 'Oath of Nothing', startPage: 3 },
  ])
  assert.equal(slices.filter((slice) => slice.text).length, 2)
  const failed = slices.find((slice) => slice.error)
  assert.match(failed.error, /Oath of Nothing/)
})
