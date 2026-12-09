import { getDoc, getMeta, listDocs, saveRecordFile, saveSession } from '../db.js';
import { clear, h } from '../dom.js';
import { ask } from '../dialog.js';
import { exerciseById } from '../catalog.js';
import { collectSessions, FILES } from '../model.js';
import { activePlan } from '../model.js';
import { clearScheduledRest, enableRestAlerts, restAlert, scheduleRestNotification } from '../notify.js';
import { readSettings } from '../db.js';
import { scheduleSync } from '../sync.js';
import { addSeconds, nowIso } from '../time.js';
import { displayUnit } from '../units.js';
import { acquireWake, releaseWake } from '../wake.js';
import {
  addReplacementSets,
  applyDraft,
  buildSession,
  findActive,
  formatPrevious,
  painMessage,
  placeholderWeight,
  previousSet,
  resolveCheck,
  shownWeight,
  skipExerciseSets,
  swapChoices,
  uncompleteSet,
} from '../workout-model.js';

let stop = () => {};

export function destroy() {
  stop();
  stop = () => {};
  releaseWake();
  document.body.dataset.screen = '';
}

export async function render(root, { navigate }) {
  destroy();
  document.body.dataset.screen = 'workout';
  const [planDoc, exerciseDoc, docs, samples, settings, painDoc] = await Promise.all([
    getDoc(FILES.plan),
    getDoc(FILES.exercises),
    listDocs(),
    getMeta('sampleSessions'),
    readSettings(),
    getDoc(FILES.pain),
  ]);
  const plan = activePlan(planDoc);
  const exercises = (exerciseDoc?.records || []).filter((exercise) => exercise && !exercise.deleted);
  const byId = exerciseById(exercises);
  const unit = displayUnit(settings);
  let pain = painDoc?.records || [];
  const logged = collectSessions(docs).filter((session) => session && !session.deleted);
  let session = findActive(logged);
  if (!session) {
    session = buildSession({ plan, uuid: () => crypto.randomUUID() });
    stampNames();
    await saveSession(session);
    scheduleSync();
  }

  const live = h('p', { class: 'live', 'aria-live': 'polite' });
  const rest = h('div', { class: 'rest', 'data-rest': '1', hidden: true },
    h('p', { class: 'rest-clock', 'data-rest-clock': '1' }, '0:00'),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => bumpRest(30) }, '+30s'),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => clearRest() }, 'Skip'),
  );

  function stampNames() {
    for (const set of session.sets) {
      const exercise = byId.get(set.exerciseId);
      if (exercise && !set.strongName) set.exerciseName = exercise.name;
    }
  }

  async function persist() {
    stampNames();
    session.updatedAt = nowIso();
    await saveSession(session);
    scheduleSync();
  }

  function groups() {
    const order = [];
    const map = new Map();
    for (const set of session.sets) {
      if (set.deleted) continue;
      if (!map.has(set.exerciseId)) {
        map.set(set.exerciseId, []);
        order.push(set.exerciseId);
      }
      map.get(set.exerciseId).push(set);
    }
    return order.map((id) => ({ id, sets: map.get(id) }));
  }

  function historySessions() {
    return [...logged.filter((item) => item.id !== session.id), ...(samples || [])];
  }

  function armClock() {
    checkClock();
    if (!session.restEndsAt) return;
    const delay = Math.max(0, Date.parse(session.restEndsAt) - Date.now());
    const exact = setTimeout(checkClock, delay);
    timeouts.push(exact);
  }

  const timeouts = [];
  let interval = 0;

  function checkClock() {
    const clock = root.querySelector('[data-rest-clock]');
    const bar = root.querySelector('[data-rest]');
    if (!session.restEndsAt) {
      if (bar) bar.hidden = true;
      return;
    }
    const remain = Date.parse(session.restEndsAt) - Date.now();
    const seconds = Math.max(0, Math.ceil(remain / 1000));
    if (clock) clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (bar) bar.hidden = false;
    if (remain <= 0 && !session.restAlerted) {
      session.restAlerted = true;
      restAlert();
      persist();
    }
  }

  async function startRest(exercise) {
    const seconds = exercise?.restSec || (exercise?.role === 'main' ? 150 : 90);
    session.restEndsAt = addSeconds(nowIso(), seconds);
    session.restAlerted = false;
    await persist();
    scheduleRestNotification(Date.parse(session.restEndsAt));
    armClock();
  }

  async function bumpRest(seconds) {
    const base = Math.max(Date.now(), Date.parse(session.restEndsAt || '') || Date.now());
    session.restEndsAt = nowIso(new Date(base + seconds * 1000));
    session.restAlerted = false;
    await persist();
    scheduleRestNotification(Date.parse(session.restEndsAt));
    armClock();
  }

  async function clearRest() {
    session.restEndsAt = null;
    session.restAlerted = true;
    await clearScheduledRest();
    await persist();
    checkClock();
  }

  async function onCheck(set, row) {
    const weightText = row.querySelector('[data-field="weight"]')?.value ?? '';
    const repsText = row.querySelector('[data-field="reps"]')?.value ?? '';
    if (set.completedAt) {
      Object.assign(set, uncompleteSet(set));
      await persist();
      draw();
      return;
    }
    const result = resolveCheck({ set, weightText, repsText, displayUnit: unit });
    if (!result.ok) {
      live.textContent = result.error;
      return;
    }
    Object.assign(set, result.set);
    live.textContent = '';
    enableRestAlerts();
    await startRest(byId.get(set.exerciseId));
    draw();
  }

  async function onBlur(set, row) {
    const result = applyDraft({
      set,
      weightText: row.querySelector('[data-field="weight"]')?.value ?? '',
      repsText: row.querySelector('[data-field="reps"]')?.value ?? '',
      displayUnit: unit,
    });
    if (!result.changed) return;
    Object.assign(set, result.set);
    await persist();
  }

  function draw() {
    const y = window.scrollY;
    const cards = groups().map((group) => {
      const exercise = byId.get(group.id);
      const name = exercise?.name || group.sets[0].exerciseName || 'Exercise';
      const skipped = group.sets.some((set) => set.skipped);
      const blocked = new Set(pain.filter((record) => record && !record.deleted).map((record) => record.exerciseId));
      const choices = skipped
        ? swapChoices(exercises, exercise, blocked).filter((choice) => !session.sets.some((set) => set.exerciseId === choice.id && !set.deleted))
        : [];
      return h('section', { class: 'card' },
        h('header', { class: 'card-head' },
          h('div', {},
            h('h2', {}, name),
            h('p', { class: 'hint' }, `${exercise?.role === 'main' ? 'Main lift' : 'Accessory'} · rest ${exercise?.role === 'main' ? '2:30' : '1:30'}`),
          ),
          h('div', { class: 'row-actions' },
            h('button', { type: 'button', class: 'text-btn', onclick: () => swapGroup(group) }, 'Swap'),
            h('button', { type: 'button', class: 'text-btn', onclick: () => markPain(group, exercise, name) }, 'Hurts'),
          ),
        ),
        exercise?.equipment === 'dumbbell' ? h('p', { class: 'hint' }, 'Enter the total of both dumbbells.') : null,
        skipped ? h('p', { class: 'note' }, painMessage(pain, group.id)) : null,
        choices.length ? h('div', { class: 'swap-row' }, choices.slice(0, 3).map((choice) => h('button', {
          type: 'button',
          class: 'btn ghost',
          onclick: async () => {
            session.sets = addReplacementSets(session.sets, {
              exerciseId: choice.id,
              fromExerciseId: group.id,
              uuid: () => crypto.randomUUID(),
            });
            await persist();
            draw();
          },
        }, `Switch to ${choice.name}`))) : null,
        h('label', { class: 'field' }, 'Note', h('input', {
          type: 'text',
          value: group.sets[0]?.notes || '',
          autocomplete: 'off',
          onchange: async (event) => {
            const text = event.target.value;
            for (const set of group.sets) set.notes = text;
            await persist();
          },
        })),
        h('div', { class: 'set-head' }, h('span', {}, 'Set'), h('span', {}, 'Previous'), h('span', {}, unit), h('span', {}, 'Reps'), h('span', {}, '')),
        group.sets.map((set) => rowFor(set, exercise)),
        h('button', {
          type: 'button',
          class: 'text-btn',
          onclick: async () => {
            const last = group.sets[group.sets.length - 1];
            const order = session.sets.reduce((max, item) => Math.max(max, item.order || 0), 0) + 1;
            session.sets.push({
              ...last,
              id: crypto.randomUUID(),
              updatedAt: nowIso(),
              setNumber: (last.setNumber || group.sets.length) + 1,
              order,
              weight: null,
              reps: null,
              completedAt: null,
              skipped: false,
              deleted: false,
              notes: last.notes || '',
            });
            await persist();
            draw();
          },
        }, 'Add set'),
      );
    });
    root.replaceChildren(h('main', { class: 'screen workout' },
      h('header', { class: 'top' },
        h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/') }, 'Back'),
        h('h1', {}, session.name || 'Workout'),
        h('button', { type: 'button', class: 'btn primary small', onclick: () => finish() }, 'Finish'),
        h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
      ),
      h('p', { class: 'hint' }, 'Targets are starting points. Leave a field blank and check it to log the target.'),
      live,
      ...cards,
      rest,
    ));
    window.scrollTo(0, y);
    checkClock();
  }

  function rowFor(set, exercise) {
    const previous = formatPrevious(previousSet({
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      setKind: set.setKind || 'work',
      sessions: historySessions(),
      mode: settings.previousMode === 'best' ? 'best' : 'last',
      excludeSessionId: session.id,
    }), unit) || '—';
    const label = set.setKind === 'warmup' ? 'W' : set.setKind === 'drop' ? 'D' : set.setKind === 'failure' ? 'F' : String(set.setNumber || '');
    const row = h('div', { class: set.skipped ? 'set-row skipped' : 'set-row' });
    const weight = h('input', {
      'data-field': 'weight',
      inputmode: 'decimal',
      autocomplete: 'off',
      'aria-label': `Weight in ${set.weightUnit || unit}`,
      placeholder: placeholderWeight(set, unit),
      value: shownWeight(set, unit),
      disabled: set.skipped,
    });
    const reps = h('input', {
      'data-field': 'reps',
      inputmode: 'numeric',
      autocomplete: 'off',
      'aria-label': 'Reps',
      placeholder: set.targetReps == null ? '' : String(set.targetReps),
      value: set.reps == null ? '' : String(set.reps),
      disabled: set.skipped,
      onkeydown: (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onCheck(set, row);
        }
      },
    });
    weight.addEventListener('change', () => onBlur(set, row));
    reps.addEventListener('change', () => onBlur(set, row));
    row.append(
      h('span', { class: 'set-num' }, label),
      h('span', { class: 'prev' }, set.skipped ? 'Skipped' : previous),
      weight,
      reps,
      h('button', {
        type: 'button',
        class: set.completedAt ? 'check on' : 'check',
        'aria-pressed': set.completedAt ? 'true' : 'false',
        'aria-label': set.completedAt ? 'Uncheck set' : 'Check set',
        disabled: set.skipped,
        onclick: () => onCheck(set, row),
      }, set.completedAt ? '✓' : ''),
    );
    if (exercise?.type === 'cardio' || set.distance != null || set.seconds != null) {
      row.append(h('span', { class: 'hint span-all' }, [
        set.distance != null ? `${set.distance} ${set.distanceUnit || ''}`.trim() : '',
        set.seconds != null ? `${set.seconds}s` : '',
      ].filter(Boolean).join(' · ')));
    }
    return row;
  }

  async function swapGroup(group) {
    const picked = await pickExercise(exercises.filter((exercise) => exercise.id !== group.id));
    if (!picked) return;
    for (const set of group.sets) {
      set.exerciseId = picked.id;
      set.exerciseName = picked.name;
      set.strongName = '';
      set.updatedAt = nowIso();
    }
    await persist();
    draw();
  }

  async function markPain(group, exercise, name) {
    const yes = await ask(root, {
      title: `Skip ${name}?`,
      text: 'Phalanx will skip the sets you have not done and can offer a different exercise. It cannot tell you why it hurts.',
      confirmLabel: 'Skip it',
      danger: true,
    });
    if (!yes) return;
    session.sets = skipExerciseSets(session.sets, group.id);
    const record = {
      id: crypto.randomUUID(),
      exerciseId: group.id,
      sessionId: session.id,
      at: nowIso(),
      updatedAt: nowIso(),
      deleted: false,
    };
    pain = pain.concat(record);
    await saveRecordFile(FILES.pain, 'phalanx.exercise.pain', pain);
    await persist();
    live.textContent = painMessage(pain, group.id);
    draw();
  }

  async function finish() {
    const done = session.sets.filter((set) => set.completedAt && !set.deleted).length;
    if (!done) {
      const yes = await ask(root, {
        title: 'Finish with no sets checked?',
        text: 'Nothing will be counted as done.',
        confirmLabel: 'Finish anyway',
      });
      if (!yes) return;
    }
    session.endedAt = nowIso();
    session.durationSec = Math.max(0, Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 1000));
    session.restEndsAt = null;
    session.restAlerted = true;
    await clearScheduledRest();
    await persist();
    releaseWake();
    navigate(`#/summary?id=${session.id}`);
  }

  function pickExercise(list) {
    return new Promise((resolve) => {
      let settled = false;
      const finishPick = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const input = h('input', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises' });
      const listBox = h('div', { class: 'pick-list' });
      const dialog = h('dialog', { class: 'sheet' });
      const drawList = () => {
        clear(listBox);
        const query = input.value.trim().toLowerCase();
        const matches = list.filter((exercise) => {
          if (!query) return true;
          return exercise.name.toLowerCase().includes(query)
            || (exercise.aliases || []).some((alias) => alias.toLowerCase().includes(query));
        }).slice(0, 40);
        for (const exercise of matches) {
          listBox.append(h('button', {
            type: 'button',
            class: 'btn ghost',
            onclick: () => {
              finishPick(exercise);
              dialog.close();
            },
          }, exercise.name));
        }
      };
      input.addEventListener('input', drawList);
      dialog.append(
        h('h2', {}, 'Swap exercise'),
        h('p', { class: 'hint' }, 'Weights already typed stay with the new exercise.'),
        input,
        listBox,
        h('button', { type: 'button', class: 'btn ghost', onclick: () => dialog.close() }, 'Cancel'),
      );
      root.append(dialog);
      dialog.addEventListener('close', () => {
        dialog.remove();
        finishPick(null);
      }, { once: true });
      drawList();
      dialog.showModal();
      input.focus();
    });
  }

  if (settings.keepAwake !== false) {
    acquireWake();
    document.addEventListener('visibilitychange', onVisible);
  }
  interval = setInterval(checkClock, 500);
  armClock();
  stop = () => {
    clearInterval(interval);
    for (const timeout of timeouts) clearTimeout(timeout);
    document.removeEventListener('visibilitychange', onVisible);
  };

  function onVisible() {
    if (document.visibilityState !== 'visible') return;
    if (settings.keepAwake !== false) acquireWake();
    checkClock();
  }

  draw();
  document.body.dataset.screen = 'workout';
}
