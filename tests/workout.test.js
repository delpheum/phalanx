import assert from 'node:assert/strict';
import test from 'node:test';
import { etDate, etWeekday, naiveEtToIso, weekStartKey } from '../js/time.js';
import { PLAN_ID } from '../js/catalog.js';
import { formatPrevious, previousSet, resolveCheck } from '../js/workout-model.js';

test('Eastern Time keeps the calendar day and the week starts Monday', () => {
  assert.equal(naiveEtToIso('2026-12-07 06:10:00'), '2026-12-07T06:10:00-05:00');
  assert.equal(naiveEtToIso('2026-07-07 06:10:00'), '2026-07-07T06:10:00-04:00');
  const wednesday = new Date('2026-12-09T15:00:00Z');
  assert.equal(etDate(wednesday), '2026-12-09');
  assert.equal(etWeekday(wednesday), 'wednesday');
  assert.equal(weekStartKey(wednesday, 'monday'), '2026-12-07');
  assert.equal(weekStartKey(wednesday, 'sunday'), '2026-12-06');
});

test('an empty row logs the target and a typed weight overrides it', () => {
  const set = {
    id: 'set',
    targetWeight: 95,
    targetReps: 5,
    weight: null,
    reps: null,
    weightUnit: 'lb',
    completedAt: null,
  };
  const logged = resolveCheck({ set, weightText: '', repsText: '', displayUnit: 'lb', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(logged.ok, true);
  assert.equal(logged.set.weight, 95);
  assert.equal(logged.set.reps, 5);
  assert.equal(logged.set.weightUnit, 'lb');
  assert.ok(logged.set.completedAt);

  const override = resolveCheck({ set, weightText: '100', repsText: '', displayUnit: 'lb', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(override.set.weight, 100);
  assert.equal(override.set.reps, 5);

  const metric = resolveCheck({ set, weightText: '40', repsText: '6', displayUnit: 'kg', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(metric.set.weight, 40);
  assert.equal(metric.set.weightUnit, 'kg');
  assert.equal(metric.set.reps, 6);
});

test('a bodyweight set can be logged with a blank weight or zero', () => {
  const set = {
    id: 'bw',
    targetWeight: null,
    targetReps: 15,
    weight: null,
    reps: null,
    weightUnit: 'lb',
    completedAt: null,
  };
  const blank = resolveCheck({ set, weightText: '', repsText: '', displayUnit: 'lb', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(blank.ok, true);
  assert.equal(blank.set.weight, null);
  assert.equal(blank.set.reps, 15);
  const zero = resolveCheck({ set, weightText: '0', repsText: '15', displayUnit: 'lb', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(zero.ok, true);
  assert.equal(zero.set.weight, 0);
  assert.equal(zero.set.reps, 15);
});

test('checking a converted display does not rewrite the stored pounds', () => {
  const set = { targetWeight: 95, targetReps: 5, weight: 95, reps: 5, weightUnit: 'lb' };
  const shown = formatPrevious(set, 'kg').split('×')[0];
  const logged = resolveCheck({ set, weightText: shown, repsText: '5', displayUnit: 'kg', at: new Date('2026-12-09T12:00:00Z') });
  assert.equal(logged.set.weight, 95);
  assert.equal(logged.set.weightUnit, 'lb');
});

test('previous column can show the last session or the best set', () => {
  const sessions = [
    {
      id: 'old',
      endedAt: '2026-12-04T07:00:00-05:00',
      startedAt: '2026-12-04T06:00:00-05:00',
      sets: [{ id: 'a', exerciseId: 'bench', setNumber: 1, setKind: 'work', weight: 100, weightUnit: 'lb', reps: 5, completedAt: '2026-12-04T06:10:00-05:00' }],
    },
    {
      id: 'new',
      endedAt: '2026-12-07T07:00:00-05:00',
      startedAt: '2026-12-07T06:00:00-05:00',
      sets: [{ id: 'b', exerciseId: 'bench', setNumber: 1, setKind: 'work', weight: 95, weightUnit: 'lb', reps: 5, completedAt: '2026-12-07T06:10:00-05:00' }],
    },
  ];
  assert.equal(previousSet({ exerciseId: 'bench', setNumber: 1, sessions, mode: 'last' }).id, 'b');
  assert.equal(previousSet({ exerciseId: 'bench', setNumber: 1, sessions, mode: 'best' }).id, 'a');
  assert.equal(formatPrevious(previousSet({ exerciseId: 'bench', setNumber: 1, sessions, mode: 'last' }), 'lb'), '95×5');
  assert.equal(PLAN_ID.length > 0, true);
});
