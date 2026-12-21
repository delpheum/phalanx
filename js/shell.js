import { h } from './dom.js';

const MENU = [
  ['home', 'Workout', '#/'],
  ['nutrition', 'Nutrition', '#/nutrition'],
];

const ACTIVITY_SCREENS = new Set(['home', 'run', 'bike']);

export function mountShell(root, { navigate, screen }) {
  root.querySelectorAll('[data-shell]').forEach((node) => node.remove());
  const main = root.querySelector('.screen');
  if (main) main.classList.toggle('has-ribbon', ACTIVITY_SCREENS.has(screen));

  const button = h('button', {
    type: 'button',
    class: 'menu-button',
    'data-shell': '1',
    'aria-label': 'Menu',
    'aria-expanded': 'false',
    'aria-controls': 'app-menu',
  }, h('span', { class: 'menu-bars', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')));

  const settingsGear = h('button', {
    type: 'button',
    class: 'menu-settings',
    'aria-label': 'Settings',
    'aria-current': screen === 'settings' ? 'page' : null,
    onclick: () => navigate('#/settings'),
  }, gearIcon());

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
  h('nav', { class: 'menu-panel', 'aria-label': 'Menu' },
    MENU.map(([id, label, hash]) => h('button', {
      type: 'button',
      class: 'menu-item',
      'aria-current': screen === id ? 'page' : null,
      onclick: () => navigate(hash),
    }, label)),
    settingsGear,
  ));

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
  if (ACTIVITY_SCREENS.has(screen)) root.append(activityRibbon(navigate, screen));
}

function activityRibbon(navigate, screen) {
  return h('nav', { class: 'activity-ribbon', 'data-shell': '1', 'aria-label': 'Activity' },
    activity({ name: 'Lift', kind: 'lift', selected: screen === 'home', icon: dumbbell(), onclick: () => navigate('#/') }),
    activity({ name: 'Run', kind: 'run', selected: screen === 'run', icon: runner(), onclick: () => navigate('#/run') }),
    activity({ name: 'Bike', kind: 'bike', selected: screen === 'bike', icon: bicycle(), onclick: () => navigate('#/bike') }));
}

function activity({ name, kind, selected = false, icon, onclick }) {
  return h('button', {
    type: 'button',
    class: `activity activity-${kind}${selected ? ' is-selected' : ''}`,
    'aria-current': selected ? 'page' : null,
    'aria-label': name,
    onclick,
  },
  h('span', { class: 'activity-icon' }, icon),
  h('span', { class: 'activity-label' }, name));
}

function svg(children, size = 28) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('width', String(size));
  node.setAttribute('height', String(size));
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

function gearIcon() {
  const node = svg([
    stroke('circle', { cx: '12', cy: '12', r: '3' }),
    stroke('path', { d: 'M12 3.5v2.2M12 18.3v2.2M4.8 7.2l1.9 1.1M17.3 15.7l1.9 1.1M4.8 16.8l1.9-1.1M17.3 8.3l1.9-1.1' }),
  ], 22);
  node.querySelectorAll('circle, path').forEach((part) => {
    part.setAttribute('stroke', 'currentColor');
  });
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
