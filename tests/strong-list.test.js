import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EXERCISES, ID } from '../js/catalog.js';
import { classifyPairing } from '../js/names.js';

const lines = readFileSync(new URL('../data/sources/strong-exercises.txt', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

test('every built-in Strong name resolves through an alias at confidence 1', () => {
  assert.equal(lines.length, 253);
  for (const line of lines) {
    const name = line.slice(0, line.lastIndexOf('|')).trim();
    const row = classifyPairing(name, EXERCISES);
    assert.equal(row.status, 'matched', name);
    assert.equal(row.confidence, 1, name);
    assert.ok(row.method === 'exact' || row.method === 'normalized', `${name} ${row.method}`);
    assert.ok(row.exercise?.id, name);
  }
});

test('machine and cable stay on different exercises', () => {
  const lat = classifyPairing('Lat Pulldown (Machine)', EXERCISES);
  const cableLat = classifyPairing('Lat Pulldown (Cable)', EXERCISES);
  assert.equal(lat.exercise.equipment, 'machine');
  assert.equal(cableLat.exercise.id, ID.pulldown);
  assert.notEqual(lat.exercise.id, cableLat.exercise.id);

  const row = classifyPairing('Seated Row (Machine)', EXERCISES);
  const cableRow = classifyPairing('Seated Row (Cable)', EXERCISES);
  assert.equal(row.exercise.equipment, 'machine');
  assert.equal(cableRow.exercise.id, ID.cableRow);
  assert.notEqual(row.exercise.id, cableRow.exercise.id);
});

test('a saved user alias is applied before the built-in list', () => {
  const custom = {
    id: 'user-1',
    name: 'My Curl',
    aliases: [],
    userAliases: ['Bicep Curl (Cable)'],
    equipment: 'cable',
    deleted: false,
  };
  const row = classifyPairing('Bicep Curl (Cable)', [...EXERCISES, custom]);
  assert.equal(row.method, 'user');
  assert.equal(row.confidence, 1);
  assert.equal(row.exercise.id, 'user-1');
});
