import { TIME_ZONE } from '../config.js';
import { clampStoredDoc } from './clock.js';
import { FILES } from './model.js';

/** Storage format written by this app. A higher number is from a newer app. */
export const DATA_VERSION = 1;

export const FUTURE_VERSION_MESSAGE = 'This file was written by a newer Phalanx. Update the app before changing it.';

/** One expected format for each synced file. Session months are matched separately. */
export const FILE_FORMATS = {
  [FILES.profile]: 'phalanx.core.profile',
  [FILES.settings]: 'phalanx.core.settings',
  [FILES.projects]: 'phalanx.core.projects',
  [FILES.bodyweight]: 'phalanx.core.bodyweight',
  [FILES.exercises]: 'phalanx.exercise.exercises',
  [FILES.programs]: 'phalanx.exercise.programs',
  [FILES.plan]: 'phalanx.exercise.plan',
  [FILES.templates]: 'phalanx.exercise.templates',
  [FILES.pain]: 'phalanx.exercise.pain',
  [FILES.errors]: 'phalanx.errors',
  [FILES.nutrition]: 'phalanx.nutrition.reserved',
  [FILES.nutritionLog]: 'phalanx.nutrition.log',
};

const SESSION_KEY = /^exercise\/sessions-\d{4}-\d{2}\.json$/;
const CARDIO_KEY = /^cardio\/(run|bike)-\d{4}-\d{2}\.json$/;

export function formatForKey(key) {
  if (FILE_FORMATS[key]) return FILE_FORMATS[key];
  if (SESSION_KEY.test(String(key || ''))) return 'phalanx.exercise.sessions';
  const cardio = String(key || '').match(CARDIO_KEY);
  if (cardio) return cardio[1] === 'bike' ? 'phalanx.cardio.bike' : 'phalanx.cardio.run';
  return '';
}

export function kindForKey(key) {
  if (key === FILES.settings) return 'settings';
  if (key === FILES.exercises) return 'exercise';
  if (key === FILES.programs) return 'program';
  if (key === FILES.plan || key === FILES.templates) return 'plan';
  if (key === FILES.bodyweight) return 'bodyweight';
  if (formatForKey(key) === 'phalanx.exercise.sessions') return 'session';
  if (CARDIO_KEY.test(String(key || ''))) return 'cardio';
  return 'record';
}

export function isFutureVersion(doc) {
  const version = readVersion(doc?.version);
  return version != null && version > DATA_VERSION;
}

function clone(value) {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value));
}

function readVersion(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value.trim()))) return Number(value.trim());
  return null;
}

function validTime(value) {
  return typeof value === 'string' && value.trim() && Number.isFinite(Date.parse(value));
}

function nonNegative(value) {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' ? value : (typeof value === 'string' ? Number(value.trim()) : Number.NaN);
  if (!Number.isFinite(number) || number < 0) return null;
  return number;
}

function asBool(value) {
  if (value === true || value === false) return value;
  if (value === 'true' || value === 1) return true;
  if (value === 'false' || value === 0 || value == null) return false;
  return false;
}

function stringList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
}

function numberList(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => nonNegative(item)).filter((item) => item != null);
}

/**
 * Normalize one stored document.
 * Repairs null arrays, string numbers, missing deleted flags, and bad nested sets.
 * Skips a record that has no string id or no usable time.
 * A newer format version is returned unchanged and marked read-only.
 */
export function normalizeDoc(key, raw) {
  const skipped = [];
  const expected = formatForKey(key);
  if (isFutureVersion(raw)) {
    return { doc: clone(raw), changed: false, readonly: true, future: true, ok: true, skipped, clamped: [] };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    skipped.push({ id: '', reason: 'file was not a document' });
    return { doc: raw ?? null, changed: false, readonly: true, future: false, ok: false, skipped, clamped: [] };
  }
  if (raw.format && expected && raw.format !== expected) {
    skipped.push({ id: '', reason: 'format does not match this file' });
    return { doc: clone(raw), changed: false, readonly: true, future: false, ok: false, skipped, clamped: [] };
  }
  const version = readVersion(raw.version);
  const doc = {
    ...clone(raw),
    format: expected || raw.format || '',
    version: version == null || version < DATA_VERSION ? DATA_VERSION : version,
    timezone: typeof raw.timezone === 'string' && raw.timezone ? raw.timezone : TIME_ZONE,
    updatedAt: validTime(raw.updatedAt) ? raw.updatedAt : '1970-01-01T00:00:00.000Z',
  };
  const records = Array.isArray(raw.records) ? raw.records : [];
  const kind = kindForKey(key);
  const normalizer = RECORD_NORMALIZERS[kind] || normalizeGenericRecord;
  doc.records = [];
  for (const record of records) {
    const next = normalizer(record, skipped, doc.updatedAt);
    if (next) doc.records.push(next);
  }
  const clocked = clampStoredDoc(doc);
  const stored = clocked.doc;
  const changed = JSON.stringify(stored) !== JSON.stringify(clone(raw));
  return { doc: stored, changed, readonly: false, future: false, ok: true, skipped, clamped: clocked.notes };
}

