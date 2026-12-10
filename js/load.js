import { convertWeight } from './units.js';
import { nowIso } from './time.js';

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

/** Effective load in pounds. Assisted weight is subtracted. Missing body weight excludes the set. */
export function effectiveLoadLb(set, { assisted = false } = {}) {
  if (!set || set.bodyweight == null || set.bodyweight === '') return { pounds: null, excluded: true };
  const body = convertWeight(set.bodyweight, set.bodyweightUnit || 'lb', 'lb');
  const extra = addedLoad(set);
  const added = extra.value == null ? 0 : (convertWeight(extra.value, extra.unit, 'lb') || 0);
  const pounds = assisted ? body - added : body + added;
  return { pounds, excluded: false };
}

/**
 * @param {any[] | null | undefined} sets
 * @param {{ unit?: string, exerciseFor?: (id: string) => any }} [options]
 */
export function totalWeightMoved(sets, { unit = 'lb', exerciseFor } = {}) {
  let total = 0;
  let excluded = 0;
  for (const set of sets || []) {
    if (!set || set.deleted || set.skipped || !set.completedAt) continue;
    const reps = Number(set.reps);
    if (!(reps > 0)) continue;
    const exercise = exerciseFor?.(set.exerciseId);
    if (isBodyweightExercise(exercise)) {
      const load = effectiveLoadLb(set, { assisted: isAssistedExercise(exercise) });
      if (load.excluded || load.pounds == null) {
        excluded += 1;
        continue;
      }
      total += (convertWeight(load.pounds, 'lb', unit) || 0) * reps;
      continue;
    }
    if (set.weight == null) continue;
    total += (convertWeight(set.weight, set.weightUnit || 'lb', unit) || 0) * reps;
  }
  return {
    total: Math.round(total),
    unit,
    excluded,
    label: `${Math.round(total).toLocaleString('en-US')} ${unit} moved`,
    note: excluded ? 'Some bodyweight sets were left out because body weight is not set.' : '',
  };
}

/** Copy the profile body weight onto sets that are not checked yet. */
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
