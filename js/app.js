import { bootAuth, onAuth } from './auth.js';
import { appendError, logFailure, openDb, readSettings, seedIfEmpty, setMeta } from './db.js';
import { h } from './dom.js';
import { runAliasMigration } from './migrate.js';
import { ensureHomeWorkout, ensureStarterTemplates, reportHomeWorkoutFailure } from './template-store.js';
import { reportError } from './dialog.js';
import { applySettings } from './prefs.js';
import { applyFrameGuard, isFramed } from './frame.js';
import { ensurePersistentStorage } from './persist-storage.js';
import { installErrorHandlers, runScreen, SCREEN_FALLBACK } from './screen-guard.js';
import { mountShell } from './shell.js';
import { closeRestOverNotification } from './notify.js';
import { paintStatus, scheduleSync, shouldRepaintHome } from './sync.js';

const root = document.querySelector('#app');
const screens = {
  home: () => import('./screens/home.js'),
  today: () => import('./screens/home.js'),
  train: () => import('./screens/train.js'),
  workout: () => import('./screens/workout.js'),
  settings: () => import('./screens/settings.js'),
  pair: () => import('./screens/pair.js'),
  summary: () => import('./screens/summary.js'),
  templates: () => import('./screens/templates.js'),
  nutrition: () => import('./screens/nutrition.js'),
  fuel: () => import('./screens/nutrition.js'),
  progress: () => import('./screens/progress.js'),
  run: () => import('./screens/run.js'),
  bike: () => import('./screens/bike.js'),
  week: () => import('./screens/week.js'),
  bodyweight: () => import('./screens/bodyweight.js'),
};

let destroy = () => {};
let registration = null;

function parseRoute() {
  const raw = (location.hash || '#/').replace(/^#\/?/, '');
  const [name, query] = (raw || 'home').split('?');
  const screen = screens[name] ? name : 'home';
  return { screen, params: new URLSearchParams(query || '') };
}

function navigate(hash) {
  const next = hash.startsWith('#') ? hash : `#/${hash}`;
  if (`${location.pathname}${location.search}${location.hash}` && location.hash === next) {
    show();
    return;
  }
  location.hash = next;
}

async function show() {
  const route = parseRoute();
  destroy();
  destroy = () => {};
  document.body.dataset.screen = route.screen;
  const outcome = await runScreen(async () => {
    const mod = await screens[route.screen]();
    destroy = typeof mod.destroy === 'function' ? mod.destroy : () => {};
    await mod.render(root, { params: route.params, navigate });
  }, {
    log: (error) => appendError('screen', error?.message || 'This screen could not be opened.'),
  });
  if (!outcome.ok) {
    const copy = outcome.fallback || SCREEN_FALLBACK;
    root.replaceChildren(h('main', { class: 'screen' },
      h('header', { class: 'top' },
        h('p', { class: 'eyebrow' }, 'Phalanx'),
        h('h1', {}, copy.title),
      ),
      h('p', {}, copy.text),
      h('button', {
        type: 'button',
        class: 'btn primary',
        onclick: () => navigate(copy.hash),
      }, copy.action),
    ));
    await mountShell(root, { navigate, screen: route.screen });
    return;
  }
  await mountShell(root, { navigate, screen: route.screen });
  offerUpdate();
  paintStatus();
}

/** Keep the current directory (/phalanx/ on GitHub Pages, / on delpheum-phalanx.pages.dev and locally). A leading slash would jump to the domain root. */
function atHash(hash) {
  const url = new URL(location.href);
  url.hash = hash.startsWith('#') ? hash : `#${hash}`;
  return url;
}

function seedHistory() {
  const hash = location.hash;
  if (!hash || hash === '#' || hash === '#/' || hash === '#/home') {
    if (location.hash !== '#/') location.replace(atHash('#/'));
    return;
  }
  history.replaceState(null, '', atHash('#/'));
  history.pushState(null, '', atHash(hash));
}

function offerUpdate() {
  const bar = document.querySelector('#update');
  if (!(bar instanceof HTMLElement)) return;
  const waiting = Boolean(registration?.waiting);
  bar.hidden = !(waiting && document.body.dataset.screen !== 'workout');
}

async function registerSw() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const workerUrl = new URL('../sw.js', import.meta.url);
    const scopeUrl = new URL('../', import.meta.url);
    registration = await navigator.serviceWorker.register(workerUrl, {
      type: 'module',
      updateViaCache: 'none',
      scope: scopeUrl.href,
    });
    const watch = (worker) => {
      worker?.addEventListener('statechange', () => offerUpdate());
    };
    watch(registration.installing);
    registration.addEventListener('updatefound', () => watch(registration.installing));
    offerUpdate();
    document.querySelector('#update-go')?.addEventListener('click', () => {
      registration.waiting?.postMessage('skip-waiting');
    });
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing || document.body.dataset.screen === 'workout') return;
      refreshing = true;
      location.reload();
    });
  } catch (error) {
    console.error('service worker', error);
  }
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__phalanxInstall = /** @type {NonNullable<Window['__phalanxInstall']>} */ (/** @type {unknown} */ (event));
});

