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

import { BUILD } from './build.js'

/**
 * What a recipient pastes back when they report this: the message, the build it
 * happened on, and the address they were on. The build is the part that makes a
 * report actionable — without it the answer is always "which one are you on?".
 */
export function failureReport(message, { build = BUILD, at = '' } = {}) {
  const lines = [message, `build: ${build}`]
  if (at) lines.push(`at: ${at}`)
  return lines.join('\n')
}

/** Clipboard, or nothing. Never throws at the caller: a copy button must not
 *  become the second failure on a screen that already exists because of one. */
async function toClipboard(text) {
  const write = globalThis.navigator?.clipboard?.writeText
  // No clipboard at all (an insecure origin, an old WebView) must read as "not
  // copied": optional chaining would silently resolve and the button would claim
  // it worked. A button that lies is worse than no button.
  if (typeof write !== 'function') return false
  try {
    await write.call(globalThis.navigator.clipboard, text)
    return true
  } catch {
    return false
  }
}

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

  // The message is already selectable, but the recipient is on a screen they did
  // not ask for and will paste an incomplete fragment. One button that copies the
  // whole report — including the build — is the difference between a report we can
  // act on and a message we have to ask three questions about.
  const copy = document.createElement('button')
  copy.className = 'btn failure__copy'
  copy.type = 'button'
  copy.textContent = 'Copy'
  if (typeof copy.addEventListener === 'function') {
    copy.addEventListener('click', async () => {
      const report = failureReport(message, { at: globalThis.location?.href ?? '' })
      copy.textContent = (await toClipboard(report)) ? 'Copied' : 'Press Ctrl+C'
    })
  }

  box.append(detail, retry, copy)
  host.append(box)
  return host
}
