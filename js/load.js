import { convertWeight } from './units.js';
import { nowIso } from './time.js';

/**
 * Default force-plate share of body weight. No per-exercise editor in v0.2.
 * Matching is by exercise name and aliases, most specific first.
 */
export const FORCE_PLATE_PCT = [
  { pct: 0.49, keys: ['knee push-up', 'knee push up', 'knee pushup'] },
  { pct: 0.70, keys: ['feet-elevated push-up', 'feet elevated push-up', 'feet elevated push up', 'decline push-up', 'decline push up'] },
  { pct: 0.64, keys: ['push-up', 'push up', 'pushup'] },
  { pct: 1.00, keys: ['pull-up', 'pull up', 'pullup', 'chin-up', 'chin up', 'chinup'] },
  { pct: 0.95, keys: ['dip'] },
  { pct: 0.55, keys: ['inverted row', 'bodyweight row', 'australian pull-up'] },
  { pct: 0.70, keys: ['bodyweight squat', 'air squat', 'body weight squat', 'lunge', 'reverse lunge'] },
  { pct: 0.35, keys: ['hanging leg raise', 'hanging knee raise'] },
  { pct: 0.00, keys: ['plank', 'side plank', 'isometric', 'wall sit', 'dead hang', 'hollow hold'] },
];

function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function exerciseNames(exercise) {
  return [exercise?.name, exercise?.strongName, ...(exercise?.aliases || []), ...(exercise?.userAliases || [])]
    .map(normalizeName)
    .filter(Boolean);
}

export function forcePlatePct(exercise) {
  const names = exerciseNames(exercise);
  if (!names.length) return isBodyweightExercise(exercise) ? 1 : 0;
  for (const row of FORCE_PLATE_PCT) {
    if (names.some((name) => row.keys.some((key) => name === key || name.includes(key)))) return row.pct;
  }
  if (exerciseNames(exercise).some((name) => /\b(hold|plank|isometric)\b/.test(name))) return 0;
  return isBodyweightExercise(exercise) ? 1 : 0;
}

export function isAssistedExercise(exercise) {
  return exercise?.equipment === 'assisted';
}

export function isBodyweightExercise(exercise) {
  return Boolean(exercise) && (
    exercise.equipment === 'bodyweight'
    || exercise.type === 'bodyweight'
    || isAssistedExercise(exercise)
  );
}

export function addedLoad(set) {
  if (!set) return { value: null, unit: 'lb' };
  if (set.addedWeight != null && set.addedWeight !== '') {
    return { value: Number(set.addedWeight), unit: set.addedWeightUnit || set.weightUnit || 'lb' };
  }
  if (set.bodyweight == null && set.weight != null && set.weight !== '') {
    return { value: Number(set.weight), unit: set.weightUnit || 'lb' };
  }
  return { value: null, unit: set.addedWeightUnit || set.weightUnit || 'lb' };
}

function extraPounds(set) {
  const extra = addedLoad(set);
  if (extra.value == null) return 0;
  return convertWeight(extra.value, extra.unit, 'lb') || 0;
}

/**
 * Per-rep load in pounds: (bodyweight * pct) + added - assistance, clamped at 0.
 * Missing body weight excludes the estimated bodyweight share.
 */
/**
 * @param {{ bodyweightLb?: any, pct?: number, addedLb?: number, assisted?: boolean }} [options]
 */
export function bodyweightRepLoadLb({
  bodyweightLb,
  pct = 1,
  addedLb = 0,
  assisted = false,
} = {}) {
  if (bodyweightLb == null || bodyweightLb === '' || !Number.isFinite(Number(bodyweightLb))) {
    return { pounds: null, bodyPounds: null, liftedPounds: assisted ? 0 : Math.max(0, Number(addedLb) || 0), excluded: true };
  }
  const bodyPounds = Number(bodyweightLb) * Number(pct);
  const extra = Number(addedLb) || 0;
  const raw = assisted ? bodyPounds - extra : bodyPounds + extra;
  const pounds = Math.max(0, raw);
  return {
    pounds,
    bodyPounds: Math.max(0, assisted ? bodyPounds - extra : bodyPounds),
    liftedPounds: assisted ? 0 : Math.max(0, extra),
    excluded: false,
  };
}

/** Effective load in pounds. Assisted weight is subtracted. Missing body weight excludes the set. */
/** @param {any} set @param {{ assisted?: boolean, pct?: number, bodyweightLb?: any }} [options] */
export function effectiveLoadLb(set, { assisted = false, pct = 1, bodyweightLb } = {}) {
  const body = bodyweightLb != null
    ? Number(bodyweightLb)
    : (set?.bodyweight == null || set.bodyweight === '' ? null : convertWeight(set.bodyweight, set.bodyweightUnit || 'lb', 'lb'));
  const load = bodyweightRepLoadLb({
    bodyweightLb: body,
    pct,
    addedLb: extraPounds(set),
    assisted,
  });
  return { pounds: load.pounds, excluded: load.excluded };
}

function liftedFromSet(set, exercise, unit) {
  if (isBodyweightExercise(exercise)) {
    if (isAssistedExercise(exercise)) return 0;
    return (convertWeight(extraPounds(set), 'lb', unit) || 0);
  }
  if (set.weight == null) return 0;
  return convertWeight(set.weight, set.weightUnit || 'lb', unit) || 0;
}

