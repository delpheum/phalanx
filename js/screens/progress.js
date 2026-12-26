import { getDoc, getMeta, listDocs, readSettings } from '../db.js';
import { h } from '../dom.js';
import { exerciseById, withCatalog } from '../catalog.js';
import { collectCardio } from '../cardio.js';
import { collectSessions, FILES } from '../model.js';
import { bodyweightTrend, cardioBests, finishedLifts, liftBests } from '../progress.js';
import { formatDisplayDate } from '../time.js';
import { bodyWeightUnit, displayUnit, distancePreference, trimNum } from '../units.js';
import { formatPace, formatSpeed } from '../cardio.js';
import { paintStatus } from '../sync.js';
import { paintScreen } from '../shell.js';

const PILLS = [
  ['lift', 'Lift'],
  ['body', 'Body'],
  ['cardio', 'Cardio'],
];

export async function render(root, { navigate, params }) {
  const tab = PILLS.some(([id]) => id === params?.get('tab')) ? params.get('tab') : 'lift';
  const [docs, samples, exerciseDoc, settings, bodyDoc] = await Promise.all([
    listDocs(),
    getMeta('sampleSessions'),
    getDoc(FILES.exercises),
    readSettings(),
    getDoc(FILES.bodyweight),
  ]);
  const byId = exerciseById(withCatalog(exerciseDoc?.records || []));
  const sessions = [
    ...collectSessions(docs).filter((session) => session && !session.deleted),
    ...((samples || []).filter((session) => !session.deleted)),
  ];
  const unit = displayUnit(settings);
  const bodyUnit = bodyWeightUnit(settings);
  const distanceUnit = distancePreference(settings);

  await paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'Progress'),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    h('div', { class: 'pill-row', role: 'tablist', 'aria-label': 'Progress' },
      PILLS.map(([id, label]) => h('button', {
        type: 'button',
        class: `pill${tab === id ? ' is-selected' : ''}`,
        role: 'tab',
        'aria-selected': tab === id ? 'true' : 'false',
        onclick: () => navigate(`#/progress?tab=${id}`),
      }, label))),
    tab === 'body' ? bodySection(bodyDoc?.records || [], bodyUnit, navigate)
      : tab === 'cardio' ? cardioSection(collectCardio(docs), distanceUnit, navigate)
        : liftSection(sessions, byId, settings, unit, navigate),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate('#/week') }, 'This week'),
  ), { navigate, screen: 'progress' });
  paintStatus();
}

function liftSection(sessions, byId, settings, unit, navigate) {
  const bests = liftBests(finishedLifts(sessions), {
    exerciseFor: (id) => byId.get(id),
    formula: settings.oneRm || 'epley',
    unit,
  });
  const recent = finishedLifts(sessions).slice(0, 6);
  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('h2', {}, 'Lifting PRs'),
      h('p', { class: 'hint' }, 'Best estimated 1RM from finished sets. Stored workouts stay as logged.'),
      bests.length ? h('ul', { class: 'plain' }, bests.slice(0, 12).map((row) => h('li', { class: 'pr-row' },
        h('strong', {}, row.name),
        h('span', { class: 'hint' }, `${trimNum(row.weight)} ${unit} x ${row.reps} · 1RM ${Math.round(row.estimate)} ${unit}`),
      ))) : h('p', { class: 'hint' }, 'Finish a lift to see PRs here.'),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Recent lifting'),
      recent.length ? h('ul', { class: 'list' }, recent.map((session) => h('li', {}, h('button', {
        type: 'button',
        class: 'list-btn',
        onclick: () => navigate(`#/summary?id=${session.id}`),
      },
        h('span', {}, `${formatDisplayDate(session.startedAt)} · ${session.name || 'Workout'}`),
        h('span', { class: 'hint' }, `${(session.sets || []).filter((set) => set.completedAt && !set.deleted).length} sets`),
      )))) : h('p', { class: 'hint' }, 'No finished lifts yet.'),
    ),
  );
}

function bodySection(records, unit, navigate) {
  const trend = bodyweightTrend(records);
  const latest = trend.at(-1);
  const first = trend[0];
  const delta = latest && first && latest !== first ? latest.weight - first.weight : null;
  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('h2', {}, 'Bodyweight'),
      latest
        ? h('p', { class: 'stat' }, `${trimNum(latest.weight)} ${latest.unit || unit}`)
        : h('p', { class: 'hint' }, 'Log a weight to start the trend.'),
      delta != null ? h('p', { class: 'hint' }, `${delta > 0 ? '+' : ''}${trimNum(delta)} ${unit} since the first entry`) : null,
      h('button', { type: 'button', class: 'btn primary', onclick: () => navigate('#/') }, 'Log Weight'),
      h('a', { class: 'btn ghost', href: '#/bodyweight' }, 'Open bodyweight log'),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Trend'),
      trend.length ? h('ul', { class: 'list' }, trend.slice().reverse().slice(0, 14).map((entry) => h('li', { class: 'list-btn' },
        h('span', {}, formatDisplayDate(`${entry.date}T12:00:00-05:00`)),
        h('span', { class: 'hint' }, `${trimNum(entry.weight)} ${entry.unit || unit}`),
      ))) : h('p', { class: 'hint' }, 'No bodyweight entries yet.'),
    ),
  );
}

function cardioSection(sessions, unit, navigate) {
  const run = cardioBests(sessions, 'run');
  const bike = cardioBests(sessions, 'bike');
  return h('div', { class: 'stack' },
    cardioCard('Run', run, unit, 'run', navigate),
    cardioCard('Bike', bike, unit, 'bike', navigate),
  );
}

function cardioCard(title, bests, unit, kind, navigate) {
  return h('section', { class: 'card' },
    h('h2', {}, `${title} benchmarks`),
    h('p', { class: 'hint' }, `${bests.count} session${bests.count === 1 ? '' : 's'} logged.`),
    bests.farthest ? h('p', {}, `Farthest: ${trimNum(bests.farthest.distance)} ${bests.farthest.distanceUnit || unit}`) : h('p', { class: 'hint' }, 'No distance logged yet.'),
    bests.longest ? h('p', {}, `Longest: ${Math.round((bests.longest.durationSec || 0) / 60)} min`) : null,
    bests.fastest ? h('p', {}, kind === 'bike'
      ? `Best speed: ${formatSpeed(bests.fastest.durationSec, bests.fastest.distance, bests.fastest.distanceUnit || unit)}`
      : `Best pace: ${formatPace(bests.fastest.durationSec, bests.fastest.distance, bests.fastest.distanceUnit || unit)}`) : null,
    h('button', {
      type: 'button',
      class: 'btn primary',
      onclick: () => navigate(`#/train?tab=${kind}`),
    }, `Log a ${kind}`),
  );
}

export function destroy() {}
