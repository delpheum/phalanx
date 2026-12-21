import { convertWeight } from './units.js';
import { compareTime } from './time.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function liveBodyweightEntries(records) {
  return (records || []).filter((record) => record && !record.deleted && DATE.test(String(record.date || '')) && Number(record.weight) > 0);
}

function byDateThenUpdated(a, b) {
  const dateCmp = String(a.date).localeCompare(String(b.date));
  if (dateCmp) return dateCmp;
  return compareTime(a.updatedAt, b.updatedAt);
}

/**
 * Body weight for a workout date:
 * 1. An entry on that same date (later updatedAt wins if two share the date).
 * 2. Else the closest entry on an earlier date.
 * 3. Else the closest later entry, used only when the log starts after the workout.
 * Deleted rows and rows without a positive weight are ignored.
 */
export function lookupBodyweight(records, workoutDate) {
  const date = String(workoutDate || '').slice(0, 10);
  if (!DATE.test(date)) return null;
  const live = liveBodyweightEntries(records).slice().sort(byDateThenUpdated);
  if (!live.length) return null;
  const onDay = live.filter((entry) => entry.date === date);
  if (onDay.length) return onDay[onDay.length - 1];
  const prior = live.filter((entry) => entry.date < date);
  if (prior.length) return prior[prior.length - 1];
  return live[0];
}

export function latestBodyweight(records) {
  const live = liveBodyweightEntries(records).slice().sort(byDateThenUpdated);
  return live.length ? live[live.length - 1] : null;
}

/**
 * Dated log first. If the log is empty, a body weight already saved in Settings
 * is used so older installs keep a value. Nothing is written back into workouts.
 * @param {{ records?: any[], workoutDate?: string, settings?: any }} [options]
 */
export function resolveWorkoutBodyweight({ records, workoutDate, settings } = {}) {
  const logged = lookupBodyweight(records, workoutDate);
  if (logged) {
    return {
      value: Number(logged.weight),
      unit: logged.unit === 'kg' ? 'kg' : 'lb',
      date: logged.date,
      source: 'log',
      entry: logged,
    };
  }
  const fallback = settings?.bodyWeight;
  if (fallback == null || fallback === '' || !(Number(fallback) > 0)) return null;
  return {
    value: Number(fallback),
    unit: settings.bodyWeightUnit === 'kg' || settings.bodyUnit === 'kg' ? 'kg' : 'lb',
    date: null,
    source: 'settings',
    entry: null,
  };
}

export function bodyweightPounds(resolved) {
  if (!resolved || !(resolved.value > 0)) return null;
  return convertWeight(resolved.value, resolved.unit || 'lb', 'lb');
}

/** @param {{ date?: string, weight?: any, unit?: string, id?: string, at?: string }} [fields] */
export function makeBodyweightEntry({ date, weight, unit, id, at } = {}) {
  const day = String(date || '').slice(0, 10);
  const value = Number(weight);
  if (!DATE.test(day) || !Number.isFinite(value) || !(value > 0)) return null;
  return {
    id: id || crypto.randomUUID(),
    updatedAt: at,
    date: day,
    weight: value,
    unit: unit === 'kg' ? 'kg' : 'lb',
    deleted: false,
  };
}

export function upsertBodyweightEntry(records, entry) {
  const next = (records || []).filter((record) => record && record.id !== entry.id);
  const sameDay = next.find((record) => record && !record.deleted && record.date === entry.date);
  if (sameDay) {
    return next.map((record) => (record.id === sameDay.id
      ? { ...record, weight: entry.weight, unit: entry.unit, updatedAt: entry.updatedAt, deleted: false }
      : record));
  }
  next.push(entry);
  next.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.id).localeCompare(String(b.id)));
  return next;
}
