import assert from 'node:assert/strict';
import test from 'node:test';
import { PROFILE_ID, PROGRAM_ID, SETTINGS_ID } from '../js/catalog.js';
import { mergeDocs } from '../js/merge.js';
import {
  FILES,
  PREVIOUS_SEED_AT,
  SEED_AT,
  defaultSettings,
  normalizeSettings,
  seedDocuments,
} from '../js/model.js';
import { compareTime } from '../js/time.js';

test('a blank seed loses to a profile, schedule, and location saved at the previous seed time', () => {
  assert.ok(compareTime(SEED_AT, PREVIOUS_SEED_AT) < 0);
  const seed = seedDocuments();
  const profile = seed[FILES.profile].records[0];
  const program = seed[FILES.programs].records[0];
  const settings = seed[FILES.settings].records[0];
  assert.equal(profile.name, '');
  assert.equal(profile.updatedAt, SEED_AT);
  assert.deepEqual(program.days, []);
  assert.equal(program.startTime, '');
  assert.equal(program.endTime, '');
  assert.equal(program.updatedAt, SEED_AT);
  assert.equal(settings.weatherTown, '');
  assert.equal(settings.weatherRegion, '');
  assert.equal(settings.weatherLat, null);
  assert.equal(settings.weatherLon, null);
  assert.equal(settings.updatedAt, SEED_AT);
  assert.equal(defaultSettings().weatherTown, '');

  const savedAt = PREVIOUS_SEED_AT;
  const savedProfile = {
    format: 'phalanx.core.profile',
    version: 1,
    updatedAt: savedAt,
    records: [{
      id: PROFILE_ID,
      updatedAt: savedAt,
      name: 'Ada',
      timezone: 'America/New_York',
      deleted: false,
    }],
  };
  const savedProgram = {
    format: 'phalanx.exercise.programs',
    version: 1,
    updatedAt: savedAt,
    records: [{
      id: PROGRAM_ID,
      updatedAt: savedAt,
      name: 'Full Body',
      active: true,
      days: ['tuesday', 'thursday'],
      startTime: '12:00',
      endTime: '13:00',
      deleted: false,
    }],
  };
  const savedSettings = {
    format: 'phalanx.core.settings',
    version: 1,
    updatedAt: savedAt,
    records: [{
      id: SETTINGS_ID,
      updatedAt: savedAt,
      weatherTown: 'Springfield, IL',
      weatherRegion: 'IL',
      weatherLat: 39.7817,
      weatherLon: -89.6501,
      units: 'imperial',
      deleted: false,
    }],
  };

  function kept(local, remote) {
    const doc = mergeDocs(local, remote).doc;
    return doc.records[0];
  }

  for (const [local, remote] of [[seed[FILES.profile], savedProfile], [savedProfile, seed[FILES.profile]]]) {
    assert.equal(kept(local, remote).name, 'Ada');
  }
  for (const [local, remote] of [[seed[FILES.programs], savedProgram], [savedProgram, seed[FILES.programs]]]) {
    const record = kept(local, remote);
    assert.deepEqual(record.days, ['tuesday', 'thursday']);
    assert.equal(record.startTime, '12:00');
    assert.equal(record.endTime, '13:00');
  }
  for (const [local, remote] of [[seed[FILES.settings], savedSettings], [savedSettings, seed[FILES.settings]]]) {
    const record = kept(local, remote);
    assert.equal(record.weatherTown, 'Springfield, IL');
    assert.equal(record.weatherRegion, 'IL');
    assert.equal(record.weatherLat, 39.7817);
    assert.equal(record.weatherLon, -89.6501);
  }

  const readBack = normalizeSettings(savedSettings.records[0]);
  assert.equal(readBack.weatherTown, 'Springfield, IL');
  assert.equal(readBack.weatherLat, 39.7817);
  assert.equal(readBack.weatherLon, -89.6501);
  assert.equal(readBack.units, 'imperial');
});
