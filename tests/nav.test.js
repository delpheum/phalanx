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

test('the menu is Workout and Nutrition, with Settings as a gear button', () => {
  assert.match(shell, /\['home', 'Workout', '#\/'\]/);
  assert.match(shell, /\['nutrition', 'Nutrition', '#\/nutrition'\]/);
  assert.doesNotMatch(shell, /\['settings', 'Settings', '#\/settings'\]/);
  assert.match(shell, /aria-label': 'Settings'/);
  assert.match(shell, /menu-settings/);
  assert.match(shell, /#\/settings/);
  assert.match(css, /\.menu-settings\s*\{[^}]*width:\s*48px/);
  assert.match(css, /\.menu-settings\s*\{[^}]*height:\s*48px/);
  assert.match(home, /'Lift'/);
  assert.doesNotMatch(home, /formatDisplayDate\(new Date\(\)\)/);
  assert.match(home, /formatDisplayDate\(session\.startedAt\)/);
  assert.doesNotMatch(home, /class: 'nav'/);
  assert.doesNotMatch(settings, /class: 'nav'/);
  assert.doesNotMatch(summary, /class: 'nav'/);
  assert.match(settings, /Sign out/);
  assert.match(app, /mountShell/);
  assert.match(app, /nutrition: \(\) => import\('\.\/screens\/nutrition\.js'\)/);
  assert.match(nutrition, /Nutrition is coming later/);
  assert.doesNotMatch(nutrition, /food|calorie|log/i);
});

test('Lift, Run, and Bike open their own activity screens', () => {
  assert.match(shell, /screen === 'home'/);
  assert.match(shell, /name: 'Lift'/);
  assert.match(shell, /name: 'Run'/);
  assert.match(shell, /name: 'Bike'/);
  assert.match(shell, /#\/run/);
  assert.match(shell, /#\/bike/);
  assert.doesNotMatch(shell, /Coming later/);
  assert.doesNotMatch(shell, /disabled: selected \? null : true/);
  assert.match(app, /run: \(\) => import\('\.\/screens\/run\.js'\)/);
  assert.match(app, /bike: \(\) => import\('\.\/screens\/bike\.js'\)/);
  assert.match(css, /\.menu-button\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.activity\s*\{[^}]*min-height:\s*48px/);
  assert.match(css, /\.activity-lift \.activity-icon/);
});
