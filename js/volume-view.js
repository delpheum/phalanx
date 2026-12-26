import { h } from './dom.js';

export function volumeCard(moved, { promptHref = '#/bodyweight' } = {}) {
  const unit = moved?.unit || 'lb';
  const kids = [
    h('h2', {}, 'Volume'),
    h('p', { class: 'hint' }, 'Calculated when shown. Stored sets are not rewritten.'),
    h('div', { class: 'volume-split' },
      h('div', {},
        h('p', { class: 'stat' }, Number(moved?.lifted || 0).toLocaleString('en-US')),
        h('p', { class: 'hint' }, `Lifted (${unit})`),
      ),
      moved?.missingBodyweight || moved?.estimatedBodyweight == null
        ? h('div', {},
          h('p', { class: 'stat' }, 'n/a'),
          h('p', { class: 'hint' }, 'Est. bodyweight'),
        )
        : h('div', {},
          h('p', { class: 'stat' }, Number(moved.estimatedBodyweight || 0).toLocaleString('en-US')),
          h('p', { class: 'hint' }, `Est. bodyweight (${unit})`),
        ),
    ),
  ];
  if (!(moved?.missingBodyweight || moved?.estimatedBodyweight == null)) {
    kids.push(
      h('p', { class: 'volume-total' }, `Total ${Number(moved.total || 0).toLocaleString('en-US')} ${unit}`),
    );
  }
  if (moved?.missingBodyweight) {
    kids.push(
      h('p', { class: 'banner' }, 'Enter your bodyweight to include estimated bodyweight volume. Phalanx will not guess a number.'),
      h('a', { class: 'btn ghost', href: promptHref }, 'Enter bodyweight'),
    );
  }
  return h('section', { class: 'card volume-card' }, kids);
}
