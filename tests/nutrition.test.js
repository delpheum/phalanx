import assert from 'node:assert/strict';
import test from 'node:test';
import { FILES, seedDocuments } from '../js/model.js';
import { formatForKey, normalizeDoc } from '../js/normalize.js';
import { isLiveKey } from '../js/sync.js';
import {
  dayTotals,
  makeFoodEntry,
  nutritionTargets,
  STAPLES,
} from '../js/nutrition.js';
import { floorTemplate, repeatSession, startWorkoutHash, tabForScreen } from '../js/launch.js';
import { HOME_WORKOUT_TEMPLATE_ID } from '../js/templates.js';
import { bumpLoad, placeholderReps, placeholderWeight, resolveCheck } from '../js/workout-model.js';

test('food logs live in nutrition/log.json and leave the reserved slot in place', () => {
  assert.equal(FILES.nutrition, 'nutrition/reserved.json');
  assert.equal(FILES.nutritionLog, 'nutrition/log.json');
  assert.equal(FILES.bodyweight, 'core/bodyweight.json');
  assert.equal(formatForKey(FILES.nutrition), 'phalanx.nutrition.reserved');
  assert.equal(formatForKey(FILES.nutritionLog), 'phalanx.nutrition.log');
  assert.equal(isLiveKey(FILES.nutritionLog), true);
  const seed = seedDocuments();
  assert.equal(seed[FILES.nutrition].records[0].id, 'reserved');
  assert.deepEqual(seed[FILES.nutritionLog].records, []);
  const norm = normalizeDoc(FILES.nutritionLog, seed[FILES.nutritionLog]);
  assert.equal(norm.ok, true);
  assert.equal(norm.changed, false);
});

test('daily totals add logged food and ignore deleted rows', () => {
  const records = [
    makeFoodEntry({ name: 'Eggs (2)', calories: 140, protein: 12, carbs: 1, fat: 10, date: '2026-12-26', id: 'a', at: '2026-12-26T11:00:00-05:00' }),
    makeFoodEntry({ name: 'Shake', calories: 160, protein: 30, carbs: 8, fat: 3, date: '2026-12-26', id: 'b', at: '2026-12-26T12:00:00-05:00' }),
    { ...makeFoodEntry({ name: 'Gone', calories: 90, protein: 1, carbs: 1, fat: 1, date: '2026-12-26', id: 'c', at: '2026-12-26T13:00:00-05:00' }), deleted: true },
  ];
  assert.deepEqual(dayTotals(records, '2026-12-26'), { calories: 300, protein: 42, carbs: 9, fat: 13 });
  assert.equal(STAPLES.length >= 6, true);
  assert.equal(nutritionTargets({}).calories, 2200);
});

test('repeat last session copies exercises and clears completed sets', () => {
  const last = {
    id: 'old',
    name: 'Full Body',
    endedAt: '2026-12-20T07:00:00-05:00',
    sets: [{ id: 's1', exerciseId: 'bench', setNumber: 1, weight: 135, reps: 5, completedAt: 't', deleted: false }],
  };
  let n = 0;
  const next = repeatSession(last, { uuid: () => `n${n += 1}`, at: new Date('2026-12-26T11:00:00Z') });
  assert.equal(next.name, 'Full Body');
  assert.equal(next.endedAt, null);
  assert.equal(next.sets[0].weight, null);
  assert.equal(next.sets[0].targetWeight, 135);
  assert.equal(next.sets[0].completedAt, null);
  assert.notEqual(next.sets[0].id, 's1');
});

test('20-min Floor uses the home workout moves with fewer sets', () => {
  const floor = floorTemplate([]);
  assert.equal(floor.name, '20-min Floor');
  assert.ok(floor.exercises.every((item) => item.sets === 2));
  assert.equal(floorTemplate([{ id: HOME_WORKOUT_TEMPLATE_ID, deleted: true, exercises: [] }]).exercises.length > 0, true);
});

test('start workout prefers an open session, then the last used template', () => {
  assert.equal(startWorkoutHash({ sessions: [{ id: 'a', endedAt: null, deleted: false, sample: false, startedAt: 't' }] }), '#/workout');
  assert.equal(startWorkoutHash({ sessions: [], templates: [{ id: 'tpl', lastUsedAt: '2026-12-20', deleted: false }] }), '#/workout?template=tpl');
  assert.equal(tabForScreen('workout'), 'train');
  assert.equal(tabForScreen('fuel'), 'fuel');
});

test('blank checks can log last time, and steppers add load without going negative', () => {
  const set = { targetWeight: 95, targetReps: 5, weight: null, reps: null, weightUnit: 'lb' };
  const previous = { weight: 100, reps: 6, weightUnit: 'lb' };
  assert.equal(placeholderWeight(set, 'lb', previous), '100');
  assert.equal(placeholderReps(set, previous), '6');
  const logged = resolveCheck({ set, weightText: '', repsText: '', displayUnit: 'lb', previous, at: new Date('2026-12-26T12:00:00Z') });
  assert.equal(logged.set.weight, 100);
  assert.equal(logged.set.reps, 6);
  assert.equal(bumpLoad(100, 2.5), 102.5);
  assert.equal(bumpLoad(0, -5), 0);
});
