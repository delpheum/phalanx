import { effectiveLoadLb, isAssistedExercise, isBodyweightExercise } from './load.js';
import { convertWeight, trimNum } from './units.js';
import { nowIso } from './time.js';

export const PAIN_NOTE = 'If this keeps hurting, consider seeing a doctor or physical therapist. Phalanx cannot tell you what is wrong.';
export const PAIN_REPEAT_NOTE = 'This lift has hurt more than once lately. Consider having a doctor or physical therapist look at it before you keep loading it. Phalanx cannot tell you what is wrong.';

export function buildSession({ plan, at = new Date(), uuid }) {
  const started = nowIso(at);
  const date = started.slice(0, 10);
  const sets = [];
  let order = 1;
  for (const item of plan?.exercises || []) {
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
        distance: null,
        distanceUnit: null,
        seconds: null,
        notes: '',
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
    name: plan?.name || 'Workout',
    planId: plan?.id || null,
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
    sets,
    deleted: false,
  };
}

function parseTyped(text) {
  const raw = String(text ?? '').trim().replace(',', '.');
  if (!raw) return { empty: true, value: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { empty: false, bad: true, value: null };
  return { empty: false, bad: false, value: n };
}

export function shownWeight(set, unit) {
  if (set?.weight == null) return '';
  return trimNum(convertWeight(set.weight, set.weightUnit || 'lb', unit));
}

export function placeholderWeight(set, unit, previous = null) {
  if (previous?.weight != null) {
    return trimNum(convertWeight(previous.weight, previous.weightUnit || 'lb', unit));
  }
  if (set?.targetWeight == null) return '';
  return trimNum(convertWeight(set.targetWeight, set.weightUnit || 'lb', unit));
}

export function placeholderReps(set, previous = null) {
  if (previous?.reps != null) return String(previous.reps);
  if (set?.targetReps == null) return '';
  return String(set.targetReps);
}

export function bumpLoad(value, delta) {
  const next = Number(value);
  const step = Number(delta);
  if (!Number.isFinite(step)) return Number.isFinite(next) ? next : 0;
  const base = Number.isFinite(next) ? next : 0;
  return Math.max(0, Math.round((base + step) * 10) / 10);
}

/**
 * Empty fields log the target. A typed number overrides that field.
 * If the visible text is only the converted stored value, the stored number and unit stay.
 */
export function resolveCheck({ set, weightText, repsText, addedText = '', displayUnit, mode = 'bar', at = new Date(), previous = null }) {
  const next = { ...set, updatedAt: nowIso(at) };
  const weight = parseTyped(weightText);
  const added = parseTyped(addedText);
  const reps = parseTyped(repsText);
  if (reps.bad || (reps.value != null && !Number.isInteger(reps.value))) {
    return { ok: false, error: 'Enter reps as a whole number.' };
  }
  if (mode === 'body') {
    if (added.bad) return { ok: false, error: 'Enter added weight as a number.' };
    next.addedWeight = added.empty ? null : added.value;
    next.addedWeightUnit = added.empty ? (set.addedWeightUnit || null) : displayUnit;
    if (reps.empty) {
      if (previous?.reps != null) next.reps = previous.reps;
      else if (set.targetReps != null) next.reps = set.targetReps;
    } else {
      next.reps = reps.value;
    }
    if (next.reps == null && next.addedWeight == null && next.bodyweight == null) {
      return { ok: false, error: 'Enter reps first.' };
    }
    next.completedAt = nowIso(at);
    next.skipped = false;
    return { ok: true, set: next };
  }
  if (weight.bad) return { ok: false, error: 'Enter weight as a number.' };
  const shown = shownWeight(set, displayUnit);
  const placeholder = placeholderWeight(set, displayUnit, previous);
  if (weight.empty) {
    if (previous?.weight != null) {
      next.weight = previous.weight;
      next.weightUnit = previous.weightUnit || set.weightUnit || 'lb';
    } else if (set.targetWeight != null) next.weight = set.targetWeight;
  } else if (weightText.trim().replace(',', '.') === shown && set.weight != null) {
    next.weight = set.weight;
    next.weightUnit = set.weightUnit;
  } else if (set.weight == null && weightText.trim().replace(',', '.') === placeholder) {
    if (previous?.weight != null) {
      next.weight = previous.weight;
      next.weightUnit = previous.weightUnit || 'lb';
    } else if (set.targetWeight != null) next.weight = set.targetWeight;
    else {
      next.weight = weight.value;
      next.weightUnit = displayUnit;
    }
  } else {
    next.weight = weight.value;
    next.weightUnit = displayUnit;
  }
  if (reps.empty) {
    if (previous?.reps != null) next.reps = previous.reps;
    else if (set.targetReps != null) next.reps = set.targetReps;
  } else {
    next.reps = reps.value;
  }
  const has = next.weight != null || next.reps != null || next.seconds != null || next.distance != null;
  if (!has) return { ok: false, error: 'Enter a weight and reps first.' };
  next.completedAt = nowIso(at);
  next.skipped = false;
  return { ok: true, set: next };
}

export function applyDraft({ set, weightText, repsText, addedText = '', displayUnit, mode = 'bar', at = new Date() }) {
  const next = { ...set };
  let changed = false;
  const weight = parseTyped(mode === 'body' ? addedText : weightText);
  const reps = parseTyped(repsText);
  if (mode === 'body' && !weight.bad) {
    const shown = set.addedWeight == null ? '' : String(set.addedWeight);
    if (weight.empty && set.addedWeight != null) {
      next.addedWeight = null;
      changed = true;
    } else if (!weight.empty && addedText.trim().replace(',', '.') !== shown) {
      next.addedWeight = weight.value;
      next.addedWeightUnit = displayUnit;
      changed = true;
    }
  }
  if (mode !== 'body' && !weight.bad) {
    const shown = shownWeight(set, displayUnit);
    if (weight.empty && set.weight != null) {
      next.weight = null;
      changed = true;
    } else if (!weight.empty && weightText.trim().replace(',', '.') !== shown) {
      next.weight = weight.value;
      next.weightUnit = displayUnit;
      changed = true;
    }
  }
  if (!reps.bad && reps.value != null && Number.isInteger(reps.value) && reps.value !== set.reps) {
    next.reps = reps.value;
    changed = true;
  } else if (reps.empty && set.reps != null) {
    next.reps = null;
    changed = true;
  }
  if (changed) next.updatedAt = nowIso(at);
  return { changed, set: next };
}

export function uncompleteSet(set, at = new Date()) {
  return { ...set, completedAt: null, updatedAt: nowIso(at) };
}

function loadLb(set, exercise) {
  if (isBodyweightExercise(exercise)) {
    const load = effectiveLoadLb(set, { assisted: isAssistedExercise(exercise) });
    if (load.pounds != null) return load.pounds;
  }
  if (set.weight == null) return 0;
  return convertWeight(set.weight, set.weightUnit || 'lb', 'lb') || 0;
}

export function previousSet({
  exerciseId,
  setNumber,
  setKind = 'work',
  sessions,
  mode = 'last',
  excludeSessionId = undefined,
  source = 'any',
  planId = null,
  routineName = '',
  exerciseFor = undefined,
}) {
  const past = [];
  for (const session of sessions || []) {
    if (!session || session.deleted || session.id === excludeSessionId || !session.endedAt) continue;
    if (source === 'routine') {
      const samePlan = planId && session.planId && session.planId === planId;
      const sameName = routineName && session.name === routineName;
      if (!samePlan && !sameName) continue;
    }
    for (const set of session.sets || []) {
      if (!set || set.deleted || set.skipped || !set.completedAt) continue;
      if (set.exerciseId !== exerciseId) continue;
      if ((set.setKind || 'work') !== setKind) continue;
      past.push({ session, set });
    }
  }
  if (!past.length) return null;
  if (mode === 'best') {
    past.sort((a, b) => {
      const scoreA = loadLb(a.set, exerciseFor?.(a.set.exerciseId)) * Math.max(a.set.reps || 0, 1);
      const scoreB = loadLb(b.set, exerciseFor?.(b.set.exerciseId)) * Math.max(b.set.reps || 0, 1);
      if (scoreA !== scoreB) return scoreB - scoreA;
      if (loadLb(a.set, exerciseFor?.(a.set.exerciseId)) !== loadLb(b.set, exerciseFor?.(b.set.exerciseId))) {
        return loadLb(b.set, exerciseFor?.(b.set.exerciseId)) - loadLb(a.set, exerciseFor?.(a.set.exerciseId));
      }
      return String(b.session.startedAt).localeCompare(String(a.session.startedAt));
    });
    return past[0].set;
  }
  const latestSession = past
    .map((item) => item.session)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0];
  return latestSession.sets.find((set) => (
    set
    && !set.deleted
    && !set.skipped
    && set.completedAt
    && set.exerciseId === exerciseId
    && (set.setKind || 'work') === setKind
    && set.setNumber === setNumber
  )) || null;
}

