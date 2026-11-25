/**
 * What the window says when it cannot start.
 *
 * The only failure mode that reaches a recipient is a pack file they just
 * edited, and the parser's message already names the file and the line. What it
 * should not be is a stack trace in a `<pre>`: read cold, that says "the app is
 * broken beyond your reach" when the actual answer is one character on line 12.
 *
 * So: the message, verbatim, and the one instruction that recovers. The stack
 * still goes to the console, where a developer will look for it.
 */

/**
 * The pack loader appends `(at <path>)` to whatever the parser said, and the YAML
 * error already writes `<path>:<line>:`. Left alone, the recipient reads the path
 * twice and the second copy is the part that wraps onto its own line — so drop the
 * suffix when it only repeats a path the message already carries. A suffix naming
 * something the message has not mentioned yet is the useful half of the pair.
 */
function withoutRepeatedPath(message) {
  const match = /^(.*) \(at ([^()]+)\)$/s.exec(message)
  if (!match) return message
  const [, said, where] = match
  return said.includes(where) ? said : message
}

/**
 * Replace whatever `host` is showing with the failure and how to retry.
 * Returns `host` so a caller can mount the result in one expression.
 */
export function renderFailure(host, error) {
  const message = withoutRepeatedPath(error?.message ?? String(error ?? 'unknown error'))

  host.textContent = ''

  // The message the parser wrote, and nothing else. No title, no apology, no
  // stack: the honest report is one line and one instruction.
  const box = document.createElement('div')
  box.className = 'failure'

  const detail = document.createElement('p')
  detail.className = 'failure__line'
  detail.textContent = message

  const retry = document.createElement('p')
  retry.className = 'failure__hint'
  retry.textContent = 'Fix that line, then press F5 to try again.'

  box.append(detail, retry)
  host.append(box)
  return host
}
