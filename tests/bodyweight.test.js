import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lookupBodyweight,
  makeBodyweightEntry,
  resolveWorkoutBodyweight,
  upsertBodyweightEntry,
} from '../js/bodyweight.js';
import {
  bodyweightRepLoadLb,
  forcePlatePct,
  totalWeightMoved,
} from '../js/load.js';

const pullup = { id: 'pull', name: 'Pull-Up', equipment: 'bodyweight', type: 'bodyweight' };
const dip = { id: 'dip', name: 'Dip', equipment: 'assisted', type: 'bodyweight' };
const pushup = { id: 'push', name: 'Push-Up', equipment: 'bodyweight', type: 'bodyweight' };
const plank = { id: 'plank', name: 'Plank', equipment: 'bodyweight', type: 'bodyweight' };
const bench = { id: 'bench', name: 'Barbell Bench Press', equipment: 'barbell', type: 'weights' };
const names = new Map([
  ['pull', pullup],
  ['dip', dip],
  ['push', pushup],
  ['plank', plank],
  ['bench', bench],
]);

test('force-plate percents match the v0.2 default table', () => {
  assert.equal(forcePlatePct(pullup), 1);
  assert.equal(forcePlatePct({ name: 'Chin-Up', equipment: 'bodyweight', type: 'bodyweight' }), 1);
  assert.equal(forcePlatePct(dip), 0.95);
  assert.equal(forcePlatePct(pushup), 0.64);
  assert.equal(forcePlatePct({ name: 'Knee Push-Up', equipment: 'bodyweight' }), 0.49);
  assert.equal(forcePlatePct({ name: 'Feet-Elevated Push-Up', equipment: 'bodyweight' }), 0.70);
  assert.equal(forcePlatePct({ name: 'Inverted Row', equipment: 'bodyweight' }), 0.55);
  assert.equal(forcePlatePct({ name: 'Bodyweight Squat', equipment: 'bodyweight' }), 0.70);
  assert.equal(forcePlatePct({ name: 'Reverse Lunge', equipment: 'bodyweight' }), 0.70);
  assert.equal(forcePlatePct({ name: 'Hanging Leg Raise', equipment: 'bodyweight' }), 0.35);
  assert.equal(forcePlatePct(plank), 0);
});

test('bodyweight load uses percent, added weight, assistance, and a zero floor', () => {
  const pull = bodyweightRepLoadLb({ bodyweightLb: 200, pct: 1, addedLb: 25 });
  assert.equal(pull.pounds, 225);
  const push = bodyweightRepLoadLb({ bodyweightLb: 200, pct: 0.64, addedLb: 0 });
  assert.equal(push.pounds, 128);
  const assisted = bodyweightRepLoadLb({ bodyweightLb: 200, pct: 0.95, addedLb: 40, assisted: true });
  assert.equal(assisted.pounds, 150);
  const clamped = bodyweightRepLoadLb({ bodyweightLb: 100, pct: 0.64, addedLb: 90, assisted: true });
  assert.equal(clamped.pounds, 0);
  const missing = bodyweightRepLoadLb({ bodyweightLb: null, pct: 1, addedLb: 10 });
  assert.equal(missing.excluded, true);
  assert.equal(missing.pounds, null);
});

test('dated bodyweight lookup prefers the same day, then the closest prior, then the closest later', () => {
  const records = [
    { id: 'a', date: '2026-12-01', weight: 180, unit: 'lb', updatedAt: '2026-12-01T08:00:00-05:00', deleted: false },
    { id: 'b', date: '2026-12-10', weight: 178, unit: 'lb', updatedAt: '2026-12-10T08:00:00-05:00', deleted: false },
    { id: 'c', date: '2026-12-20', weight: 176, unit: 'lb', updatedAt: '2026-12-20T08:00:00-05:00', deleted: false },
    { id: 'd', date: '2026-12-10', weight: 179, unit: 'lb', updatedAt: '2026-12-10T18:00:00-05:00', deleted: false },
    { id: 'gone', date: '2026-12-15', weight: 170, unit: 'lb', updatedAt: '2026-12-15T08:00:00-05:00', deleted: true },
  ];
  assert.equal(lookupBodyweight(records, '2026-12-10').weight, 179);
  assert.equal(lookupBodyweight(records, '2026-12-12').weight, 179);
  assert.equal(lookupBodyweight(records, '2026-11-30').weight, 180);
  assert.equal(lookupBodyweight([], '2026-12-12'), null);
});

test('missing bodyweight omits estimated volume and does not treat it as zero load', () => {
  const sets = [
    { exerciseId: 'bench', completedAt: 't', reps: 5, weight: 100, weightUnit: 'lb', deleted: false },
    { exerciseId: 'push', completedAt: 't', reps: 10, addedWeight: 0, deleted: false },
  ];
  const moved = totalWeightMoved(sets, {
    unit: 'lb',
    exerciseFor: (id) => names.get(id),
    bodyweight: null,
  });
  assert.equal(moved.lifted, 500);
  assert.equal(moved.estimatedBodyweight, null);
  assert.equal(moved.missingBodyweight, true);
  assert.equal(moved.total, 500);
  assert.match(moved.label, /Lifted 500 lb/);
  assert.doesNotMatch(moved.label, /Est\. bodyweight 0/);
  assert.match(moved.note, /enter a body weight/);
});

test('volume splits lifted load from estimated bodyweight using the dated lookup', () => {
  const bodyweight = resolveWorkoutBodyweight({
    records: [{ id: 'a', date: '2026-12-07', weight: 200, unit: 'lb', updatedAt: '2026-12-07T08:00:00-05:00', deleted: false }],
    workoutDate: '2026-12-08',
    settings: {},
  });
  const sets = [
    { exerciseId: 'bench', completedAt: 't', reps: 5, weight: 100, weightUnit: 'lb', deleted: false },
    { exerciseId: 'push', completedAt: 't', reps: 10, addedWeight: 0, deleted: false },
    { exerciseId: 'pull', completedAt: 't', reps: 5, addedWeight: 10, addedWeightUnit: 'lb', deleted: false },
    { exerciseId: 'plank', completedAt: 't', reps: 1, deleted: false },
  ];
  const moved = totalWeightMoved(sets, {
    unit: 'lb',
    exerciseFor: (id) => names.get(id),
    bodyweight,
  });
  // Lifted: 100*5 + 10*5 = 550. Push-up est: 200*0.64*10 = 1280. Pull-up est: 200*5 = 1000. Plank 0.
  assert.equal(moved.lifted, 550);
  assert.equal(moved.estimatedBodyweight, 2280);
  assert.equal(moved.total, 2830);
  assert.equal(moved.missingBodyweight, false);
  assert.match(moved.label, /Lifted 550 lb \+ Est\. bodyweight 2,280 lb = 2,830 lb/);
});

test('a dated entry can be saved without inventing a default weight', () => {
  assert.equal(makeBodyweightEntry({ date: '2026-12-21', weight: '', unit: 'lb', at: 't' }), null);
  const entry = makeBodyweightEntry({
    date: '2026-12-21',
    weight: 181.5,
    unit: 'lb',
    id: 'bw-1',
    at: '2026-12-21T08:00:00-05:00',
  });
  const next = upsertBodyweightEntry([], entry);
  assert.equal(next.length, 1);
  assert.equal(next[0].weight, 181.5);
});
