import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workout = readFileSync(new URL('../js/screens/workout.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const templates = readFileSync(new URL('../js/screens/templates.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../js/screens/settings.js', import.meta.url), 'utf8');

test('unchecked set buttons read as empty checkboxes', () => {
  assert.match(css, /\.check\s*\{[^}]*border:\s*2px solid var\(--muted\)/);
  assert.match(css, /\.check::before\s*\{[^}]*border:\s*2px solid var\(--muted\)/);
  assert.match(css, /\.check\.on::before\s*\{\s*display:\s*none/);
  assert.match(workout, /set\.completedAt \? '✓' : ''/);
});

test('a checked set locks weight and reps until it is unchecked', () => {
  assert.match(workout, /const locked = Boolean\(set\.skipped \|\| set\.completedAt\)/);
  assert.match(workout, /disabled: locked/);
  assert.doesNotMatch(workout, /settings\.lockCompleted/);
  assert.match(css, /\.set-row input:disabled\s*\{[^}]*color:\s*var\(--faint\)/);
  assert.match(settings, /Uncheck a set to edit it/);
});

test('the template editor has a default rest field for each exercise', () => {
  assert.match(templates, /Default rest/);
  assert.match(templates, /data-rest-default/);
  assert.match(templates, /parseRestClock/);
});
