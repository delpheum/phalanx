import { appendError, getDoc, getMeta, listDocs, putDoc, setMeta } from './db.js';
import { reportError } from './dialog.js';
import { collectSessions, envelope, FILES } from './model.js';
import { scheduleSync } from './sync.js';
import { nowIso } from './time.js';
import {
  FULL_BODY_TEMPLATE_ID,
  HOME_WORKOUT_TEMPLATE_ID,
  TEMPLATES_FORMAT,
  fullBodyTemplate,
  planHomeWorkoutSeed,
  sameTemplateName,
  starterTemplates,
} from './templates.js';

export const TEMPLATE_STARTERS = '0.1.6';
export const HOME_WORKOUT_SEED = '0.1.11';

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

function homeWorkoutStored(records) {
  return (records || []).find((template) => template && template.id === HOME_WORKOUT_TEMPLATE_ID && !template.deleted) || null;
}

export async function ensureHomeWorkout(io = {}) {
  const readRecords = io.readRecords || readTemplateRecords;
  const saveRecords = io.saveRecords || saveTemplateRecords;
  const setFlag = io.setFlag || ((value) => setMeta('homeWorkoutSeed', value));
  const existing = await readRecords();
  const plan = planHomeWorkoutSeed(existing);
  if (!plan.added) {
    const named = existing.some((template) => template && !template.deleted && sameTemplateName(template.name, 'Home Workout'));
    if (existing.some((template) => template && template.id === HOME_WORKOUT_TEMPLATE_ID) || named) {
      await setFlag(HOME_WORKOUT_SEED);
    }
    return null;
  }
  await saveRecords(plan.records);
  const confirmed = homeWorkoutStored(await readRecords());
  if (!confirmed) {
    throw new Error('Home Workout was saved but it is not in the template file.');
  }
  await setFlag(HOME_WORKOUT_SEED);
  return confirmed;
}

export async function reportHomeWorkoutFailure(error) {
  const message = error?.message || 'Home Workout could not be added.';
  await appendError('home-workout', message);
  reportError(message, 'Home Workout was not added');
}
