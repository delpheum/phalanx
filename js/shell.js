import { h } from './dom.js';

const MENU = [
  ['home', 'Workout', '#/'],
  ['nutrition', 'Nutrition', '#/nutrition'],
  ['settings', 'Settings', '#/settings'],
];

export function mountShell(root, { navigate, screen }) {
  root.querySelectorAll('[data-shell]').forEach((node) => node.remove());
  const main = root.querySelector('.screen');
  if (main) main.classList.toggle('has-ribbon', screen === 'home');

  const button = h('button', {
    type: 'button',
    class: 'menu-button',
    'data-shell': '1',
    'aria-label': 'Menu',
    'aria-expanded': 'false',
    'aria-controls': 'app-menu',
  }, h('span', { class: 'menu-bars', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')));

  const menu = h('div', {
    id: 'app-menu',
    class: 'menu',
    'data-shell': '1',
    hidden: true,
  },
  h('button', {
    type: 'button',
    class: 'menu-backdrop',
    'aria-label': 'Close menu',
    onclick: () => close(),
  }),
  h('nav', { class: 'menu-panel', 'aria-label': 'Menu' }, MENU.map(([id, label, hash]) => h('button', {
    type: 'button',
    class: 'menu-item',
    'aria-current': screen === id ? 'page' : null,
    onclick: () => navigate(hash),
  }, label))));

  function open() {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    const current = menu.querySelector('[aria-current="page"]') || menu.querySelector('.menu-item');
    current?.focus();
  }

  function close() {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.focus();
  }

  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  root.append(button, menu);
  if (screen === 'home') root.append(activityRibbon());
}

function activityRibbon() {
  return h('nav', { class: 'activity-ribbon', 'data-shell': '1', 'aria-label': 'Activity' },
    activity({ name: 'Lift', kind: 'lift', selected: true, icon: dumbbell() }),
    activity({ name: 'Run', kind: 'run', icon: runner() }),
    activity({ name: 'Bike', kind: 'bike', icon: bicycle() }));
}

function activity({ name, kind, selected = false, icon }) {
  return h('button', {
    type: 'button',
    class: `activity activity-${kind}${selected ? ' is-selected' : ''}`,
    'aria-current': selected ? 'page' : null,
    'aria-label': selected ? name : `${name}, coming later`,
    disabled: selected ? null : true,
  },
  h('span', { class: 'activity-icon' }, icon),
  h('span', { class: 'activity-label' }, name),
  selected ? null : h('span', { class: 'activity-note' }, 'Coming later'));
}

function svg(children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('width', '28');
  node.setAttribute('height', '28');
  node.setAttribute('aria-hidden', 'true');
  for (const child of children) node.append(child);
  return node;
}

function stroke(name, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  node.setAttribute('fill', 'none');
  node.setAttribute('stroke', '#ffffff');
  node.setAttribute('stroke-width', '2');
  node.setAttribute('stroke-linecap', 'round');
  node.setAttribute('stroke-linejoin', 'round');
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function dumbbell() {
  return svg([
    fill('rect', { x: '2', y: '7', width: '4.5', height: '10', rx: '1.4' }),
    fill('rect', { x: '17.5', y: '7', width: '4.5', height: '10', rx: '1.4' }),
    fill('rect', { x: '6.2', y: '10.6', width: '11.6', height: '2.8', rx: '1' }),
  ]);
}

function fill(name, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  node.setAttribute('fill', '#ffffff');
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function runner() {
  return svg([
    stroke('circle', { cx: '14', cy: '5', r: '2' }),
    stroke('path', { d: 'M8 21l3-6 2 2 4-1M11 15l2-5 4 2 2-3' }),
  ]);
}

function bicycle() {
  return svg([
    stroke('circle', { cx: '6.5', cy: '16', r: '3' }),
    stroke('circle', { cx: '17.5', cy: '16', r: '3' }),
    stroke('path', { d: 'M6.5 16L11 8h4l2.5 8M11 8l3 8' }),
  ]);
}
