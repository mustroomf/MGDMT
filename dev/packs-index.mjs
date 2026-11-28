/**
 * Write `packs/index.json` from the directory.
 *
 * Two consumers cannot list a folder and need the file to exist on disk:
 *
 *   - **the exe.** It is a window plus a static file server for the folder it sits in, so
 *     `git clone` + double-click (README, "the exe") boots the app from the repository
 *     root. `c21377d` deleted the hand-maintained list and nothing regenerated it at the
 *     root, so every clone since b73 opened to "404 Not Found — packs/index.json".
 *   - **any plain static server.** `python3 -m http.server`, a random nginx, `file://`.
 *
 * The dev server does not need it (`dev/serve.mjs` synthesises the answer) and neither
 * does the shipped zip (`desktop/stage.mjs` writes one), which is exactly why the gap was
 * invisible from both of them.
 *
 * Run after adding or removing a pack:
 *
 *     node dev/packs-index.mjs          # write it
 *     node dev/packs-index.mjs --check  # exit 1 if it is stale (also a test)
 */

import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { packsIndexText, scanPackIds } from './packs-dir.mjs'

const ROOT = join(import.meta.dirname, '..')
const PACKS = join(ROOT, 'packs')
const FILE = join(PACKS, 'index.json')

/** `{ packs: [...] }` as the directory says it, in the loader's own spelling. */
export async function expectedIndex(root = PACKS) {
  return packsIndexText(await scanPackIds(root))
}

/** True when the file on disk already says this. */
export async function indexIsCurrent(root = PACKS) {
  try {
    return (await readFile(join(root, 'index.json'), 'utf8')) === (await expectedIndex(root))
  } catch {
    return false
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  if (process.argv.includes('--check')) {
    const ok = await indexIsCurrent()
    if (!ok) {
      console.error('packs/index.json is stale — run: node dev/packs-index.mjs')
      process.exitCode = 1
    } else {
      console.log('packs/index.json is current')
    }
  } else {
    await writeFile(FILE, await expectedIndex())
    console.log(`wrote packs/index.json (${(await scanPackIds(PACKS)).join(', ')})`)
  }
}
