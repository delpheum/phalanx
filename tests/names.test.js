import assert from 'node:assert/strict';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import {
  bindingFromDecisions,
  classifyPairing,
  customExerciseFromStrong,
  matchExercise,
  PAIR_AUTO,
  pairingDecision,
} from '../js/names.js';

function paired(name) {
  return classifyPairing(name, EXERCISES);
}

test('exact, normalized, synonym, and word-order matches auto-accept', () => {
  const exact = paired('Bench Press (Barbell)');
  assert.equal(exact.status, 'matched');
  assert.equal(exact.method, 'exact');
  assert.equal(exact.confidence, 1);
  assert.equal(exact.exercise.name, 'Barbell Bench Press');

  const cased = paired('bench press (barbell)');
  assert.equal(cased.status, 'matched');
  assert.equal(cased.exercise.id, ID.bench);
  assert.ok(cased.confidence >= PAIR_AUTO);

  const punctuated = paired('Bench Press - Barbell');
  assert.equal(punctuated.status, 'matched');
  assert.equal(punctuated.exercise.id, ID.bench);

  const synonym = paired('DB Bench Press');
  assert.equal(synonym.status, 'matched');
  assert.equal(synonym.exercise.id, ID.dbBench);

  const order = paired('Press Bench (Dumbbell)');
  assert.equal(order.status, 'matched');
  assert.equal(order.exercise.name, 'Dumbbell Bench Press');

  assert.equal(paired('Biceps Curl (Dumbbell)').exercise.name, 'Dumbbell Biceps Curl');
  assert.equal(paired('RDL').exercise.name, 'Barbell Romanian Deadlift');
  assert.equal(matchExercise('Totally Unknown Lift', EXERCISES), null);
});

test('equipment in parentheses picks the catalog entry and ignores attachment words', () => {
  assert.equal(paired('Bench Press (Dumbbell)').exercise.name, 'Dumbbell Bench Press');
  assert.equal(paired('Bench Press (Barbell)').exercise.name, 'Barbell Bench Press');
  assert.equal(paired('Lat Pulldown (Cable)').exercise.name, 'Cable Lat Pulldown');
  assert.equal(paired('Chest Press (Machine)').exercise.name, 'Machine Chest Press');
  const pushdown = paired('Triceps Pushdown (Cable - Straight Bar)');
  assert.equal(pushdown.status, 'matched');
  assert.equal(pushdown.exercise.name, 'Cable Triceps Pushdown');
  assert.ok(pushdown.confidence >= PAIR_AUTO);
});

test('word order, optional position words, and cable or machine synonyms match', () => {
  const row = paired('Bent Over One Arm Row (Dumbbell)');
  assert.equal(row.status, 'matched');
  assert.equal(row.exercise.name, 'Dumbbell One-Arm Row');
  assert.equal(paired('One Arm Row (Dumbbell)').exercise.id, ID.dbRow);

  const pulldown = paired('Lat Pulldown (Machine)');
  assert.equal(pulldown.status, 'matched');
  assert.equal(pulldown.confidence, 1);
  assert.equal(pulldown.method, 'exact');
  assert.equal(pulldown.exercise.equipment, 'machine');
  assert.notEqual(pulldown.exercise.id, ID.pulldown);

  const seated = paired('Seated Row (Machine)');
  assert.equal(seated.status, 'matched');
  assert.equal(seated.confidence, 1);
  assert.equal(seated.exercise.equipment, 'machine');
  assert.notEqual(seated.exercise.id, ID.cableRow);
});

test('a one-character typo fuzzy-matches only the obvious exercise', () => {
  const typo = paired('Dumbell Bench Press');
  assert.equal(typo.status, 'matched');
  assert.equal(typo.method, 'fuzzy');
  assert.equal(typo.exercise.name, 'Dumbbell Bench Press');
  assert.ok(typo.confidence >= PAIR_AUTO);

  const pulldown = paired('Lat Pulldwn (Cable)');
  assert.equal(pulldown.status, 'matched');
  assert.equal(pulldown.exercise.name, 'Cable Lat Pulldown');
});

test('conflicting equipment, incline, and assisted variations are not forced onto a different lift', () => {
  for (const name of [
    'Bicep Curl (Cable)',
    'Incline Bench Press (Dumbbell)',
    'Incline Chest Press (Machine)',
    'Lateral Raise (Cable)',
    'Lateral Raise (Machine)',
    'Pull Up (Assisted)',
    'Preacher Curl (Machine)',
    'Skullcrusher (Dumbbell)',
    'Chest Fly (Dumbbell)',
    'Triceps Extension (Machine)',
    'Back Extension',
    'Bench Dip',
    'Lunge (Bodyweight)',
  ]) {
    const result = paired(name);
    assert.equal(result.status, 'matched', name);
    assert.equal(result.confidence, 1, name);
    assert.equal(result.exercise.name, name);
  }
  assert.equal(customExerciseFromStrong('Bicep Curl (Cable)').equipment, 'cable');
  assert.equal(customExerciseFromStrong('Lunge (Bodyweight)').equipment, 'bodyweight');
  assert.equal(customExerciseFromStrong('Lunge (Bodyweight)').type, 'bodyweight');
  assert.equal(customExerciseFromStrong('Pull Up (Assisted)').equipment, 'assisted');
  assert.equal(customExerciseFromStrong('Back Extension').equipment, 'other');
  assert.equal(customExerciseFromStrong('').name, 'Exercise');
});

test('a bare name that fits several exercises stays ambiguous and keeps the best guess', () => {
  const result = paired('Shoulder Press');
  assert.equal(result.status, 'ambiguous');
  assert.ok(result.exercise);
  assert.match(result.exercise.name, /Shoulder Press|Overhead Press/);
  assert.ok(result.alternatives.length >= 2);
  const second = result.alternatives[1].confidence;
  assert.ok(result.confidence - second < 0.08);
  assert.equal(matchExercise('Shoulder Press', EXERCISES), null);
});

test('decisions become a binding, and new exercises receive ids', () => {
  const matched = pairingDecision('Chest Press (Machine)', EXERCISES);
  assert.equal(matched.status, 'matched');
  assert.equal(matched.exerciseId, ID.machineChest);
  const created = pairingDecision('Totally Unknown Lift', EXERCISES);
  assert.equal(created.created, true);
  assert.equal(created.exerciseId, '');
  let n = 0;
  const binding = bindingFromDecisions([matched, created], () => `new-${n += 1}`);
  assert.equal(binding['Chest Press (Machine)'].exerciseId, ID.machineChest);
  assert.equal(binding['Chest Press (Machine)'].exerciseName, 'Machine Chest Press');
  assert.equal(binding['Totally Unknown Lift'].exerciseId, 'new-1');
  assert.equal(binding['Totally Unknown Lift'].exerciseName, 'Totally Unknown Lift');
  assert.equal(created.exerciseId, 'new-1');
});
