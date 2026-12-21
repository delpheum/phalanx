import assert from 'node:assert/strict';
import test from 'node:test';
import { toPhalanxSessions } from '../js/import-strong.js';
import {
  effectiveLoadLb,
  syncOpenBodyweight,
  totalWeightMoved,
} from '../js/load.js';
import { mergeRecord } from '../js/merge.js';
import { defaultSettings } from '../js/model.js';

const pushup = { id: 'push', equipment: 'bodyweight', type: 'bodyweight' };
const dip = { id: 'dip', equipment: 'assisted', type: 'bodyweight' };
const bench = { id: 'bench', equipment: 'barbell', type: 'weights' };
const names = new Map([['push', pushup], ['dip', dip], ['bench', bench]]);

test('effective load adds body weight and subtracts assistance', () => {
  const plain = effectiveLoadLb({ bodyweight: 180, bodyweightUnit: 'lb', addedWeight: 20, addedWeightUnit: 'lb' });
  assert.equal(plain.pounds, 200);
  assert.equal(plain.excluded, false);
  const assisted = effectiveLoadLb(
    { bodyweight: 180, bodyweightUnit: 'lb', addedWeight: 40, addedWeightUnit: 'lb' },
    { assisted: true },
  );
  assert.equal(assisted.pounds, 140);
  const missing = effectiveLoadLb({ bodyweight: null, addedWeight: 10, addedWeightUnit: 'lb' });
  assert.equal(missing.excluded, true);
  assert.equal(missing.pounds, null);
});

test('total weight moved uses body weight when it was logged and skips sets without it', () => {
  const sets = [
    { exerciseId: 'bench', completedAt: 't', reps: 5, weight: 100, weightUnit: 'lb', deleted: false },
    { exerciseId: 'push', completedAt: 't', reps: 10, bodyweight: 180, bodyweightUnit: 'lb', addedWeight: 20, addedWeightUnit: 'lb', deleted: false },
    { exerciseId: 'dip', completedAt: 't', reps: 8, bodyweight: 180, bodyweightUnit: 'lb', addedWeight: 40, addedWeightUnit: 'lb', deleted: false },
    { exerciseId: 'push', completedAt: 't', reps: 12, bodyweight: null, addedWeight: 0, deleted: false },
  ];
  const withBody = totalWeightMoved(sets, { unit: 'lb', exerciseFor: (id) => names.get(id) });
  assert.equal(withBody.total, 100 * 5 + 200 * 10 + 140 * 8);
  assert.match(withBody.label, /Lifted/);
  assert.match(withBody.label, /Est\. bodyweight/);
  assert.equal(withBody.excluded, 1);
  assert.match(withBody.note, /body weight is not set/);
  const bare = sets.map((set) => (set.exerciseId === 'push' || set.exerciseId === 'dip'
    ? { ...set, bodyweight: null }
    : set));
  const without = totalWeightMoved(bare, { unit: 'lb', exerciseFor: (id) => names.get(id) });
  assert.equal(without.lifted, 700);
  assert.equal(without.total, 700);
  assert.equal(without.excluded, 3);
  assert.equal(without.missingBodyweight, true);
});

test('settings merge keeps the newer body weight', () => {
  assert.equal(defaultSettings().bodyWeight, null);
  const older = { id: 'settings', updatedAt: '2026-01-01T00:00:00.000Z', bodyWeight: null, bodyWeightUnit: null };
  const newer = { id: 'settings', updatedAt: '2026-06-01T00:00:00.000Z', bodyWeight: 185, bodyWeightUnit: 'lb' };
  const merged = mergeRecord(older, newer);
  assert.equal(merged.bodyWeight, 185);
  assert.equal(merged.bodyWeightUnit, 'lb');
  const localWins = mergeRecord(
    { id: 'settings', updatedAt: '2026-07-01T00:00:00.000Z', bodyWeight: 190, bodyWeightUnit: 'lb' },
    newer,
  );
  assert.equal(localWins.bodyWeight, 190);
});

test('imported bodyweight weight is added load and body weight stays empty', () => {
  const sessions = toPhalanxSessions({
    parsedSessions: [{
      name: 'Home',
      externalKey: 'home-1',
      startedAt: '2026-12-10T15:00:00Z',
      endedAt: '2026-12-10T16:00:00Z',
      durationSec: 3600,
      notes: '',
      sets: [
        { strongName: 'Push Up', weight: 15, weightUnit: 'lb', reps: 10, setKind: 'work', setNumber: 1, order: 1, sourceKey: 'a' },
        { strongName: 'Push Up', weight: 0, weightUnit: 'lb', reps: 12, setKind: 'work', setNumber: 2, order: 2, sourceKey: 'b' },
        { strongName: 'Push Up', weight: null, weightUnit: 'lb', reps: 8, setKind: 'work', setNumber: 3, order: 3, sourceKey: 'c' },
        { strongName: 'Bench Press (Barbell)', weight: 95, weightUnit: 'lb', reps: 5, setKind: 'work', setNumber: 1, order: 4, sourceKey: 'd' },
      ],
    }],
    binding: {
      'Push Up': { exerciseId: 'push', exerciseName: 'Push-Up', equipment: 'bodyweight', type: 'bodyweight' },
      'Bench Press (Barbell)': { exerciseId: 'bench', exerciseName: 'Barbell Bench Press', equipment: 'barbell', type: 'weights' },
    },
    existingSessions: [],
    uuid: () => 'new-id',
  });
  const [vest, zero, blank, bar] = sessions[0].sets;
  assert.equal(vest.addedWeight, 15);
  assert.equal(vest.bodyweight, null);
  assert.equal(zero.addedWeight, 0);
  assert.equal(zero.bodyweight, null);
  assert.equal(blank.addedWeight, null);
  assert.equal(blank.bodyweight, null);
  assert.equal(bar.weight, 95);
  assert.equal(bar.addedWeight, null);
  assert.equal(bar.bodyweight, null);
});

test('a profile body weight change updates only sets that are not checked', () => {
  const open = { id: 'open', exerciseId: 'push', completedAt: null, bodyweight: 180, bodyweightUnit: 'lb', deleted: false };
  const checked = { id: 'done', exerciseId: 'push', completedAt: '2026-12-10T15:00:00Z', bodyweight: 180, bodyweightUnit: 'lb', deleted: false };
  const bar = { id: 'bar', exerciseId: 'bench', completedAt: null, weight: 100, deleted: false };
  const profile = { bodyWeight: 190, bodyWeightUnit: 'lb' };
  const first = syncOpenBodyweight([open, checked, bar], profile, (id) => names.get(id));
  assert.equal(first.changed, true);
  assert.equal(first.sets[0].bodyweight, 190);
  assert.equal(first.sets[1].bodyweight, 180);
  assert.equal(first.sets[1].completedAt, checked.completedAt);
  assert.equal(first.sets[2].weight, 100);
  assert.equal(first.sets[2].bodyweight, undefined);
  const again = syncOpenBodyweight(first.sets, profile, (id) => names.get(id));
  assert.equal(again.changed, false);
  const cleared = syncOpenBodyweight(first.sets, { bodyWeight: null }, (id) => names.get(id));
  assert.equal(cleared.sets[0].bodyweight, null);
  assert.equal(cleared.sets[1].bodyweight, 180);
});
