import { mergeDocs } from './merge.js';

export const WEEKLY_BACKUP_KEEP = 8;
const DATED = /^\d{4}-\d{2}-\d{2}$/;

/** Dated backup folders beyond the newest `keep`, oldest last. */
export function planRetention(folders, keep = WEEKLY_BACKUP_KEEP) {
  const dated = (folders || []).filter((folder) => folder && DATED.test(folder.name));
  const newestFirst = [...dated].sort((a, b) => String(b.name).localeCompare(String(a.name)) || String(a.id).localeCompare(String(b.id)));
  return newestFirst.slice(keep);
}

/**
 * Upload the snapshot first. Older folders are trashed only after that upload resolves.
 * @param {{ name: string, files: any[], existing: any[], upload: (name: string, files: any[]) => Promise<void>, trash: (folder: any) => Promise<void> }} job
 */
export async function publishWeeklySnapshot(job) {
  await job.upload(job.name, job.files);
  const extras = planRetention([{ name: job.name, id: job.name }, ...(job.existing || []).filter((folder) => folder.name !== job.name)]);
  const trashed = [];
  for (const folder of extras) {
    await job.trash(folder);
    trashed.push(folder.name);
  }
  return { name: job.name, trashed };
}

export function previewBackupFiles(files) {
  return (files || []).map((file) => {
    const records = Array.isArray(file?.doc?.records) ? file.doc.records : [];
    return {
      key: file.key,
      records: records.length,
      tombstones: records.filter((record) => record && record.deleted).length,
    };
  });
}

/** Merge each backup file into the local file. A newer local record is kept. */
export function mergeRestoredFiles(localByKey, backupFiles) {
  const out = {};
  for (const file of backupFiles || []) {
    if (!file?.key || !file.doc) continue;
    const local = localByKey?.[file.key];
    out[file.key] = local ? mergeDocs(local, file.doc).doc : file.doc;
  }
  return out;
}
