import { listDocs, readSettings, saveCardioSession } from '../db.js';
import { field, h } from '../dom.js';
import { ask, reportError } from '../dialog.js';
import {
  collectCardio,
  durationFromMinutes,
  formatPace,
  formatSpeed,
  liveCardio,
  makeCardioSession,
} from '../cardio.js';
import { scheduleSync, paintStatus } from '../sync.js';
import { paintScreen } from '../shell.js';
import { etDate, formatDisplayDate, nowIso } from '../time.js';
import { distancePreference, trimNum } from '../units.js';

function titleFor(kind) {
  return kind === 'bike' ? 'Bike' : 'Run';
}

/** @param {HTMLElement} root @param {{ kind: string, navigate?: Function, chrome?: any[], floor?: boolean }} options */
export async function renderCardio(root, { kind, navigate, chrome = null, floor = false }) {
  const [docs, settings] = await Promise.all([listDocs(), readSettings()]);
  const unit = distancePreference(settings);
  const sessions = liveCardio(collectCardio(docs, kind), kind);
  const last = sessions[0] || null;
  const dateInput = h('input', { type: 'date', 'aria-label': `${titleFor(kind)} date`, value: etDate(new Date()) });
  const minutesInput = h('input', { inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Duration minutes', placeholder: 'min' });
  const secondsInput = h('input', { inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Duration seconds', placeholder: 'sec' });
  const distanceInput = h('input', { inputmode: 'decimal', autocomplete: 'off', 'aria-label': `Distance in ${unit}`, placeholder: unit });
  const notesInput = h('input', { autocomplete: 'off', 'aria-label': 'Notes', placeholder: 'Optional notes' });
  const paceLine = h('p', { class: 'hint', 'data-pace': '1' }, kind === 'bike' ? 'Speed calculates from duration and distance.' : 'Pace calculates from duration and distance.');

  function refreshPace() {
    const durationSec = durationFromMinutes(minutesInput.value, secondsInput.value || 0);
    const distance = distanceInput.value === '' ? null : Number(String(distanceInput.value).replace(',', '.'));
    if (!durationSec || !(distance > 0)) {
      paceLine.textContent = kind === 'bike' ? 'Speed calculates from duration and distance.' : 'Pace calculates from duration and distance.';
      return;
    }
    paceLine.textContent = kind === 'bike'
      ? `Speed ${formatSpeed(durationSec, distance, unit)}`
      : `Pace ${formatPace(durationSec, distance, unit)}`;
  }
  minutesInput.addEventListener('input', refreshPace);
  secondsInput.addEventListener('input', refreshPace);
  distanceInput.addEventListener('input', refreshPace);

  function fillFrom(session, minutes) {
    if (minutes) minutesInput.value = String(minutes);
    else if (session?.durationSec) {
      minutesInput.value = String(Math.floor(session.durationSec / 60));
      secondsInput.value = String(session.durationSec % 60);
    }
    if (session?.distance != null) distanceInput.value = String(session.distance);
    if (session?.notes) notesInput.value = session.notes;
    refreshPace();
    minutesInput.focus();
  }

  async function save() {
    const durationSec = durationFromMinutes(minutesInput.value, secondsInput.value || 0);
    const distance = distanceInput.value.trim() === '' ? null : Number(String(distanceInput.value).replace(',', '.'));
    const session = makeCardioSession({
      kind,
      date: dateInput.value,
      durationSec,
      distance,
      distanceUnit: unit,
      notes: notesInput.value.trim(),
      at: nowIso(),
    });
    if (!session) {
      reportError('Enter a date and a duration greater than zero.', `${titleFor(kind)} was not saved`);
      return;
    }
    try {
      await saveCardioSession(session);
      scheduleSync();
      renderCardio(root, { kind, navigate, chrome, floor });
    } catch (error) {
      reportError(error?.message || 'This session could not be saved on this phone.', 'Could not save');
    }
  }

  async function remove(session) {
    const yes = await ask(root, {
      title: `Delete this ${kind}?`,
      text: 'The session is marked deleted on this phone and on Drive after sync.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!yes) return;
    await saveCardioSession({ ...session, deleted: true, updatedAt: nowIso() });
    scheduleSync();
    renderCardio(root, { kind, navigate, chrome, floor });
  }

  const header = chrome || [
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, titleFor(kind)),
      h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
    ),
  ];

  await paintScreen(root, h('main', { class: 'screen' },
    ...header,
    h('section', { class: 'card hero' },
      h('h2', {}, titleFor(kind)),
      h('div', { class: 'hero-actions' },
        h('button', {
          type: 'button',
          class: 'btn primary',
          onclick: () => minutesInput.focus(),
        }, 'Start'),
        floor ? h('button', {
          type: 'button',
          class: 'btn ghost',
          onclick: () => fillFrom(null, 20),
        }, '20-min Floor') : null,
      ),
    ),
    last ? h('button', {
      type: 'button',
      class: 'list-btn repeat-card',
      onclick: () => fillFrom(last),
    },
      h('span', {}, 'Repeat Last Session'),
      h('span', { class: 'hint' }, `${formatDisplayDate(`${last.date}T12:00:00-05:00`)} · ${Math.round((last.durationSec || 0) / 60)} min`),
    ) : null,
    h('section', { class: 'card' },
      h('h2', {}, `Log a ${kind}`),
      field('Date', dateInput),
      h('div', { class: 'duration-row' },
        field('Minutes', minutesInput),
        field('Seconds', secondsInput),
      ),
      field(`Distance (${unit})`, distanceInput),
      paceLine,
      field('Notes', notesInput),
      h('button', { type: 'button', class: 'btn primary', onclick: save }, `Save ${kind}`),
    ),
    h('section', {},
      h('h2', { class: 'section-title' }, 'Recent sessions'),
      sessions.length ? h('ul', { class: 'list' }, sessions.slice(0, 12).map((session) => {
        const bits = [
          session.durationSec ? `${Math.round(session.durationSec / 60)} min` : '',
          session.distance != null ? `${trimNum(session.distance)} ${session.distanceUnit || unit}` : '',
          session.distance > 0 && session.durationSec
            ? (kind === 'bike'
              ? formatSpeed(session.durationSec, session.distance, session.distanceUnit || unit)
              : formatPace(session.durationSec, session.distance, session.distanceUnit || unit))
            : '',
        ].filter(Boolean);
        return h('li', {}, h('div', { class: 'list-btn' },
          h('span', {}, `${formatDisplayDate(`${session.date}T12:00:00-05:00`)} · ${titleFor(kind)}`),
          h('span', { class: 'hint' }, bits.join(' · ') || 'Logged'),
          session.notes ? h('span', { class: 'hint' }, session.notes) : null,
          h('button', { type: 'button', class: 'text-btn', onclick: () => remove(session) }, 'Delete'),
        ));
      })) : h('p', { class: 'hint' }, `No ${kind} sessions yet.`),
    ),
  ), { navigate, screen: kind });
  paintStatus();
}

export async function render(root, ctx) {
  const kind = document.body.dataset.screen === 'bike' ? 'bike' : 'run';
  return renderCardio(root, { ...ctx, kind, floor: kind === 'run' });
}

export function destroy() {}
