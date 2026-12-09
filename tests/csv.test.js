import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EXERCISES } from '../js/catalog.js';
import { toPhalanxSessions } from '../js/import-strong.js';
import { matchExercise, suggestStandardName, toStrongExerciseName } from '../js/names.js';
import { parseStrongCsv, sessionsToStrongCsv, STRONG_HEADER } from '../js/strong-csv.js';

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

function asLogged(sessions) {
  return sessions.map((session) => ({
    ...session,
    sample: false,
    deleted: false,
    sets: session.sets.map((set) => ({
      ...set,
      completedAt: session.startedAt,
      exerciseName: set.strongName,
    })),
  }));
}

function comparable(sessions) {
  return sessions.map((session) => ({
    name: session.name,
    startedAt: session.startedAt,
    durationSec: session.durationSec,
    notes: session.notes,
    sets: session.sets.map((set) => ({
      strongName: set.strongName,
      setKind: set.setKind,
      setNumber: set.setNumber,
      weight: set.weight,
      reps: set.reps,
      distance: set.distance,
      seconds: set.seconds,
      notes: set.notes,
      rpe: set.rpe,
    })),
  }));
}

test('export header is the Strong column list, in order', () => {
  const csv = sessionsToStrongCsv([]);
  assert.equal(csv.split('\r\n')[0], STRONG_HEADER.join(','));
  assert.deepEqual(STRONG_HEADER, [
    'Date', 'Workout Name', 'Duration', 'Exercise Name', 'Set Order', 'Weight', 'Reps',
    'Distance', 'Seconds', 'Notes', 'Workout Notes', 'RPE',
  ]);
});

