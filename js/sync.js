import { exerciseById } from './catalog.js';
import { chooseAction } from './dialog.js';
import { beginSync, forgetOwner, presentMismatch } from './account.js';
import { getToken, revokeToken, signIn, silentRenew, takeForeignBlock } from './auth.js';
import { fileMarker, storedDriveMarker } from './drive-fields.js';
import { explainSyncFailure, retryTransient } from './sync-error.js';
import { etDate, formatDisplayDate, formatDisplayTime, nowIso, stampCompact, weekStartKey } from './time.js';
import {
  appendError,
  clearAll,
  getDoc,
  getMeta,
  getRaw,
  listDocs,
  listQueue,
  logFailure,
  putDoc,
  readSettings,
  removeQueueFor,
  saveRecordFile,
  seedIfEmpty,
  setMeta,
} from './db.js';
import { collapseDuplicateFiles } from './drive-dupes.js';
import { mergeRestoredFiles, previewBackupFiles, publishWeeklySnapshot } from './weekly-backup.js';
import { isFutureVersion, normalizeDoc } from './normalize.js';
import {
  downloadJson,
  ensureChildFolder,
  folderId,
  listChildren,
  listDataFiles,
  listFolder,
  listRevisions,
  downloadRevision,
  resetDriveCache,
  trashFile,
  uploadInto,
  uploadToFolder,
  writeMergedJson,
} from './drive.js';
import { mergeDocs } from './merge.js';
import { collectSessions, FILES } from './model.js';
import { isCardioKey } from './cardio.js';
import { toStrongExerciseName } from './names.js';
import { sessionsToStrongCsv } from './strong-csv.js';
const LIVE = new Set(Object.values(FILES));

export function isLiveKey(key) {
  return LIVE.has(key) || /^exercise\/sessions-\d{4}-\d{2}\.json$/.test(key) || isCardioKey(key);
}

let flushing = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let timer = null;
let runToken = 0;

function failureInfo(error) {
  return explainSyncFailure(error, { online: typeof navigator === 'undefined' || navigator.onLine !== false });
}

let syncDialog = null;
let offeredSignIn = false;

