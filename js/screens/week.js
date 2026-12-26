import { exerciseById, withCatalog } from '../catalog.js';
import { getDoc, listDocs, saveRecordFile } from '../db.js';
import { h } from '../dom.js';
import { collectCardio, liveCardio } from '../cardio.js';
import { activePlan, activeProgram, collectSessions, FILES } from '../model.js';
import { scheduleSync } from '../sync.js';
import { nowIso, weekStartKey } from '../time.js';
import { displayUnit } from '../units.js';
import { readSettings } from '../db.js';
import { cardioProgressionHint, progressionHints, toggleDay, weekPlanView } from '../weekly-plan.js';
import { paintScreen } from '../shell.js';

export async function render(root, { navigate }) {
  const [programDoc, planDoc, exerciseDoc, docs, settings] = await Promise.all([
    getDoc(FILES.programs),
    getDoc(FILES.plan),
    getDoc(FILES.exercises),
    listDocs(),
    readSettings(),
  ]);
  const program = activeProgram(programDoc) || {};
  const plan = activePlan(planDoc);
  const exercises = withCatalog(exerciseDoc?.records || []);
  const byId = exerciseById(exercises);
  const weekStartsOn = settings.weekStart || 'monday';
  const weekStart = weekStartKey(new Date(), weekStartsOn);
  const lifts = collectSessions(docs).filter((session) => session && !session.deleted);
  const cardio = liveCardio(collectCardio(docs));
  const days = weekPlanView({
    program,
    liftSessions: lifts,
    cardioSessions: cardio,
    weekStart,
    weekStartsOn,
  });
  const hints = progressionHints({
    planExercises: plan?.exercises || [],
    sessions: lifts,
    exerciseFor: (id) => byId.get(id),
    jump: settings.weightJumpLb || 5,
    unit: displayUnit(settings),
  });

  async function saveDays(partial) {
    const next = {
      ...program,
      ...partial,
      updatedAt: nowIso(),
      deleted: false,
    };
    const records = (programDoc?.records || []).map((record) => (record.id === next.id ? next : record));
    if (!records.some((record) => record.id === next.id)) records.push(next);
    await saveRecordFile(FILES.programs, 'phalanx.exercise.programs', records);
    scheduleSync();
    render(root, { navigate });
  }

  function dayToggle(day, field, label, on) {
    return h('button', {
      type: 'button',
      class: on ? 'btn small primary' : 'btn small ghost',
      'aria-pressed': on ? 'true' : 'false',
      onclick: () => saveDays({ [field]: toggleDay(program[field] || [], day.weekday) }),
    }, label);
  }

  await paintScreen(root, h('main', { class: 'screen' },
    h('header', { class: 'top' },
      h('p', { class: 'eyebrow' }, 'Phalanx'),
      h('h1', {}, 'This week'),
      h('p', { class: 'hint' }, `Week of ${weekStart}. Planned days sit next to sessions you already finished.`),
    ),
    days.map((day) => h('section', { class: `card week-day${day.today ? ' is-today' : ''}` },
      h('div', { class: 'card-head' },
        h('h2', {}, `${day.short} · ${day.date.slice(5)}`),
        day.today ? h('span', { class: 'hint' }, 'Today') : null,
      ),
      h('div', { class: 'week-toggles' },
        dayToggle(day, 'days', 'Lift', day.plannedLift),
        dayToggle(day, 'runDays', 'Run', day.plannedRun),
        dayToggle(day, 'bikeDays', 'Bike', day.plannedBike),
      ),
      h('p', { class: 'hint' }, [
        day.plannedLift ? (day.liftDone ? 'Lift done' : 'Lift planned') : (day.liftDone ? 'Lift logged' : 'No lift planned'),
        day.plannedRun ? (day.runDone ? 'Run done' : 'Run planned') : (day.runDone ? 'Run logged' : ''),
        day.plannedBike ? (day.bikeDone ? 'Bike done' : 'Bike planned') : (day.bikeDone ? 'Bike logged' : ''),
      ].filter(Boolean).join(' · ')),
    )),
    h('section', { class: 'card' },
      h('h2', {}, 'Progression'),
      h('p', { class: 'hint' }, 'Hints use the last finished sets. They do not change stored workouts.'),
      hints.length ? hints.map((hint) => h('p', {}, hint.text)) : h('p', { class: 'hint' }, 'No plan exercises yet.'),
      h('p', {}, cardioProgressionHint(cardio, 'run')),
      h('p', {}, cardioProgressionHint(cardio, 'bike')),
    ),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => navigate('#/progress') }, 'Back to Progress'),
  ), { navigate, screen: 'week' });
}

export function destroy() {}
