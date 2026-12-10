import { getDoc, getMeta, listDocs, putDoc, setMeta } from './db.js';
import { collectSessions, envelope, FILES } from './model.js';
import { scheduleSync } from './sync.js';
import { nowIso } from './time.js';
import {
  FULL_BODY_TEMPLATE_ID,
  TEMPLATES_FORMAT,
  fullBodyTemplate,
  planHomeWorkoutSeed,
  sameTemplateName,
  starterTemplates,
} from './templates.js';

export const TEMPLATE_STARTERS = '0.1.6';
export const HOME_WORKOUT_SEED = '0.1.10';

export async function readTemplateRecords() {
  const doc = await getDoc(FILES.templates);
  return doc?.records || [];
}

export async function saveTemplateRecords(records) {
  const at = nowIso();
  await putDoc(FILES.templates, envelope(TEMPLATES_FORMAT, records, at), { dirty: true, enqueue: true });
  scheduleSync();
}

export async function ensureStarterTemplates({ once = false } = {}) {
  if (once && (await getMeta('templateStarters')) === TEMPLATE_STARTERS) return [];
  const existing = await readTemplateRecords();
  const added = [];
  let records = existing.map((template) => ({ ...template }));
  const hasFullBody = records.some((template) => template.id === FULL_BODY_TEMPLATE_ID || sameTemplateName(template.name, 'Full Body'));
  if (!hasFullBody) {
    records.push(fullBodyTemplate());
    added.push(records[records.length - 1]);
  }
  const sessions = collectSessions(await listDocs()).filter((session) => session && !session.deleted && !session.sample);
  const starters = starterTemplates({
    sessions,
    existing: records,
    uuid: () => crypto.randomUUID(),
  });
  records = records.concat(starters);
  added.push(...starters);
  if (added.length) await saveTemplateRecords(records);
  if (once) await setMeta('templateStarters', TEMPLATE_STARTERS);
  return added.map((template) => template.name);
}

export async function ensureHomeWorkout() {
  const seeded = (await getMeta('homeWorkoutSeed')) === HOME_WORKOUT_SEED;
  const existing = seeded ? [] : await readTemplateRecords();
  const plan = planHomeWorkoutSeed(existing, { seeded });
  if (plan.added) await saveTemplateRecords(plan.records);
  if (!seeded) await setMeta('homeWorkoutSeed', HOME_WORKOUT_SEED);
  return plan.added;
}
