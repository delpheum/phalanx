import assert from 'node:assert/strict';
import test from 'node:test';
import { collapseDuplicateFiles, duplicateGroups } from '../js/drive-dupes.js';
import { parseDriveJson } from '../js/drive.js';
import { totalWeightMoved } from '../js/load.js';
import { mergeDocs } from '../js/merge.js';
import { seedDocuments, upsertSession } from '../js/model.js';
import { normalizeDoc } from '../js/normalize.js';
import { importSaveKey, resetSaves, saveOnce } from '../js/once.js';
import { installErrorHandlers, runScreen, SCREEN_FALLBACK } from '../js/screen-guard.js';

const SESSION_KEY = 'exercise/sessions-2026-12.json';

test('a valid seed is already normal', () => {
  for (const [key, doc] of Object.entries(seedDocuments())) {
    const norm = normalizeDoc(key, doc);
    assert.equal(norm.ok, true, key);
    assert.equal(norm.future, false, key);
    assert.equal(norm.changed, false, key);
    assert.equal(norm.skipped.length, 0, key);
  }
});

test('malformed session files are repaired or skipped without throwing', () => {
  const norm = normalizeDoc(SESSION_KEY, {
    format: 'phalanx.exercise.sessions',
    version: '1',
    updatedAt: '2026-12-10T12:00:00.000Z',
    records: [
      null,
      { name: 'missing id', updatedAt: '2026-12-10T12:00:00.000Z' },
      {
        id: 'sess-1',
        updatedAt: '2026-12-10T12:00:00.000Z',
        deleted: 'false',
        sets: null,
      },
      {
        id: 'sess-2',
        updatedAt: 'not-a-time',
        sets: [
          { id: 'set-1', updatedAt: '2026-12-10T12:00:00.000Z', weight: '95', reps: '-3', setNumber: '2' },
          { weight: 10 },
        ],
      },
    ],
  });
  assert.equal(norm.ok, true);
  assert.equal(norm.future, false);
  assert.deepEqual(norm.doc.records.map((record) => record.id), ['sess-1', 'sess-2']);
  assert.equal(norm.doc.records[0].deleted, false);
  assert.deepEqual(norm.doc.records[0].sets, []);
  const set = norm.doc.records[1].sets[0];
  assert.equal(set.weight, 95);
  assert.equal(set.reps, null);
  assert.equal(set.setNumber, 2);
  assert.equal(norm.doc.records[1].sets.length, 1);
  assert.ok(norm.skipped.some((skip) => skip.reason === 'record was empty'));
  assert.ok(norm.skipped.some((skip) => skip.reason === 'record had no id'));
  const again = normalizeDoc(SESSION_KEY, norm.doc);
  assert.equal(again.changed, false);
  assert.equal(again.skipped.length, 0);

  const loaded = totalWeightMoved([
    null,
    { reps: '5', weight: '100', weightUnit: 'lb', completedAt: 't', deleted: false },
    { reps: -1, weight: Number.NaN, completedAt: 't' },
  ], { unit: 'lb' });
  assert.equal(typeof loaded.total, 'number');

  const merged = mergeDocs(
    { format: 'phalanx.exercise.sessions', version: 1, updatedAt: '2026-12-10T00:00:00.000Z', records: null },
    { format: 'phalanx.exercise.sessions', version: 1, updatedAt: '2026-12-10T01:00:00.000Z', records: [{ id: 'a', updatedAt: '2026-12-10T01:00:00.000Z', sets: null }] },
  );
  assert.equal(merged.doc.records[0].id, 'a');
});

test('a newer file version is kept read-only and is not downgraded', () => {
  const future = {
    format: 'phalanx.exercise.sessions',
    version: 2,
    updatedAt: '2026-12-01T00:00:00.000Z',
    records: [{ id: 'keep', updatedAt: '2026-12-01T00:00:00.000Z', extra: true }],
  };
  const norm = normalizeDoc(SESSION_KEY, future);
  assert.equal(norm.future, true);
  assert.equal(norm.readonly, true);
  assert.equal(norm.changed, false);
  assert.equal(norm.doc.records[0].extra, true);
  const older = {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-20T00:00:00.000Z',
    records: [{ id: 'local', updatedAt: '2026-12-20T00:00:00.000Z' }],
  };
  const merged = mergeDocs(older, future);
  assert.equal(merged.readonly, true);
  assert.equal(merged.doc.version, 2);
  assert.equal(merged.doc.records[0].id, 'keep');
  const otherWay = mergeDocs(future, older);
  assert.equal(otherWay.doc.version, 2);
  assert.equal(otherWay.doc.records[0].id, 'keep');
});

test('truncated Drive JSON is rejected the same way for a file and a revision', () => {
  assert.throws(() => parseDriveJson('{"records":'), /A Drive file was not valid JSON/);
  assert.throws(() => parseDriveJson('{"records":', 'That Drive version'), /That Drive version was not valid JSON/);
  assert.equal(parseDriveJson('{"version":1}').version, 1);
});