export function formatPrevious(set, displayUnit) {
  if (!set) return '';
  if (set.weight != null && set.reps != null) {
    return `${trimNum(convertWeight(set.weight, set.weightUnit || 'lb', displayUnit))}×${set.reps}`;
  }
  if (set.weight != null) return trimNum(convertWeight(set.weight, set.weightUnit || 'lb', displayUnit));
  if (set.reps != null) return String(set.reps);
  if (set.distance != null) return `${trimNum(set.distance)} ${set.distanceUnit || ''}`.trim();
  if (set.seconds != null) return `${set.seconds}s`;
  return '';
}

export function skipExerciseSets(sets, exerciseId, at = new Date()) {
  const stamp = nowIso(at);
  return sets.map((set) => {
    if (set.exerciseId !== exerciseId || set.deleted || set.completedAt || set.skipped) return set;
    return { ...set, skipped: true, updatedAt: stamp };
  });
}

export function addReplacementSets(sets, { exerciseId, fromExerciseId, uuid, at = new Date() }) {
  const stamp = nowIso(at);
  const templates = sets.filter((set) => set.exerciseId === fromExerciseId && set.skipped && !set.deleted);
  let order = sets.reduce((max, set) => Math.max(max, set.order || 0), 0);
  const added = templates.map((template, index) => {
    order += 1;
    return {
      ...template,
      id: uuid(),
      updatedAt: stamp,
      exerciseId,
      setNumber: index + 1,
      order,
      weight: null,
      reps: null,
      completedAt: null,
      skipped: false,
      deleted: false,
      notes: '',
    };
  });
  return sets.concat(added);
}

