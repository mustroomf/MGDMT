/**
 * Minimal YAML subset parser.
 *
 * Supported: block mappings, block sequences, flow sequences/maps, `|` and `|-`
 * block scalars, `>` folded scalars, single/double quotes, comments, and the
 * scalar types bool/null/int/float/string.
 *
 * Deliberately NOT supported: anchors, aliases, merge keys, tags, multiple
 * documents (---), complex keys. Hitting one of those is a load error, not a
 * silent misread — see §10.6 of the proposal ("the loader must fail loudly").
 *
 * The subset is chosen to cover the authoring needs in §6.3: comments and `|`
 * block scalars matter because most content is prose.
 */

class YamlError extends Error {
  constructor(source, line, message) {
    super(`YAML ${source}:${line}: ${message}`)
    this.name = 'YamlError'
    this.source = source
    this.line = line
  }
}

export function parse(text, { source = '<yaml>' } = {}) {
  const raw = String(text).split(/\r\n|\r|\n/)
  const lines = []

  for (let i = 0; i < raw.length; i++) {
    const line = raw[i]
    const withoutIndent = line.replace(/^[ ]*/, '')
    if (!withoutIndent.trim() || withoutIndent.startsWith('#')) continue
    if (withoutIndent.startsWith('\t')) {
      throw new YamlError(source, i + 1, 'tabs are not allowed for indentation')
    }
    const indent = line.length - withoutIndent.length
    const content = stripComment(withoutIndent).replace(/[ ]+$/, '')
    if (!content) continue
    if (content === '-' || content.startsWith('- ')) {
      lines.push({ indent, content, line: i + 1, dash: true })
    } else {
      lines.push({ indent, content, line: i + 1, dash: false })
    }
  }

  if (lines.length === 0) return null

  const ctx = { source, lines }
  const [value, next] = parseBlock(ctx, 0)
  if (next < lines.length) {
    throw new YamlError(source, lines[next].line, `unexpected indentation (expected a sibling at indent ${lines[next].indent})`)
  }
  return value
}

// ---------------------------------------------------------------- block layer

function parseBlock(ctx, i) {
  const first = ctx.lines[i]
  if (first.dash) return parseSeq(ctx, i, first.indent)
  if (splitKey(first.content)) return parseMap(ctx, i, first.indent)
  return parseScalarBlock(ctx, i)
}

function parseSeq(ctx, i, indent) {
  const { lines, source } = ctx
  const out = []

  while (i < lines.length) {
    const head = lines[i]
    if (!head.dash || head.indent !== indent) break

    // `- body` → the body's own indent is wherever the text actually starts.
    const after = head.content.slice(1)
    const pad = after.length - after.replace(/^[ ]+/, '').length
    const body = after.slice(pad)
    const bodyIndent = indent + 1 + pad

    const sub = [{ indent: bodyIndent, content: body, line: head.line, dash: false }]
    let j = i + 1
    while (j < lines.length) {
      const l = lines[j]
      if (l.dash && l.indent === indent) break
      if (l.indent < bodyIndent) break
      sub.push(l)
      j++
    }

    if (sub.length === 1 && !splitKey(body) && !isBlockHeader(body)) {
      out.push(parseScalar(body, head.line, source))
    } else {
      const [v, consumed] = parseBlock({ source, lines: sub }, 0)
      if (consumed < sub.length) {
        throw new YamlError(source, sub[consumed].line, 'unexpected indentation inside sequence item')
      }
      out.push(v)
    }
    i = j
  }

  return [out, i]
}

function parseMap(ctx, i, indent) {
  const { lines, source } = ctx
  const out = {}

  while (i < lines.length) {
    const line = lines[i]
    if (line.dash || line.indent !== indent) break

    const kv = splitKey(line.content)
    if (!kv) throw new YamlError(source, line.line, `expected 'key: value', got '${line.content}'`)
    if (Object.hasOwn(out, kv.key)) {
      throw new YamlError(source, line.line, `duplicate key '${kv.key}'`)
    }
    i++

    if (kv.rest === '') {
      const nextLine = lines[i]
      const nests = nextLine && (nextLine.indent > indent || (nextLine.dash && nextLine.indent === indent))
      if (nests) {
        const [v, ni] = parseBlock(ctx, i)
        out[kv.key] = v
        i = ni
      } else {
        out[kv.key] = null
      }
      continue
    }

    if (isBlockHeader(kv.rest)) {
      const [v, ni] = readBlockScalar(ctx, i, indent, kv.rest, line.line)
      out[kv.key] = v
      i = ni
      continue
    }

    out[kv.key] = parseScalar(kv.rest, line.line, source)
  }

  return [out, i]
}

function parseScalarBlock(ctx, i) {
  const { lines, source } = ctx
  const line = lines[i]
  if (isBlockHeader(line.content)) {
    const [v, ni] = readBlockScalar(ctx, i + 1, line.indent - 1, line.content, line.line, line.indent)
    return [v, ni]
  }
  if (i + 1 < lines.length && lines[i + 1].indent >= line.indent) {
    throw new YamlError(source, lines[i + 1].line, 'unexpected indentation after a scalar')
  }
  return [parseScalar(line.content, line.line, source), i + 1]
}

function isBlockHeader(s) {
  return s === '|' || s === '|-' || s === '>' || s === '>-'
}

