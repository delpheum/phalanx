import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const prefs = readFileSync(new URL('../js/prefs.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../js/screens/home.js', import.meta.url), 'utf8');
const summary = readFileSync(new URL('../js/screens/summary.js', import.meta.url), 'utf8');

function block(selector) {
  const match = css.match(new RegExp(`${selector}\\s*\\{([^}]+)\\}`));
  assert.ok(match, selector);
  return match[1];
}

test('dark theme is true black with a green action color and a blue link', () => {
  const root = block(':root');
  assert.match(root, /--bg:\s*#000000/);
  assert.match(root, /--elev:\s*#141418/);
  assert.match(root, /--elev-2:\s*#383838/);
  assert.match(root, /--accent:\s*#5ec24a/);
  assert.match(root, /--link:\s*#4aa6e6/);
  assert.match(prefs, /#000000/);
});

test('light theme stays a light page with white cards', () => {
  const light = block(':root\\[data-theme="light"\\]');
  assert.match(light, /--bg:\s*#f2f2f4/);
  assert.match(light, /--elev:\s*#ffffff/);
  assert.match(light, /--text:\s*#121214/);
  assert.match(light, /--accent-text:\s*#1a7a3c/);
  assert.match(css, /@media \(prefers-color-scheme: light\)[\s\S]*:root\[data-theme="system"\][\s\S]*--bg:\s*#f2f2f4/);
  assert.match(prefs, /#f2f2f4/);
});

test('cards, banners, recent rows, and the footer share one borderless surface', () => {
  const surface = block('\\.card,\\s*\\.banner,\\s*\\.list-btn,\\s*\\.about-foot');
  assert.match(surface, /background:\s*var\(--elev\)/);
  assert.match(surface, /border:\s*0/);
  assert.match(surface, /border-radius:\s*var\(--radius\)/);
  assert.match(surface, /box-shadow:\s*none/);
  assert.match(css, /--radius:\s*1\.5rem/);
  assert.doesNotMatch(block('\\.card'), /border:\s*1px/);
  assert.match(home, /class: 'list-btn'/);
  assert.match(summary, /class: 'stat'/);
  assert.match(summary, /sets checked/);
});

test('unchecked set checks keep a visible box outline', () => {
  assert.match(css, /\.check\s*\{[^}]*border:\s*2px solid var\(--muted\)/);
  assert.match(css, /\.check\s*\{[^}]*background:\s*transparent/);
  assert.match(css, /\.check::before\s*\{[^}]*border:\s*2px solid var\(--muted\)/);
});
