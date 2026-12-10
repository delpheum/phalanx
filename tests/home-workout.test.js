import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import { classifyPairing } from '../js/names.js';
import {
  HOME_WORKOUT_NAME,
  HOME_WORKOUT_TEMPLATE_ID,
  homeWorkoutTemplate,
  planHomeWorkoutSeed,
} from '../js/templates.js';

test('Home Workout is added once and is not restored after delete or rename', () => {
  const first = planHomeWorkoutSeed([], { seeded: false });
  assert.equal(first.added.name, HOME_WORKOUT_NAME);
  assert.equal(first.added.id, HOME_WORKOUT_TEMPLATE_ID);
  assert.equal(first.added.edited, false);
  assert.deepEqual(first.added.exercises.map((item) => item.exerciseId), [
    ID.bwSquat,
    ID.pushup,
    ID.reverseLunge,
    ID.pikePushup,
    ID.gluteBridge,
    ID.superman,
    ID.deadBug,
  ]);
  assert.deepEqual(first.added.exercises.map((item) => item.targetReps), [15, 8, 10, 6, 15, 12, 10]);
  assert.ok(first.added.exercises.every((item) => item.targetWeight == null && item.sets === 3));
  assert.deepEqual(first.added.exercises.map((item) => item.restSec), [90, 90, 90, 90, 60, 60, 60]);
  assert.match(first.added.exercises[0].notes, /15-20/);
  assert.match(first.added.exercises[1].notes, /Incline on a counter if needed/);
  assert.match(first.added.exercises[1].notes, /8-12/);
  assert.match(first.added.exercises[2].notes, /per leg/);
  assert.match(first.added.exercises[4].notes, /single-leg/);
  assert.match(first.added.exercises[6].notes, /per side/);
  for (const item of first.added.exercises) {
    const exercise = EXERCISES.find((row) => row.id === item.exerciseId);
    assert.equal(exercise.equipment, 'bodyweight', exercise.name);
    assert.ok(exercise.category || exercise.muscles?.length, exercise.name);
  }
  const named = homeWorkoutTemplate();
  named.name = 'Living room';
  const renamed = planHomeWorkoutSeed([named], { seeded: false });
  assert.equal(renamed.added, null);
  const deleted = planHomeWorkoutSeed([{ ...homeWorkoutTemplate(), deleted: true }], { seeded: false });
  assert.equal(deleted.added, null);
  const already = planHomeWorkoutSeed([], { seeded: true });
  assert.equal(already.added, null);
  assert.equal(classifyPairing('Squat (Bodyweight)', EXERCISES).exercise.id, ID.bwSquat);
  assert.equal(classifyPairing('Push Up', EXERCISES).exercise.id, ID.pushup);
  assert.equal(classifyPairing('Pike Push Up', EXERCISES).exercise.id, ID.pikePushup);
  assert.equal(classifyPairing('Glute Bridge', EXERCISES).exercise.id, ID.gluteBridge);
  assert.equal(classifyPairing('Dead Bug', EXERCISES).exercise.id, ID.deadBug);
  assert.equal(classifyPairing('Reverse Lunge', EXERCISES).exercise.id, ID.reverseLunge);
});
