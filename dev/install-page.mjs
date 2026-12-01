/**
 * The install page is generated per publish, and its macOS half depends on whether a macOS
 * archive exists *this time*. Those paragraphs sit between markers so a Windows-only publish
 * can drop them, and the dropping lives here rather than inline in `publish.mjs` so it can be
 * tested: a stray marker would ship a page advertising a file nobody uploaded, which is the
 * same class of bug as a page naming last week's archive.
 */

export const MACOS_BEGIN = '<!-- macos:begin -->'
export const MACOS_END = '<!-- macos:end -->'

/**
 * The marker comments themselves removed, regions kept.
 *
 * A publish that keeps the macOS paragraphs used to ship the `<!-- macos:begin -->`
 * tokens with them: invisible in a browser, visible to anyone reading the page source,
 * and impossible to grep for afterwards because the text said `macos:end` in the middle
 * of a sentence. The template keeps its markers; the generated page keeps nothing.
 */
export function stripMarkers(html) {
  return String(html).replace(/[ \t]*<!-- macos:(?:begin|end) -->/g, '')
}

/** Every marked region removed, together with the whitespace that held it. */
export function stripMacos(html) {
  return String(html).replace(/[ \t]*<!-- macos:begin -->[\s\S]*?<!-- macos:end -->[ \t]*\n?/g, '')
}

/** True when every `begin` has an `end`. An unclosed marker strips nothing and ships lies. */
export function markersBalanced(html) {
  const text = String(html)
  return text.split(MACOS_BEGIN).length === text.split(MACOS_END).length
}
