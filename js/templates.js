import { EXERCISES, ID, PLAN_EXERCISES } from './catalog.js';
import { nowIso } from './time.js';

export const FULL_BODY_TEMPLATE_ID = 'c0ffee00-0000-4000-8000-0000000000fb';
export const HOME_WORKOUT_TEMPLATE_ID = 'f7125297-f32a-5af3-8779-5710a3c6bd82';
export const HOME_WORKOUT_NAME = 'Home Workout';
export const TEMPLATES_FORMAT = 'phalanx.exercise.templates';

export function templateName(value) {
  const name = String(value || '').trim();
  return name || 'New template';
}

export function sameTemplateName(left, right) {
  return templateName(left).toLowerCase() === templateName(right).toLowerCase();
}

/**
 * @param {string | Date | undefined} at
 */
function stamp(at) {
  if (typeof at === 'string' && at) return at;
  return nowIso(at instanceof Date ? at : new Date());
}

function restFor(exerciseId, byId) {
  const exercise = byId?.get?.(exerciseId) || (Array.isArray(byId) ? byId.find((item) => item.id === exerciseId) : null);
  if (exercise?.restSec > 0) return exercise.restSec;
  if (exercise?.role === 'main') return 150;
  return 90;
}

export function formatRestClock(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

/** Read a stored rest time. Missing values stay unread; this does not rewrite the record. */
export function templateRestSec(item, fallback = 90) {
  const value = Number(item?.restSec);
  return value > 0 ? value : fallback;
}

/** Accept seconds (`90`) or a clock (`1:30`). Invalid text keeps the fallback. */
export function parseRestClock(text, fallback = 90) {
  const raw = String(text || '').trim();
  if (!raw) return fallback;
  const clock = raw.match(/^(\d+):([0-5]?\d)$/);
  if (clock) return Math.max(1, Number(clock[1]) * 60 + Number(clock[2]));
  const seconds = Math.round(Number(raw.replace(',', '.')));
  if (Number.isFinite(seconds) && seconds > 0) return seconds;
  return fallback;
}

/**
 * @param {string | Date} [at]
 * @returns {import('../types/phalanx.d.ts').Template}
 */
export function fullBodyTemplate(at = new Date()) {
  const byId = new Map(EXERCISES.map((exercise) => [exercise.id, exercise]));
  return {
    id: FULL_BODY_TEMPLATE_ID,
    updatedAt: stamp(at),
    name: 'Full Body',
    notes: '',
    source: 'plan',
    sourceName: 'Full Body',
    edited: false,
    generated: true,
    lastUsedAt: null,
    deleted: false,
    exercises: PLAN_EXERCISES.map((item) => ({
      exerciseId: item.exerciseId,
      sets: item.sets,
      targetWeight: item.targetWeight,
      targetReps: item.targetReps,
      unit: item.unit || 'lb',
      restSec: restFor(item.exerciseId, byId),
      notes: '',
    })),
  };
}

const HOME_MOVES = [
  { exerciseId: ID.bwSquat, sets: 3, targetReps: 15, restSec: 90, notes: '15-20 reps' },
  { exerciseId: ID.pushup, sets: 3, targetReps: 8, restSec: 90, notes: '8-12 reps. Incline on a counter if needed' },
  { exerciseId: ID.reverseLunge, sets: 3, targetReps: 10, restSec: 90, notes: '10 reps per leg' },
  { exerciseId: ID.pikePushup, sets: 3, targetReps: 6, restSec: 90, notes: '6-10 reps' },
  { exerciseId: ID.gluteBridge, sets: 3, targetReps: 15, restSec: 60, notes: 'Progress to single-leg' },
  { exerciseId: ID.superman, sets: 3, targetReps: 12, restSec: 60, notes: '' },
  { exerciseId: ID.deadBug, sets: 3, targetReps: 10, restSec: 60, notes: '10 reps per side' },
];

/**
 * @param {string | Date} [at]
 * @returns {import('../types/phalanx.d.ts').Template}
 */
export function homeWorkoutTemplate(at = new Date()) {
  return {
    id: HOME_WORKOUT_TEMPLATE_ID,
    updatedAt: stamp(at),
    name: HOME_WORKOUT_NAME,
    notes: '',
    source: 'seed',
    sourceName: HOME_WORKOUT_NAME,
    edited: false,
    generated: true,
    lastUsedAt: null,
    deleted: false,
    exercises: HOME_MOVES.map((item) => ({
      exerciseId: item.exerciseId,
      sets: item.sets,
      targetWeight: null,
      targetReps: item.targetReps,
      unit: 'lb',
      restSec: item.restSec,
      notes: item.notes,
    })),
  };
}

export function planHomeWorkoutSeed(existing = [], _options = {}) {
  const records = existing || [];
  const byId = records.find((template) => template && template.id === HOME_WORKOUT_TEMPLATE_ID);
  if (byId) return { records, added: null };
  if (records.some((template) => template && !template.deleted && sameTemplateName(template.name, HOME_WORKOUT_NAME))) {
    return { records, added: null };
  }
  const template = homeWorkoutTemplate();
  return { records: [...records, template], added: template };
}

/**
 * @param {{ name?: string, exercises?: import('../types/phalanx.d.ts').TemplateExercise[], uuid?: () => string, at?: string | Date, source?: string, sourceName?: string }} [options]
 * @returns {import('../types/phalanx.d.ts').Template}
 */
export function createTemplate({ name = 'New template', exercises = [], uuid, at = new Date(), source = 'user', sourceName = '' } = {}) {
  return {
    id: uuid(),
    updatedAt: stamp(at),
    name: templateName(name),
    notes: '',
    source,
    sourceName: sourceName || templateName(name),
    edited: source === 'user',
    generated: source !== 'user',
    lastUsedAt: null,
    deleted: false,
    exercises: exercises.map((item) => ({ ...item })),
  };
}

export function renameTemplate(template, name, at = new Date()) {
  return { ...template, name: templateName(name), edited: true, updatedAt: stamp(at) };
}

export function duplicateTemplate(template, uuid, at = new Date()) {
  return createTemplate({
    name: `${templateName(template?.name)} copy`,
    exercises: template?.exercises || [],
    uuid,
    at,
    source: 'user',
    sourceName: template?.name || '',
  });
}

export function deleteTemplate(template, at = new Date()) {
  return { ...template, deleted: true, updatedAt: stamp(at) };
}

export function visibleTemplates(records) {
  return (records || []).filter((template) => template && !template.deleted);
}

export function sortedTemplates(records) {
  return visibleTemplates(records).slice().sort((left, right) => {
    const used = String(right.lastUsedAt || '').localeCompare(String(left.lastUsedAt || ''));
    if (used) return used;
    return templateName(left.name).localeCompare(templateName(right.name));
  });
}

export function moveExercise(exercises, index, direction) {
  const next = (exercises || []).map((item) => ({ ...item }));
  const target = index + direction;
  if (index < 0 || target < 0 || index >= next.length || target >= next.length) return next;
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row);
  return next;
}

