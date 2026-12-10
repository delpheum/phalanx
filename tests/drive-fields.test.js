import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FILE_FIELDS_PARAM,
  LIST_FIELDS_PARAM,
  REVISION_FIELDS_PARAM,
  WRITE_FIELDS_PARAM,
} from '../js/drive.js';
import {
  fakeDriveResponse,
  fileMarker,
  remoteChanged,
  storedDriveMarker,
  unknownDriveFields,
} from '../js/drive-fields.js';

const selections = [
  ['list', LIST_FIELDS_PARAM],
  ['file', FILE_FIELDS_PARAM],
  ['file', WRITE_FIELDS_PARAM],
  ['revision', REVISION_FIELDS_PARAM],
];

test('every Drive fields selection the app sends is accepted by a v3 fake', async () => {
  for (const [scope, fields] of selections) {
    assert.deepEqual(unknownDriveFields(fields, scope), [], fields);
    const response = fakeDriveResponse(`https://www.googleapis.com/drive/v3/files?fields=${encodeURIComponent(fields)}`);
    assert.equal(response.status, 200, fields);
  }
});

test('a fake Drive returns 400 invalidParameter for etag and for If-Match', async () => {
  const response = fakeDriveResponse('https://www.googleapis.com/drive/v3/files?fields=id,etag');
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error.errors[0].reason, 'invalidParameter');
  assert.match(body.error.message, /etag/);

  const precondition = fakeDriveResponse('https://www.googleapis.com/drive/v3/files/file-1?uploadType=media', {
    headers: { 'If-Match': '"abc"' },
  });
  assert.equal(precondition.status, 400);
});

test('the Drive client source does not select etag or send If-Match', () => {
  const source = readFileSync(new URL('../js/drive.js', import.meta.url), 'utf8');
  assert.equal(source.includes('If-Match'), false);
  assert.equal(/fields[^'"\n]*etag/.test(source), false);
  assert.equal(source.includes('etag,'), false);
  assert.equal(source.includes(',etag'), false);
});

test('a stored etag is ignored and a version change forces a merge', () => {
  assert.equal(storedDriveMarker({ etag: '"old"', driveVersion: null }), '');
  assert.equal(remoteChanged('', { version: '4' }), true);
  assert.equal(remoteChanged('v:4', { version: '4' }), false);
  assert.equal(remoteChanged('v:4', { version: '5' }), true);
  assert.equal(fileMarker({ modifiedTime: '2026-12-10T02:00:00.000Z', headRevisionId: 'rev-9' }), 't:2026-12-10T02:00:00.000Z|rev-9');
});
