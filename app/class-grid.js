/**
 * The class picker, as a grid of tiles.
 *
 * Twelve rows in a `<select>` hide the shape of the choice: you cannot see that
 * you are picking between a Barbarian and a Wizard, only that there is a list. A
 * tile per class shows all of them at once, costs one click, and reads the same
 * whether the pack has twelve classes or two.
 *
 * Shared, because two places ask the question — the creator and the multiclass
 * picker — and a second copy would drift the moment one of them gained art.
 *
 * The mark is a placeholder for that art: `classes` carry none, and drawing twelve
 * fill-ins is worse than a short code. When the art exists the tile takes an
 * `<img>` in place of `classtile__mark` and nothing else changes.
 */

import { h } from './dom.js'

/**
 * A short mark per tile, distinct across the list.
 *
 * Two letters off the front is the obvious rule and it collides three times in
 * twelve: Barbarian/Bard, Warlock/Wizard, Sorcerer/… A placeholder has to tell the
 * tiles apart before it has to be pretty, so the mark is **first letter and last
 * letter** — BR/BD, WK/WD, SR/SD — and if that still collides it takes a third
 * letter from the middle.
 */
function classMarks(classes) {
  const used = new Set()
  const marks = []
  for (const def of classes) {
    const word = String(def.name ?? '?').toUpperCase().replace(/[^A-Z]/g, '') || '?'
    const candidates = [
      word[0] + word[word.length - 1],
      word[0] + word.slice(1, -1).replace(/[AEIOU]/g, '').slice(0, 2),
      word.slice(0, 2),
      word.slice(0, 3),
    ]
    let mark = candidates.find((candidate) => candidate && !used.has(candidate)) ?? word
    if (used.has(mark)) {
      let n = 2
      while (used.has(`${mark[0]}${n}`)) n += 1
      mark = `${mark[0]}${n}`
    }
    used.add(mark)
    marks.push(mark)
  }
  return marks
}

/**
 * `selectedId` may be null (nothing chosen yet). `onPick` receives the class def.
 * `disabled` marks a class that is already on the character.
 */
export function classGrid(classes, { selectedId = null, onPick, disabled = null } = {}) {
  const marks = classMarks(classes)
  return h('div', { class: 'classgrid' },
    ...classes.map((def, index) => {
      const taken = disabled?.(def) === true
      return h('button', {
        type: 'button',
        class: `classtile${taken ? ' classtile--taken' : ''}`,
        'aria-selected': selectedId === (def.$id ?? def.id) ? 'true' : null,
        'aria-disabled': taken ? 'true' : null,
        title: taken ? `${def.name} — already on this character` : def.name,
        onClick: () => { if (!taken) onPick?.(def) },
      },
        h('span', { class: 'classtile__mark' }, marks[index]),
        h('span', { class: 'classtile__name' }, def.name))
    }))
}
