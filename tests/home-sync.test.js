import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shouldRepaintHome } from '../js/sync.js';

test('a finished sync repaints Home and leaves a focused field alone', () => {
  assert.equal(shouldRepaintHome('home', 'BODY'), true);
  assert.equal(shouldRepaintHome('home', ''), true);
  assert.equal(shouldRepaintHome('home', 'INPUT'), false);
  assert.equal(shouldRepaintHome('home', 'TEXTAREA'), false);
  assert.equal(shouldRepaintHome('home', 'SELECT'), false);
  assert.equal(shouldRepaintHome('settings', 'BODY'), false);
  assert.equal(shouldRepaintHome('workout', 'DIV'), false);
  assert.equal(shouldRepaintHome('train', 'BODY'), true);
  assert.equal(shouldRepaintHome('fuel', 'BODY'), true);
  assert.equal(shouldRepaintHome('progress', 'BODY'), true);
});

test('Home listens for the sync completion event', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const sync = readFileSync(new URL('../js/sync.js', import.meta.url), 'utf8');
  assert.match(sync, /new CustomEvent\('phalanx-sync'\)/);
  assert.match(app, /addEventListener\('phalanx-sync'/);
  assert.match(app, /shouldRepaintHome\(/);
});
