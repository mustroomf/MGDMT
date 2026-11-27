import { h } from './dom.js'
import { allNodes, applyPick, availableOptions, picksOf } from '../engine/choices.js'

/**
 * Choices a rest can change, rendered where their consequences are.
 *
 * Content says *which* control and *where*: a node marked `restEditable: spellbook`
 * decides a spell table (the Druid's land), one marked `restEditable: defences`
 * decides what the character resists (the Fiend's resilience). Putting either on the
 * leveling tab would say the choice is permanent; putting it next to the thing it
 * rewrites says what the rules say.
 *
 * Generic on purpose — one flag in content, no node id in a screen — and shared, so
 * the two places that use it cannot drift apart in behaviour or in styling.
 */
export function restChoiceLines(store, doc, content, where, note = 'editable on a long rest', { compact = false } = {}) {
  const nodes = allNodes(doc, content).filter((node) => node.restEditable === where)
  if (!nodes.length) return []

  return nodes.map((node) => {
    const current = picksOf(doc, node.id)[0] ?? ''
    const options = availableOptions(doc, node, content)
    // Content labels a node for the list it usually sits in ("… — damage type"),
    // which is noise in a column that already says what the block is.
    const label = compact ? String(node.label ?? node.id).split(' — ')[0] : (node.label ?? node.id)
    const select = h('select', {
      class: 'field field--rest',
      'aria-label': `${label} (${note})`,
      title: note,
      onChange: (event) => {
        const next = applyPick(doc, node.id, [event.target.value], content)
        store.saveCharacter(next)
      },
    },
      ...options.map((id) => {
        const entity = content.get(id, node.$pack)
        return h('option', {
          value: id,
          selected: id === current ? true : null,
        }, entity?.name ?? id)
      }))

    // Two shapes, one control. The spellbook is a wide list of slots, so the row
    // reads left-to-right; the sheet's left panel is ~200px, where a label and a
    // select on one line leaves each of them unreadable, so they stack.
    if (compact) {
      return h('div', { class: 'rest-choice' },
        h('span', { class: 'rest-choice__label' }, label),
        select)
    }
    return h('div', { class: 'slot slot--rest' },
      h('span', { class: 'slot__name' }, label),
      h('div', { class: 'slot__value' }, select,
        h('span', { class: 'slot__restnote' }, note)))
  })
}
