import { mergeDocs } from './merge.js';

function createdStamp(file) {
  const time = Date.parse(file?.createdTime || '');
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

/** Groups of same-named files. The canonical file is the oldest createdTime. */
export function duplicateGroups(files) {
  const groups = new Map();
  for (const file of files || []) {
    if (!file?.key || !file?.id) continue;
    const list = groups.get(file.key) || [];
    list.push(file);
    groups.set(file.key, list);
  }
  const dupes = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => createdStamp(a) - createdStamp(b) || String(a.id).localeCompare(String(b.id)));
    dupes.push({ key, canonical: sorted[0], extras: sorted.slice(1) });
  }
  return dupes;
}

/**
 * Merge every copy into the oldest file, push that doc, then trash the extras.
 * Extras are trashed only after the push resolves.
 */
export async function collapseDuplicateFiles(files, io) {
  const trashed = [];
  for (const plan of duplicateGroups(files)) {
    let merged = null;
    for (const file of [plan.canonical, ...plan.extras]) {
      const doc = await io.download(file);
      if (!doc) throw new Error(`Could not read ${plan.key}.`);
      merged = merged ? mergeDocs(merged, doc).doc : doc;
    }
    await io.push(plan.canonical, merged);
    for (const extra of plan.extras) {
      await io.trash(extra);
      trashed.push(extra.id);
    }
    if (io.log) await io.log(plan);
  }
  return trashed;
}
