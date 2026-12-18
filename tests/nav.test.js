import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const shell = readFileSync(new URL('../js/shell.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../js/screens/home.js', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../js/screens/settings.js', import.meta.url), 'utf8');
const summary = readFileSync(new URL('../js/screens/summary.js', import.meta.url), 'utf8');
const nutrition = readFileSync(new URL('../js/screens/nutrition.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('the menu is Workout, Nutrition, and Settings, with no bottom text bar', () => {
  assert.match(shell, /\['home', 'Workout', '#\/'\]/);
  assert.match(shell, /\['nutrition', 'Nutrition', '#\/nutrition'\]/);
  assert.match(shell, /\['settings', 'Settings', '#\/settings'\]/);
  assert.equal((shell.match(/'#\/(?:nutrition|settings|)'/g) || []).length, 3);
  assert.doesNotMatch(shell, /gear|Gear/);
  assert.match(home, /'Lift'/);
  assert.doesNotMatch(home, /formatDisplayDate\(new Date\(\)\)/);
  assert.match(home, /formatDisplayDate\(session\.startedAt\)/);
  assert.doesNotMatch(home, /class: 'nav'/);
  assert.doesNotMatch(settings, /class: 'nav'/);
  assert.doesNotMatch(summary, /class: 'nav'/);
  assert.match(app, /mountShell/);
  assert.match(app, /nutrition: \(\) => import\('\.\/screens\/nutrition\.js'\)/);
  assert.match(nutrition, /Nutrition is coming later/);
  assert.doesNotMatch(nutrition, /food|calorie|log/i);
});

test('Lift is the selected workout activity and Run and Bike stay closed', () => {
  assert.match(shell, /screen === 'home'/);
  assert.match(shell, /name: 'Lift'/);
  assert.match(shell, /name: 'Run'/);
  assert.match(shell, /name: 'Bike'/);
  assert.match(shell, /Coming later/);
  assert.match(shell, /disabled: selected \? null : true/);
  assert.doesNotMatch(shell, /#\/run|#\/bike/);
  assert.match(css, /\.menu-button\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.activity\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.activity-lift \.activity-icon/);
});
