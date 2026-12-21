import { DRIVE_FOLDER_NAME } from '../config.js';
import { getMeta, setMeta } from './db.js';
import { rememberDriveDate } from './clock.js';
import { DRIVE_MAX_BYTES, driveLimitMessage } from './limits.js';
import { normalizeDoc } from './normalize.js';
import { mergeDocs } from './merge.js';
import { FILE_FIELDS_PARAM, LIST_FIELDS_PARAM, REVISION_FIELDS_PARAM, WRITE_FIELDS_PARAM, fileMarker } from './drive-fields.js';
import { nextOffsetFromRange, parseGoogleError } from './sync-error.js';

export { FILE_FIELDS_PARAM, LIST_FIELDS_PARAM, REVISION_FIELDS_PARAM, WRITE_FIELDS_PARAM } from './drive-fields.js';

const RESUMABLE_AT = 64 * 1024;

const FOLDER = 'application/vnd.google-apps.folder';
const SUBFOLDERS = ['core', 'exercise', 'cardio', 'nutrition', 'exports', 'errors', 'backups'];

let layoutTask = null;

export function resetDriveCache() {
  layoutTask = null;
}

function scrub(text) {
  return String(text || '').replace(/ya29\.[0-9A-Za-z\-_]+/g, '[token]').slice(0, 300);
}

/**
 * @param {number} status
 * @param {string} raw
 * @param {string} fallback
 * @returns {Error & { status: number, detail: string, googleMessage: string, reason: string }}
 */
function driveFailure(status, raw, fallback) {
  const parsed = parseGoogleError(raw);
  const error = /** @type {Error & { status: number, detail: string, googleMessage: string, reason: string }} */ (
    new Error(parsed.message || fallback || 'Drive request failed')
  );
  error.status = status;
  error.detail = scrub(raw);
  error.googleMessage = parsed.message;
  error.reason = parsed.reason;
  return error;
}

async function api(token, url, options = {}) {
  const { timeoutMs = 30000, signal, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(url, {
      ...rest,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(headers || {}),
      },
    });
    rememberDriveDate(response.headers.get('Date'));
    if (!response.ok && response.status !== 308) {
      throw driveFailure(response.status, await response.text().catch((error) => {
        console.error('Drive error body could not be read', error);
        return '';
      }), 'Drive request failed');
    }
    return response;
  } catch (error) {
    if (error?.status) throw error;
    const aborted = error?.name === 'AbortError';
    const wrapped = /** @type {Error & { status: number, reason: string, detail: string }} */ (new Error(aborted
      ? 'The Drive request timed out.'
      : 'The network request to Google Drive failed.'));
    wrapped.status = 0;
    wrapped.reason = aborted ? 'timeout' : 'network';
    wrapped.detail = error?.message || '';
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}

export const ABOUT_USER_FIELDS = 'user(permissionId,emailAddress)';

export async function driveUser(token) {
  const params = new URLSearchParams({ fields: ABOUT_USER_FIELDS });
  const body = await driveJson(token, `https://www.googleapis.com/drive/v3/about?${params}`);
  return body?.user || {};
}

async function driveJson(token, url, options) {
  const response = await api(token, url, options);
  if (response.status === 204) return null;
  return response.json();
}

function listUrl(query) {
  const params = new URLSearchParams({
    q: query,
    fields: LIST_FIELDS_PARAM,
    pageSize: '100',
  });
  return `https://www.googleapis.com/drive/v3/files?${params}`;
}

