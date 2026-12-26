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

test('dark theme is a soft charcoal page with a mint action color and a blue link', () => {
  const root = block(':root');
  assert.match(root, /--bg:\s*#12151c/);
  assert.match(root, /--elev:\s*#1b2130/);
  assert.match(root, /--elev-2:\s*#2a3346/);
  assert.match(root, /--accent:\s*#6dcea0/);
  assert.match(root, /--link:\s*#7eb6ea/);
  assert.match(prefs, /#12151c/);
});

test('light theme stays a light page with white cards', () => {
  const light = block(':root\\[data-theme="light"\\]');
  assert.match(light, /--bg:\s*#eef2f7/);
  assert.match(light, /--elev:\s*#ffffff/);
  assert.match(light, /--text:\s*#1a1f2b/);
  assert.match(light, /--accent-text:\s*#1f7a52/);
  assert.match(css, /@media \(prefers-color-scheme: light\)[\s\S]*:root\[data-theme="system"\][\s\S]*--bg:\s*#eef2f7/);
  assert.match(prefs, /#eef2f7/);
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
