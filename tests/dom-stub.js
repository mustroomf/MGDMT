/**
 * The smallest Node/document pair `h()` needs, shared by the tests that drive a
 * screen directly instead of only asserting on the engine.
 *
 * Same shape as the stub inside `tests/screens-render.test.js`; it lives here so a
 * second file can render without copying fifty lines and drifting from it.
 */
export class El {
  constructor() {
    this.childNodes = []
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
    this.style = { setProperty() {}, getPropertyValue: () => '' }
  }
  append(...kids) { this.childNodes.push(...kids) }
  setAttribute(name, value) { this.attrs[name] = value; if (name === 'value') this.value = value }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  get textContent() {
    return this.childNodes.map((c) => (c?.nodeType === 3 ? c.data : (c?.textContent ?? ''))).join('')
  }
  has(className) { return String(this.className).split(/\s+/).includes(className) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this.childNodes) if (child?.findAll) child.findAll(pred, out)
    return out
  }
  click() { for (const fn of this.listeners.click ?? []) return fn() }
}

export class Frag extends El {
  append(...kids) {
    this.childNodes.push(...kids.map((kid) => (typeof kid === 'string' ? { data: kid, nodeType: 3 } : kid)))
  }
}