async function start() {
  if (isFramed(window)) {
    applyFrameGuard(window, document);
    return;
  }
  try {
    await openDb();
    await seedIfEmpty({ sample: true });
    await runAliasMigration().catch((error) => logFailure('migrate', error));
    const added = await ensureStarterTemplates({ once: true }).catch((error) => {
      logFailure('templates', error);
      return [];
    });
    let homeWorkout = null;
    try {
      homeWorkout = await ensureHomeWorkout();
    } catch (error) {
      await reportHomeWorkoutFailure(error);
    }
    const names = [...(added || [])];
    if (homeWorkout?.name) names.push(homeWorkout.name);
    if (names.length) await setMeta('flash', `Templates added: ${names.join(', ')}`);
    applySettings(await readSettings());
    ensurePersistentStorage(undefined, (error) => logFailure('storage', error));
  } catch {
    const title = document.createElement('h1');
    title.textContent = 'Phalanx';
    root.replaceChildren(title);
    reportError('This browser blocked local storage, so Phalanx cannot keep a workout on this phone.', 'Storage is unavailable');
    return;
  }
  const params = new URLSearchParams(location.search);
  if (params.get('start') === '1' && (!location.hash || location.hash === '#/' || location.hash === '#/home')) {
    history.replaceState(null, '', atHash('#/'));
    history.pushState(null, '', atHash('#/workout'));
  } else {
    seedHistory();
  }
  window.addEventListener('hashchange', () => { show(); });
  window.addEventListener('online', () => scheduleSync());
  window.addEventListener('offline', () => paintStatus());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      closeRestOverNotification();
      scheduleSync();
    } else paintStatus();
  });
  window.addEventListener('focus', () => {
    closeRestOverNotification();
  });
  onAuth(() => {
    ensurePersistentStorage(undefined, (error) => logFailure('storage', error));
    scheduleSync();
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (!typing && ['home', 'today', 'settings', 'train', 'fuel', 'nutrition', 'progress'].includes(document.body.dataset.screen)) show();
  });
  document.addEventListener('phalanx-sync', () => {
    const tag = document.activeElement?.tagName || '';
    if (shouldRepaintHome(document.body.dataset.screen, tag)) show();
  });
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', async () => {
    applySettings(await readSettings());
  });
  installErrorHandlers(window, {
    onError: (error) => {
      appendError('window', error?.message || 'Something went wrong.');
      reportError(error?.message || 'Something went wrong.', 'Something went wrong');
    },
    onRejection: (reason) => {
      appendError('rejection', reason?.message || 'Something went wrong.');
      reportError(reason?.message || 'Something went wrong.', 'Something went wrong');
    },
  });
  await show();
  registerSw();
  bootAuth().then((ok) => { if (ok) scheduleSync(); }).catch((error) => {
    reportError(error?.message || 'Google sign-in could not be restored.', 'Sign-in did not finish');
  });
}

start();
