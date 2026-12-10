import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import { classifyPairing } from '../js/names.js';
import { reconcilePulledDoc, reconcilePushedDoc } from '../js/sync.js';
import { ensureHomeWorkout, HOME_WORKOUT_SEED } from '../js/template-store.js';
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
  const renamed = planHomeWorkoutSeed([named]);
  assert.equal(renamed.added, null);
  const deleted = planHomeWorkoutSeed([{ ...homeWorkoutTemplate(), deleted: true }]);
  assert.equal(deleted.added, null);
  const missingDespiteOldFlag = planHomeWorkoutSeed([]);
  assert.equal(missingDespiteOldFlag.added?.id, HOME_WORKOUT_TEMPLATE_ID);
  assert.equal(classifyPairing('Squat (Bodyweight)', EXERCISES).exercise.id, ID.bwSquat);
  assert.equal(classifyPairing('Push Up', EXERCISES).exercise.id, ID.pushup);
  assert.equal(classifyPairing('Pike Push Up', EXERCISES).exercise.id, ID.pikePushup);
  assert.equal(classifyPairing('Glute Bridge', EXERCISES).exercise.id, ID.gluteBridge);
  assert.equal(classifyPairing('Dead Bug', EXERCISES).exercise.id, ID.deadBug);
  assert.equal(classifyPairing('Reverse Lunge', EXERCISES).exercise.id, ID.reverseLunge);
});

test('a pull racing with the Home Workout seed keeps the seeded template', () => {
  const before = {
    dirty: false,
    doc: { format: 'phalanx.exercise.templates', version: 1, records: [{ id: 'evening', name: 'Evening Workout', deleted: false }] },
  };
  const seeded = homeWorkoutTemplate();
  const fresh = {
    dirty: true,
    doc: { format: 'phalanx.exercise.templates', version: 1, records: [...before.doc.records, seeded] },
  };
  const remote = {
    format: 'phalanx.exercise.templates',
    version: 1,
    records: [
      { id: 'evening', name: 'Evening Workout', deleted: false },
      { id: 'friday', name: 'Friday', deleted: false },
    ],
  };
  const next = reconcilePulledDoc(before, fresh, remote);
  assert.equal(next.dirty, true);
  assert.equal(next.enqueue, true);
  assert.ok(next.doc.records.some((record) => record.id === HOME_WORKOUT_TEMPLATE_ID));
  assert.ok(next.doc.records.some((record) => record.name === 'Friday'));
  const pushed = reconcilePushedDoc(before, fresh, before.doc);
  assert.equal(pushed.dropQueue, false);
  assert.equal(pushed.enqueue, true);
  assert.ok(pushed.doc.records.some((record) => record.id === HOME_WORKOUT_TEMPLATE_ID));
});

test('a missing Home Workout is seeded again even if the 0.1.10 flag is set, and a tombstone is not', async () => {
  assert.equal(HOME_WORKOUT_SEED, '0.1.11');
  let records = [];
  let flag = '0.1.10';
  const added = await ensureHomeWorkout({
    readRecords: async () => records,
    saveRecords: async (next) => { records = next; },
    setFlag: async (value) => { flag = value; },
  });
  assert.equal(added.id, HOME_WORKOUT_TEMPLATE_ID);
  assert.equal(flag, '0.1.11');

  records = [];
  flag = '0.1.10';
  await assert.rejects(() => ensureHomeWorkout({
    readRecords: async () => records,
    saveRecords: async () => {},
    setFlag: async (value) => { flag = value; },
  }), /not in the template file/);
  assert.equal(flag, '0.1.10');

  records = [{ ...homeWorkoutTemplate(), deleted: true, name: 'Home Workout' }];
  flag = null;
  let saved = false;
  const tombstone = await ensureHomeWorkout({
    readRecords: async () => records,
    saveRecords: async () => { saved = true; },
    setFlag: async (value) => { flag = value; },
  });
  assert.equal(tombstone, null);
  assert.equal(saved, false);
  assert.equal(flag, '0.1.11');
});
