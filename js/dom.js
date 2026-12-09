export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'checked') node.checked = Boolean(value);
      else if (key === 'value') node.value = String(value);
      else if (key === 'disabled') node.disabled = Boolean(value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, String(value));
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

export function field(label, control) {
  return h('label', { class: 'field' }, h('span', {}, label), control);
}