test('a screen that throws shows a way home and logs the error', async () => {
  let logged = '';
  const outcome = await runScreen(async () => {
    throw new Error('boom');
  }, {
    log: async (error) => {
      logged = error.message;
    },
  });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.fallback, SCREEN_FALLBACK);
  assert.equal(outcome.fallback.action, 'Back to home');
  assert.equal(outcome.fallback.hash, '#/');
  assert.equal(logged, 'boom');
  const fine = await runScreen(async () => {});
  assert.equal(fine.ok, true);

  const target = {
    listeners: {},
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
  };
  let errors = 0;
  let rejections = 0;
  installErrorHandlers(target, {
    onError: () => { errors += 1; },
    onRejection: () => { rejections += 1; },
  });
  target.listeners.error({ error: { name: 'AbortError' } });
  target.listeners.error({ error: new Error('visible') });
  target.listeners.unhandledrejection({ reason: { name: 'AbortError' } });
  target.listeners.unhandledrejection({ reason: new Error('rejected') });
  assert.equal(errors, 1);
  assert.equal(rejections, 1);
});

test('two same-named Drive files merge into the oldest and keep every record', async () => {
  const older = {
    id: 'file-old',
    key: SESSION_KEY,
    name: 'sessions-2026-12.json',
    createdTime: '2026-12-10T01:00:00.000Z',
  };
  const newer = {
    id: 'file-new',
    key: SESSION_KEY,
    name: 'sessions-2026-12.json',
    createdTime: '2026-12-10T08:00:00.000Z',
  };
  const plan = duplicateGroups([newer, older, { id: 'other', key: 'core/profile.json', createdTime: '2026-12-01T00:00:00.000Z' }]);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].canonical.id, 'file-old');
  assert.deepEqual(plan[0].extras.map((file) => file.id), ['file-new']);

  const docs = {
    'file-old': {
      format: 'phalanx.exercise.sessions',
      version: 1,
      updatedAt: '2026-12-10T01:00:00.000Z',
      records: [{ id: 's1', updatedAt: '2026-12-10T01:00:00.000Z', sets: [{ id: 'set-1', updatedAt: '2026-12-10T01:00:00.000Z', setNumber: 1 }] }],
    },
    'file-new': {
      format: 'phalanx.exercise.sessions',
      version: 1,
      updatedAt: '2026-12-10T08:00:00.000Z',
      records: [{ id: 's2', updatedAt: '2026-12-10T08:00:00.000Z', sets: [{ id: 'set-2', updatedAt: '2026-12-10T08:00:00.000Z', setNumber: 1 }] }],
    },
  };
  const trashed = [];
  const pushed = { id: '', ids: /** @type {string[]} */ ([]) };
  const done = await collapseDuplicateFiles([older, newer], {
    download: async (file) => docs[file.id],
    push: async (file, doc) => {
      pushed.id = file.id;
      pushed.ids = doc.records.map((record) => record.id).sort();
    },
    trash: async (file) => { trashed.push(file.id); },
  });
  assert.deepEqual(pushed.ids, ['s1', 's2']);
  assert.equal(pushed.id, 'file-old');
  assert.deepEqual(trashed, ['file-new']);
  assert.deepEqual(done, ['file-new']);

  trashed.length = 0;
  await assert.rejects(() => collapseDuplicateFiles([older, newer], {
    download: async (file) => docs[file.id],
    push: async () => { throw new Error('upload failed'); },
    trash: async (file) => { trashed.push(file.id); },
  }));
  assert.deepEqual(trashed, []);
});

test('finishing twice and confirming an import twice each save once', async () => {
  resetSaves();
  let writes = 0;
  let doc = { format: 'phalanx.exercise.sessions', version: 1, updatedAt: '2026-12-10T06:00:00.000Z', records: [] };
  const session = {
    id: 'sess-1',
    startedAt: '2026-12-10T06:00:00-05:00',
    updatedAt: '2026-12-10T06:00:00-05:00',
    sets: [{ id: 'set-1', updatedAt: '2026-12-10T06:00:00-05:00', setNumber: 1, deleted: false }],
    deleted: false,
  };
  async function finish() {
    return saveOnce('finish', session.id, async () => {
      writes += 1;
      session.endedAt = '2026-12-10T07:00:00-05:00';
      session.updatedAt = session.endedAt;
      doc = upsertSession(doc, session);
    });
  }
  const first = await finish();
  const second = await finish();
  assert.equal(first.saved, true);
  assert.equal(second.saved, false);
  assert.equal(writes, 1);
  assert.equal(doc.records.length, 1);
  assert.equal(doc.records[0].id, 'sess-1');
  assert.equal(doc.records[0].endedAt, '2026-12-10T07:00:00-05:00');

  resetSaves();
  const parsed = [{ externalKey: 'strong-1', startedAt: '2026-12-10T06:00:00-05:00', name: 'Push' }];
  let imports = 0;
  const key = importSaveKey(parsed);
  await saveOnce('import', key, async () => { imports += 1; });
  await saveOnce('import', key, async () => { imports += 1; });
  assert.equal(imports, 1);
});
