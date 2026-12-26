import { TIME_ZONE } from '../config.js';
import { EXERCISES, PLAN_EXERCISES, PLAN_ID, PROFILE_ID, PROGRAM_ID, SETTINGS_ID } from './catalog.js';
import { fullBodyTemplate } from './templates.js';
import { addSeconds, nowIso } from './time.js';

/** Stamp written by installs through 0.1.15. A later edit is newer than this. */
export const PREVIOUS_SEED_AT = '2026-12-09T12:00:00-05:00';
/** Blank defaults are strictly older, so they lose a merge against that seed or any edit. */
export const SEED_AT = '2026-12-08T00:00:00-05:00';

export const FILES = {
  profile: 'core/profile.json',
  settings: 'core/settings.json',
  projects: 'core/projects.json',
  bodyweight: 'core/bodyweight.json',
  exercises: 'exercise/exercises.json',
  programs: 'exercise/programs.json',
  plan: 'exercise/plan.json',
  templates: 'exercise/templates.json',
  pain: 'exercise/pain.json',
  errors: 'errors/log.json',
  nutrition: 'nutrition/reserved.json',
  nutritionLog: 'nutrition/log.json',
};

export function sessionsKey(month) {
  return `exercise/sessions-${month}.json`;
}

/**
 * @param {string} format
 * @param {any[]} records
 * @param {string} [at]
 * @returns {import('../types/phalanx.d.ts').Envelope<any>}
 */
export function envelope(format, records, at = SEED_AT) {
  return {
    format,
    version: 1,
    timezone: TIME_ZONE,
    updatedAt: at,
    records,
  };
}

export function defaultSettings(at = SEED_AT) {
  return {
    id: SETTINGS_ID,
    updatedAt: at,
    units: 'imperial',
    liftUnit: 'lb',
    bodyUnit: 'lb',
    distanceUnit: 'mi',
    barWeightLb: 45,
    platesLb: [45, 35, 25, 10, 5, 2.5],
    weightJumpLb: 5,
    previousMode: 'last',
    previousSource: 'any',
    incompleteSets: 'ask',
    lockCompleted: false,
    confirmDeleteSet: true,
    askUpdateTemplate: true,
    restIncrement: 30,
    restAutoStart: true,
    restVibrate: true,
    restSound: 'beep',
    restMainSec: 150,
    restAccessorySec: 90,
    oneRm: 'epley',
    bodyWeight: null,
    bodyWeightUnit: null,
    timeFormat: '12',
    weekStart: 'monday',
    keepAwake: true,
    theme: 'system',
    bigText: true,
    weatherTown: '',
    weatherRegion: '',
    weatherLat: null,
    weatherLon: null,
    weeklyExportWeek: '',
    calorieTarget: 2200,
    proteinTarget: 160,
    carbTarget: 220,
    fatTarget: 70,
    deleted: false,
  };
}

export function normalizeSettings(settings) {
  const next = { ...defaultSettings(), ...(settings || {}) };
  if (!settings?.liftUnit) next.liftUnit = settings?.units === 'metric' ? 'kg' : 'lb';
  if (!settings?.bodyUnit) next.bodyUnit = next.liftUnit;
  if (settings?.distanceUnit !== 'km' && settings?.distanceUnit !== 'mi') {
    next.distanceUnit = next.liftUnit === 'kg' ? 'km' : 'mi';
  }
  return next;
}