/**
 * Recompute volume when shown. Stored sets are not rewritten.
 * `bodyweight` is `{ value, unit }` looked up for the workout date, or null.
 *
 * @param {any[] | null | undefined} sets
 * @param {{ unit?: string, exerciseFor?: (id: string) => any, bodyweight?: { value: number, unit?: string } | null }} [options]
 */
export function totalWeightMoved(sets, { unit = 'lb', exerciseFor, bodyweight } = {}) {
  let lifted = 0;
  let estimated = 0;
  let excluded = 0;
  const lookupPassed = bodyweight !== undefined;
  const resolvedLb = !lookupPassed || bodyweight?.value == null
    ? null
    : convertWeight(bodyweight.value, bodyweight.unit || 'lb', 'lb');

  for (const set of sets || []) {
    if (!set || set.deleted || set.skipped || !set.completedAt) continue;
    const reps = Number(set.reps);
    if (!(reps > 0)) continue;
    const exercise = exerciseFor?.(set.exerciseId);
    if (isBodyweightExercise(exercise)) {
      const pct = forcePlatePct(exercise);
      const addedLb = extraPounds(set);
      const assisted = isAssistedExercise(exercise);
      lifted += liftedFromSet(set, exercise, unit) * reps;
      if (pct === 0) continue;
      const setBody = lookupPassed
        ? resolvedLb
        : (set.bodyweight == null || set.bodyweight === ''
          ? null
          : convertWeight(set.bodyweight, set.bodyweightUnit || 'lb', 'lb'));
      if (setBody == null) {
        excluded += 1;
        continue;
      }
      const load = bodyweightRepLoadLb({
        bodyweightLb: setBody,
        pct,
        addedLb,
        assisted,
      });
      estimated += (convertWeight(load.bodyPounds, 'lb', unit) || 0) * reps;
      continue;
    }
    if (set.weight == null) continue;
    lifted += (convertWeight(set.weight, set.weightUnit || 'lb', unit) || 0) * reps;
  }

  const missingBodyweight = lookupPassed
    ? (resolvedLb == null && excluded > 0)
    : (excluded > 0 && estimated === 0);
  const liftedRounded = Math.round(lifted);
  const estimatedRounded = lookupPassed && resolvedLb == null ? null : Math.round(estimated);
  const total = estimatedRounded == null ? liftedRounded : Math.round(lifted + estimated);
  return {
    lifted: liftedRounded,
    estimatedBodyweight: estimatedRounded,
    total,
    unit,
    excluded,
    missingBodyweight,
    label: volumeLabel({
      lifted: liftedRounded,
      estimatedBodyweight: estimatedRounded,
      total,
      unit,
      missingBodyweight,
    }),
    note: missingBodyweight
      ? 'Estimated bodyweight volume is left out until you enter a body weight.'
      : (excluded ? 'Some bodyweight sets were left out because body weight is not set.' : ''),
  };
}

export function volumeLabel({ lifted, estimatedBodyweight, total, unit, missingBodyweight }) {
  const liftText = `${Number(lifted || 0).toLocaleString('en-US')} ${unit}`;
  if (missingBodyweight || estimatedBodyweight == null) {
    return `Lifted ${liftText}`;
  }
  const bodyText = `${Number(estimatedBodyweight || 0).toLocaleString('en-US')} ${unit}`;
  const totalText = `${Number(total || 0).toLocaleString('en-US')} ${unit}`;
  return `Lifted ${liftText} + Est. bodyweight ${bodyText} = ${totalText}`;
}

/** Copy the looked-up body weight onto sets that are not checked yet. Completed sets stay as stored. */
export function syncOpenBodyweight(sets, profile, exerciseFor, at = new Date()) {
  const stamp = nowIso(at);
  const value = profile?.bodyWeight == null || profile.bodyWeight === '' ? null : Number(profile.bodyWeight);
  const unit = value == null ? null : (profile.bodyWeightUnit || profile.bodyUnit || 'lb');
  let changed = false;
  const next = (sets || []).map((set) => {
    if (!set || set.deleted || set.completedAt || set.skipped) return set;
    if (!isBodyweightExercise(exerciseFor?.(set.exerciseId))) return set;
    if (set.bodyweight === value && (value == null || set.bodyweightUnit === unit)) return set;
    changed = true;
    return { ...set, bodyweight: value, bodyweightUnit: unit, updatedAt: stamp };
  });
  return { changed, sets: next };
}

export function mapImportedBodyweight(set, bound, prior) {
  const assisted = bound?.equipment === 'assisted';
  const body = bound?.type === 'bodyweight' || bound?.equipment === 'bodyweight' || assisted;
  if (!body) return null;
  const imported = set?.weight == null || set.weight === '' ? null : set.weight;
  return {
    addedWeight: imported == null ? (prior?.addedWeight ?? null) : imported,
    addedWeightUnit: set?.weightUnit || prior?.addedWeightUnit || 'lb',
    bodyweight: prior?.bodyweight ?? null,
    bodyweightUnit: prior?.bodyweightUnit ?? null,
  };
}
