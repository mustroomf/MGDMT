/**
 * A documentation link that does not resolve is a doc that lies.
 *
 * Tonight the same fact lived in three places and two of them rotted: `docs/content/IMPORTING.md`
 * §9 documented `speeds:` while §15 said "no per-mode speeds", and a paste of a checker
 * run disagreed with the checker. Moving files without a gate is how that gets worse — so
 * every relative markdown link and every `docs/*.md` reference in the live docs must
 * resolve to a file that exists.
 *
 * What is *not* checked, on purpose: links into `room/` and `BUILD.txt`/`CHANGELOG.md`.
 * Those are history — a log entry that says `docs/HANDOFF.md` is telling you where the file
 * was on that day, and rewriting it would be a lie about the past.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const LIVE = ['README.md', 'docs', 'dev']   // the docs a reader is meant to follow today

async function markdownFiles(entry) {
  const full = join(ROOT, entry)
  const out = []
  const walk = async (dir) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const item of entries) {
      const path = join(dir, item.name)
      if (item.isDirectory()) {
        if (item.name === 'node_modules' || item.name === 'superpowers') continue
        await walk(path)
      } else if (item.name.endsWith('.md')) {
        out.push(path)
      }
    }
  }
  if (entry.endsWith('.md')) return [full]
  await walk(full)
  return out
}

test('docs: every relative link and docs/ reference in the live docs resolves', async () => {
  const files = (await Promise.all(LIVE.map(markdownFiles))).flat()
  assert.ok(files.length >= 8, `found the docs to check (${files.length})`)

  const broken = []
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    const where = relative(ROOT, file)

    // `[label](path)` — relative links only; http(s), mailto and anchors are not ours.
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = match[1]
      if (/^(https?:|mailto:|#)/.test(href)) continue
      const path = href.split('#')[0]
      if (!path) continue
      const target = path.startsWith('/') ? join(ROOT, path) : resolve(dirname(file), path)
      try {
        await readFile(target)
      } catch {
        broken.push(`${where}: link to '${href}' does not resolve`)
      }
    }

    // `docs/X.md` / `docs/X/Y.md` written as prose or as a code span.
    for (const match of text.matchAll(/(?:^|[^(\w/])(docs\/[\w./-]+\.md)/g)) {
      const path = match[1]
      try {
        await readFile(join(ROOT, path))
      } catch {
        broken.push(`${where}: references '${path}', which does not exist`)
      }
    }
  }

  assert.deepEqual(broken, [], broken.join('\n'))
})