async function showSyncFailure(error) {
  if (typeof document === 'undefined') return 'dismiss';
  if (syncDialog) return syncDialog;
  const info = failureInfo(error);
  const actions = [{ id: 'dismiss', label: 'Dismiss' }];
  if (info.retry) actions.push({ id: 'retry', label: 'Retry', primary: true });
  if (info.signIn) actions.push({ id: 'sign-in', label: 'Sign in', primary: !info.retry });
  syncDialog = chooseAction(document.body, { title: info.title, text: info.text, actions }).finally(() => {
    syncDialog = null;
  });
  return syncDialog;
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

export function lastSyncLabel(iso, mode = '12') {
  if (!iso) return 'Not synced yet.';
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return 'Not synced yet.';
  return `Last synced ${formatDisplayDate(when)} ${formatDisplayTime(iso, mode)}.`;
}

export async function paintStatus() {
  const text = await statusText().catch((error) => {
    logFailure('status', error);
    return 'Saved on this phone.';
  });
  const settings = await readSettings().catch((error) => {
    logFailure('settings', error);
    return {};
  });
  const last = lastSyncLabel(await getMeta('lastSync').catch((error) => {
    logFailure('meta', error);
    return '';
  }), settings.timeFormat || '12');
  if (typeof document === 'undefined') return;
  for (const node of document.querySelectorAll('[data-sync]')) node.textContent = text;
  for (const node of document.querySelectorAll('[data-last-sync]')) node.textContent = last;
}

/** Home lists the workouts a sync just pulled. Leave Settings and a workout alone, and do not steal a field. */
export function shouldRepaintHome(screen, activeTag) {
  if (!['home', 'today', 'train', 'fuel', 'nutrition', 'progress', 'run', 'bike', 'week', 'bodyweight'].includes(screen)) return false;
  return activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && activeTag !== 'SELECT';
}

export function scheduleSync() {
  paintStatus();
  clearTimeout(timer);
  timer = setTimeout(() => {
    flush().catch((error) => logFailure('flush', error));
  }, 1200);
}

function docStamp(raw) {
  return JSON.stringify(raw?.doc ?? null);
}

/** Re-read before a pull write. A local change made during the download is merged, not overwritten. */
export function reconcilePulledDoc(before, fresh, remote) {
  const docChanged = docStamp(before) !== docStamp(fresh);
  const becameDirty = Boolean(fresh?.dirty) && !before?.dirty;
  if (docChanged || becameDirty || before?.dirty) {
    const base = (docChanged || becameDirty ? fresh : (fresh ?? before))?.doc;
    return { doc: mergeDocs(base, remote).doc, dirty: true, enqueue: true };
  }
  return { doc: remote, dirty: false, enqueue: false };
}

/** Re-read before a push write. A local change made during the upload stays queued. */
export function reconcilePushedDoc(before, fresh, uploaded) {
  const docChanged = docStamp(before) !== docStamp(fresh);
  const becameDirty = Boolean(fresh?.dirty) && !before?.dirty;
  if (docChanged || becameDirty) {
    return { doc: mergeDocs(fresh?.doc, uploaded).doc, dirty: true, enqueue: true, dropQueue: false };
  }
  return { doc: uploaded, dirty: false, enqueue: false, dropQueue: true };
}

async function pushKey(token, key) {
  const raw = await getRaw(key);
  if (!raw?.doc) {
    await removeQueueFor(key);
    return;
  }
  if (isFutureVersion(raw.doc)) {
    await removeQueueFor(key);
    return;
  }
  const written = await writeMergedJson(token, key, raw.doc, {
    fileId: raw.fileId,
    driveVersion: storedDriveMarker(raw),
  });
  const fresh = await getRaw(key);
  const next = written.readonly
    ? { doc: written.doc, dirty: false, enqueue: false, dropQueue: true }
    : reconcilePushedDoc(raw, fresh, written.doc);
  await putDoc(key, next.doc, {
    dirty: next.dirty,
    etag: null,
    driveVersion: written.driveVersion || null,
    fileId: written.fileId,
    md5: written.md5 || null,
    enqueue: next.enqueue,
  });
  if (next.dropQueue) await removeQueueFor(key);
}

async function collapseDriveDuplicates(token, files) {
  return collapseDuplicateFiles(files.filter((file) => isLiveKey(file.key)), {
    download: async (file) => {
      const raw = await writeSafeDownload(token, file.id);
      if (!raw) throw new Error(`Could not read ${file.key}.`);
      const norm = normalizeDoc(file.key, raw);
      if (norm.future || !norm.ok) return norm.doc;
      return norm.doc;
    },
    push: async (file, doc) => {
      const written = await writeMergedJson(token, file.key, doc, { fileId: file.id });
      if (written.readonly) throw new Error(`Could not update ${file.key}.`);
    },
    trash: async (file) => trashFile(token, file.id),
    log: async (plan) => {
      await appendError('drive', `Merged ${plan.extras.length + 1} copies of ${plan.key} into one file.`);
    },
  });
}

async function pull(token) {
  const listed = await listDataFiles(token);
  const trashed = new Set(await collapseDriveDuplicates(token, listed));
  const remoteFiles = listed.filter((file) => !trashed.has(file.id));
  for (const file of remoteFiles) {
    if (!isLiveKey(file.key)) continue;
    const before = await getRaw(file.key);
    const remoteMarker = fileMarker(file);
    const localMarker = storedDriveMarker(before);
    if (before && !before.dirty && localMarker && remoteMarker && localMarker === remoteMarker) continue;
    if (isFutureVersion(before?.doc)) continue;
    const downloaded = await writeSafeDownload(token, file.id);
    if (!downloaded) continue;
    const norm = normalizeDoc(file.key, downloaded);
    for (const skip of norm.skipped) {
      await appendError('normalize', `${file.key}: skipped ${skip.id || 'a record'} (${skip.reason})`);
    }
    if (norm.future || !norm.ok) {
      if (norm.future) {
        await putDoc(file.key, norm.doc, {
          dirty: false,
          enqueue: false,
          etag: null,
          driveVersion: remoteMarker || null,
          fileId: file.id,
          md5: file.md5Checksum || null,
        });
      }
      continue;
    }
    const remote = norm.doc;
    const fresh = await getRaw(file.key);
    const next = reconcilePulledDoc(before, fresh, remote);
    if (norm.changed && !next.enqueue) {
      next.dirty = true;
      next.enqueue = true;
    }
    await putDoc(file.key, next.doc, {
      dirty: next.dirty,
      etag: null,
      driveVersion: remoteMarker || null,
      fileId: file.id,
      md5: file.md5Checksum || null,
      enqueue: next.enqueue,
    });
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

async function pendingSync() {
  const queued = await listQueue();
  if (queued.length) return true;
  const docs = await listDocs();
  return docs.some((entry) => entry && !entry.fileId && isLiveKey(entry.key));
}

async function tokenForSync() {
  if (getToken()) return getToken();
  const ok = await silentRenew().catch(() => false);
  return ok ? getToken() : '';
}

export async function flush({ renew = true, promptSignIn = false } = {}) {
  if (flushing) return flushing;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await paintStatus();
    return false;
  }
  if (!getToken()) {
    await paintStatus();
    if (!(await pendingSync())) return false;
    const renewed = await silentRenew().catch(() => false);
    if (!renewed || !getToken()) {
      if (takeForeignBlock()) return false;
      if (promptSignIn || !offeredSignIn) {
        offeredSignIn = true;
        return askToSignIn();
      }
      return false;
    }
  }
  const mine = ++runToken;
  let failure = null;
  flushing = (async () => {
    let token = await tokenForSync();
    if (!token) {
      const error = /** @type {Error & { status: number, reason: string }} */ (new Error('Google sign-in is missing.'));
      error.status = 401;
      error.reason = 'authError';
      throw error;
    }
    const gate = await beginSync(token);
    if (!gate.upload) {
      const error = /** @type {Error & { code: string, owner: unknown }} */ (new Error('This Google account cannot sync this phone.'));
      error.code = 'account-mismatch';
      error.owner = gate.owner;
      if (gate.revoke) await revokeToken();
      throw error;
    }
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
      token = await tokenForSync();
      if (!token) {
        const error = /** @type {Error & { status: number, reason: string }} */ (new Error('Google sign-in expired before the upload finished.'));
        error.status = 401;
        error.reason = 'authError';
        throw error;
      }
      await retryTransient(() => pushKey(token, key));
    }
    token = await tokenForSync();
    if (token) await retryTransient(() => maybeWeeklyExport(token));
    await setMeta('lastError', '');
    await setMeta('lastSync', nowIso());
  })();
  let ok = false;
  try {
    await flushing;
    ok = true;
  } catch (error) {
    if (mine !== runToken) return false;
    if (error?.code === 'account-mismatch') {
      const choice = await presentMismatch(error.owner);
      if (choice === 'sign-in') {
        const signedIn = await signIn().catch(() => false);
        if (signedIn) {
          flushing = null;
          return flush({ renew: false, promptSignIn });
        }
      }
      return false;
    }
    if (error?.status === 401 && renew) {
      const renewed = await silentRenew().catch(() => false);
      if (renewed) {
        flushing = null;
        return flush({ renew: false, promptSignIn });
      }
    }
    failure = error;
    const info = failureInfo(error);
    await setMeta('lastError', info.text);
    await appendError('sync', `${error?.status || ''} ${error?.reason || ''} ${error?.googleMessage || error?.detail || error?.message || ''}`);
  } finally {
    if (mine === runToken) {
      flushing = null;
      await paintStatus();
      if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('phalanx-sync'));
    }
  }
  if (ok) {
    try {
      const { ensureHomeWorkout } = await import('./template-store.js');
      await ensureHomeWorkout();
    } catch (error) {
      const { reportHomeWorkoutFailure } = await import('./template-store.js');
      await reportHomeWorkoutFailure(error);
    }
    return true;
  }
  if (failure && mine === runToken) {
    const choice = await showSyncFailure(failure);
    if (choice === 'sign-in') {
      const ok = await signIn().catch(() => false);
      if (ok) return flush({ renew: false });
    }
    if (choice === 'retry') return flush({ renew: true });
  }
  return false;
}