async function listQuery(token, query) {
  const files = [];
  let pageToken = '';
  do {
    const url = listUrl(query) + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const body = await driveJson(token, url);
    files.push(...(body.files || []));
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return files;
}

async function createFolder(token, name, parentId) {
  const metadata = { name, mimeType: FOLDER };
  if (parentId) metadata.parents = [parentId];
  return driveJson(token, 'https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
}

async function findNamed(token, name, parentId, { folder = false } = {}) {
  const safe = name.replace(/'/g, "\\'");
  const parent = parentId ? `'${parentId}' in parents` : `'root' in parents`;
  const kind = folder ? `mimeType = '${FOLDER}'` : `mimeType != '${FOLDER}'`;
  try {
    const files = await listQuery(token, `name = '${safe}' and ${kind} and trashed = false and ${parent}`);
    return files.find((file) => !file.trashed) || null;
  } catch (error) {
    if (error.status === 401) throw error;
    // drive.file can reject a listing of root. Creating the folder does not need the Picker.
    if (error.status === 400 || error.status === 403 || error.status === 404) return null;
    throw error;
  }
}

async function fileMeta(token, id) {
  return driveJson(token, `https://www.googleapis.com/drive/v3/files/${id}?fields=${FILE_FIELDS_PARAM}`);
}

async function readCappedText(response, what) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > DRIVE_MAX_BYTES) {
    const error = /** @type {Error & { status: number, reason: string }} */ (new Error(driveLimitMessage(what)));
    error.status = 0;
    error.reason = 'too-large';
    throw error;
  }
  const text = await response.text();
  if (byteLength(text) > DRIVE_MAX_BYTES) {
    const error = /** @type {Error & { status: number, reason: string }} */ (new Error(driveLimitMessage(what)));
    error.status = 0;
    error.reason = 'too-large';
    throw error;
  }
  return text;
}

export function parseDriveJson(text, what = 'A Drive file') {
  try {
    return JSON.parse(text);
  } catch {
    const error = /** @type {Error & { status: number, reason: string }} */ (new Error(`${what} was not valid JSON.`));
    error.status = 0;
    error.reason = 'json';
    throw error;
  }
}

export async function downloadJson(token, id) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
  const text = await readCappedText(response, 'That Drive file');
  return parseDriveJson(text, 'A Drive file');
}

export async function downloadText(token, id) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
  return readCappedText(response, 'That Drive file');
}

function multipartBody(metadata, content, mime) {
  const boundary = `phalanx${Math.random().toString(16).slice(2)}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${mime}`,
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

export function byteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

async function startResumable(token, { method, url, metadata, mime, length }) {
  const headers = {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': mime,
    'X-Upload-Content-Length': String(length),
  };
  const response = await api(token, url, {
    method,
    headers,
    body: metadata ? JSON.stringify(metadata) : '',
    timeoutMs: 30000,
  });
  const location = response.headers.get('Location');
  if (!location) {
    const error = /** @type {Error & { status: number, reason: string }} */ (new Error('Drive did not start an upload.'));
    error.status = response.status || 0;
    error.reason = 'uploadStart';
    throw error;
  }
  return location;
}

async function sendResumable(token, location, content, mime, offset = 0, resumes = 0) {
  const bytes = new TextEncoder().encode(content);
  const total = bytes.length;
  const start = Math.min(offset, total);
  const slice = bytes.subarray(start);
  let response;
  try {
    response = await api(token, location, {
      method: 'PUT',
      headers: {
        'Content-Type': mime,
        'Content-Range': total === 0 ? 'bytes */0' : `bytes ${start}-${total - 1}/${total}`,
      },
      body: slice,
      timeoutMs: 90000,
    });
  } catch (caught) {
    const error = /** @type {Error & { status?: number, reason?: string }} */ (caught);
    if (resumes >= 4 || error.status === 401 || error.status === 403) throw error;
    const probe = await fetch(location, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Range': `bytes */${total}`,
      },
    }).catch((error) => {
      console.error('Drive upload status check failed', error);
      return null;
    });
    if (probe?.ok) return probe.json();
    if (probe?.status === 308) {
      return sendResumable(token, location, content, mime, nextOffsetFromRange(probe.headers.get('Range')), resumes + 1);
    }
    throw error;
  }
  if (response.status === 308) {
    if (resumes >= 4) {
      const error = /** @type {Error & { status: number }} */ (new Error('Drive did not accept the rest of the upload.'));
      error.status = 308;
      throw error;
    }
    return sendResumable(token, location, content, mime, nextOffsetFromRange(response.headers.get('Range')), resumes + 1);
  }
  return response.json();
}

