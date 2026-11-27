import { h } from '../dom.js'
import { BUILD, FEATURES } from '../build.js'
import { panel, section, chip } from '../components.js'
import { checkForUpdate, describeResult, manifestUrl, updateBanner } from '../update.js'
import { derive } from '../../engine/derive.js'
import { allNodes, pendingNodes } from '../../engine/choices.js'
import { validateCharacter } from '../../engine/schema.js'

const json = (value) => h('pre', { class: 'devjson' }, JSON.stringify(value, null, 2))

/** The /dev panel from §11: jump, dump, validation report. */
export function renderDev(store) {
  const reports = store.characterDocs.map((doc) => {
    let error = null
    try {
      validateCharacter(doc, store.content)
    } catch (err) {
      error = err.message
    }
    const sheet = error ? null : derive(doc, store.content)
    return {
      doc,
      error,
      sheet,
      pending: error ? [] : pendingNodes(doc, store.content).map((n) => n.id),
      nodes: error ? 0 : allNodes(doc, store.content).length,
    }
  })

  const documents = panel(
    section('Documents', reports.length),
    h('div', { class: 'stack' },
      ...reports.map((r) =>
        h('div', { class: 'stack stack--tight' },
          h('div', { class: 'chiprow' },
            chip(r.doc.id, 'key'),
            chip(r.error ? 'invalid' : 'valid', r.error ? 'accent' : undefined),
            chip(`L${r.doc.level}`, 'key')),
          json({
            error: r.error,
            pending: r.pending,
            resolvedChoiceNodes: r.nodes,
            derived: r.sheet && {
              ac: r.sheet.ac, hpMax: r.sheet.hpMax, prof: r.sheet.profBonus,
              attacks: r.sheet.attackCount, speed: r.sheet.speed,
              darkvision: r.sheet.senses.darkvision, warnings: r.sheet.warnings,
            },
          })))),
    h('div', { style: { marginTop: '16px' } },
      section('Engine'),
      json({
        packs: store.content.packs.map((p) => `${p.id}@${p.version}`),
        entities: Object.fromEntries([...store.content.kinds].map(([k, v]) => [k, v.length])),
        choiceNodes: store.content.nodes.size,
      })),
  )

  const storage = panel(
    section('Storage'),
    json({ characters: store.characters.length, sessions: store.sessions.length }),
    h('div', { class: 'stack', style: { marginTop: '12px' } },
      h('button', {
        class: 'btn',
        type: 'button',
        onClick: async () => {
          const text = await store.platform.exportAll()
          const blob = new Blob([text], { type: 'application/json' })
          const a = document.createElement('a')
          a.href = URL.createObjectURL(blob)
          a.download = 'goobable-backup.json'
          a.click()
        },
      }, 'Export bundle'),
      h('button', {
        class: 'btn btn--quiet',
        type: 'button',
        onClick: async () => {
          await store.resetLibrary()
          store.go({ name: 'home' })
        },
      }, 'Reset library'),
      h('button', {
        class: 'btn btn--quiet',
        type: 'button',
        onClick: () => {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i)
            if (key?.startsWith('goobable/')) localStorage.removeItem(key)
          }
          location.reload()
        },
      }, 'Wipe local storage')),
    h('div', { style: { marginTop: '16px' } },
      section('Updates'),
      json({ build: BUILD, manifest: manifestUrl() ?? 'not configured' }),
      h('div', { class: 'chiprow', style: { marginTop: '8px' } },
        h('button', {
          class: 'btn',
          type: 'button',
          onClick: async () => {
            const status = document.querySelector('.updatecheck')
            if (status) status.textContent = 'Checking…'
            const result = await checkForUpdate()
            if (status) status.textContent = describeResult(result)
            if (result.state === 'update') {
              const banner = updateBanner(result)
              if (banner) document.body.append(banner)
            }
          },
        }, 'Check for updates')),
      h('p', { class: 'detail__prose updatecheck', style: { marginTop: '8px' } }, 'Not checked yet')),
    h('p', { class: 'detail__prose', style: { marginTop: '10px' } }, `Build ${BUILD} · ${FEATURES.join(', ')}.`),
    h('p', { class: 'detail__prose' },
      `Data version ${store.retired ? `retired ${store.retired.retired} stale document${store.retired.retired === 1 ? '' : 's'} on boot` : 'current'}.`),
  )

  return [h('div', { class: 'frame__body', style: { gridTemplateColumns: 'minmax(0, 1fr) 340px' } }, documents, storage)]
}
