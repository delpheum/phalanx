import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import { planAliasMigration } from '../js/migrate.js';
import { classifyPairing } from '../js/names.js';

test('0.1.2 customs and wrong equipment imports move when the Strong name is stored', () => {
  const machineLat = classifyPairing('Lat Pulldown (Machine)', EXERCISES).exercise;
  const machineRow = classifyPairing('Seated Row (Machine)', EXERCISES).exercise;
  const incline = classifyPairing('Incline Bench Press (Dumbbell)', EXERCISES).exercise;
  const stored = [
    { ...EXERCISES.find((exercise) => exercise.id === ID.pulldown), aliases: ['Lat Pulldown (Cable)', 'Lat Pulldown (Machine)'] },
    { id: 'custom-incline', name: 'Incline Bench Press (Dumbbell)', aliases: [], swapGroup: 'custom', deleted: false },
  ];
  const sessions = [{
    id: 'session',
    deleted: false,
    sets: [
      { id: 'lat', exerciseId: ID.pulldown, exerciseName: 'Cable Lat Pulldown', strongName: 'Lat Pulldown (Machine)', deleted: false },
      { id: 'row', exerciseId: ID.cableRow, exerciseName: 'Cable Seated Row', strongName: 'Seated Row (Machine)', deleted: false },
      { id: 'inc', exerciseId: 'custom-incline', exerciseName: 'Incline Bench Press (Dumbbell)', strongName: 'Incline Bench Press (Dumbbell)', deleted: false },
      { id: 'bare', exerciseId: ID.pulldown, exerciseName: 'Cable Lat Pulldown', deleted: false },
    ],
  }];
  const plan = planAliasMigration({ stored, sessions, catalog: EXERCISES });
  assert.equal(plan.changes.get('lat').exerciseId, machineLat.id);
  assert.equal(plan.changes.get('row').exerciseId, machineRow.id);
  assert.equal(plan.changes.get('inc').exerciseId, incline.id);
  assert.equal(plan.changes.has('bare'), false);
  assert.ok(plan.report.leftWithoutSource.some((row) => row.exerciseId === ID.pulldown));
  assert.ok(plan.report.repointed.some((row) => row.strongName === 'Lat Pulldown (Machine)'));
  assert.deepEqual(plan.report.customsRemoved, ['Incline Bench Press (Dumbbell)']);
});
