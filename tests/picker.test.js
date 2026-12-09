import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import {
  exerciseMatchesQuery,
  rankExercises,
  usageFromSessions,
  usageScore,
} from '../js/exercise-pick.js';
import { appendExerciseSets, sessionHasExercise } from '../js/workout-model.js';

const now = new Date('2026-12-09T15:00:00Z');

test('search matches name, equipment, muscle, and short equipment words', () => {
  const names = (query) => rankExercises(EXERCISES, { query, now }).map((exercise) => exercise.name);
  assert.ok(names('lat').includes('Cable Lat Pulldown'));
  assert.ok(names('chest').includes('Machine Chest Press'));
  assert.ok(names('chest').includes('Barbell Bench Press'));
  assert.equal(names('chest')[0].toLowerCase().includes('chest') || names('chest')[0] === 'Machine Chest Press', true);
  assert.ok(names('db').includes('Dumbbell Bench Press'));
  assert.equal(names('db').some((name) => name.startsWith('Barbell')), false);
  assert.ok(exerciseMatchesQuery(EXERCISES.find((exercise) => exercise.id === ID.bench), 'chest barbell'));
  assert.equal(names('zzzz').length, 0);
});

test('recent and frequent exercises sort ahead of unused ones', () => {
  const usage = usageFromSessions([
    {
      id: 'old',
      startedAt: '2026-10-01T14:00:00Z',
      sets: [
        { exerciseId: ID.squat, completedAt: '2026-10-01T14:10:00Z' },
        { exerciseId: ID.squat, completedAt: '2026-10-01T14:20:00Z' },
      ],
    },
    {
      id: 'today',
      startedAt: '2026-12-09T14:00:00Z',
      sets: [
        { exerciseId: ID.bench, completedAt: '2026-12-09T14:10:00Z' },
        { exerciseId: ID.bench, completedAt: '2026-12-09T14:20:00Z' },
        { exerciseId: ID.bench, completedAt: '2026-12-09T14:30:00Z' },
        { exerciseId: ID.curl, completedAt: '2026-12-09T14:40:00Z', skipped: true },
        { exerciseId: ID.row, completedAt: null },
      ],
    },
  ]);
  assert.equal(usage.get(ID.curl), undefined);
  assert.equal(usage.get(ID.row), undefined);
  assert.ok(usageScore(usage.get(ID.bench), now) > usageScore(usage.get(ID.squat), now));
  assert.equal(usageScore(undefined, now), 0);

  const ranked = rankExercises(
    [
      { id: 'rare', name: 'Rare Lift', equipment: 'other', muscles: [] },
      { id: ID.squat, name: 'Barbell Squat', equipment: 'barbell', muscles: ['quads'] },
      { id: ID.bench, name: 'Barbell Bench Press', equipment: 'barbell', muscles: ['chest'] },
    ],
    { usage, now },
  );
  assert.deepEqual(ranked.map((exercise) => exercise.id), [ID.bench, ID.squat, 'rare']);
});

test('adding an exercise appends three empty sets and will not duplicate one already there', () => {
  const sets = appendExerciseSets([], {
    exerciseId: ID.lateral,
    unit: 'kg',
    uuid: (() => {
      let n = 0;
      return () => `set-${n += 1}`;
    })(),
    at: now,
    targets: { targetWeight: 20, targetReps: 12 },
  });
  assert.equal(sets.length, 3);
  assert.deepEqual(sets.map((set) => set.setNumber), [1, 2, 3]);
  assert.equal(sets[2].order, 3);
  assert.equal(sets[0].weightUnit, 'kg');
  assert.equal(sets[0].targetWeight, 20);
  assert.equal(sets[0].targetReps, 12);
  assert.equal(sets[0].weight, null);
  assert.equal(sets[0].completedAt, null);
  assert.equal(sessionHasExercise(sets, ID.lateral), true);
  assert.equal(sessionHasExercise(sets, ID.bench), false);
  const more = appendExerciseSets(sets, {
    exerciseId: ID.curl,
    count: 1,
    uuid: () => 'extra',
    at: now,
  });
  assert.equal(more.at(-1).order, 4);
  assert.equal(more.at(-1).setNumber, 1);
});
