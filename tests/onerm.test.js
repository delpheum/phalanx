import assert from 'node:assert/strict';
import test from 'node:test';
import { brzycki, epley, estimate1RM } from '../js/onerm.js';
import { settleIncomplete, previousSet } from '../js/workout-model.js';

test('Epley, Brzycki, and the hybrid average', () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 10), 100 * (1 + 10 / 30));
  assert.ok(Math.abs(brzycki(100, 10) - (100 * 36 / 27)) < 0.001);
  assert.equal(brzycki(100, 37), null);
  const hybrid = estimate1RM(100, 10, 'hybrid');
  assert.equal(hybrid, (epley(100, 10) + brzycki(100, 10)) / 2);
  assert.equal(estimate1RM(100, 5, 'epley'), epley(100, 5));
});

test('unfinished sets can be logged as the target or discarded', () => {
  const sets = [{ id: 'a', completedAt: null, deleted: false, targetWeight: 95, targetReps: 5, weight: null, reps: null }];
  const logged = settleIncomplete(sets, 'target', new Date('2026-12-09T12:00:00Z'));
  assert.equal(logged[0].weight, 95);
  assert.equal(logged[0].reps, 5);
  assert.ok(logged[0].completedAt);
  const dropped = settleIncomplete(sets, 'discard', new Date('2026-12-09T12:00:00Z'));
  assert.equal(dropped[0].deleted, true);
});

test('previous set can stay inside the same routine', () => {
  const sessions = [
    { id: 'other', name: 'Arms', planId: 'other', endedAt: '2026-12-08T12:00:00Z', deleted: false, sets: [
      { exerciseId: 'squat', setNumber: 1, setKind: 'work', completedAt: '2026-12-08T12:10:00Z', weight: 200, weightUnit: 'lb', reps: 5, deleted: false },
    ] },
    { id: 'full', name: 'Full Body', planId: 'full', endedAt: '2026-12-07T12:00:00Z', deleted: false, sets: [
      { exerciseId: 'squat', setNumber: 1, setKind: 'work', completedAt: '2026-12-07T12:10:00Z', weight: 135, weightUnit: 'lb', reps: 5, deleted: false },
    ] },
  ];
  const any = previousSet({ exerciseId: 'squat', setNumber: 1, sessions, source: 'any' });
  assert.equal(any.weight, 200);
  const same = previousSet({ exerciseId: 'squat', setNumber: 1, sessions, source: 'routine', planId: 'full', routineName: 'Full Body' });
  assert.equal(same.weight, 135);
});
