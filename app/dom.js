/** Tiny DOM builder. No framework, no build step (§3.1). */

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag)

  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue
    if (key === 'class') el.className = value
    else if (key === 'dataset') Object.assign(el.dataset, value)
    else if (key === 'style' && typeof value === 'object') {
      // Custom properties (`--x`) only exist through setProperty: assigning them
      // as object keys silently does nothing, which is how every icon went
      // invisible once.
      for (const [prop, v] of Object.entries(value)) {
        if (v == null) continue
        if (prop.startsWith('--')) el.style.setProperty(prop, String(v))
        else el.style[prop] = v
      }
    }
    else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value)
    } else el.setAttribute(key, value === true ? '' : value)
  }

  append(el, children)
  return el
}

export function append(parent, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return parent
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild)
  return el
}

export function mount(root, node) {
  clear(root)
  root.append(node)
  return root
}
