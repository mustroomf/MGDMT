/**
 * Cut a PDF text extraction **by section**, not by page.
 *
 * The porter's report (b87) is the reason this exists: `make_slices.py` cut at page boundaries, so
 * six of eight subclass slices lost a feature or a table that continued onto the next page, and
 * every slice opened with the tail of the entry before it (Devotion → Glory, Abjurer → Diviner).
 * A page is a printing decision; a section is a rules object.
 *
 * The TOC and the subject map already carry the page ranges, so the boundary is knowable:
 *
 *   1. the slice **starts at its own heading** — the first line on or after `startPage` that is the
 *      section's title. That drops the previous entry's tail by construction, instead of hoping the
 *      page break fell in the right place.
 *   2. it **ends at the next section's heading** (or the end of `endPage` when it is last), so a
 *      table or a feature that continues past the page break stays in the slice.
 *
 * Nothing here guesses at typography: a heading that cannot be found is an error with the pages it
 * searched, because the alternative — a slice that silently starts mid-sentence — is what produced
 * "If this causes the attack to hit, the" as the last line of a feature.
 *
 *   node dev/slice-sections.mjs --pages pages.json --toc toc.json --out slices/
 *
 * `pages.json` is `{ "131": "text of page 131", ... }` (or an array, index 0 = page 1).
 * `toc.json` is `[{ "name": "Oath of Glory", "startPage": 44, "endPage": 45 }, ...]`, in book
 * order — `endPage` is optional and defaults to the next entry's `startPage`.
 */

import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Whitespace-insensitive, case-insensitive, punctuation-tolerant comparison of a heading. */
export function normaliseHeading(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Is `line` this heading? A heading may be printed with a colon or a level suffix ("Glory Spells"). */
function isHeading(line, heading) {
  const a = normaliseHeading(line)
  const b = normaliseHeading(heading)
  if (!a || !b) return false
  return a === b || a.startsWith(`${b} `) || a.startsWith(`${b}:`)
}

/**
 * The character range one section occupies in the flattened page text.
 *
 * `pages` is the array of page strings (index 0 = page 1). Returns `{ from, to, startPage }`, or
 * `{ error }` naming the pages searched — never a silent guess.
 */
export function sectionBounds(pages, section, next = null) {
  const startPage = Number(section.startPage)
  const endPage = Number(section.endPage ?? next?.startPage ?? pages.length)
  if (!Number.isFinite(startPage) || startPage < 1) {
    return { error: `'${section.name}' has no usable startPage` }
  }
  if (endPage < startPage) {
    return { error: `'${section.name}' ends (page ${endPage}) before it starts (page ${startPage})` }
  }

  const offsets = []
  let at = 0
  for (const page of pages) {
    offsets.push(at)
    at += page.length + 1        // the newline that joins pages
  }
  const flat = pages.join('\n')
  const pageStart = (n) => offsets[Math.min(Math.max(n, 1), pages.length) - 1]
  const pageEnd = (n) => (n >= pages.length ? flat.length : offsets[n])

  const window = flat.slice(pageStart(startPage), pageEnd(endPage))
  const headingAt = lineOffset(window, section.name)
  if (headingAt === null) {
    return {
      error: `'${section.name}': heading not found on pages ${startPage}–${endPage}`
        + ' — check the TOC title against the printed heading',
    }
  }
  const from = pageStart(startPage) + headingAt

  if (next) {
    const nextAt = lineOffset(flat.slice(from), next.name)
    if (nextAt !== null) return { from, to: from + nextAt, startPage }
  }
  return { from, to: pageEnd(endPage), startPage }
}

/** Offset of the first line matching `heading` in `text`, or null. */
function lineOffset(text, heading) {
  let at = 0
  for (const line of text.split('\n')) {
    if (isHeading(line, heading)) return at
    at += line.length + 1
  }
  return null
}

/** Every slice for a TOC, in book order. `slices` entries carry text or an error, never both. */
export function sliceAll(pages, toc) {
  const out = []
  for (let index = 0; index < toc.length; index++) {
    const section = toc[index]
    const next = toc[index + 1] ?? null
    const bounds = sectionBounds(pages, section, next)
    if (bounds.error) {
      out.push({ name: section.name, error: bounds.error })
      continue
    }
    const text = pages.join('\n').slice(bounds.from, bounds.to).trim()
    if (!text) {
      out.push({ name: section.name, error: `'${section.name}': empty slice` })
      continue
    }
    // A slice that does not begin with its heading is the bug this tool exists to prevent, so it
    // is reported rather than written.
    const firstLine = text.split('\n').find((line) => line.trim())
    out.push(isHeading(firstLine ?? '', section.name)
      ? { name: section.name, text }
      : { name: section.name, error: `'${section.name}': slice starts with '${firstLine ?? ''}'` })
  }
  return out
}

/* ── CLI ─────────────────────────────────────────────────────────────────── */

const viaCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (viaCli) {
  const argv = process.argv.slice(2)
  const arg = (name) => {
    const index = argv.indexOf(`--${name}`)
    return index >= 0 ? argv[index + 1] : null
  }
  const pagesPath = arg('pages')
  const tocPath = arg('toc')
  const outDir = arg('out')
  if (!pagesPath || !tocPath || !outDir) {
    console.error('usage: node dev/slice-sections.mjs --pages pages.json --toc toc.json --out DIR')
    process.exit(2)
  }
  const rawPages = JSON.parse(await readFile(pagesPath, 'utf8'))
  const pages = Array.isArray(rawPages)
    ? rawPages.map(String)
    : Object.keys(rawPages).sort((a, b) => Number(a) - Number(b)).map((key) => String(rawPages[key]))
  const toc = JSON.parse(await readFile(tocPath, 'utf8'))

  const slices = sliceAll(pages, toc)
  await mkdir(outDir, { recursive: true })
  let written = 0
  for (const slice of slices) {
    if (slice.error) {
      console.error(`✗ ${slice.error}`)
      continue
    }
    const file = slice.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase()
    await writeFile(join(outDir, `${file}.txt`), `${slice.text}\n`, 'utf8')
    written += 1
  }
  console.log(`${written}/${slices.length} sections cut into ${outDir}`)
  process.exit(written === slices.length ? 0 : 1)
}