async function resumableCreate(token, parentId, name, content, mime) {
  const location = await startResumable(token, {
    method: 'POST',
    url: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=${WRITE_FIELDS_PARAM}`,
    metadata: { name, parents: [parentId], mimeType: mime },
    mime,
    length: byteLength(content),
  });
  return sendResumable(token, location, content, mime);
}

async function resumableUpdate(token, id, content, mime) {
  const location = await startResumable(token, {
    method: 'PATCH',
    url: `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=resumable&fields=${WRITE_FIELDS_PARAM}`,
    metadata: null,
    mime,
    length: byteLength(content),
  });
  return sendResumable(token, location, content, mime);
}

async function createFile(token, parentId, name, content, mime) {
  const existing = await findNamed(token, name, parentId);
  if (existing) return updateFile(token, existing.id, content, mime);
  if (byteLength(content) >= RESUMABLE_AT) return resumableCreate(token, parentId, name, content, mime);
  const packed = multipartBody({ name, parents: [parentId], mimeType: mime }, content, mime);
  return driveJson(token, `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${WRITE_FIELDS_PARAM}`, {
    method: 'POST',
    headers: { 'Content-Type': packed.contentType },
    body: packed.body,
    timeoutMs: 90000,
  });
}

async function updateFile(token, id, content, mime) {
  if (byteLength(content) >= RESUMABLE_AT) return resumableUpdate(token, id, content, mime);
  const headers = { 'Content-Type': mime };
  return driveJson(token, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=${WRITE_FIELDS_PARAM}`, {
    method: 'PATCH',
    headers,
    body: content,
    timeoutMs: 90000,
  });
}

async function ensureLayout(token) {
  if (!layoutTask) {
    layoutTask = buildLayout(token).catch((error) => {
      layoutTask = null;
      throw error;
    });
  }
  return layoutTask;
}

async function buildLayout(token) {
  const cached = await getMeta('driveLayout');
  let rootId = cached?.rootId || '';
  if (rootId) {
    try {
      const meta = await fileMeta(token, rootId);
      if (meta.trashed) rootId = '';
    } catch (error) {
      if (error.status === 404) rootId = '';
      else throw error;
    }
  }
  if (!rootId) {
    const found = await findNamed(token, DRIVE_FOLDER_NAME, null, { folder: true });
    rootId = found ? found.id : (await createFolder(token, DRIVE_FOLDER_NAME)).id;
  }
  const folders = {};
  for (const name of SUBFOLDERS) {
    let id = cached?.folders?.[name] || '';
    if (id) {
      try {
        const meta = await fileMeta(token, id);
        if (meta.trashed || meta.name !== name) id = '';
      } catch (error) {
        if (error.status === 404) id = '';
        else throw error;
      }
    }
    if (!id) {
      const found = await findNamed(token, name, rootId, { folder: true });
      id = found ? found.id : (await createFolder(token, name, rootId)).id;
    }
    folders[name] = id;
  }
  const layout = { rootId, folders };
  await setMeta('driveLayout', layout);
  return layout;
}

function splitKey(key) {
  const index = key.indexOf('/');
  return [key.slice(0, index), key.slice(index + 1)];
}

async function writeContent(token, parentId, name, content, mime, knownId) {
  let existing = null;
  if (knownId) {
    try {
      existing = await fileMeta(token, knownId);
      if (existing.trashed) existing = null;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  if (!existing) existing = await findNamed(token, name, parentId);
  if (!existing) return createFile(token, parentId, name, content, mime);
  return updateFile(token, existing.id, content, mime);
}

function savedMarker(file, fallback = '') {
  return {
    driveVersion: fileMarker(file) || fallback,
    md5: file?.md5Checksum || null,
  };
}

/**
 * Fetch the remote version. If it differs from the marker stored at the last
 * sync, download and merge by id, then write. Drive v3 has no file etag.
 */
function acceptedDriveDoc(key, raw) {
  const norm = normalizeDoc(key, raw);
  if (norm.future || !norm.ok) return { doc: norm.doc, readonly: true };
  const merged = { doc: norm.doc, readonly: false };
  return merged;
}

async function commitUpdate(token, key, fileId, doc, seenMarker) {
  const meta = await fileMeta(token, fileId);
  const marker = fileMarker(meta);
  let body = doc;
  let readonly = false;
  if (!seenMarker || !marker || marker !== seenMarker) {
    const remote = acceptedDriveDoc(key, await downloadJson(token, fileId));
    const merged = mergeDocs(doc, remote.doc);
    body = merged.doc;
    readonly = remote.readonly || merged.readonly;
  }
  if (readonly) {
    return { doc: body, fileId, driveVersion: marker, md5: meta.md5Checksum || null, readonly: true };
  }
  const updated = await updateFile(token, fileId, JSON.stringify(body, null, 2), 'application/json');
  const saved = savedMarker(updated, marker);
  return { doc: body, fileId, driveVersion: saved.driveVersion, md5: saved.md5 || meta.md5Checksum || null, readonly: false };
}

export async function writeMergedJson(token, key, localDoc, known = {}) {
  const layout = await ensureLayout(token);
  const [folder, name] = splitKey(key);
  const parentId = layout.folders[folder];
  if (!parentId) throw new Error('The Phalanx folder on Drive is missing a place for that file.');
  let current = null;
  if (known.fileId) {
    try {
      current = await fileMeta(token, known.fileId);
      if (current.trashed) current = null;
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  if (!current) current = await findNamed(token, name, parentId);
  if (!current) {
    const created = await createFile(token, parentId, name, JSON.stringify(localDoc, null, 2), 'application/json');
    const saved = savedMarker(created);
    return { doc: localDoc, fileId: created.id, driveVersion: saved.driveVersion, md5: saved.md5 };
  }
  const seen = fileMarker(current);
  const stored = known.driveVersion || '';
  if (stored && stored === seen) return commitUpdate(token, key, current.id, localDoc, seen);
  const remote = acceptedDriveDoc(key, await downloadJson(token, current.id));
  const merged = mergeDocs(localDoc, remote.doc);
  if (remote.readonly || merged.readonly) {
    return { doc: merged.doc, fileId: current.id, driveVersion: seen, md5: current.md5Checksum || null, readonly: true };
  }
  const again = await fileMeta(token, current.id);
  return commitUpdate(token, key, current.id, merged.doc, fileMarker(again));
}

export async function ensureChildFolder(token, parentId, name) {
  const found = await findNamed(token, name, parentId, { folder: true });
  if (found) return found.id;
  const created = await createFolder(token, name, parentId);
  return created.id;
}

export async function uploadInto(token, parentId, name, content, mime) {
  return writeContent(token, parentId, name, content, mime);
}

export async function listChildren(token, parentId) {
  return listQuery(token, `'${parentId}' in parents and trashed = false`);
}

export async function uploadToFolder(token, folder, filename, content, mime) {
  const layout = await ensureLayout(token);
  const saved = await writeContent(token, layout.folders[folder], filename, content, mime);
  const marker = savedMarker(saved);
  return { fileId: saved.id, driveVersion: marker.driveVersion, md5: marker.md5 };
}

export async function folderId(token, name) {
  const layout = await ensureLayout(token);
  return layout.folders[name];
}

export async function listFolder(token, folder) {
  const layout = await ensureLayout(token);
  return listQuery(token, `'${layout.folders[folder]}' in parents and trashed = false`);
}

export async function listRevisions(token, fileId) {
  const body = await driveJson(token, `https://www.googleapis.com/drive/v3/files/${fileId}/revisions?fields=${REVISION_FIELDS_PARAM}&pageSize=20`);
  return body.revisions || [];
}

export async function downloadRevision(token, fileId, revisionId) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${fileId}/revisions/${revisionId}?alt=media`);
  return parseDriveJson(await readCappedText(response, 'That Drive version'), 'That Drive version');
}

export async function trashFile(token, fileId) {
  await driveJson(token, `https://www.googleapis.com/drive/v3/files/${fileId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

export async function listDataFiles(token) {
  const layout = await ensureLayout(token);
  const files = [];
  for (const [folder, id] of Object.entries(layout.folders)) {
    const children = await listQuery(token, `'${id}' in parents and trashed = false`);
    for (const child of children) {
      if (child.mimeType === FOLDER) continue;
      files.push({ ...child, folder, key: `${folder}/${child.name}` });
    }
  }
  return files;
}
