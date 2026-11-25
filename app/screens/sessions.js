import { h } from '../dom.js'
import { panel, section, emptyState } from '../components.js'

export function renderSessions(store) {
  const body = panel(
    section('Sessions', store.sessions.length),
    emptyState('No sessions. The table-side tracker is Step 1c: HP, slots, conditions, turn order, undo. A session holds references to characters plus an overlay, so the same character can be in two sessions at once without conflict.'),
  )
  return [h('div', { class: 'frame__body', style: { gridTemplateColumns: 'minmax(0, 1fr)' } }, body)]
}