export function painMessage(records, exerciseId, now = new Date()) {
  const cutoff = now.getTime() - 21 * 24 * 60 * 60 * 1000;
  const count = (records || []).filter((record) => (
    record
    && !record.deleted
    && record.exerciseId === exerciseId
    && Date.parse(record.at) >= cutoff
  )).length;
  return count >= 2 ? PAIN_REPEAT_NOTE : PAIN_NOTE;
}

export function settleIncomplete(sets, mode, at = new Date()) {
  const stamp = nowIso(at);
  return (sets || []).map((set) => {
    if (!set || set.deleted || set.skipped || set.completedAt) return set;
    if (mode === 'target') {
      return {
        ...set,
        weight: set.weight ?? set.targetWeight ?? null,
        reps: set.reps ?? set.targetReps ?? null,
        completedAt: stamp,
        updatedAt: stamp,
      };
    }
    if (mode === 'discard') return { ...set, deleted: true, updatedAt: stamp };
    return set;
  });
}

export function findActive(sessions) {
  return (sessions || [])
    .filter((session) => session && !session.deleted && !session.sample && !session.endedAt)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0] || null;
}

export function sessionHasExercise(sets, exerciseId) {
  return (sets || []).some((set) => set && !set.deleted && set.exerciseId === exerciseId);
}

/**
 * @param {any[] | null | undefined} sets
 * @param {{ exerciseId: string, unit?: string, count?: number, uuid: () => string, at?: Date, targets?: { targetWeight?: number | null, targetReps?: number | null } }} options
 */
export function appendExerciseSets(sets, { exerciseId, unit = 'lb', count = 3, uuid, at = new Date(), targets = {} }) {
  const stamp = nowIso(at);
  let order = (sets || []).reduce((max, set) => Math.max(max, set.order || 0), 0);
  const added = [];
  const total = Math.max(1, Number(count) || 1);
  for (let index = 1; index <= total; index += 1) {
    order += 1;
    added.push({
      id: uuid(),
      updatedAt: stamp,
      exerciseId,
      setNumber: index,
      order,
      setKind: 'work',
      targetWeight: targets.targetWeight ?? null,
      targetReps: targets.targetReps ?? null,
      weight: null,
      reps: null,
      weightUnit: unit,
      distance: null,
      distanceUnit: null,
      seconds: null,
      notes: '',
      rpe: null,
      completedAt: null,
      skipped: false,
      deleted: false,
    });
  }
  return (sets || []).concat(added);
}

export function swapChoices(exercises, current, blockedIds) {
  if (!current) return [];
  return (exercises || []).filter((exercise) => (
    exercise
    && !exercise.deleted
    && exercise.id !== current.id
    && exercise.swapGroup === current.swapGroup
    && !blockedIds?.has(exercise.id)
  ));
}
