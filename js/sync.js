import { exerciseById } from './catalog.js';
import { reportError } from './dialog.js';
import { getToken, silentRenew } from './auth.js';
import {
  appendError,
  clearAll,
  getDoc,
  getMeta,
  getRaw,
  listDocs,
  listQueue,
  putDoc,
  readSettings,
  removeQueueFor,
  saveRecordFile,
  seedIfEmpty,
  setMeta,
} from './db.js';
import {
  downloadJson,
  listDataFiles,
  listFolder,
  listRevisions,
  downloadRevision,
  resetDriveCache,
  trashFile,
  uploadToFolder,
  writeMergedJson,
} from './drive.js';
import { mergeDocs } from './merge.js';
import { collectSessions, FILES } from './model.js';
import { toStrongExerciseName } from './names.js';
import { sessionsToStrongCsv } from './strong-csv.js';
import { nowIso, stampCompact, weekStartKey } from './time.js';

const LIVE = new Set(Object.values(FILES));

export function isLiveKey(key) {
  return LIVE.has(key) || /^exercise\/sessions-\d{4}-\d{2}\.json$/.test(key);
}

let flushing = null;
let timer = 0;
let runToken = 0;

function plain(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Saved on this phone. Sync waits until you are back online.';
  }
  if (error?.status === 401) return 'Google sign-in expired. Sign in again. Workouts stay on this phone.';
  if (error?.status === 403) return 'Google Drive refused the save. Workouts stay on this phone.';
  if (error?.status === 412) return 'The Drive file changed and the retry failed. Workouts stay on this phone.';
  return 'Drive sync did not finish. Workouts stay on this phone.';
}

export async function statusText() {
  const queue = await listQueue();
  const count = queue.length;
  const noun = count === 1 ? 'change' : 'changes';
  if (!navigator.onLine) {
    return count
      ? `Saved on this phone. ${count} ${noun} will sync when you are back online.`
      : 'Saved on this phone. You are offline.';
  }
  if (!getToken()) {
    return count
      ? `Saved on this phone. ${count} ${noun} waiting for Google sign-in.`
      : 'Saved on this phone. Sign in to copy workouts to Google Drive.';
  }
  if (count) return `Saved on this phone. ${count} ${noun} still waiting to sync.`;
  return 'Synced with Google Drive.';
}

export async function paintStatus() {
  const text = await statusText().catch(() => 'Saved on this phone.');
  for (const node of document.querySelectorAll('[data-sync]')) node.textContent = text;
}

export function scheduleSync() {
  paintStatus();
  clearTimeout(timer);
  timer = setTimeout(() => {
    flush().catch(() => {});
  }, 1200);
}

async function pushKey(token, key) {
  const raw = await getRaw(key);
  if (!raw?.doc) {
    await removeQueueFor(key);
    return;
  }
  const written = await writeMergedJson(token, key, raw.doc, { fileId: raw.fileId, etag: raw.etag });
  await putDoc(key, written.doc, {
    dirty: false,
    etag: written.etag || null,
    fileId: written.fileId,
    md5: written.md5 || null,
  });
  await removeQueueFor(key);
}

async function pull(token) {
  const remoteFiles = await listDataFiles(token);
  for (const file of remoteFiles) {
    if (!isLiveKey(file.key)) continue;
    const local = await getRaw(file.key);
    if (local && !local.dirty && local.etag === file.etag) continue;
    const remote = await writeSafeDownload(token, file.id);
    if (!remote) continue;
    if (!local || !local.dirty) {
      await putDoc(file.key, remote, { dirty: false, etag: file.etag, fileId: file.id, md5: file.md5Checksum || null });
    } else {
      const merged = mergeDocs(local.doc, remote).doc;
      await putDoc(file.key, merged, { dirty: true, etag: file.etag, fileId: file.id, md5: file.md5Checksum || null, enqueue: true });
    }
  }
}

async function writeSafeDownload(token, id) {
  try {
    return await downloadJson(token, id);
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
    await appendError('pull', error.detail || error.message);
    return null;
  }
}

