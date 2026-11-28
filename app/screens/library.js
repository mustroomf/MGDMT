import { h } from '../dom.js'
import { panel, section, row, chip } from '../components.js'

export function renderLibrary(store) {
  const content = store.content
  const kinds = [...content.kinds].sort((a, b) => a[0].localeCompare(b[0]))
  const total = kinds.reduce((n, [, list]) => n + list.length, 0)

  const catalogue = panel(
    section('Installed packs', content.packs.length),
    h('div', { class: 'stack stack--tight' },
      ...content.packs.map((p) => row({ glyph: '▸', name: p.name, meta: `${p.id} · v${p.version}` }))),
    h('div', { style: { marginTop: '16px' } },
      section('Entities', total),
      h('div', { class: 'stack stack--tight' },
        ...kinds.map(([kind, list]) =>
          row({ glyph: '·', name: kind, meta: `${list.length}`, disabled: true })))),
  )

  // A field nobody reads is a typo until proven otherwise, and a porter should not have to
  // open a terminal to learn that `ration: rare` did nothing. Warnings, never errors: the
  // entity loaded, the value is preserved, and this is where you find out.
  const problems = content.warnings ?? []
  const warnings = problems.length
    ? panel(
      section('Content warnings', problems.length),
      h('p', { class: 'detail__prose' },
        'These loaded, but the engine does not read the field named. A spelling mistake is '
        + 'the usual reason; a field meant for a later version can be named with an x_ prefix '
        + 'to say so on purpose.'),
      h('div', { class: 'stack stack--tight' },
        ...problems.slice(0, 40).map((text) => h('div', { class: 'field-block' },
          h('span', { class: 'detail__prose' }, text)))))
    : null

  const about = panel(
    section('Read-only'),
    h('p', { class: 'detail__prose' },
      'Content is authored as YAML packs and never edited in the app. The engine holds zero content; anything questionable lives in a pack, with its own provenance line.'),
    h('div', { class: 'chiprow', style: { marginTop: '10px' } },
      ...content.packs.map((p) => chip(p.license, 'key'))),
  )

  const columns = warnings
    ? 'minmax(0,1fr) minmax(0,1fr) 320px'
    : 'minmax(0,1fr) 320px'
  return [h('div', { class: 'frame__body', style: { gridTemplateColumns: columns } },
    warnings ? h('div', { class: 'stack' }, warnings) : null, catalogue, about)]
}
