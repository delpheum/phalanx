import assert from 'node:assert/strict';
import test from 'node:test';
import { clampFutureTime, clockSkew, rememberDriveDate, resetClockForTests } from '../js/clock.js';
import { normalizeDoc } from '../js/normalize.js';
import { requestPersistentStorage, storageLabel } from '../js/persist-storage.js';
import { mergeRestoredFiles, planRetention, previewBackupFiles, publishWeeklySnapshot } from '../js/weekly-backup.js';

const KEY = 'exercise/sessions-2026-12.json';

test('persistent storage is requested only when it is not already kept', async () => {
  const calls = [];
  const granted = await requestPersistentStorage({
    persisted: async () => { calls.push('persisted'); return false; },
    persist: async () => { calls.push('persist'); return true; },
  });
  assert.deepEqual(calls, ['persisted', 'persist']);
  assert.equal(granted.kept, true);
  assert.equal(storageLabel(granted), 'Storage: kept');

  const kept = await requestPersistentStorage({
    persisted: async () => true,
    persist: async () => { throw new Error('should not persist'); },
  });
  assert.equal(kept.kept, true);
  assert.equal(kept.refused, false);

  const refused = await requestPersistentStorage({
    persisted: async () => false,
    persist: async () => false,
  });
  assert.equal(refused.refused, true);
  assert.equal(storageLabel(refused), 'Storage: may be cleared by the phone');

  const broken = await requestPersistentStorage({
    persisted: async () => { throw new Error('nope'); },
    persist: async () => true,
  });
  assert.equal(broken.refused, true);
  assert.equal(broken.kept, false);
});

test('weekly backups keep the newest eight and a restore keeps newer records', async () => {
  const folders = Array.from({ length: 10 }, (_, index) => ({
    id: `id-${index}`,
    name: `2026-12-${String(index + 1).padStart(2, '0')}`,
  }));
  const extras = planRetention(folders);
  assert.deepEqual(extras.map((folder) => folder.name), ['2026-12-02', '2026-12-01']);

  const trashed = [];
  let uploads = 0;
  const done = await publishWeeklySnapshot({
    name: '2026-12-11',
    files: [{ key: KEY, doc: { records: [{ id: 's1', deleted: true }] } }],
    existing: folders,
    upload: async () => { uploads += 1; },
    trash: async (folder) => { trashed.push(folder.name); },
  });
  assert.equal(uploads, 1);
  assert.deepEqual(trashed, ['2026-12-03', '2026-12-02', '2026-12-01']);
  assert.deepEqual(done.trashed, trashed);

  trashed.length = 0;
  await assert.rejects(() => publishWeeklySnapshot({
    name: '2026-12-12',
    files: [],
    existing: folders,
    upload: async () => { throw new Error('incomplete'); },
    trash: async (folder) => { trashed.push(folder.name); },
  }));
  assert.deepEqual(trashed, []);

  const local = {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-10T12:00:00.000Z',
    records: [{ id: 'a', updatedAt: '2026-12-10T12:00:00.000Z', weight: 200, deleted: false, sets: [] }],
  };
  const backup = {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-01T12:00:00.000Z',
    records: [
      { id: 'a', updatedAt: '2026-12-01T12:00:00.000Z', weight: 100, deleted: false, sets: [] },
      { id: 'b', updatedAt: '2026-12-01T12:00:00.000Z', deleted: true },
    ],
  };
  const preview = previewBackupFiles([{ key: KEY, doc: backup }]);
  assert.equal(preview[0].records, 2);
  assert.equal(preview[0].tombstones, 1);
  const restored = mergeRestoredFiles({ [KEY]: local }, [{ key: KEY, doc: backup }]);
  const records = restored[KEY].records;
  assert.equal(records.find((record) => record.id === 'a').weight, 200);
  assert.equal(records.find((record) => record.id === 'b').deleted, true);
});

test('an updatedAt more than a day ahead is clamped, and a skewed Drive clock is used', () => {
  resetClockForTests();
  const now = new Date('2026-12-10T12:00:00.000Z');
  const soon = clampFutureTime('2026-12-10T20:00:00.000Z', now);
  assert.equal(soon.clamped, false);
  const later = clampFutureTime('2026-12-12T12:00:01.000Z', now);
  assert.equal(later.clamped, true);
  assert.equal(later.iso, now.toISOString());

  const mild = clockSkew(now, 'Wed, 10 Dec 2026 12:30:00 GMT');
  assert.equal(mild.skewed, false);
  const node = { hidden: true, textContent: '' };
  const skewed = rememberDriveDate('Wed, 10 Dec 2026 14:30:00 GMT', now, {
    getElementById() { return node; },
  });
  assert.equal(skewed.skewed, true);
  assert.equal(node.hidden, false);
  assert.match(node.textContent, /clock looks wrong/);

  const doc = normalizeDoc(KEY, {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-10T12:00:00.000Z',
    records: [{
      id: 'future-set',
      updatedAt: '2026-12-20T00:00:00.000Z',
      deleted: false,
      sets: [{ id: 'set-future', updatedAt: '2026-12-20T00:00:00.000Z', deleted: false }],
    }],
  });
  assert.equal(doc.clamped.length >= 1, true);
  assert.notEqual(doc.doc.records[0].updatedAt, '2026-12-20T00:00:00.000Z');
  assert.notEqual(doc.doc.records[0].sets[0].updatedAt, '2026-12-20T00:00:00.000Z');
  resetClockForTests();
});