async function askToSignIn() {
  const choice = await showSyncFailure({
    status: 401,
    reason: 'authError',
    message: 'Sign in to copy workouts to Google Drive.',
    googleMessage: '',
  });
  if (choice === 'sign-in') {
    const ok = await signIn().catch(() => false);
    if (ok) return flush({ renew: false });
  }
  return false;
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
  if (sessions.length) {
    const csv = await csvFor(sessions);
    await retryTransient(() => uploadToFolder(token, 'exports', `strong-backup-${week}.csv`, csv, 'text/csv'));
  }
  const live = (await listDocs()).filter((entry) => entry && isLiveKey(entry.key) && entry.doc);
  if (live.length) {
    await retryTransient(() => saveWeeklySnapshot(token, etDate(new Date()), live.map((entry) => ({
      key: entry.key,
      doc: entry.doc,
    }))));
  } else if (!sessions.length) return;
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

const FOLDER_MIME = 'application/vnd.google-apps.folder';

async function saveWeeklySnapshot(token, dateName, entries) {
  const backupsId = await folderId(token, 'backups');
  const existing = (await listChildren(token, backupsId)).filter((file) => file.mimeType === FOLDER_MIME);
  await publishWeeklySnapshot({
    name: dateName,
    files: entries,
    existing,
    upload: async (name, files) => {
      const datedId = await ensureChildFolder(token, backupsId, name);
      const made = new Map();
      for (const file of files) {
        const slash = String(file.key).indexOf('/');
        const folderName = slash === -1 ? '' : file.key.slice(0, slash);
        const fileName = slash === -1 ? file.key : file.key.slice(slash + 1);
        let parent = datedId;
        if (folderName) {
          parent = made.get(folderName) || await ensureChildFolder(token, datedId, folderName);
          made.set(folderName, parent);
        }
        await uploadInto(token, parent, fileName, JSON.stringify(file.doc, null, 2), 'application/json');
      }
    },
    trash: async (folder) => {
      if (folder.id && folder.id !== folder.name) await trashFile(token, folder.id);
    },
  });
}

async function readBackupTree(token, folderId, prefix = '') {
  const children = await listChildren(token, folderId);
  const files = [];
  for (const child of children) {
    const key = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.mimeType === FOLDER_MIME) {
      files.push(...await readBackupTree(token, child.id, key));
    } else if (String(child.name).endsWith('.json')) {
      files.push({ key, doc: await downloadJson(token, child.id) });
    }
  }
  return files;
}

