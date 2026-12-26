import { SETTINGS_ID } from './catalog.js';
import { reportError } from './dialog.js';
import { defaultSettings, fileKeyForSession, FILES, normalizeSettings, sampleSessions, seedDocuments, upsertSession } from './model.js';
import { clampStoredDoc } from './clock.js';
import { FUTURE_VERSION_MESSAGE, isFutureVersion, normalizeDoc } from './normalize.js';
import { nowIso } from './time.js';

const DB_NAME = 'phalanx';
const DB_VERSION = 1;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let opening;

export function openDb() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('docs')) db.createObjectStore('docs', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('queue')) {
        const queue = db.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
        queue.createIndex('byKey', 'key', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

async function done(transaction) {
  await new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('The phone database was interrupted.'));
  });
}

export async function getRaw(key) {
  const db = await openDb();
  return requestToPromise(db.transaction('docs').objectStore('docs').get(key));
}

const futureTold = new Set();
let observing = false;

function noteFutureFile(key) {
  if (!key || futureTold.has(key)) return;
  futureTold.add(key);
  reportError(FUTURE_VERSION_MESSAGE, 'Update Phalanx');
}

async function observeNormalize(key, result) {
  if (result.future) noteFutureFile(key);
  for (const note of result.clamped || []) {
    await appendError('clock', `Clamped ${note.id || 'a record'} updatedAt from ${note.from} to ${note.to}.`);
  }
  if (result.changed && result.ok && !result.readonly && !result.future) {
    await putDoc(key, result.doc, { dirty: true, enqueue: key !== FILES.errors });
  }
  if (observing || !result.skipped.length || key === FILES.errors) return;
  observing = true;
  try {
    for (const skip of result.skipped) {
      const label = skip.id ? skip.id : 'a record';
      await appendError('normalize', `${key}: skipped ${label} (${skip.reason})`);
    }
  } finally {
    observing = false;
  }
}

export async function readStoredDoc(key, doc) {
  if (!doc) return null;
  const result = normalizeDoc(key, doc);
  await observeNormalize(key, result);
  if (!result.ok) return doc;
  return result.doc;
}

export async function getDoc(key) {
  const raw = await getRaw(key);
  if (!raw?.doc) return null;
  return readStoredDoc(key, raw.doc);
}

export async function listDocs() {
  const db = await openDb();
  const rows = await requestToPromise(db.transaction('docs').objectStore('docs').getAll());
  const out = [];
  for (const row of rows || []) {
    if (!row?.doc) {
      out.push(row);
      continue;
    }
    out.push({ ...row, doc: await readStoredDoc(row.key, row.doc) });
  }
  return out;
}

export async function putDoc(key, doc, opts = {}) {
  const db = await openDb();
  const prev = await requestToPromise(db.transaction('docs').objectStore('docs').get(key));
  if (prev?.doc && isFutureVersion(prev.doc) && !isFutureVersion(doc)) {
    noteFutureFile(key);
    return prev;
  }
  const clocked = clampStoredDoc(doc);
  if (clocked.notes.length) {
    doc = clocked.doc;
    for (const note of clocked.notes) {
      await appendError('clock', `Clamped ${note.id || 'a record'} updatedAt from ${note.from} to ${note.to}.`);
    }
  }
  const record = {
    key,
    doc,
    dirty: opts.dirty ?? prev?.dirty ?? false,
    etag: opts.etag === undefined ? (prev?.etag ?? null) : opts.etag,
    driveVersion: opts.driveVersion === undefined ? (prev?.driveVersion ?? null) : opts.driveVersion,
    fileId: opts.fileId === undefined ? (prev?.fileId ?? null) : opts.fileId,
    md5: opts.md5 === undefined ? (prev?.md5 ?? null) : opts.md5,
  };
  const transaction = db.transaction('docs', 'readwrite');
  transaction.objectStore('docs').put(record);
  await done(transaction);
  if (opts.enqueue) await enqueue(key);
  return record;
}

export async function listQueue() {
  const db = await openDb();
  return requestToPromise(db.transaction('queue').objectStore('queue').getAll());
}