function inSessionOrder(sets) {
  const orders = sets.map((set) => Number(set.order) || 0);
  let increasing = true;
  for (let index = 1; index < orders.length; index += 1) {
    if (orders[index] < orders[index - 1]) increasing = false;
  }
  if (increasing && orders.some((order) => order > 0)) {
    return sets.slice().sort((left, right) => (Number(left.order) || 0) - (Number(right.order) || 0));
  }
  return sets.slice();
}

export function groupsFromSession(session) {
  const sets = inSessionOrder((session?.sets || []).filter((set) => set && !set.deleted && set.setKind !== 'warmup'));
  const groups = [];
  for (const set of sets) {
    const last = groups[groups.length - 1];
    if (!last || last.exerciseId !== set.exerciseId) {
      groups.push({ exerciseId: set.exerciseId, sets: [] });
    }
    groups[groups.length - 1].sets.push(set);
  }
  return groups;
}

/**
 * @param {import('../types/phalanx.d.ts').Session} session
 * @param {{ name?: string, uuid?: () => string, at?: string | Date, byId?: any }} [options]
 */
export function templateFromSession(session, { name, uuid, at = new Date(), byId } = {}) {
  const exercises = groupsFromSession(session).map((group) => {
    const last = group.sets[group.sets.length - 1];
    return {
      exerciseId: group.exerciseId,
      sets: group.sets.length,
      targetWeight: last?.weight ?? last?.targetWeight ?? null,
      targetReps: last?.reps ?? last?.targetReps ?? null,
      unit: last?.weightUnit || 'lb',
      restSec: last?.restSec || restFor(group.exerciseId, byId),
      notes: group.sets[0]?.notes || '',
    };
  });
  return createTemplate({
    name: name || session?.name || 'New template',
    exercises,
    uuid,
    at,
    source: 'workout',
    sourceName: session?.name || '',
  });
}

function workSets(session) {
  return (session?.sets || []).filter((set) => set && !set.deleted && (set.setKind || 'work') === 'work');
}

/**
 * @param {import('../types/phalanx.d.ts').Session} session
 * @param {{ uuid?: () => string, at?: string | Date, byId?: any }} [options]
 */
export function templateFromLatestSession(session, { uuid, at = new Date(), byId } = {}) {
  const ordered = inSessionOrder(workSets(session));
  const groups = [];
  for (const set of ordered) {
    const last = groups[groups.length - 1];
    if (!last || last.exerciseId !== set.exerciseId) groups.push({ exerciseId: set.exerciseId, sets: [] });
    groups[groups.length - 1].sets.push(set);
  }
  const exercises = groups.map((group) => {
    const last = group.sets[group.sets.length - 1];
    return {
      exerciseId: group.exerciseId,
      sets: group.sets.length,
      targetWeight: last?.weight ?? null,
      targetReps: last?.reps ?? null,
      unit: last?.weightUnit || 'lb',
      restSec: last?.restSec || restFor(group.exerciseId, byId),
      notes: '',
    };
  });
  return {
    ...createTemplate({
      name: session?.name || 'Workout',
      exercises,
      uuid,
      at,
      source: 'strong',
      sourceName: session?.name || '',
    }),
    edited: false,
    generated: true,
  };
}

