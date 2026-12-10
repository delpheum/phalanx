import { mapImportedBodyweight } from './load.js';
import { etDate, nowIso } from './time.js';

/**
 * Turn parsed Strong sessions into Phalanx records.
 * Re-importing the same file reuses session and set ids (matched by externalKey and sourceKey).
 */
export function toPhalanxSessions({ parsedSessions, binding, existingSessions = [], uuid, at = new Date() }) {
  const stamp = nowIso(at);
  const byKey = new Map();
  for (const session of existingSessions) {
    if (session?.externalKey) byKey.set(session.externalKey, session);
  }
  return (parsedSessions || []).map((parsed) => {
    const existing = byKey.get(parsed.externalKey);
    const previousSets = new Map((existing?.sets || []).filter((set) => set.sourceKey).map((set) => [set.sourceKey, set]));
    const date = etDate(new Date(parsed.startedAt));
    const sets = parsed.sets.map((set, index) => {
      const bound = binding[set.strongName];
      if (!bound) {
        const error = /** @type {Error & { code: string }} */ (new Error(`No exercise is paired for ${set.strongName}.`));
        error.code = 'unpaired';
        throw error;
      }
      const prior = previousSets.get(set.sourceKey);
      const bodyLoad = mapImportedBodyweight(set, bound, prior);
      return {
        id: prior?.id || uuid(),
        updatedAt: stamp,
        exerciseId: bound.exerciseId,
        exerciseName: bound.exerciseName,
        strongName: set.strongName,
        sourceKey: set.sourceKey,
        setNumber: set.setNumber,
        order: set.order || index + 1,
        setKind: set.setKind || 'work',
        setOrderLabel: set.setOrderLabel,
        targetWeight: prior?.targetWeight ?? null,
        targetReps: prior?.targetReps ?? null,
        weight: set.weight,
        addedWeight: bodyLoad ? bodyLoad.addedWeight : (prior?.addedWeight ?? null),
        addedWeightUnit: bodyLoad ? bodyLoad.addedWeightUnit : (prior?.addedWeightUnit ?? null),
        bodyweight: bodyLoad ? bodyLoad.bodyweight : (prior?.bodyweight ?? null),
        bodyweightUnit: bodyLoad ? bodyLoad.bodyweightUnit : (prior?.bodyweightUnit ?? null),
        reps: set.reps == null ? null : Math.round(set.reps),
        weightUnit: set.weightUnit || 'lb',
        distance: set.distance,
        distanceUnit: set.distance == null ? null : (set.distanceUnit || null),
        seconds: set.seconds,
        notes: set.notes || '',
        rpe: set.rpe,
        restSec: set.restSec ?? null,
        group: set.group || '',
        completedAt: prior?.completedAt || parsed.startedAt,
        skipped: false,
        deleted: false,
      };
    });
    return {
      id: existing?.id || uuid(),
      updatedAt: stamp,
      date,
      month: date.slice(0, 7),
      name: parsed.name,
      planId: existing?.planId || null,
      startedAt: parsed.startedAt,
      endedAt: parsed.endedAt,
      durationSec: parsed.durationSec,
      notes: parsed.notes || '',
      checkIn: existing?.checkIn ?? null,
      cycleWeek: existing?.cycleWeek ?? null,
      projectIds: existing?.projectIds || [],
      sample: false,
      source: 'strong',
      externalKey: parsed.externalKey,
      restEndsAt: null,
      restAlerted: true,
      sets,
      deleted: false,
    };
  });
}