function sampleId(n) {
  return `51000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function sampleSession({ id, start, loads }) {
  const sets = [];
  let cursor = 0;
  let order = 1;
  for (const item of PLAN_EXERCISES) {
    const load = loads[item.exerciseId];
    for (let n = 1; n <= item.sets; n += 1) {
      const at = addSeconds(start, cursor * 180);
      cursor += 1;
      sets.push({
        id: sampleId(id * 100 + order),
        updatedAt: at,
        exerciseId: item.exerciseId,
        setNumber: n,
        order,
        setKind: 'work',
        targetWeight: item.targetWeight,
        targetReps: item.targetReps,
        weight: load,
        reps: item.targetReps,
        weightUnit: 'lb',
        distance: null,
        distanceUnit: null,
        seconds: null,
        notes: '',
        rpe: null,
        completedAt: at,
        skipped: false,
        deleted: false,
      });
      order += 1;
    }
  }
  const end = addSeconds(start, 50 * 60);
  return {
    id: sampleId(id),
    updatedAt: end,
    date: start.slice(0, 10),
    month: start.slice(0, 7),
    name: 'Full Body',
    planId: PLAN_ID,
    startedAt: start,
    endedAt: end,
    durationSec: 50 * 60,
    notes: '',
    checkIn: null,
    cycleWeek: null,
    projectIds: [],
    sample: true,
    source: 'sample',
    restEndsAt: null,
    restAlerted: true,
    sets,
    deleted: false,
  };
}

export function sampleSessions() {
  const loadsA = Object.fromEntries(PLAN_EXERCISES.map((item) => [item.exerciseId, item.targetWeight]));
  const loadsB = { ...loadsA };
  loadsA[PLAN_EXERCISES[0].exerciseId] = 90;
  loadsA[PLAN_EXERCISES[1].exerciseId] = 100;
  loadsB[PLAN_EXERCISES[0].exerciseId] = 95;
  loadsB[PLAN_EXERCISES[1].exerciseId] = 95;
  return [
    sampleSession({ id: 4, start: '2026-12-04T06:05:00-05:00', loads: loadsA }),
    sampleSession({ id: 7, start: '2026-12-07T06:12:00-05:00', loads: loadsB }),
  ];
}

export function seedDocuments(at = SEED_AT) {
  const exercises = EXERCISES.map((exercise) => ({ ...exercise, updatedAt: at }));
  return {
    [FILES.profile]: envelope('phalanx.core.profile', [{
      id: PROFILE_ID,
      updatedAt: at,
      name: '',
      timezone: TIME_ZONE,
      deleted: false,
    }], at),
    [FILES.settings]: envelope('phalanx.core.settings', [defaultSettings(at)], at),
    [FILES.projects]: envelope('phalanx.core.projects', [], at),
    [FILES.bodyweight]: envelope('phalanx.core.bodyweight', [], at),
    [FILES.exercises]: envelope('phalanx.exercise.exercises', exercises, at),
    [FILES.programs]: envelope('phalanx.exercise.programs', [{
      id: PROGRAM_ID,
      updatedAt: at,
      name: 'Full Body',
      active: true,
      days: [],
      startTime: '',
      endTime: '',
      runDays: [],
      bikeDays: [],
      planId: PLAN_ID,
      deleted: false,
    }], at),
    [FILES.templates]: envelope('phalanx.exercise.templates', [fullBodyTemplate(at)], at),
    [FILES.plan]: envelope('phalanx.exercise.plan', [{
      id: PLAN_ID,
      updatedAt: at,
      name: 'Full Body',
      programId: PROGRAM_ID,
      exercises: PLAN_EXERCISES.map((item) => ({ ...item })),
      deleted: false,
    }], at),
    [FILES.pain]: envelope('phalanx.exercise.pain', [], at),
    [FILES.errors]: envelope('phalanx.errors', [], at),
    [FILES.nutrition]: envelope('phalanx.nutrition.reserved', [{
      id: 'reserved',
      updatedAt: at,
      note: 'Reserved for the v0.6 nutrition module. v0.1 does not store food logs.',
      deleted: false,
    }], at),
    [FILES.nutritionLog]: envelope('phalanx.nutrition.log', [], at),
  };
}

export function activePlan(planDoc) {
  const records = planDoc?.records || [];
  return records.find((record) => record && !record.deleted) || null;
}

export function activeProgram(programDoc) {
  const records = programDoc?.records || [];
  return records.find((record) => record && record.active && !record.deleted) || records[0] || null;
}

export function collectSessions(docEntries) {
  const sessions = [];
  for (const entry of docEntries || []) {
    const doc = entry.doc || entry;
    if (doc?.format !== 'phalanx.exercise.sessions') continue;
    for (const record of doc.records || []) sessions.push(record);
  }
  return sessions;
}

export function fileKeyForSession(session) {
  const month = session.month || String(session.date || session.startedAt || '').slice(0, 7);
  return sessionsKey(month);
}

export function upsertSession(doc, session) {
  const records = (doc?.records || []).filter((record) => record.id !== session.id);
  records.push(session);
  records.sort((a, b) => String(a.startedAt || '').localeCompare(String(b.startedAt || '')));
  return {
    format: 'phalanx.exercise.sessions',
    version: 1,
    timezone: TIME_ZONE,
    updatedAt: session.updatedAt || nowIso(),
    records,
  };
}
