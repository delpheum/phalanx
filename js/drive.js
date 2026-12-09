import { DRIVE_FOLDER_NAME } from '../config.js';
import { getMeta, setMeta } from './db.js';
import { mergeDocs } from './merge.js';
import { nextOffsetFromRange, parseGoogleError } from './sync-error.js';

const RESUMABLE_AT = 64 * 1024;

const FOLDER = 'application/vnd.google-apps.folder';
const SUBFOLDERS = ['core', 'exercise', 'nutrition', 'exports', 'errors'];

let layoutTask = null;

export function resetDriveCache() {
  layoutTask = null;
}

function scrub(text) {
  return String(text || '').replace(/ya29\.[0-9A-Za-z\-_]+/g, '[token]').slice(0, 300);
}

function driveFailure(status, raw, fallback) {
  const parsed = parseGoogleError(raw);
  const error = new Error(parsed.message || fallback || 'Drive request failed');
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
    if (!response.ok && response.status !== 308) {
      throw driveFailure(response.status, await response.text().catch(() => ''), 'Drive request failed');
    }
    return response;
  } catch (error) {
    if (error?.status) throw error;
    const aborted = error?.name === 'AbortError';
    const wrapped = new Error(aborted
      ? 'The Drive request timed out.'
      : 'The network request to Google Drive failed.');
    wrapped.status = 0;
    wrapped.reason = aborted ? 'timeout' : 'network';
    wrapped.detail = error?.message || '';
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
}

async function driveJson(token, url, options) {
  const response = await api(token, url, options);
  if (response.status === 204) return null;
  return response.json();
}

function listUrl(query) {
  const params = new URLSearchParams({
    q: query,
    fields: 'nextPageToken,files(id,name,mimeType,etag,md5Checksum,modifiedTime,trashed)',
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
  return driveJson(token, `https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,mimeType,etag,md5Checksum,modifiedTime,trashed`);
}

export async function downloadJson(token, id) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error('A Drive file was not valid JSON.');
    error.status = 0;
    throw error;
  }
}

export async function downloadText(token, id) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
  return response.text();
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

async function startResumable(token, { method, url, metadata, mime, length, etag }) {
  const headers = {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': mime,
    'X-Upload-Content-Length': String(length),
  };
  if (etag) headers['If-Match'] = etag;
  const response = await api(token, url, {
    method,
    headers,
    body: metadata ? JSON.stringify(metadata) : '',
    timeoutMs: 30000,
  });
  const location = response.headers.get('Location');
  if (!location) {
    const error = new Error('Drive did not start an upload.');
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
  } catch (error) {
    if (resumes >= 4 || error.status === 401 || error.status === 403) throw error;
    const probe = await fetch(location, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Range': `bytes */${total}`,
      },
    }).catch(() => null);
    if (probe?.ok) return probe.json();
    if (probe?.status === 308) {
      return sendResumable(token, location, content, mime, nextOffsetFromRange(probe.headers.get('Range')), resumes + 1);
    }
    throw error;
  }
  if (response.status === 308) {
    if (resumes >= 4) {
      const error = new Error('Drive did not accept the rest of the upload.');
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
    url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,etag,md5Checksum',
    metadata: { name, parents: [parentId], mimeType: mime },
    mime,
    length: byteLength(content),
  });
  return sendResumable(token, location, content, mime);
}

async function resumableUpdate(token, id, content, mime, etag) {
  const location = await startResumable(token, {
    method: 'PATCH',
    url: `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=resumable&fields=id,etag,md5Checksum`,
    metadata: null,
    mime,
    length: byteLength(content),
    etag,
  });
  return sendResumable(token, location, content, mime);
}

async function createFile(token, parentId, name, content, mime) {
  if (byteLength(content) >= RESUMABLE_AT) return resumableCreate(token, parentId, name, content, mime);
  const packed = multipartBody({ name, parents: [parentId], mimeType: mime }, content, mime);
  return driveJson(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,etag,md5Checksum', {
    method: 'POST',
    headers: { 'Content-Type': packed.contentType },
    body: packed.body,
    timeoutMs: 90000,
  });
}

async function updateFile(token, id, content, mime, etag) {
  if (byteLength(content) >= RESUMABLE_AT) return resumableUpdate(token, id, content, mime, etag);
  const headers = { 'Content-Type': mime };
  if (etag) headers['If-Match'] = etag;
  return driveJson(token, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=id,etag,md5Checksum`, {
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
  try {
    return await updateFile(token, existing.id, content, mime, existing.etag);
  } catch (error) {
    if (error.status !== 412) throw error;
    const again = await fileMeta(token, existing.id);
    return updateFile(token, existing.id, content, mime, again.etag);
  }
}

async function putMerged(token, fileId, localDoc, etag) {
  try {
    const updated = await updateFile(token, fileId, JSON.stringify(localDoc, null, 2), 'application/json', etag);
    return { doc: localDoc, fileId, etag: updated.etag, md5: updated.md5Checksum };
  } catch (error) {
    if (error.status !== 412) throw error;
    const latest = await downloadJson(token, fileId);
    const merged = mergeDocs(localDoc, latest).doc;
    const meta = await fileMeta(token, fileId);
    const updated = await updateFile(token, fileId, JSON.stringify(merged, null, 2), 'application/json', meta.etag);
    return { doc: merged, fileId, etag: updated.etag, md5: updated.md5Checksum };
  }
}

/**
 * Check the Drive file, merge by id when it changed, then write.
 * An unchanged etag means the phone copy already includes the last remote version.
 */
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
    return { doc: localDoc, fileId: created.id, etag: created.etag, md5: created.md5Checksum };
  }
  if (known.etag && current.etag === known.etag) return putMerged(token, current.id, localDoc, current.etag);
  const remote = await downloadJson(token, current.id);
  const merged = mergeDocs(localDoc, remote).doc;
  const meta = await fileMeta(token, current.id);
  return putMerged(token, current.id, merged, meta.etag || current.etag);
}

export async function uploadToFolder(token, folder, filename, content, mime) {
  const layout = await ensureLayout(token);
  const saved = await writeContent(token, layout.folders[folder], filename, content, mime);
  return { fileId: saved.id, etag: saved.etag, md5: saved.md5Checksum };
}

export async function listFolder(token, folder) {
  const layout = await ensureLayout(token);
  return listQuery(token, `'${layout.folders[folder]}' in parents and trashed = false`);
}

export async function listRevisions(token, fileId) {
  const body = await driveJson(token, `https://www.googleapis.com/drive/v3/files/${fileId}/revisions?fields=revisions(id,modifiedTime)&pageSize=20`);
  return body.revisions || [];
}

export async function downloadRevision(token, fileId, revisionId) {
  const response = await api(token, `https://www.googleapis.com/drive/v3/files/${fileId}/revisions/${revisionId}?alt=media`);
  return JSON.parse(await response.text());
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
