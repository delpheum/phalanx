import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeDocs, mergeRecordArrays } from '../js/merge.js';

const session = (id, updatedAt, sets) => ({ id, updatedAt, startedAt: updatedAt, sets });
const set = (id, updatedAt, extra) => ({ id, updatedAt, setNumber: extra.setNumber ?? 1, ...extra });

test('merge unions different ids and does not duplicate', () => {
  const merged = mergeRecordArrays(
    [session('a', '2026-12-07T06:00:00-05:00', [])],
    [session('b', '2026-12-08T06:00:00-05:00', []), session('a', '2026-12-07T06:00:00-05:00', [])],
  );
  assert.deepEqual(merged.map((record) => record.id), ['a', 'b']);
});

test('newer updatedAt wins scalars and sets still union by id', () => {
  const local = {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-09T07:00:00-05:00',
    records: [session('s1', '2026-12-09T07:00:00-05:00', [
      set('set-a', '2026-12-09T07:00:00-05:00', { setNumber: 1, weight: 135, weightUnit: 'lb' }),
      set('set-b', '2026-12-09T07:00:00-05:00', { setNumber: 2, weight: 145, weightUnit: 'lb' }),
    ])],
  };
  const remote = {
    format: 'phalanx.exercise.sessions',
    version: 1,
    updatedAt: '2026-12-09T08:00:00-05:00',
    records: [session('s1', '2026-12-09T08:00:00-05:00', [
      set('set-a', '2026-12-09T06:00:00-05:00', { setNumber: 1, weight: 95, weightUnit: 'lb' }),
      set('set-c', '2026-12-09T08:00:00-05:00', { setNumber: 3, weight: 155, weightUnit: 'lb' }),
    ])],
  };
  remote.records[0].notes = 'from drive';
  const { doc, conflicts } = mergeDocs(local, remote);
  assert.deepEqual(conflicts, []);
  assert.equal(doc.records.length, 1);
  assert.equal(doc.records[0].notes, 'from drive');
  const sets = doc.records[0].sets;
  assert.deepEqual(sets.map((item) => item.id), ['set-a', 'set-b', 'set-c']);
  assert.equal(sets.find((item) => item.id === 'set-a').weight, 135);
  assert.equal(sets.find((item) => item.id === 'set-c').weight, 155);
});

test('an equal timestamp keeps the local edit', () => {
  const stamp = '2026-12-09T07:00:00-05:00';
  const { doc } = mergeDocs(
    { format: 'phalanx.core.settings', version: 1, updatedAt: stamp, records: [{ id: 'settings', updatedAt: stamp, units: 'imperial' }] },
    { format: 'phalanx.core.settings', version: 1, updatedAt: stamp, records: [{ id: 'settings', updatedAt: stamp, units: 'metric' }] },
  );
  assert.equal(doc.records[0].units, 'imperial');
});

test('a newer tombstone stays deleted and aliases are unioned', () => {
  const { doc } = mergeDocs(
    {
      format: 'phalanx.exercise.exercises',
      version: 1,
      updatedAt: '2026-12-09T09:00:00-05:00',
      records: [{ id: 'ex', updatedAt: '2026-12-09T09:00:00-05:00', name: 'Barbell Bench Press', aliases: ['Bench Press (Barbell)'], deleted: true }],
    },
    {
      format: 'phalanx.exercise.exercises',
      version: 1,
      updatedAt: '2026-12-08T09:00:00-05:00',
      records: [{ id: 'ex', updatedAt: '2026-12-08T09:00:00-05:00', name: 'Barbell Bench Press', aliases: ['Bench Press'], deleted: false }],
    },
  );
  assert.equal(doc.records[0].deleted, true);
  assert.deepEqual(doc.records[0].aliases.sort(), ['Bench Press', 'Bench Press (Barbell)']);
});

test('missing side is returned as-is', () => {
  const remote = { format: 'phalanx.exercise.sessions', version: 1, updatedAt: '2026-12-01T00:00:00-05:00', records: [{ id: 'only' }] };
  assert.equal(mergeDocs(null, remote).doc.records[0].id, 'only');
  assert.equal(mergeDocs(remote, null).doc.records[0].id, 'only');
});