export async function listWeeklyBackups() {
  const token = getToken();
  if (!token) return [];
  const backupsId = await folderId(token, 'backups');
  const children = await listChildren(token, backupsId);
  return children
    .filter((file) => file.mimeType === FOLDER_MIME && /^\d{4}-\d{2}-\d{2}$/.test(file.name))
    .sort((a, b) => String(b.name).localeCompare(String(a.name)));
}

export async function loadWeeklyBackup(folderId) {
  const token = getToken();
  if (!token) throw new Error('Sign in to see a weekly backup.');
  const files = await readBackupTree(token, folderId);
  return { files, preview: previewBackupFiles(files) };
}

export async function restoreWeeklyBackup(files) {
  const local = {};
  for (const file of files || []) {
    if (!isLiveKey(file.key)) continue;
    local[file.key] = await getDoc(file.key);
  }
  const merged = mergeRestoredFiles(local, (files || []).filter((file) => isLiveKey(file.key)));
  for (const [key, doc] of Object.entries(merged)) {
    const norm = normalizeDoc(key, doc);
    if (norm.future || !norm.ok) throw new Error('That backup could not be restored.');
    await putDoc(key, norm.doc, { dirty: true, enqueue: true });
  }
  await flush();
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
    const norm = normalizeDoc(key, doc);
    if (norm.future) throw new Error('That backup was written by a newer Phalanx. Update the app before restoring it.');
    if (!norm.ok) throw new Error('That backup could not be read.');
    for (const skip of norm.skipped) {
      await appendError('restore', `${key}: skipped ${skip.id || 'a record'} (${skip.reason})`);
    }
    const local = await getDoc(key);
    const merged = local ? mergeDocs(local, norm.doc) : { doc: norm.doc, readonly: false };
    if (merged.readonly) throw new Error('That backup was written by a newer Phalanx. Update the app before restoring it.');
    await putDoc(key, merged.doc, { dirty: true, enqueue: true });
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
  let remote;
  try {
    remote = await downloadRevision(token, raw.fileId, revisionId);
  } catch (error) {
    if (error?.reason === 'json') throw new Error('That Drive version was not valid JSON.');
    throw error;
  }
  const norm = normalizeDoc(key, remote);
  if (norm.future) throw new Error('That version was written by a newer Phalanx. Update the app before restoring it.');
  if (!norm.ok) throw new Error('That Drive version could not be read.');
  const local = await getDoc(key);
  const merged = local ? mergeDocs(local, norm.doc) : { doc: norm.doc, readonly: false };
  if (merged.readonly) throw new Error('That version was written by a newer Phalanx. Update the app before restoring it.');
  await putDoc(key, merged.doc, { dirty: true, enqueue: true });
  await flush();
}

export async function clearOwnerOnSignOut() {
  await forgetOwner();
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
