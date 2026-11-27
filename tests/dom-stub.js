/**
 * The smallest Node/document pair `h()` needs, shared by the tests that drive a
 * screen directly instead of only asserting on the engine.
 *
 * Same shape as the stub inside `tests/screens-render.test.js`; it lives here so a
 * second file can render without copying fifty lines and drifting from it.
 */
export class El {
  constructor() {
    this._kids = []
    this.dataset = {}
    this.attrs = {}
    this.className = ''
    this.listeners = {}
    this.style = { setProperty() {}, getPropertyValue: () => '' }
  }
  append(...kids) { this._kids.push(...kids) }
  // Browser-shaped: `childNodes` is a live list you read, never a mutable array.
  // Assigning `.length` to it is a TypeError in a real page, and it hid a dialog
  // that closed itself the moment it was opened.
  get childNodes() { return Object.freeze([...this._kids]) }
  get firstChild() { return this._kids[0] ?? null }
  removeChild(child) {
    const at = this._kids.indexOf(child)
    if (at >= 0) this._kids.splice(at, 1)
    return child
  }
  replaceChildren(...kids) {
    this._kids = []
    this.append(...kids)
  }
  setAttribute(name, value) { this.attrs[name] = value; if (name === 'value') this.value = value }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  get textContent() {
    return this._kids.map((c) => (c?.nodeType === 3 ? c.data : (c?.textContent ?? ''))).join('')
  }
  has(className) { return String(this.className).split(/\s+/).includes(className) }
  findAll(pred, out = []) {
    if (pred(this)) out.push(this)
    for (const child of this._kids) if (child?.findAll) child.findAll(pred, out)
    return out
  }
  click() { for (const fn of this.listeners.click ?? []) return fn() }
}

export class Frag extends El {
  append(...kids) {
    this._kids.push(...kids.map((kid) => (typeof kid === 'string' ? { data: kid, nodeType: 3 } : kid)))
  }
}
