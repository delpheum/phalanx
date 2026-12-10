/** Strong CSV import. Checked before the file is parsed. */
export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 100_000;

/** Drive file bodies, including backups and older revisions. */
export const DRIVE_MAX_BYTES = 32 * 1024 * 1024;

/** How many data rows to read before giving the UI a turn. */
export const PARSE_YIELD_ROWS = 2000;

export function byteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).length;
}

export function countNewlines(text) {
  const value = String(text ?? '');
  let rows = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) === 10) rows += 1;
  }
  return rows;
}

export function importLimitMessage({ bytes = 0, rows = 0 } = {}) {
  if (bytes > IMPORT_MAX_BYTES) {
    return 'This file is too large. Phalanx can import a Strong file up to 10 MB.';
  }
  if (rows > IMPORT_MAX_ROWS) {
    return 'This file has too many rows. Phalanx can import up to 100,000 rows.';
  }
  return '';
}

export function driveLimitMessage(what = 'That Drive file') {
  return `${what} is too large to open.`;
}