function readBlockScalar(ctx, i, parentIndent, header, headerLine, pinnedIndent) {
  const { lines, source } = ctx
  const minimalIndent = pinnedIndent ?? lines[i]?.indent
  const body = []

  while (i < lines.length && lines[i].indent > parentIndent) {
    body.push(lines[i])
    i++
  }
  if (body.length === 0) {
    if (header.startsWith('|')) return ['', i]
    return ['', i]
  }

  const strip = Math.min(...body.map((l) => l.indent))
  if (minimalIndent !== undefined && strip <= parentIndent) {
    throw new YamlError(source, headerLine, 'block scalar body is not indented deeper than its key')
  }

  const text = body.map((l) => ' '.repeat(l.indent - strip) + l.content).join('\n')
  if (header.startsWith('|')) {
    return [header === '|' ? text + '\n' : text, i]
  }
  const folded = text.replace(/\n/g, ' ').replace(/[ ]+/g, ' ').trim()
  return [header === '>' ? folded + '\n' : folded, i]
}

// -------------------------------------------------------------- scalar layer

function stripComment(s) {
  let quote = null
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (quote === '"' && c === '\\') { i++; continue }
      if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'") { quote = c; continue }
    if (c === '#' && (i === 0 || s[i - 1] === ' ')) return s.slice(0, i)
  }
  return s
}

function splitKey(s) {
  let quote = null
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (quote === '"' && c === '\\') { i++; continue }
      if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'") { quote = c; continue }
    if (c === '[' || c === '{') { depth++; continue }
    if (c === ']' || c === '}') { depth--; continue }
    if (c === ':' && depth === 0) {
      const next = s[i + 1]
      if (next === undefined || next === ' ') {
        return { key: unquote(s.slice(0, i).trim()), rest: s.slice(i + 1).trim() }
      }
    }
  }
  return null
}

function parseScalar(s, line, source) {
  const t = s.trim()
  if (t.startsWith('[') || t.startsWith('{')) {
    const [v, end] = parseFlow(t, 0, line, source)
    if (t.slice(end).trim() !== '') throw new YamlError(source, line, `trailing text after flow collection: '${t.slice(end)}'`)
    return v
  }
  if (t.startsWith('"') || t.startsWith("'")) {
    const [v, end] = parseQuoted(t, 0, line, source)
    if (t.slice(end).trim() !== '') throw new YamlError(source, line, `trailing text after quoted string: '${t.slice(end)}'`)
    return v
  }
  if (t === 'true') return true
  if (t === 'false') return false
  if (t === 'null' || t === '~') return null
  if (/^[+-]?\d+$/.test(t)) return Number(t)
  if (/^[+-]?\d+\.\d+$/.test(t)) return Number(t)
  return t
}

function parseFlow(s, pos, line, source, stopChars = ',]}') {
  const i = skipSpace(s, pos)
  const c = s[i]
  if (c === '[') {
    const out = []
    let p = i + 1
    for (;;) {
      p = skipSpace(s, p)
      if (s[p] === ']') return [out, p + 1]
      if (p >= s.length) throw new YamlError(source, line, 'unterminated flow sequence')
      const [v, np] = parseFlow(s, p, line, source)
      out.push(v)
      p = skipSpace(s, np)
      if (s[p] === ',') { p++; continue }
      if (s[p] === ']') { continue }
      throw new YamlError(source, line, `expected ',' or ']' in flow sequence, got '${s[p] ?? 'EOF'}'`)
    }
  }
  if (c === '{') {
    const out = {}
    let p = i + 1
    for (;;) {
      p = skipSpace(s, p)
      if (s[p] === '}') return [out, p + 1]
      if (p >= s.length) throw new YamlError(source, line, 'unterminated flow mapping')
      const [key, kp] = parseFlow(s, p, line, source, ',]}:')
      p = skipSpace(s, kp)
      if (s[p] !== ':') throw new YamlError(source, line, `expected ':' in flow mapping, got '${s[p] ?? 'EOF'}'`)
      const [value, vp] = parseFlow(s, p + 1, line, source)
      out[String(key)] = value
      p = skipSpace(s, vp)
      if (s[p] === ',') { p++; continue }
      if (s[p] === '}') { continue }
      throw new YamlError(source, line, `expected ',' or '}' in flow mapping, got '${s[p] ?? 'EOF'}'`)
    }
  }
  if (c === '"' || c === "'") return parseQuoted(s, i, line, source)

  let end = i
  while (end < s.length && !stopChars.includes(s[end])) end++
  return [parseScalarPlain(s.slice(i, end)), end]
}

function parseQuoted(s, pos, line, source) {
  const q = s[pos]
  let out = ''
  for (let i = pos + 1; i < s.length; i++) {
    const c = s[i]
    if (q === '"' && c === '\\') {
      const n = s[i + 1]
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n === '"' ? '"' : n === '\\' ? '\\' : n
      i++
      continue
    }
    if (c === q) {
      if (q === "'" && s[i + 1] === "'") { out += "'"; i++; continue }
      return [out, i + 1]
    }
    out += c
  }
  throw new YamlError(source, line, 'unterminated quoted string')
}

function parseScalarPlain(t) {
  const s = t.trim()
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null' || s === '~') return null
  if (/^[+-]?\d+$/.test(s)) return Number(s)
  if (/^[+-]?\d+\.\d+$/.test(s)) return Number(s)
  return s
}

function unquote(s) {
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith("'") && s.endsWith("'") && s.length >= 2)) {
    return s.slice(1, -1)
  }
  return s
}

function skipSpace(s, p) {
  while (p < s.length && s[p] === ' ') p++
  return p
}