export async function enqueue(key) {
  const db = await openDb();
  const existing = await requestToPromise(db.transaction('queue').objectStore('queue').index('byKey').getAll(key));
  if (existing?.length) return existing[0];
  const transaction = db.transaction('queue', 'readwrite');
  transaction.objectStore('queue').add({ key, enqueuedAt: new Date().toISOString() });
  await done(transaction);
  return { key };
}

export async function removeQueueFor(key) {
  const db = await openDb();
  const existing = await requestToPromise(db.transaction('queue').objectStore('queue').index('byKey').getAll(key));
  if (!existing?.length) return;
  const transaction = db.transaction('queue', 'readwrite');
  for (const item of existing) transaction.objectStore('queue').delete(item.id);
  await done(transaction);
}

export async function getMeta(key) {
  const db = await openDb();
  const record = await requestToPromise(db.transaction('meta').objectStore('meta').get(key));
  return record?.value;
}

export async function setMeta(key, value) {
  const db = await openDb();
  const transaction = db.transaction('meta', 'readwrite');
  transaction.objectStore('meta').put({ key, value });
  await done(transaction);
}

export async function clearAll() {
  const db = await openDb();
  const transaction = db.transaction(['docs', 'queue', 'meta'], 'readwrite');
  transaction.objectStore('docs').clear();
  transaction.objectStore('queue').clear();
  transaction.objectStore('meta').clear();
  await done(transaction);
}

export async function seedIfEmpty({ sample = true } = {}) {
  if (await getMeta('seeded')) {
    await ensureMissingDocs();
    return false;
  }
  const docs = seedDocuments();
  let wrote = false;
  for (const [key, doc] of Object.entries(docs)) {
    const existing = await getRaw(key);
    if (existing?.doc) continue;
    await putDoc(key, doc, { dirty: false });
    wrote = true;
  }
  if (sample && wrote && (await getMeta('sampleSessions')) == null) {
    await setMeta('sampleSessions', sampleSessions());
  }
  await setMeta('seeded', true);
  return wrote;
}

/** Existing installs keep their files. A new empty file is added only when that key is missing. */
export async function ensureMissingDocs() {
  const docs = seedDocuments();
  for (const [key, doc] of Object.entries(docs)) {
    const existing = await getRaw(key);
    if (existing?.doc) continue;
    await putDoc(key, doc, { dirty: false });
  }
}

export async function readSettings() {
  const doc = await getDoc(FILES.settings);
  return normalizeSettings(doc?.records?.find((record) => record && record.id === SETTINGS_ID && !record.deleted) || defaultSettings());
}

export async function saveSession(session) {
  const key = fileKeyForSession(session);
  const existing = await getDoc(key);
  const doc = upsertSession(existing, session);
  await putDoc(key, doc, { dirty: true, enqueue: true });
  return doc;
}

export async function saveCardioSession(session) {
  const { cardioFileKey, upsertCardioSession } = await import('./cardio.js');
  const key = cardioFileKey(session);
  const existing = await getDoc(key);
  const doc = upsertCardioSession(existing, session);
  await putDoc(key, doc, { dirty: true, enqueue: true });
  return doc;
}

export async function saveRecordFile(key, format, records) {
  const at = nowIso();
  await putDoc(key, {
    format,
    version: 1,
    timezone: 'America/New_York',
    updatedAt: at,
    records,
  }, { dirty: true, enqueue: true });
}

export async function logFailure(where, error) {
  const message = error?.message || String(error || 'Something went wrong.');
  console.error(where, message);
  try {
    await appendError(where, message);
  } catch {
    // The log itself must not loop.
  }
}

export async function appendError(where, message) {
  try {
    const doc = await getDoc(FILES.errors);
    const records = [...(doc?.records || [])];
    records.push({
      id: crypto.randomUUID(),
      at: nowIso(),
      updatedAt: nowIso(),
      where: String(where || 'app').slice(0, 40),
      message: String(message || '').replace(/ya29\.[0-9A-Za-z\-_]+/g, '[token]').slice(0, 400),
      deleted: false,
    });
    await saveRecordFile(FILES.errors, 'phalanx.errors', records.slice(-50));
  } catch {
    // The error log itself must not take the workout down.
  }
}
