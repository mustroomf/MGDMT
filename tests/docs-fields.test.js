/**
 * The reference's field tables must be the schema, not a memory of it.
 *
 * A reference that lists a key the engine does not read is worse than no reference: a porter
 * writes it, the pack loads, the rule silently does nothing — the exact failure the b82 warning
 * exists to catch. So the tables between the markers are generated from `ENTITY_FIELDS`, and
 * this test fails the moment the schema and the document disagree.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')

test('docs: the per-kind field tables in the reference match the schema', async () => {
  const { fieldsAreCurrent, renderFieldTables } = await import('../dev/doc-fields.mjs')
  assert.ok(await fieldsAreCurrent(join(ROOT, 'docs', 'content', 'REF-PACK-FORMAT.md')),
    'stale tables — run: node dev/doc-fields.mjs')

  // And the block says what this codebase promises: every kind in the schema appears.
  const { ENTITY_FIELDS } = await import('../engine/schema.js')
  const block = renderFieldTables()
  for (const kind of Object.keys(ENTITY_FIELDS)) {
    assert.ok(block.includes(`| \`${kind}\` |`), `${kind} is missing from the tables`)
  }
})