export async function flush({ renew = true } = {}) {
  if (flushing) return flushing;
  if (!navigator.onLine || !getToken()) {
    await paintStatus();
    return;
  }
  const mine = ++runToken;
  flushing = (async () => {
    const token = getToken();
    await pull(token);
    const queued = [...new Set((await listQueue()).map((item) => item.key))];
    const docs = await listDocs();
    const missing = docs
      .filter((entry) => entry && !entry.fileId && isLiveKey(entry.key) && !queued.includes(entry.key))
      .map((entry) => entry.key);
    for (const key of [...queued, ...missing]) {
      if (!isLiveKey(key)) {
        await removeQueueFor(key);
        continue;
      }
      await pushKey(token, key);
    }
    await maybeWeeklyExport(token);
    await setMeta('lastError', '');
    await setMeta('lastSync', nowIso());
  })();
  try {
    await flushing;
  } catch (error) {
    if (mine !== runToken) return;
    if (error?.status === 401 && renew) {
      const ok = await silentRenew().catch(() => false);
      if (ok) {
        flushing = null;
        return flush({ renew: false });
      }
    }
    const text = plain(error);
    await setMeta('lastError', text);
    await appendError('sync', `${error?.status || ''} ${error?.detail || error?.message || ''}`);
    reportError(text, 'Drive sync did not finish');
  } finally {
    if (mine === runToken) {
      flushing = null;
      await paintStatus();
      document.dispatchEvent(new CustomEvent('phalanx-sync'));
    }
  }
}

function finishedSessions(docs) {
  return collectSessions(docs.map((entry) => entry.doc ? entry : { doc: entry })).filter((session) => (
    session && !session.deleted && !session.sample && session.endedAt
  ));
}

async function maybeWeeklyExport(token) {
  const settings = await readSettings();
  const week = weekStartKey(new Date(), settings.weekStart || 'monday');
  if (settings.weeklyExportWeek === week) return;
  const sessions = finishedSessions(await listDocs());
  if (!sessions.length) return;
  const csv = await csvFor(sessions);
  await uploadToFolder(token, 'exports', `strong-backup-${week}.csv`, csv, 'text/csv');
  const next = { ...settings, weeklyExportWeek: week, updatedAt: nowIso() };
  await saveRecordFile(FILES.settings, 'phalanx.core.settings', [next]);
  await pushKey(token, FILES.settings);
}

async function csvFor(sessions) {
  const exerciseDoc = await getDoc(FILES.exercises);
  const map = exerciseById(exerciseDoc?.records || []);
  return sessionsToStrongCsv(sessions, {
    nameForSet: (set) => set.strongName || toStrongExerciseName(map.get(set.exerciseId)) || set.exerciseName || 'Exercise',
  });
}

export async function buildExportCsv() {
  return csvFor(finishedSessions(await listDocs()));
}

export async function backupNow() {
  const token = getToken();
  if (!token) throw new Error('Sign in before backing up to Google Drive.');
  if (!navigator.onLine) throw new Error('Connect to the internet so the backup can be saved to Google Drive.');
  const files = {};
  for (const entry of await listDocs()) {
    if (!isLiveKey(entry.key)) continue;
    files[entry.key] = entry.doc;
  }
  const bundle = { format: 'phalanx.backup', version: 1, createdAt: nowIso(), files };
  const name = `backup-${stampCompact()}.json`;
  const saved = await uploadToFolder(token, 'exports', name, JSON.stringify(bundle, null, 2), 'application/json');
  return { name, ...saved };
}

export async function listBackups() {
  const token = getToken();
  if (!token) return [];
  const files = await listFolder(token, 'exports');
  return files
    .filter((file) => file.name.startsWith('backup-') && file.name.endsWith('.json'))
    .sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || '')));
}

export async function restoreBackup(fileId) {
  const token = getToken();
  const { downloadJson } = await import('./drive.js');
  const bundle = await downloadJson(token, fileId);
  if (bundle?.format !== 'phalanx.backup' || !bundle.files) {
    throw new Error('That file is not a Phalanx backup.');
  }
  for (const [key, doc] of Object.entries(bundle.files)) {
    if (!isLiveKey(key) || !doc) continue;
    const local = await getDoc(key);
    const merged = local ? mergeDocs(local, doc).doc : doc;
    await putDoc(key, merged, { dirty: true, enqueue: true });
  }
  await flush();
}

export async function revisionsFor(key) {
  const token = getToken();
  const raw = await getRaw(key);
  if (!token) throw new Error('Sign in to see earlier Drive versions.');
  if (!raw?.fileId) throw new Error('That file is not on Google Drive yet.');
  return { fileId: raw.fileId, revisions: await listRevisions(token, raw.fileId) };
}

export async function restoreRevision(key, revisionId) {
  const token = getToken();
  const raw = await getRaw(key);
  const remote = await downloadRevision(token, raw.fileId, revisionId);
  const local = await getDoc(key);
  const merged = local ? mergeDocs(local, remote).doc : remote;
  await putDoc(key, merged, { dirty: true, enqueue: true });
  await flush();
}

export async function deleteAllData() {
  const backup = await backupNow();
  const token = getToken();
  const files = await listDataFiles(token);
  for (const file of files) {
    if (file.id === backup.fileId) continue;
    await trashFile(token, file.id);
  }
  await clearAll();
  resetDriveCache();
  await seedIfEmpty({ sample: false });
  await setMeta('googleSeen', true);
  return backup;
}

export async function queueLength() {
  return (await listQueue()).length;
}
