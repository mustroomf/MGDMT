import { h } from '../dom.js'
import { panel, section, row, chip, fmt } from '../components.js'
import { allNodes, applyPick, optionStates, picksOf } from '../../engine/choices.js'
import { nodeLabel, optionLabel } from '../labels.js'

/**
 * The level-up surface. §6.2 says the unresolved nodes *are* the level-up UI,
 * so this screen walks the same list the engine hands out — no per-class code.
 */
export function renderBuild(store, doc, sheet) {
  const content = store.content
  const nodes = allNodes(doc, content).filter((node) => node.kind !== 'feature')

  const byLevel = new Map()
  for (const node of nodes) {
    if (!byLevel.has(node.$level)) byLevel.set(node.$level, [])
    byLevel.get(node.$level).push(node)
  }

  const selected = nodes.find((n) => n.id === store.ui.buildNode) ?? nodes[0] ?? null

  const center = h('main', { class: 'panel--open' },
    panel(
      h('div', { style: { display: 'grid', gap: '14px' } },
        ...[...byLevel.keys()].sort((a, b) => a - b).map((level) =>
          h('div', {},
            section(`Level ${level}`, byLevel.get(level).length),
            h('div', { class: 'stack stack--tight' },
              ...byLevel.get(level).map((node) => {
                const picks = picksOf(doc, node.id)
                const done = picks.length >= (node.kind === 'feature' ? 0 : (node.count ?? 1))
                return row({
                  glyph: done ? '●' : '○',
                  name: nodeLabel(node),
                  meta: picks.length ? picks.map((p) => label(store, p, node)).join(', ') : 'unresolved',
                  selected: selected?.id === node.id,
                  onClick: () => {
                    store.ui.buildNode = node.id
                    store.emit()
                  },
                })
              })))),
      ),
    ),
  )

  const right = panel(selected ? nodeDetail(store, doc, selected) : h('p', { class: 'detail__prose' }, 'No choices.'))

  return { center, right }
}

function nodeDetail(store, doc, node) {
  const states = optionStates(doc, node, store.content)
  const picks = picksOf(doc, node.id)
  const limit = node.count ?? 1

  return h('div', { class: 'detail' },
    h('span', { class: 'detail__kicker' }, `${node.kind} · level ${node.$level}`),
    h('div', { class: 'detail__head' },
      h('span', { class: 'detail__icon' }, node.kind.slice(0, 2).toUpperCase()),
      h('h2', { class: 'detail__title' }, nodeLabel(node))),
    h('div', { class: 'chiprow' },
      chip(picks.length ? `chosen ${picks.length}/${limit}` : `choose ${limit}`, picks.length ? 'accent' : undefined),
      chip(node.id, 'key')),
    h('p', { class: 'detail__prose' }, hintFor(node)),

    h('div', { style: { marginTop: '6px' } },
      h('div', { class: 'stack stack--tight' },
        ...states.map((state) => row({
          glyph: picks.includes(state.id) ? '●' : '·',
          name: label(store, state.id, node),
          meta: state.available ? '' : 'unavailable',
          note: state.available ? null : state.reason === 'taken' ? 'already taken' : state.reason,
          disabled: !state.available && !picks.includes(state.id),
          selected: picks.includes(state.id),
          onClick: async () => {
            const current = picksOf(doc, node.id)
            const next = current.includes(state.id)
              ? current.filter((p) => p !== state.id)
              : [...current, state.id].slice(0, limit)
            const updated = applyPick(doc, node.id, next, store.content)
            await store.saveCharacter(updated)
          },
        })))),
  )
}

function hintFor(node) {
  if (node.kind === 'either') return 'Pick one branch. The choice you make opens a nested decision under the derived key.'
  if (node.kind === 'subclass') return 'One subclass for this class. Changing it prunes the choices that hung off it.'
  if (node.kind === 'grant') return 'Choose from a global category rather than a class list.'
  if (node.count > 1) return `Choose ${node.count} distinct options. An option already taken elsewhere in this vocabulary is shown greyed.`
  return 'One option. Options already taken in the same vocabulary are shown greyed and cannot be chosen again.'
}

const label = (store, optionId, node) => optionLabel(store.content, optionId, node.$pack)
