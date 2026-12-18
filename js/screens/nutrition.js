import { h } from '../dom.js';

export async function render(root) {
  root.replaceChildren(h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('h1', {}, 'Nutrition'),
    ),
    h('section', { class: 'card' },
      h('p', {}, 'Nutrition is coming later.'),
    ),
  ));
}

export function destroy() {}
