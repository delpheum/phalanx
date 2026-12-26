import { estimate1RM } from './onerm.js';
import { convertWeight } from './units.js';
import { liveBodyweightEntries } from './bodyweight.js';
import { liveCardio } from './cardio.js';

/** @param {any[]} sessions @param {{ exerciseFor?: (id: string) => any, formula?: string, unit?: string }} [options] */
export function liftBests(sessions, { exerciseFor, formula = 'epley', unit = 'lb' } = {}) {
  const best = new Map();
  for (const session of sessions || []) {
    if (!session || session.deleted || !session.endedAt) continue;
    for (const set of session.sets || []) {
      if (!set || set.deleted || set.skipped || !set.completedAt) continue;
      if (set.weight == null || !(set.reps > 0)) continue;
      const load = convertWeight(set.weight, set.weightUnit || 'lb', unit);
      if (!(load > 0)) continue;
      const estimate = estimate1RM(load, set.reps, formula) || load;
      const current = best.get(set.exerciseId);
      if (!current || estimate > current.estimate) {
        best.set(set.exerciseId, {
          exerciseId: set.exerciseId,
          name: exerciseFor?.(set.exerciseId)?.name || set.exerciseName || 'Exercise',
          weight: load,
          reps: set.reps,
          estimate,
          at: set.completedAt,
          sessionId: session.id,
        });
      }
    }
  }
  return [...best.values()].sort((a, b) => b.estimate - a.estimate);
}

export function bodyweightTrend(records) {
  return liveBodyweightEntries(records).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

export function cardioBests(sessions, kind) {
  const live = liveCardio(sessions, kind);
  let longest = null;
  let farthest = null;
  let fastest = null;
  for (const session of live) {
    if (!longest || (session.durationSec || 0) > (longest.durationSec || 0)) longest = session;
    if (session.distance > 0 && (!farthest || session.distance > farthest.distance)) farthest = session;
    if (session.distance > 0 && session.durationSec > 0) {
      const speed = session.distance / session.durationSec;
      const bestSpeed = fastest ? fastest.distance / fastest.durationSec : 0;
      if (!fastest || speed > bestSpeed) fastest = session;
    }
  }
  return { count: live.length, longest, farthest, fastest, recent: live.slice(0, 8) };
}

export function finishedLifts(sessions) {
  return (sessions || [])
    .filter((session) => session && !session.deleted && session.endedAt)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}
