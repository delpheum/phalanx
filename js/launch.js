import { HOME_WORKOUT_TEMPLATE_ID, homeWorkoutTemplate } from './templates.js';
import { findActive } from './workout-model.js';
import { nowIso } from './time.js';

export function lastFinishedLift(sessions) {
  return (sessions || [])
    .filter((session) => session && !session.deleted && !session.sample && session.endedAt)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0] || null;
}

export function lastUsedTemplate(templates) {
  return (templates || [])
    .filter((template) => template && !template.deleted)
    .slice()
    .sort((a, b) => String(b.lastUsedAt || '').localeCompare(String(a.lastUsedAt || '')))[0] || null;
}

/** @param {{ sessions?: any[], templates?: any[] }} [options] */
export function startWorkoutHash({ sessions, templates } = {}) {
  if (findActive(sessions)) return '#/workout';
  const last = lastUsedTemplate(templates);
  if (last?.id) return `#/workout?template=${encodeURIComponent(last.id)}`;
  return '#/workout?go=1';
}

export function floorTemplate(templates) {
  const live = (templates || []).find((template) => (
    template && !template.deleted && template.id === HOME_WORKOUT_TEMPLATE_ID
  ));
  const base = live || homeWorkoutTemplate();
  return {
    ...base,
    name: '20-min Floor',
    exercises: (base.exercises || []).map((item) => ({
      ...item,
      sets: Math.min(2, Math.max(1, Number(item.sets) || 1)),
    })),
  };
}

/** @param {any} session @param {{ uuid?: () => string, at?: Date }} [options] */
export function repeatSession(session, { uuid, at = new Date() } = {}) {
  if (!session) return null;
  const started = nowIso(at);
  const date = started.slice(0, 10);
  const sets = (session.sets || [])
    .filter((set) => set && !set.deleted)
    .map((set, index) => ({
      ...set,
      id: uuid(),
      updatedAt: started,
      order: index + 1,
      targetWeight: set.weight ?? set.targetWeight ?? null,
      targetReps: set.reps ?? set.targetReps ?? null,
      weight: null,
      reps: null,
      completedAt: null,
      skipped: false,
      deleted: false,
    }));
  return {
    id: uuid(),
    updatedAt: started,
    date,
    month: date.slice(0, 7),
    name: session.name || 'Workout',
    planId: session.planId || null,
    templateId: session.templateId || null,
    startedAt: started,
    endedAt: null,
    durationSec: null,
    notes: '',
    checkIn: null,
    cycleWeek: null,
    projectIds: [],
    sample: false,
    source: 'phalanx',
    restEndsAt: null,
    restAlerted: true,
    sets,
    deleted: false,
  };
}

export function tabForScreen(screen) {
  if (screen === 'home' || screen === 'today') return 'today';
  if (['train', 'workout', 'run', 'bike', 'templates', 'summary', 'pair'].includes(screen)) return 'train';
  if (screen === 'fuel' || screen === 'nutrition') return 'fuel';
  if (['progress', 'week', 'bodyweight'].includes(screen)) return 'progress';
  return '';
}
