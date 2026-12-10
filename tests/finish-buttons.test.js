import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('the workout screen has exactly two Finish buttons on the same handler', () => {
  const source = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
  const buttons = source.match(/onclick: \(\) => finish\(\) \}, 'Finish'/g) || [];
  assert.equal(buttons.length, 2);
  const addAt = source.indexOf("}, 'Add exercise')");
  const cancelAt = source.indexOf("}, 'Cancel workout')");
  const firstFinish = source.indexOf("onclick: () => finish()");
  const secondFinish = source.indexOf("onclick: () => finish()", firstFinish + 1);
  assert.ok(firstFinish > 0 && firstFinish < addAt);
  assert.ok(secondFinish > cancelAt);
  assert.match(source, /if \(finishing\) return/);
  assert.equal((source.match(/async function finish\(/g) || []).length, 1);
});
