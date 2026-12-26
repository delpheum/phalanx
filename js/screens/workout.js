import { getDoc, getMeta, listDocs, saveRecordFile, saveSession } from '../db.js';
import { h } from '../dom.js';
import { CANCEL_WORKOUT_PROMPT, cancelInProgressWorkout } from '../cancel-workout.js';
import { ask, askText, reportError, tell } from '../dialog.js';
import { openExercisePicker, usageFromSessions } from '../exercise-pick.js';
import { exerciseById, withCatalog } from '../catalog.js';
import { resolveWorkoutBodyweight } from '../bodyweight.js';
import { collectSessions, FILES } from '../model.js';
import { activePlan } from '../model.js';
import {
  appScreenOpen,
  clearRestCountdown,
  clearScheduledRest,
  closeRestOverNotification,
  enableRestAlerts,
  restAlert,
  scheduleRestNotification,
  showRestCountdown,
} from '../notify.js';
import { toStrongExerciseName } from '../names.js';
import { readSettings } from '../db.js';
import { claimSave, hasClaim, releaseSave, saveOnce } from '../once.js';
import { scheduleSync } from '../sync.js';
import { paintScreen } from '../shell.js';
import { addSeconds, nowIso } from '../time.js';
import { readTemplateRecords, saveTemplateRecords } from '../template-store.js';
import { floorTemplate, lastFinishedLift, lastUsedTemplate, repeatSession } from '../launch.js';
import { renderTemplatePicker, saveSessionAsTemplate } from './templates.js';
import {
  buildEmptySession,
  buildSessionFromTemplate,
  markTemplateUsed,
  templateDiffers,
  templateFromWorkoutEdits,
} from '../templates.js';
import { isAssistedExercise, isBodyweightExercise, syncOpenBodyweight, totalWeightMoved } from '../load.js';
import { convertWeight, displayUnit, trimNum } from '../units.js';
import { acquireWake, releaseWake } from '../wake.js';
import {
  addReplacementSets,
  appendExerciseSets,
  applyDraft,
  findActive,
  formatPrevious,
  painMessage,
  bumpLoad,
  placeholderReps,
  placeholderWeight,
  previousSet,
  resolveCheck,
  settleIncomplete,
  sessionHasExercise,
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

export async function render(root, { navigate, params }) {
  destroy();
  document.body.dataset.screen = 'workout';
  const [planDoc, exerciseDoc, docs, samples, settings, painDoc, bodyDoc] = await Promise.all([
    getDoc(FILES.plan),
    getDoc(FILES.exercises),
    listDocs(),
    getMeta('sampleSessions'),
    readSettings(),
    getDoc(FILES.pain),
    getDoc(FILES.bodyweight),
  ]);
  const plan = activePlan(planDoc);
  const exercises = withCatalog(exerciseDoc?.records || []);
  const byId = exerciseById(exercises);
  const unit = displayUnit(settings);
  let pain = painDoc?.records || [];
  const logged = collectSessions(docs).filter((session) => session && !session.deleted);
  let session = findActive(logged);
  const templateId = params?.get('template') || '';
  const empty = params?.get('empty') === '1';
  const pick = params?.get('pick') === '1';
  const go = params?.get('go') === '1';
  const floor = params?.get('floor') === '1';
  const repeat = params?.get('repeat') === '1';
  if (pick) {
    await renderTemplatePicker(root, { navigate, inProgress: Boolean(session) });
    return;
  }
  if (session && (templateId || empty || go || floor || repeat)) {
    await tell(root, {
      title: 'A workout is in progress',
      text: 'Finish or cancel it before starting another.',
    });
    navigate('#/workout');
    return;
  }
  if (!session) {
    const templates = await readTemplateRecords();
    if (repeat) {
      const last = lastFinishedLift(logged);
      session = last ? repeatSession(last, { uuid: () => crypto.randomUUID() }) : null;
      if (!session) {
        navigate('#/train');
        return;
      }
    } else if (floor) {
      session = buildSessionFromTemplate({
        template: floorTemplate(templates),
        uuid: () => crypto.randomUUID(),
      });
    } else if (empty) {
      session = buildEmptySession({ uuid: () => crypto.randomUUID() });
    } else {
      const wanted = templateId || lastUsedTemplate(templates)?.id || '';
      const template = templates.find((item) => item.id === wanted && !item.deleted);
      if (templateId && !template) {
        await renderTemplatePicker(root, { navigate });
        return;
      }
      session = template
        ? buildSessionFromTemplate({ template, uuid: () => crypto.randomUUID() })
        : buildEmptySession({ uuid: () => crypto.randomUUID() });
      if (template) {
        const used = markTemplateUsed(template);
        await saveTemplateRecords(templates.map((item) => (item.id === used.id ? used : item)));
      }
    }
    stampNames();
    await saveSession(session);
    scheduleSync();
  }

  const workoutBodyweight = session
    ? resolveWorkoutBodyweight({
      records: bodyDoc?.records || [],
      workoutDate: session.date || String(session.startedAt || '').slice(0, 10),
      settings,
    })
    : null;

  if (session && !session.endedAt) {
    const synced = syncOpenBodyweight(session.sets, {
      bodyWeight: workoutBodyweight?.value ?? null,
      bodyWeightUnit: workoutBodyweight?.unit ?? null,
    }, (id) => byId.get(id));
    if (synced.changed) {
      session.sets = synced.sets;
      await persist();
    }
  }

  const rest = h('div', { class: 'rest', 'data-rest': '1', hidden: true },
    h('p', { class: 'rest-clock', 'data-rest-clock': '1' }, '0:00'),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => bumpRest(-(Number(settings.restIncrement) || 30)) }, `-${Number(settings.restIncrement) || 30}s`),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => bumpRest(Number(settings.restIncrement) || 30) }, `+${Number(settings.restIncrement) || 30}s`),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => clearRest() }, 'Skip'),
  );

  function stampNames() {
    for (const set of session.sets) {
      const exercise = byId.get(set.exerciseId);
      if (exercise && !set.strongName) {
        set.exerciseName = exercise.name;
        set.strongName = toStrongExerciseName(exercise);
      }
    }
  }

  async function persist() {
    try {
      stampNames();
      session.updatedAt = nowIso();
      await saveSession(session);
      scheduleSync();
    } catch (error) {
      reportError(error?.message || 'This workout could not be saved on this phone.', 'Could not save');
    }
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
  /** @type {ReturnType<typeof setInterval> | null} */
  let interval = null;
  let lastNoticeSec = null;

  function checkClock() {
    const clock = root.querySelector('[data-rest-clock]');
    const bar = root.querySelector('[data-rest]');
    if (!session.restEndsAt) {
      if (bar) bar.hidden = true;
      if (lastNoticeSec != null) {
        lastNoticeSec = null;
        clearRestCountdown();
      }
      return;
    }
    const remain = Date.parse(session.restEndsAt) - Date.now();
    const seconds = Math.max(0, Math.ceil(remain / 1000));
    if (clock) clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (bar) bar.hidden = false;
    if (remain > 0 && seconds !== lastNoticeSec) {
      lastNoticeSec = seconds;
      showRestCountdown(seconds);
    }
    if (remain <= 0 && !session.restAlerted) {
      session.restAlerted = true;
      lastNoticeSec = null;
      restAlert(settings, { visible: appScreenOpen() });
      persist();
    }
  }

  function formatRest(seconds) {
    const value = Number(seconds) || 0;
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
  }

  function restSeconds(exercise, set) {
    if (set?.restSec > 0) return Number(set.restSec);
    if (exercise?.role === 'main') return Number(settings.restMainSec) || 150;
    return Number(settings.restAccessorySec) || 90;
  }

  async function startRest(exercise, set) {
    if (settings.restAutoStart === false) return;
    const seconds = restSeconds(exercise, set);
    session.restEndsAt = addSeconds(nowIso(), seconds);
    session.restAlerted = false;
    lastNoticeSec = null;
    await persist();
    scheduleRestNotification(Date.parse(session.restEndsAt));
    await closeRestOverNotification();
    armClock();
  }

  async function bumpRest(seconds) {
    const base = Math.max(Date.now(), Date.parse(session.restEndsAt || '') || Date.now());
    session.restEndsAt = nowIso(new Date(base + seconds * 1000));
    session.restAlerted = false;
    lastNoticeSec = null;
    await persist();
    scheduleRestNotification(Date.parse(session.restEndsAt));
    armClock();
  }

  async function clearRest() {
    session.restEndsAt = null;
    session.restAlerted = true;
    lastNoticeSec = null;
    await clearScheduledRest();
    await clearRestCountdown();
    await persist();
    checkClock();
  }

  async function onCheck(set, row) {
    const weightText = row.querySelector('[data-field="weight"]')?.value ?? '';
    const addedText = row.querySelector('[data-field="added"]')?.value ?? '';
    const repsText = row.querySelector('[data-field="reps"]')?.value ?? '';
    if (set.completedAt) {
      Object.assign(set, uncompleteSet(set));
      await persist();
      draw();
      return;
    }
    const result = resolveCheck({
      set,
      weightText,
      addedText,
      repsText,
      displayUnit: unit,
      mode: isBodyweightExercise(byId.get(set.exerciseId)) ? 'body' : 'bar',
      previous: priorFor(set),
    });
    if (!result.ok) {
      reportError(result.error, 'Check the set');
      return;
    }
    Object.assign(set, result.set);
    enableRestAlerts();
    await startRest(byId.get(set.exerciseId), set);
    draw();
  }

  async function onBlur(set, row) {
    const result = applyDraft({
      set,
      weightText: row.querySelector('[data-field="weight"]')?.value ?? '',
      addedText: row.querySelector('[data-field="added"]')?.value ?? '',
      repsText: row.querySelector('[data-field="reps"]')?.value ?? '',
      displayUnit: unit,
      mode: isBodyweightExercise(byId.get(set.exerciseId)) ? 'body' : 'bar',
    });
    if (!result.changed) return;
    Object.assign(set, result.set);
    await persist();
  }

  function priorFor(set) {
    return previousSet({
      exerciseId: set.exerciseId,
      setNumber: set.setNumber,
      setKind: set.setKind || 'work',
      sessions: historySessions(),
      mode: settings.previousMode === 'best' ? 'best' : 'last',
      source: settings.previousSource === 'routine' ? 'routine' : 'any',
      planId: session.planId,
      routineName: session.name,
      excludeSessionId: session.id,
      exerciseFor: (id) => byId.get(id),
    });
  }

  async function bumpField(set, row, field, delta, integer = false) {
    if (set.completedAt || set.skipped) return;
    const input = row.querySelector(`[data-field="${field}"]`);
    if (!input) return;
    const typed = String(input.value || input.placeholder || '').replace(',', '.');
    const next = bumpLoad(typed === '' ? 0 : typed, delta);
    input.value = integer ? String(Math.round(next)) : trimNum(next);
    await onBlur(set, row);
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
      const lastBits = group.sets.map((set) => formatPrevious(priorFor(set), unit)).filter(Boolean);
      return h('section', { class: 'card' },
        h('header', { class: 'card-head' },
          h('div', {},
            h('h2', {}, name),
            h('p', { class: 'hint' }, `${exercise?.role === 'main' ? 'Main lift' : 'Accessory'} · rest ${formatRest(restSeconds(exercise, group.sets[0]))}`),
            h('p', { class: 'hint last-time' }, lastBits.length ? `Last time: ${lastBits.join(', ')}` : 'Last time: none yet'),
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
        h('div', { class: isBodyweightExercise(exercise) ? 'set-head body-head' : 'set-head' },
          h('span', {}, 'Set'),
          h('span', {}, isBodyweightExercise(exercise) ? 'Body' : 'Previous'),
          h('span', {}, isBodyweightExercise(exercise) ? 'Added' : unit),
          h('span', {}, 'Reps'),
          h('span', {}, ''),
        ),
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
    paintScreen(root, h('main', { class: 'screen workout' },
      h('header', { class: 'top' },
        h('button', { type: 'button', class: 'text-btn', onclick: () => navigate('#/train') }, 'Back'),
        h('h1', {}, session.name || 'Workout'),
        h('button', {
          type: 'button',
          class: 'btn danger cancel-workout',
          onclick: () => cancelWorkout(),
        }, 'Cancel workout'),
        h('p', { class: 'hint', 'data-sync': '1' }, 'Saved on this phone.'),
      ),
      h('p', { class: 'hint' }, 'Leave a field blank and check it to log last time, or the target if this lift is new.'),
      ...cards,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => addExercise() }, 'Add exercise'),
      h('button', { type: 'button', class: 'btn primary finish-workout', disabled: hasClaim('finish', session.id), onclick: () => finish() }, 'Finish'),
      h('button', { type: 'button', class: 'btn ghost save-template', disabled: hasClaim('template', session.id), onclick: () => saveAsTemplate() }, 'Save as template'),
      rest,
    ), { navigate, screen: 'workout' });
    window.scrollTo(0, y);
    checkClock();
  }

  function rowFor(set, exercise) {
    const prior = priorFor(set);
    const previous = formatPrevious(prior, unit) || 'None';
    const label = set.setKind === 'warmup' ? 'W' : set.setKind === 'drop' ? 'D' : set.setKind === 'failure' ? 'F' : String(set.setNumber || '');
    const bodySet = isBodyweightExercise(exercise);
    const locked = Boolean(set.skipped || set.completedAt);
    const rowClass = [
      'set-row',
      bodySet ? 'body-set' : '',
      set.skipped ? 'skipped' : '',
      set.completedAt ? 'done' : '',
    ].filter(Boolean).join(' ');
    const row = h('div', { class: rowClass });
    const weight = h('input', {
      'data-field': 'weight',
      inputmode: 'decimal',
      autocomplete: 'off',
      'aria-label': `Weight in ${set.weightUnit || unit}`,
      placeholder: placeholderWeight(set, unit, prior),
      value: shownWeight(set, unit),
      disabled: locked,
    });
    const reps = h('input', {
      'data-field': 'reps',
      inputmode: 'numeric',
      autocomplete: 'off',
      'aria-label': 'Reps',
      placeholder: placeholderReps(set, prior),
      value: set.reps == null ? '' : String(set.reps),
      disabled: locked,
      onkeydown: (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onCheck(set, row);
        }
      },
    });
    weight.addEventListener('change', () => onBlur(set, row));
    reps.addEventListener('change', () => onBlur(set, row));
    const added = h('input', {
      'data-field': 'added',
      inputmode: 'decimal',
      autocomplete: 'off',
      'aria-label': isAssistedExercise(exercise) ? 'Assistance weight' : 'Added weight',
      placeholder: isAssistedExercise(exercise) ? 'Assist' : '+lb',
      value: set.addedWeight == null ? '' : trimNum(convertWeight(set.addedWeight, set.addedWeightUnit || set.weightUnit || 'lb', unit)),
      disabled: locked,
    });
    added.addEventListener('change', () => onBlur(set, row));
    const shownBody = workoutBodyweight?.value ?? set.bodyweight;
    const shownBodyUnit = workoutBodyweight?.unit || set.bodyweightUnit || 'lb';
    const bodyText = shownBody == null
      ? h('a', { href: '#/bodyweight', class: 'body-load' }, 'Enter bodyweight')
      : h('span', { class: 'body-load' }, `${trimNum(convertWeight(shownBody, shownBodyUnit, unit))} ${unit}`);
    row.append(
      h('span', { class: 'set-num' }, label),
      h('span', { class: 'prev' }, set.skipped ? 'Skipped' : previous),
      ...(bodySet ? [bodyText, added] : [weight]),
      reps,
      h('button', {
        type: 'button',
        class: set.completedAt ? 'check on' : 'check',
        'aria-pressed': set.completedAt ? 'true' : 'false',
        'aria-label': set.completedAt ? 'Uncheck set' : 'Check set',
        disabled: set.skipped,
        onclick: () => onCheck(set, row),
      }, set.completedAt ? '✓' : ''),
      h('div', { class: 'step-row span-all' },
        bodySet ? null : h('button', {
          type: 'button',
          class: 'btn ghost step-btn',
          disabled: locked,
          onclick: () => bumpField(set, row, 'weight', 2.5),
        }, `+2.5 ${unit}`),
        bodySet ? null : h('button', {
          type: 'button',
          class: 'btn ghost step-btn',
          disabled: locked,
          onclick: () => bumpField(set, row, 'weight', 5),
        }, `+5 ${unit}`),
        h('button', {
          type: 'button',
          class: 'btn ghost step-btn',
          disabled: locked,
          onclick: () => bumpField(set, row, 'reps', 1, true),
        }, '+1 rep'),
      ),
      h('button', {
        type: 'button',
        class: 'text-btn span-all',
        onclick: () => removeSet(set),
      }, 'Delete'),
    );
    if (exercise?.type === 'cardio' || set.distance != null || set.seconds != null) {
      row.append(h('span', { class: 'hint span-all' }, [
        set.distance != null ? `${set.distance} ${set.distanceUnit || ''}`.trim() : '',
        set.seconds != null ? `${set.seconds}s` : '',
      ].filter(Boolean).join(' · ')));
    }
    return row;
  }

  async function addExercise() {
    const available = exercises.filter((exercise) => !sessionHasExercise(session.sets, exercise.id));
    if (!available.length) {
      reportError('Every exercise is already in this workout.', 'Already in this workout');
      return;
    }
    const picked = await openExercisePicker({
      exercises: available,
      title: 'Add exercise',
      hint: 'Search by name, equipment, or muscle. Recent and frequent lifts are listed first.',
      usage: usageFromSessions([...historySessions(), session]),
    });
    if (!picked || picked.create) return;
    if (sessionHasExercise(session.sets, picked.id)) {
      reportError('That exercise is already in this workout.', 'Already in this workout');
      return;
    }
    const planItem = (plan?.exercises || []).find((item) => item.exerciseId === picked.id);
    session.sets = appendExerciseSets(session.sets, {
      exerciseId: picked.id,
      unit,
      uuid: () => crypto.randomUUID(),
      targets: planItem ? { targetWeight: planItem.targetWeight, targetReps: planItem.targetReps } : {},
    });
    await persist();
    draw();
  }

  async function swapGroup(group) {
    const picked = await openExercisePicker({
      exercises: exercises.filter((exercise) => exercise.id !== group.id),
      title: 'Swap exercise',
      hint: 'Weights already typed stay with the new exercise. Search by name, equipment, or muscle.',
      usage: usageFromSessions([...historySessions(), session]),
    });
    if (!picked || picked.create) return;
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
    draw();
  }

  async function removeSet(set) {
    if (settings.confirmDeleteSet !== false) {
      const yes = await ask(root, {
        title: 'Delete this set?',
        text: 'The set is removed from this workout.',
        confirmLabel: 'Delete set',
        danger: true,
      });
      if (!yes) return;
    }
    set.deleted = true;
    set.updatedAt = nowIso();
    await persist();
    draw();
  }

  function setBusy(selector, busy) {
    for (const button of root.querySelectorAll(selector)) button.disabled = busy;
  }

  let finishing = false;
  async function finish() {
    if (finishing) return;
    if (hasClaim('finish', session.id)) return;
    finishing = true;
    setBusy('.finish-workout', true);
    try {
    const open = session.sets.some((set) => set && !set.deleted && !set.skipped && !set.completedAt);
    const mode = settings.incompleteSets || 'ask';
    if (open && mode === 'ask') {
      const yes = await ask(root, {
        title: 'Unfinished sets',
        text: 'Log the empty sets as their target, or drop them from this workout?',
        confirmLabel: 'Log targets',
        cancelLabel: 'Discard them',
      });
      session.sets = settleIncomplete(session.sets, yes ? 'target' : 'discard');
    } else if (open) {
      session.sets = settleIncomplete(session.sets, mode);
    }
    const done = session.sets.filter((set) => set.completedAt && !set.deleted).length;
    if (!done) {
      const yes = await ask(root, {
        title: 'Finish with no sets checked?',
        text: 'Nothing will be counted as done.',
        confirmLabel: 'Finish anyway',
      });
      if (!yes) return;
    }
    if (session.templateId && settings.askUpdateTemplate !== false) {
      const templates = await readTemplateRecords();
      const template = templates.find((item) => item.id === session.templateId && !item.deleted);
      if (template && templateDiffers(template, session)) {
        const update = await ask(root, {
          title: 'Update template?',
          text: 'This workout does not match its template. Update the template, or keep the template as it is?',
          confirmLabel: 'Update template',
          cancelLabel: 'Keep template as is',
        });
        if (update) {
          const next = templateFromWorkoutEdits(template, session);
          await saveTemplateRecords(templates.map((item) => (item.id === next.id ? next : item)));
        }
      }
    }
    const endedAt = nowIso();
    const durationSec = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(session.startedAt)) / 1000));
    const saved = await saveOnce('finish', session.id, async () => {
      session.endedAt = endedAt;
      session.durationSec = durationSec;
      session.restEndsAt = null;
      session.restAlerted = true;
      await clearScheduledRest();
      await closeRestOverNotification();
      stampNames();
      session.updatedAt = nowIso();
      await saveSession(session);
      scheduleSync();
    });
    if (!saved.saved) return;
    releaseWake();
    const moved = totalWeightMoved(session.sets, {
      unit,
      exerciseFor: (id) => byId.get(id),
      bodyweight: workoutBodyweight,
    });
    const text = moved.note ? `${moved.label}. ${moved.note}` : moved.label;
    await tell(root, { title: 'Volume', text });
    navigate(`#/summary?id=${session.id}`);
    } catch (error) {
      reportError(error?.message || 'This workout could not be saved on this phone.', 'Could not save');
    } finally {
      finishing = false;
      if (!hasClaim('finish', session.id)) setBusy('.finish-workout', false);
    }
  }

  async function cancelWorkout() {
    const yes = await ask(root, CANCEL_WORKOUT_PROMPT);
    if (!yes) return;
    session.restEndsAt = null;
    session.restAlerted = true;
    try {
      await cancelInProgressWorkout(session, { stopTimer: stop });
    } catch (error) {
      reportError(error?.message || 'This workout could not be cancelled.', 'Could not cancel');
      return;
    }
    navigate('#/train');
  }

  let savingTemplate = false;
  async function saveAsTemplate() {
    if (savingTemplate || hasClaim('template', session.id)) return;
    savingTemplate = true;
    setBusy('.save-template', true);
    try {
      const typed = await askText(root, {
        title: 'Save as template',
        value: session.name || 'New template',
        label: 'Template name',
      });
      if (typed == null) return;
      if (!claimSave('template', session.id)) return;
      const saved = await saveSessionAsTemplate(session, typed);
      if (!saved) {
        releaseSave('template', session.id);
        return;
      }
      await tell(root, { title: 'Template saved', text: saved.name });
    } finally {
      savingTemplate = false;
      if (!hasClaim('template', session.id)) setBusy('.save-template', false);
    }
  }

  if (settings.keepAwake !== false) acquireWake();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  interval = setInterval(checkClock, 500);
  armClock();
  stop = () => {
    clearInterval(interval);
    for (const timeout of timeouts) clearTimeout(timeout);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
  };

  function onVisible() {
    if (document.visibilityState !== 'visible') return;
    if (settings.keepAwake !== false) acquireWake();
    closeRestOverNotification();
    checkClock();
  }

  draw();
  document.body.dataset.screen = 'workout';
}