test('US comma file round-trips and keeps quoted commas', () => {
  const parsed = parseStrongCsv(read('strong-us.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions.length, 2);
  const bench = parsed.sessions[0];
  assert.equal(bench.name, 'Full Body');
  assert.equal(bench.startedAt, '2026-12-07T06:10:00-05:00');
  assert.equal(bench.durationSec, 3900);
  assert.equal(bench.notes, 'Monday session');
  assert.equal(bench.sets[0].notes, 'said "hi", then pressed');
  assert.equal(bench.sets[0].weight, 135);
  assert.equal(bench.sets[0].weightUnit, 'lb');
  assert.equal(bench.sets[1].rpe, 7);
  assert.equal(bench.sets[2].strongName, 'Squat (Barbell)');
  const run = parsed.sessions[1];
  assert.equal(run.sets[0].distance, 3.1);
  assert.equal(run.sets[0].seconds, 1800);
  assert.equal(run.durationSec, 45 * 60);

  const again = parseStrongCsv(sessionsToStrongCsv(asLogged(parsed.sessions)));
  assert.equal(again.ok, true);
  assert.deepEqual(comparable(again.sessions), comparable(parsed.sessions));
});

test('metric semicolon export keeps kilograms, skips rest rows, and reads warm-ups', () => {
  const parsed = parseStrongCsv(read('strong-metric.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.restRowsSkipped, 1);
  assert.equal(parsed.sessions.length, 1);
  const sets = parsed.sessions[0].sets;
  assert.equal(sets.length, 3);
  assert.equal(sets[0].setKind, 'warmup');
  assert.equal(sets[0].weight, 20);
  assert.equal(sets[0].weightUnit, 'kg');
  assert.equal(sets[1].weight, 61.23492);
  assert.equal(sets[1].rpe, 8);
  assert.equal(sets[1].setKind, 'work');
  assert.equal(sets[2].distance, 1609.34);
  assert.equal(sets[2].distanceUnit, 'm');
  assert.equal(sets[2].seconds, 600);
  assert.equal(parsed.sessions[0].durationSec, 2700);
  assert.equal(parsed.sessions[0].notes, 'Monday');

  const csv = sessionsToStrongCsv(asLogged(parsed.sessions));
  assert.equal(csv.split('\r\n')[0], STRONG_HEADER.join(','));
  assert.equal(csv.includes('Rest Timer'), false);
  const again = parseStrongCsv(csv, { weightUnit: 'kg', distanceUnit: 'm' });
  assert.deepEqual(comparable(again.sessions), comparable(parsed.sessions));
});

test('semicolon files with a decimal comma and a sep line', () => {
  const parsed = parseStrongCsv(read('strong-semicolon.csv'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.sessions[0].sets[0].weight, 61.25);
  assert.equal(parsed.sessions[0].sets[0].notes, 'felt good, solid');
  assert.equal(parsed.sessions[0].durationSec, 45 * 60);
});

test('Phalanx-only fields stay out of the Strong file', () => {
  const csv = sessionsToStrongCsv([{
    name: 'Full Body',
    startedAt: '2026-12-07T06:10:00-05:00',
    endedAt: '2026-12-07T07:00:00-05:00',
    notes: 'session note',
    checkIn: { sleep: 2, soreness: 4 },
    cycleWeek: 'cycle-week-secret',
    sample: false,
    sets: [{
      exerciseName: 'Barbell Bench Press',
      strongName: 'Bench Press (Barbell)',
      setKind: 'work',
      setNumber: 1,
      weight: 135,
      weightUnit: 'lb',
      reps: 5,
      targetWeight: 999,
      targetReps: 8,
      completedAt: '2026-12-07T06:20:00-05:00',
      notes: '',
      rpe: null,
    }, {
      exerciseName: 'Skipped Lift',
      setKind: 'work',
      setNumber: 1,
      skipped: true,
      completedAt: null,
      weight: 50,
    }],
  }]);
  assert.equal(csv.includes('cycle-week-secret'), false);
  assert.equal(csv.includes('999'), false);
  assert.equal(csv.includes('Skipped Lift'), false);
  assert.equal(csv.includes('soreness'), false);
  const parsed = parseStrongCsv(csv);
  assert.equal(parsed.sessions[0].sets.length, 1);
  assert.equal(parsed.sessions[0].sets[0].weight, 135);
});

test('exercise names match aliases and a second import reuses ids', () => {
  assert.equal(suggestStandardName('Bench Press (Barbell)'), 'Barbell Bench Press');
  assert.equal(matchExercise('Bench Press (Barbell)', EXERCISES).name, 'Barbell Bench Press');
  assert.equal(matchExercise('RDL', EXERCISES).name, 'Barbell Romanian Deadlift');
  assert.equal(matchExercise('Totally Unknown Lift', EXERCISES), null);
  const bench = EXERCISES.find((exercise) => exercise.name === 'Barbell Bench Press');
  assert.equal(toStrongExerciseName(bench), 'Bench Press (Barbell)');

  const parsed = parseStrongCsv(read('strong-us.csv'));
  const binding = {};
  for (const session of parsed.sessions) {
    for (const set of session.sets) {
      const found = matchExercise(set.strongName, EXERCISES);
      binding[set.strongName] = found
        ? { exerciseId: found.id, exerciseName: found.name }
        : { exerciseId: 'new-run', exerciseName: 'Outdoor Run' };
    }
  }
  let n = 0;
  const uuid = () => `id-${n += 1}`;
  const first = toPhalanxSessions({
    parsedSessions: parsed.sessions,
    binding,
    existingSessions: [],
    uuid,
    at: new Date('2026-12-09T17:00:00Z'),
  });
  const second = toPhalanxSessions({
    parsedSessions: parsed.sessions,
    binding,
    existingSessions: first,
    uuid,
    at: new Date('2026-12-09T18:00:00Z'),
  });
  assert.deepEqual(second.map((session) => session.id), first.map((session) => session.id));
  assert.deepEqual(
    second.flatMap((session) => session.sets.map((set) => set.id)),
    first.flatMap((session) => session.sets.map((set) => set.id)),
  );
  assert.equal(second[0].sets[0].exerciseName, 'Barbell Bench Press');
  assert.equal(second[0].sets[0].strongName, 'Bench Press (Barbell)');
});