/**
 * @param {{ sessions?: any[], existing?: any[], uuid?: () => string, at?: string | Date, byId?: any }} [options]
 */
export function starterTemplates({ sessions = [], existing = [], uuid, at = new Date(), byId } = {}) {
  const taken = new Set(visibleTemplates(existing).map((template) => templateName(template.name).toLowerCase()));
  const latest = new Map();
  for (const session of sessions) {
    if (!session || session.deleted || session.sample || !session.endedAt) continue;
    const name = templateName(session.name);
    const key = name.toLowerCase();
    const prev = latest.get(key);
    if (!prev || String(session.startedAt) > String(prev.startedAt)) latest.set(key, session);
  }
  const created = [];
  for (const [key, session] of latest) {
    if (taken.has(key)) continue;
    const template = templateFromLatestSession(session, { uuid, at, byId });
    taken.add(key);
    created.push(template);
  }
  return created.sort((left, right) => left.name.localeCompare(right.name));
}

export function templateDiffers(template, session) {
  const groups = groupsFromSession(session);
  const planned = template?.exercises || [];
  if (planned.length !== groups.length) return true;
  for (let index = 0; index < planned.length; index += 1) {
    const item = planned[index];
    const group = groups[index];
    if (item.exerciseId !== group.exerciseId) return true;
    if (group.sets.length !== Number(item.sets)) return true;
    for (const set of group.sets) {
      const weight = set?.weight ?? set?.targetWeight ?? null;
      const reps = set?.reps ?? set?.targetReps ?? null;
      if (weight !== (item.targetWeight ?? null) || reps !== (item.targetReps ?? null)) return true;
      if (set?.restSec && item.restSec && Number(set.restSec) !== Number(item.restSec)) return true;
    }
  }
  return false;
}

export function templateFromWorkoutEdits(template, session, at = new Date()) {
  const built = templateFromSession(session, {
    name: template.name,
    uuid: () => template.id,
    at,
  });
  return {
    ...template,
    exercises: built.exercises,
    edited: true,
    updatedAt: stamp(at),
  };
}

export function markTemplateUsed(template, at = new Date()) {
  const when = stamp(at);
  return { ...template, lastUsedAt: when, updatedAt: when };
}

export function buildSessionFromTemplate({ template, at = new Date(), uuid }) {
  const started = stamp(at);
  const date = started.slice(0, 10);
  const sets = [];
  let order = 1;
  for (const item of template?.exercises || []) {
    const count = Math.max(1, Number(item.sets) || 1);
    for (let n = 1; n <= count; n += 1) {
      sets.push({
        id: uuid(),
        updatedAt: started,
        exerciseId: item.exerciseId,
        setNumber: n,
        order,
        setKind: 'work',
        targetWeight: item.targetWeight ?? null,
        targetReps: item.targetReps ?? null,
        weight: null,
        reps: null,
        weightUnit: item.unit || 'lb',
        restSec: templateRestSec(item),
        distance: null,
        distanceUnit: null,
        seconds: null,
        notes: item.notes || '',
        rpe: null,
        completedAt: null,
        skipped: false,
        deleted: false,
      });
      order += 1;
    }
  }
  return {
    id: uuid(),
    updatedAt: started,
    date,
    month: date.slice(0, 7),
    name: template?.name || 'Workout',
    planId: null,
    templateId: template?.id || null,
    startedAt: started,
    endedAt: null,
    durationSec: null,
    notes: '',
    checkIn: null,
    cycleWeek: null,
    projectIds: [],
    sample: false,
    source: 'template',
    restEndsAt: null,
    restAlerted: true,
    sets,
    deleted: false,
  };
}

export function buildEmptySession({ at = new Date(), uuid, name = 'Workout' }) {
  const started = stamp(at);
  const date = started.slice(0, 10);
  return {
    id: uuid(),
    updatedAt: started,
    date,
    month: date.slice(0, 7),
    name,
    planId: null,
    templateId: null,
    startedAt: started,
    endedAt: null,
    durationSec: null,
    notes: '',
    checkIn: null,
    cycleWeek: null,
    projectIds: [],
    sample: false,
    source: 'phalanx',
    restEndsAt: null,
    restAlerted: true,
    sets: [],
    deleted: false,
  };
}

export function exerciseSummary(template, nameFor) {
  return (template?.exercises || []).map((item) => nameFor?.(item.exerciseId) || item.exerciseId);
}

export const EMPTY_WORKOUT_LABEL = 'Empty workout';

export function startPickerItems(records) {
  return [
    { kind: 'empty', label: EMPTY_WORKOUT_LABEL },
    ...sortedTemplates(records).map((template) => ({
      kind: 'template',
      id: template.id,
      label: template.name,
      exercises: (template.exercises || []).length,
      summary: exerciseSummary(template).slice(0, 4),
      lastUsedAt: template.lastUsedAt || null,
    })),
  ];
}
