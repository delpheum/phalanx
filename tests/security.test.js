import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyFrameGuard, isFramed } from '../js/frame.js';
import { IMPORT_MAX_BYTES, IMPORT_MAX_ROWS, importLimitMessage } from '../js/limits.js';
import { runSafeReset, wantsSafeMode } from '../js/safe-reset.js';
import { parseStrongCsv } from '../js/strong-csv.js';

test('a Strong file over 10 MB or 100,000 rows is refused before it is parsed', async () => {
  assert.match(importLimitMessage({ bytes: IMPORT_MAX_BYTES + 1 }), /10 MB/);
  assert.match(importLimitMessage({ rows: IMPORT_MAX_ROWS + 1 }), /100,000/);
  assert.equal(importLimitMessage({ bytes: 100, rows: 10 }), '');

  let pauses = 0;
  const header = 'Date,Workout Name,Exercise Name,Set Order,Weight,Reps\n';
  const line = '2026-01-01 06:00:00,Push,Squat,1,100,5\n';
  const parsed = await parseStrongCsv(header + line.repeat(6), {
    pause: async () => { pauses += 1; },
    yieldEvery: 2,
  });
  assert.equal(parsed.ok, true, parsed.error);
  assert.ok(pauses >= 2);

  const tooMany = `Date,Exercise Name\n${'2026-01-01,Squat\n'.repeat(IMPORT_MAX_ROWS)}`;
  const refused = await parseStrongCsv(tooMany);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /too many rows/);
  assert.deepEqual(refused.sessions, []);
});

test('a framed window does not get a clickable app', () => {
  const same = {};
  assert.equal(isFramed({ top: same, self: same }), false);
  assert.equal(isFramed({ top: {}, self: {} }), true);
  assert.equal(isFramed({ get top() { throw new Error('cross-origin'); }, self: {} }), true);

  const nodes = [];
  const app = {
    replaceChildren() { nodes.length = 0; },
    append(node) { nodes.push(node); },
  };
  const doc = {
    documentElement: { className: '', classList: { add(name) { this.name = name; } } },
    getElementById(id) { return id === 'app' ? app : null; },
    createElement() {
      return { className: '', href: '', target: '', rel: '', textContent: '', append() {} };
    },
  };
  const win = { top: {}, self: {}, location: { href: 'https://delpheum.github.io/phalanx/' } };
  assert.equal(applyFrameGuard(win, doc), true);
  assert.equal(doc.documentElement.classList.name, 'framed');
  assert.equal(nodes.length, 1);
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
  assert.match(css, /html\.framed body\s*\{[^}]*pointer-events:\s*none/);
});

test('safe mode clears only the app caches and leaves IndexedDB alone', async () => {
  assert.equal(wantsSafeMode('https://delpheum.github.io/phalanx/?safe=1'), true);
  assert.equal(wantsSafeMode('https://delpheum.github.io/phalanx/#/safe'), true);
  assert.equal(wantsSafeMode('https://delpheum.github.io/phalanx/#/settings'), false);

  const deleted = [];
  const unregistered = [];
  let indexedOpens = 0;
  await runSafeReset({
    navigator: {
      serviceWorker: {
        getRegistrations: async () => [{ unregister: async () => { unregistered.push('sw'); } }],
      },
    },
    caches: {
      keys: async () => ['phalanx-0.1.18', 'other-app'],
      delete: async (key) => { deleted.push(key); },
    },
    indexedDB: { open() { indexedOpens += 1; } },
  });
  assert.deepEqual(unregistered, ['sw']);
  assert.deepEqual(deleted, ['phalanx-0.1.18']);
  assert.equal(indexedOpens, 0);
  const source = readFileSync(new URL('../js/safe-reset.js', import.meta.url), 'utf8');
  assert.equal(/indexedDB|openDb|listDocs|Drive/.test(source), false);
});
