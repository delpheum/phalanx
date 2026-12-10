import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the workout screen has one Cancel at the top and one Finish at the bottom', () => {
  const source = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
  const finishes = source.match(/onclick: \(\) => finish\(\) \}, 'Finish'/g) || [];
  const cancels = source.match(/'Cancel workout'/g) || [];
  assert.equal(finishes.length, 1);
  assert.equal(cancels.length, 1);
  const saves = source.match(/onclick: \(\) => saveAsTemplate\(\) \}, 'Save as template'/g) || [];
  assert.equal(saves.length, 1);
  const addAt = source.indexOf("}, 'Add exercise')");
  const cancelAt = source.indexOf("'Cancel workout'");
  const finishAt = source.indexOf("onclick: () => finish()");
  const saveAt = source.indexOf("onclick: () => saveAsTemplate()");
  assert.ok(cancelAt > 0 && cancelAt < addAt);
  assert.ok(finishAt > addAt);
  assert.ok(saveAt > finishAt);
  assert.match(source, /if \(finishing\) return/);
  assert.equal((source.match(/async function finish\(/g) || []).length, 1);
  assert.equal((source.match(/async function cancelWorkout\(/g) || []).length, 1);
});
