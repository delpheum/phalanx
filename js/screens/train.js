import { getMeta, listDocs } from '../db.js';
import { h } from '../dom.js';
import { collectCardio, liveCardio } from '../cardio.js';
import { collectSessions } from '../model.js';
import { formatDisplayDate } from '../time.js';
import { findActive } from '../workout-model.js';
import { readTemplateRecords } from '../template-store.js';
import { lastFinishedLift, startWorkoutHash } from '../launch.js';
import { renderCardio } from './cardio.js';
import { renderTemplatePicker } from './templates.js';
import { paintStatus } from '../sync.js';
import { paintScreen } from '../shell.js';

const PILLS = [
  ['lift', 'Lift'],
  ['run', 'Run'],
  ['bike', 'Bike'],
  ['templates', 'Templates'],
  ['history', 'History'],
];

export async function render(root, { navigate, params }) {
  const tab = PILLS.some(([id]) => id === params?.get('tab')) ? params.get('tab') : 'lift';
  if (tab === 'templates') {
    const docs = await listDocs();
    const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
    await renderTemplatePicker(root, {
      navigate,
      inProgress: Boolean(findActive(sessions)),
      chrome: trainChrome(navigate, tab),
    });
    return;
  }
  if (tab === 'run' || tab === 'bike') {
    await renderCardio(root, {
      navigate,
      kind: tab,
      chrome: trainChrome(navigate, tab),
      floor: tab === 'run',
    });
    return;
  }
  if (tab === 'history') {
    await renderHistory(root, { navigate, tab });
    return;
  }
  await renderLift(root, { navigate, tab });
}

function trainChrome(navigate, tab) {
  return [
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'Train'),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
    h('div', { class: 'pill-row', role: 'tablist', 'aria-label': 'Train' },
      PILLS.map(([id, label]) => h('button', {
        type: 'button',
        class: `pill${tab === id ? ' is-selected' : ''}`,
        role: 'tab',
        'aria-selected': tab === id ? 'true' : 'false',
        onclick: () => navigate(`#/train?tab=${id}`),
      }, label))),
  ];
}

async function renderLift(root, { navigate, tab }) {
  const [docs, samples, templates] = await Promise.all([
    listDocs(),
    getMeta('sampleSessions'),
    readTemplateRecords(),
  ]);
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const history = [...sessions, ...((samples || []).filter((session) => !session.deleted))];
  history.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const active = findActive(sessions);
  const last = lastFinishedLift(sessions);

  await paintScreen(root, h('main', { class: 'screen' },
    ...trainChrome(navigate, tab),
    h('section', { class: 'card hero' },
      h('h2', {}, active ? (active.name || 'Workout') : 'Lift'),
      h('p', { class: 'hint' }, active ? 'A workout is already open.' : 'Start, take the short floor session, or repeat the last one.'),
      h('div', { class: 'hero-actions' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          onclick: () => navigate(active ? '#/workout' : startWorkoutHash({ sessions, templates })),
        }, active ? 'Resume Workout' : 'Start'),
        h('button', {
          type: 'button',
          class: 'btn ghost',
          onclick: () => navigate(active ? '#/workout' : '#/workout?floor=1'),
        }, '20-min Floor'),
      ),
    ),
    last ? h('button', {
      type: 'button',
      class: 'list-btn repeat-card',
      onclick: () => navigate(active ? '#/workout' : '#/workout?repeat=1'),
    },
      h('span', {}, 'Repeat Last Session'),
      h('span', { class: 'hint' }, `${formatDisplayDate(last.startedAt)} · ${last.name || 'Workout'}`),
    ) : h('p', { class: 'hint' }, 'Finish a workout to repeat it here.'),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Recent sessions'),
      history.length ? h('ul', { class: 'list' }, history.slice(0, 8).map((session) => {
        const done = (session.sets || []).filter((set) => set.completedAt && !set.deleted && !set.skipped).length;
        return h('li', {}, h('button', {
          type: 'button',
          class: 'list-btn',
          onclick: () => navigate(session.endedAt ? `#/summary?id=${session.id}` : '#/workout'),
        },
          h('span', {}, `${formatDisplayDate(session.startedAt)} · ${session.name || 'Workout'}`),
          h('span', { class: 'hint' }, `${session.sample ? 'Sample · ' : ''}${done} sets`),
        ));
      })) : h('p', { class: 'hint' }, 'No workouts yet.'),
    ),
  ), { navigate, screen: 'train' });
  paintStatus();
}

async function renderHistory(root, { navigate, tab }) {
  const [docs, samples] = await Promise.all([listDocs(), getMeta('sampleSessions')]);
  const sessions = collectSessions(docs).filter((session) => session && !session.deleted);
  const cardio = liveCardio(collectCardio(docs));
  const lifts = [...sessions, ...((samples || []).filter((session) => !session.deleted))]
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));

  await paintScreen(root, h('main', { class: 'screen' },
    ...trainChrome(navigate, tab),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Lifting'),
      lifts.length ? h('ul', { class: 'list' }, lifts.slice(0, 20).map((session) => h('li', {}, h('button', {
        type: 'button',
        class: 'list-btn',
        onclick: () => navigate(session.endedAt ? `#/summary?id=${session.id}` : '#/workout'),
      },
        h('span', {}, `${formatDisplayDate(session.startedAt)} · ${session.name || 'Workout'}`),
        h('span', { class: 'hint' }, session.endedAt ? 'Finished' : 'In progress'),
      )))) : h('p', { class: 'hint' }, 'No lifting sessions yet.'),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Cardio'),
      cardio.length ? h('ul', { class: 'list' }, cardio.slice(0, 12).map((session) => h('li', {}, h('div', { class: 'list-btn' },
        h('span', {}, `${formatDisplayDate(`${session.date}T12:00:00-05:00`)} · ${session.kind === 'bike' ? 'Bike' : 'Run'}`),
        h('span', { class: 'hint' }, session.durationSec ? `${Math.round(session.durationSec / 60)} min` : 'Logged'),
      )))) : h('p', { class: 'hint' }, 'No Run or Bike sessions yet.'),
    ),
  ), { navigate, screen: 'train' });
  paintStatus();
}

export function destroy() {}
