import { DRIVE_FOLDER_NAME } from '../config.js';
import { getMeta, setMeta } from './db.js';
import { mergeDocs } from './merge.js';

const FOLDER = 'application/vnd.google-apps.folder';
const SUBFOLDERS = ['core', 'exercise', 'nutrition', 'exports', 'errors'];

let layoutTask = null;

export function resetDriveCache() {
  layoutTask = null;
}

function scrub(text) {
  return String(text || '').replace(/ya29\.[0-9A-Za-z\-_]+/g, '[token]').slice(0, 300);
}

async function api(token, url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const error = new Error('Drive request failed');
    error.status = response.status;
    error.detail = scrub(await response.text().catch(() => ''));
    throw error;
  }
  return response;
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

async function findNamed(token, name, parentId) {
  const safe = name.replace(/'/g, "\\'");
  const parent = parentId ? ` and '${parentId}' in parents` : " and 'root' in parents";
  const files = await listQuery(token, `name = '${safe}' and trashed = false${parent}`);
  return files[0] || null;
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

async function createFile(token, parentId, name, content, mime) {
  const packed = multipartBody({ name, parents: [parentId], mimeType: mime }, content, mime);
  return driveJson(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,etag,md5Checksum', {
    method: 'POST',
    headers: { 'Content-Type': packed.contentType },
    body: packed.body,
  });
}

async function updateFile(token, id, content, mime, etag) {
  const headers = { 'Content-Type': mime };
  if (etag) headers['If-Match'] = etag;
  return driveJson(token, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=id,etag,md5Checksum`, {
    method: 'PATCH',
    headers,
    body: content,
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
    const found = await findNamed(token, DRIVE_FOLDER_NAME, null);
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
      const found = await findNamed(token, name, rootId);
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
