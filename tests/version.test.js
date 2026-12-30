import assert from 'node:assert/strict';
import test from 'node:test';
import { APP_VERSION, CACHE_NAME, isCurrentAppCache } from '../config.js';
import { ALIAS_MIGRATION_ID } from '../js/migrate.js';

test('0.3.1 replaces any other app cache, including 0.3.0, by exact name', () => {
  assert.equal(APP_VERSION, '0.3.1');
  assert.equal(CACHE_NAME, 'phalanx-0.3.1');
  assert.equal(isCurrentAppCache('phalanx-0.3.1'), true);
  assert.equal(isCurrentAppCache('phalanx-0.3.0'), false);
  assert.equal(isCurrentAppCache('phalanx-0.2.0'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.24'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.23'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.22'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.21'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.20'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.19'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.18'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.17'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.16'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.15'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.14'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.13'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.12'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.11'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.10'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.9'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.1'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.8'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.7'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.6'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.5'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.4'), false);
  assert.equal(isCurrentAppCache('phalanx-1.0.4'), false);
  assert.equal(isCurrentAppCache('phalanx-1.0.3'), false);
  assert.equal(isCurrentAppCache('phalanx-0.1.3'), false);
});

test('the alias migration id is not the app version', () => {
  assert.equal(ALIAS_MIGRATION_ID, '1.0.3');
  assert.notEqual(ALIAS_MIGRATION_ID, APP_VERSION);
});
