/** Drive API v3 File fields. `etag` is not one of them. */
export const FILE_FIELDS = [
  'id',
  'name',
  'mimeType',
  'createdTime',
  'trashed',
  'version',
  'modifiedTime',
  'headRevisionId',
  'md5Checksum',
  'size',
  'parents',
  'appProperties',
];

export const LIST_FIELDS = ['nextPageToken', 'files', ...FILE_FIELDS];

/** Revision resources. `id` and `modifiedTime` are valid; `etag` is not. */
export const REVISION_FIELDS = ['revisions', 'id', 'modifiedTime', 'md5Checksum', 'size'];

const ALLOWED = {
  file: new Set(FILE_FIELDS),
  list: new Set(LIST_FIELDS),
  revision: new Set(REVISION_FIELDS),
};

export const FILE_FIELDS_PARAM = FILE_FIELDS.join(',');
export const LIST_FIELDS_PARAM = `nextPageToken,files(${FILE_FIELDS.join(',')})`;
export const WRITE_FIELDS_PARAM = ['id', 'name', 'version', 'modifiedTime', 'headRevisionId', 'md5Checksum', 'size'].join(',');
export const REVISION_FIELDS_PARAM = 'revisions(id,modifiedTime,md5Checksum,size)';

export function fieldNames(selection) {
  const names = [];
  let token = '';
  for (const char of String(selection || '')) {
    if (char === '(' || char === ')' || char === ',') {
      if (token) names.push(token);
      token = '';
    } else if (char !== ' ') {
      token += char;
    }
  }
  if (token) names.push(token);
  return names;
}

export function unknownDriveFields(selection, scope = 'file') {
  const allowed = ALLOWED[scope] || ALLOWED.file;
  return fieldNames(selection).filter((name) => !allowed.has(name));
}

export function scopeForFields(selection) {
  const names = fieldNames(selection);
  if (names.includes('revisions')) return 'revision';
  if (names.includes('files') || names.includes('nextPageToken')) return 'list';
  return 'file';
}

/** Fake Drive: unknown `fields` names are HTTP 400 invalidParameter, as v3 does for `etag`. */
export function fakeDriveResponse(url, options = {}) {
  const fields = new URL(url, 'https://www.googleapis.com').searchParams.get('fields') || '';
  const headers = options.headers || {};
  if (headers['If-Match'] || headers['If-None-Match']) {
    return json(400, 'If-Match is not a file precondition in Drive v3.', 'invalidParameter');
  }
  if (fields) {
    const unknown = unknownDriveFields(fields, scopeForFields(fields));
    if (unknown.length) {
      return json(400, `Invalid field selection ${unknown[0]}.`, 'invalidParameter');
    }
  }
  return json(200, '', '', {
    id: 'file-1',
    name: 'sessions.json',
    mimeType: 'application/json',
    trashed: false,
    version: '3',
    modifiedTime: '2026-12-10T02:00:00.000Z',
    headRevisionId: 'rev-3',
    md5Checksum: 'abc',
    size: '12',
  });
}

function json(status, message, reason, body) {
  const payload = status === 200
    ? body
    : { error: { code: status, message, errors: [{ message, reason }] } };
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() { return payload; },
    async text() { return JSON.stringify(payload); },
  };
}

/** Marker stored after a sync. Legacy `etag` values are ignored. */
export function fileMarker(file) {
  if (!file || file.version == null || file.version === '') {
    if (file?.modifiedTime || file?.headRevisionId) {
      return `t:${file.modifiedTime || ''}|${file.headRevisionId || ''}`;
    }
    return '';
  }
  return `v:${file.version}`;
}

export function storedDriveMarker(record) {
  if (!record?.driveVersion) return '';
  return String(record.driveVersion);
}

export function remoteChanged(storedMarker, remoteFile) {
  const marker = fileMarker(remoteFile);
  if (!storedMarker || !marker) return true;
  return storedMarker !== marker;
}
