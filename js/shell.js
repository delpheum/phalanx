import { listDocs } from './db.js';
import { h } from './dom.js';
import { collectSessions } from './model.js';
import { findActive } from './workout-model.js';
import { tabForScreen } from './launch.js';

/** @type {Array<[string, string, string, () => SVGSVGElement]>} */
const TABS = [
  ['today', 'Today', '#/', todayIcon],
  ['train', 'Train', '#/train', trainIcon],
  ['fuel', 'Fuel', '#/fuel', fuelIcon],
  ['progress', 'Progress', '#/progress', progressIcon],
];

let bannerTimer = 0;

/** @param {HTMLElement} root @param {Node} node @param {{ navigate?: Function, screen?: string }} [options] */
export async function paintScreen(root, node, { navigate, screen } = {}) {
  root.replaceChildren(node);
  await mountShell(root, { navigate, screen: screen || document.body.dataset.screen || 'home' });
}

export async function mountShell(root, { navigate, screen }) {
  root.querySelectorAll('[data-shell]').forEach((node) => node.remove());
  if (bannerTimer) {
    clearInterval(bannerTimer);
    bannerTimer = 0;
  }
  const main = root.querySelector('.screen');
  if (main) main.classList.add('has-tabs');

  const gear = h('button', {
    type: 'button',
    class: 'settings-gear',
    'data-shell': '1',
    'aria-label': 'Settings',
    'aria-current': screen === 'settings' ? 'page' : null,
    onclick: () => navigate('#/settings'),
  }, gearIcon());

  const current = tabForScreen(screen);
  const tabs = h('nav', { class: 'tab-bar', 'data-shell': '1', 'aria-label': 'Main' },
    TABS.map(([id, label, hash, icon]) => h('button', {
      type: 'button',
      class: `tab-btn${current === id ? ' is-selected' : ''}`,
      'aria-current': current === id ? 'page' : null,
      'aria-label': label,
      onclick: () => navigate(hash),
    },
    h('span', { class: 'tab-icon', 'aria-hidden': 'true' }, icon()),
    h('span', { class: 'tab-label' }, label))));

  root.append(gear, tabs);

  const docs = await listDocs().catch(() => []);
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const active = findActive(sessions);
  document.body.classList.toggle('has-session', Boolean(active));
  if (!active) return;

  const banner = sessionBanner(active, navigate);
  root.append(banner);
  document.body.classList.add('has-session');
  paintBannerClock(banner, active);
  bannerTimer = window.setInterval(() => paintBannerClock(banner, active), 500);
}

function sessionBanner(session, navigate) {
  return h('button', {
    type: 'button',
    class: 'session-banner',
    'data-shell': '1',
    'data-session-banner': '1',
    onclick: () => navigate('#/workout'),
  },
  h('span', { class: 'session-banner-copy' },
    h('strong', {}, session.name || 'Workout'),
    h('span', { class: 'hint' }, 'Workout in progress. Tap to return.'),
  ),
  h('span', { class: 'session-banner-clock', 'data-banner-clock': '1' }, ''));
}

function paintBannerClock(banner, session) {
  const clock = banner.querySelector('[data-banner-clock]');
  if (!clock) return;
  if (!session.restEndsAt) {
    clock.textContent = 'Open';
    return;
  }
  const remain = Date.parse(session.restEndsAt) - Date.now();
  const seconds = Math.max(0, Math.ceil(remain / 1000));
  clock.textContent = remain > 0
    ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    : 'Rest over';
}

function svg(children, size = 22) {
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
  node.setAttribute('stroke', 'currentColor');
  node.setAttribute('stroke-width', '2');
  node.setAttribute('stroke-linecap', 'round');
  node.setAttribute('stroke-linejoin', 'round');
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function gearIcon() {
  return svg([
    stroke('circle', { cx: '12', cy: '12', r: '3' }),
    stroke('path', { d: 'M12 3.5v2.2M12 18.3v2.2M4.8 7.2l1.9 1.1M17.3 15.7l1.9 1.1M4.8 16.8l1.9-1.1M17.3 8.3l1.9-1.1' }),
  ], 22);
}

function todayIcon() {
  return svg([
    stroke('circle', { cx: '12', cy: '12', r: '4' }),
    stroke('path', { d: 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4' }),
  ]);
}

function trainIcon() {
  return svg([
    stroke('path', { d: 'M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10' }),
  ]);
}

function fuelIcon() {
  return svg([
    stroke('path', { d: 'M8 4h8v4H8zM7 8h10v12H7zM10 12h4' }),
  ]);
}

function progressIcon() {
  return svg([
    stroke('path', { d: 'M4 19V9M10 19V5M16 19v-7M20 19H3' }),
  ]);
}
