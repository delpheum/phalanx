import { etDate, etWeekday, weekStartKey } from './time.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT = {
  sunday: 'Sun',
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
};

export function weekdayOrder(weekStartsOn = 'monday') {
  if (weekStartsOn === 'sunday') return [...WEEKDAYS];
  return [...WEEKDAYS.slice(1), 'sunday'];
}

export function addDays(ymd, days) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function weekDates(weekStart) {
  return Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
}

function sessionDate(session) {
  return String(session?.date || session?.startedAt || '').slice(0, 10);
}

function finishedLift(session) {
  return Boolean(session && !session.deleted && session.endedAt);
}

/**
 * One row per day of the current week: planned lift/run/bike against completed sessions.
 */
/**
 * @param {{ program?: any, liftSessions?: any[], cardioSessions?: any[], weekStart?: string, weekStartsOn?: string, today?: string }} [options]
 */
export function weekPlanView({
  program,
  liftSessions = [],
  cardioSessions = [],
  weekStart,
  weekStartsOn = 'monday',
  today = etDate(new Date()),
} = {}) {
  const start = weekStart || weekStartKey(new Date(), weekStartsOn);
  const dates = weekDates(start);
  const order = weekdayOrder(weekStartsOn);
  const liftDays = new Set(program?.days || []);
  const runDays = new Set(program?.runDays || []);
  const bikeDays = new Set(program?.bikeDays || []);
  return dates.map((date, index) => {
    const weekday = order[index];
    const lifts = (liftSessions || []).filter((session) => finishedLift(session) && sessionDate(session) === date);
    const runs = (cardioSessions || []).filter((session) => session && !session.deleted && session.kind === 'run' && sessionDate(session) === date);
    const bikes = (cardioSessions || []).filter((session) => session && !session.deleted && session.kind === 'bike' && sessionDate(session) === date);
    return {
      date,
      weekday,
      short: SHORT[weekday] || weekday,
      today: date === today,
      plannedLift: liftDays.has(weekday),
      plannedRun: runDays.has(weekday),
      plannedBike: bikeDays.has(weekday),
      lifts,
      runs,
      bikes,
      liftDone: lifts.length > 0,
      runDone: runs.length > 0,
      bikeDone: bikes.length > 0,
    };
  });
}

function workSets(session, exerciseId) {
  return (session?.sets || []).filter((set) => (
    set
    && !set.deleted
    && !set.skipped
    && set.completedAt
    && set.exerciseId === exerciseId
    && (set.setKind || 'work') === 'work'
  ));
}

/**
 * Simple next-target hint from the latest finished session that included the lift.
 * Hitting every target rep suggests the next jump. Missing reps keeps the same load.
 */
/**
 * @param {{ planExercises?: any[], sessions?: any[], exerciseFor?: (id: string) => any, jump?: number, unit?: string }} [options]
 */
export function progressionHints({
  planExercises = [],
  sessions = [],
  exerciseFor,
  jump = 5,
  unit = 'lb',
} = {}) {
  const finished = (sessions || [])
    .filter((session) => finishedLift(session) && !session.sample)
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
  const hints = [];
  for (const item of planExercises || []) {
    const exerciseId = item.exerciseId;
    const name = exerciseFor?.(exerciseId)?.name || item.name || 'Exercise';
    const last = finished.find((session) => workSets(session, exerciseId).length);
    if (!last) {
      hints.push({
        exerciseId,
        name,
        text: `${name}: no finished sets yet. Start from the template target.`,
      });
      continue;
    }
    const sets = workSets(last, exerciseId);
    const targetReps = Number(item.targetReps) || Number(sets[0]?.targetReps) || 0;
    const loads = sets.map((set) => Number(set.weight)).filter((value) => Number.isFinite(value));
    const reps = sets.map((set) => Number(set.reps)).filter((value) => Number.isFinite(value));
    const load = loads.length ? Math.max(...loads) : (item.targetWeight ?? null);
    const hit = targetReps > 0 && reps.length === sets.length && reps.every((value) => value >= targetReps);
    const loadText = load == null ? 'bodyweight or open load' : `${load} ${sets[0]?.weightUnit || unit}`;
    const repText = reps.length ? `${Math.min(...reps)}–${Math.max(...reps)} reps` : 'no reps logged';
    if (hit && load != null) {
      const next = Math.round((load + Number(jump || 5)) * 10) / 10;
      hints.push({
        exerciseId,
        name,
        text: `${name}: last time ${loadText} for ${targetReps} reps. Next target ${next} ${sets[0]?.weightUnit || unit}.`,
      });
    } else {
      hints.push({
        exerciseId,
        name,
        text: `${name}: last time ${loadText}, ${repText}. Stay at that load and aim for ${targetReps || 'the'} target reps.`,
      });
    }
  }
  return hints;
}

export function cardioProgressionHint(sessions, kind) {
  const last = liveLast(sessions, kind);
  if (!last) return kind === 'bike' ? 'No bike sessions yet. Log one to get a duration hint.' : 'No runs yet. Log one to get a duration hint.';
  const minutes = Math.max(1, Math.round(Number(last.durationSec) / 60));
  const next = minutes + 5;
  const label = kind === 'bike' ? 'Ride' : 'Run';
  return `${label}: last session ${minutes} min. Next time, try ${next} min at a similar effort.`;
}

function liveLast(sessions, kind) {
  return (sessions || [])
    .filter((session) => session && !session.deleted && session.kind === kind && session.durationSec > 0)
    .sort((a, b) => String(b.startedAt || b.date || '').localeCompare(String(a.startedAt || a.date || '')))[0] || null;
}

export function toggleDay(list, day) {
  const set = new Set(list || []);
  if (set.has(day)) set.delete(day);
  else set.add(day);
  return WEEKDAYS.filter((name) => set.has(name));
}

export function todayWeekday(date = new Date()) {
  return etWeekday(date);
}