const RECORD_NORMALIZERS = {
  settings: normalizeSettingsRecord,
  exercise: normalizeExerciseRecord,
  program: normalizeProgramRecord,
  plan: normalizePlanRecord,
  session: normalizeSessionRecord,
  bodyweight: normalizeBodyweightRecord,
  cardio: normalizeCardioRecord,
  record: normalizeGenericRecord,
};

function baseRecord(record, skipped, fallbackTime) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    skipped.push({ id: '', reason: 'record was empty' });
    return null;
  }
  const id = typeof record.id === 'string' ? record.id.trim() : '';
  if (!id) {
    skipped.push({ id: '', reason: 'record had no id' });
    return null;
  }
  const updatedAt = validTime(record.updatedAt) ? record.updatedAt : (validTime(fallbackTime) ? fallbackTime : '');
  if (!updatedAt) {
    skipped.push({ id, reason: 'record had no time' });
    return null;
  }
  return {
    ...clone(record),
    id,
    updatedAt,
    deleted: asBool(record.deleted),
  };
}

function normalizeGenericRecord(record, skipped, fallbackTime) {
  return baseRecord(record, skipped, fallbackTime);
}

function normalizeSettingsRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  for (const field of ['bodyWeight', 'barWeightLb', 'weightJumpLb', 'restMainSec', 'restAccessorySec', 'restIncrement']) {
    if (field in next) next[field] = nonNegative(next[field]);
  }
  if ('platesLb' in record) next.platesLb = numberList(record.platesLb);
  return next;
}

function normalizeExerciseRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  if ('aliases' in record) next.aliases = stringList(record.aliases);
  if ('userAliases' in record) next.userAliases = stringList(record.userAliases);
  if ('restSec' in record) next.restSec = nonNegative(record.restSec);
  return next;
}

function normalizeProgramRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  if ('days' in record) next.days = stringList(record.days);
  if ('runDays' in record) next.runDays = stringList(record.runDays);
  if ('bikeDays' in record) next.bikeDays = stringList(record.bikeDays);
  if (next.startTime != null && typeof next.startTime !== 'string') next.startTime = '';
  if (next.endTime != null && typeof next.endTime !== 'string') next.endTime = '';
  return next;
}

function normalizeBodyweightRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  if ('weight' in next) next.weight = nonNegative(next.weight);
  if (next.unit !== 'kg' && next.unit !== 'lb') next.unit = 'lb';
  if (typeof next.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(next.date)) {
    skipped.push({ id: next.id, reason: 'bodyweight entry had no date' });
    return null;
  }
  return next;
}

function normalizeCardioRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  if (next.kind !== 'run' && next.kind !== 'bike') next.kind = 'run';
  for (const field of ['durationSec', 'distance']) {
    if (field in next) next[field] = nonNegative(next[field]);
  }
  if (typeof next.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(next.date)) {
    const fromStart = String(next.startedAt || '').slice(0, 10);
    next.date = /^\d{4}-\d{2}-\d{2}$/.test(fromStart) ? fromStart : '';
  }
  if (!next.date) {
    skipped.push({ id: next.id, reason: 'cardio session had no date' });
    return null;
  }
  next.month = next.date.slice(0, 7);
  if (typeof next.notes !== 'string') next.notes = '';
  return next;
}

function normalizePlanRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  next.exercises = normalizeExerciseLines(next.exercises, skipped);
  return next;
}

function normalizeSessionRecord(record, skipped, fallbackTime) {
  const next = baseRecord(record, skipped, fallbackTime);
  if (!next) return null;
  next.sets = normalizeSets(next.sets, skipped, next.updatedAt);
  if ('exercises' in next) next.exercises = normalizeExerciseLines(next.exercises, skipped);
  for (const field of ['durationSec']) {
    if (field in next) next[field] = nonNegative(next[field]);
  }
  if ('projectIds' in record && !Array.isArray(record.projectIds)) next.projectIds = [];
  return next;
}

function normalizeExerciseLines(value, skipped) {
  if (!Array.isArray(value)) return [];
  const lines = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      skipped.push({ id: '', reason: 'exercise line was empty' });
      continue;
    }
    const exerciseId = typeof item.exerciseId === 'string' ? item.exerciseId.trim() : '';
    if (!exerciseId) {
      skipped.push({ id: '', reason: 'exercise line had no id' });
      continue;
    }
    const next = { ...clone(item), exerciseId };
    if ('sets' in next && !Array.isArray(next.sets)) next.sets = nonNegative(next.sets);
    for (const field of ['targetWeight', 'targetReps', 'restSec']) {
      if (field in next) next[field] = nonNegative(next[field]);
    }
    lines.push(next);
  }
  return lines;
}

const SET_NUMBERS = ['setNumber', 'order', 'weight', 'reps', 'targetWeight', 'targetReps', 'addedWeight', 'bodyweight', 'distance', 'seconds', 'rpe', 'restSec'];

function normalizeSets(value, skipped, fallbackTime) {
  if (!Array.isArray(value)) return [];
  const sets = [];
  for (const set of value) {
    const next = baseRecord(set, skipped, fallbackTime);
    if (!next) continue;
    for (const field of SET_NUMBERS) {
      if (field in next) next[field] = nonNegative(next[field]);
    }
    sets.push(next);
  }
  return sets;
}
