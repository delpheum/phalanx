import { TIME_ZONE } from '../config.js';
import { nowIso } from './time.js';

export const CARDIO_KINDS = ['run', 'bike'];

export function isCardioKind(kind) {
  return kind === 'run' || kind === 'bike';
}

export function cardioMonthKey(kind, month) {
  return `cardio/${kind}-${month}.json`;
}

export function cardioFileKey(session) {
  const month = session?.month || String(session?.date || session?.startedAt || '').slice(0, 7);
  return cardioMonthKey(session?.kind, month);
}

export function isCardioKey(key) {
  return /^cardio\/(run|bike)-\d{4}-\d{2}\.json$/.test(String(key || ''));
}

export function cardioFormat(kind) {
  return kind === 'bike' ? 'phalanx.cardio.bike' : 'phalanx.cardio.run';
}

export function collectCardio(docEntries, kind) {
  const sessions = [];
  for (const entry of docEntries || []) {
    const doc = entry.doc || entry;
    if (kind && doc?.format !== cardioFormat(kind)) continue;
    if (!kind && doc?.format !== 'phalanx.cardio.run' && doc?.format !== 'phalanx.cardio.bike') continue;
    for (const record of doc.records || []) sessions.push(record);
  }
  return sessions;
}

export function liveCardio(sessions, kind) {
  return (sessions || [])
    .filter((session) => session && !session.deleted && (!kind || session.kind === kind))
    .sort((a, b) => String(b.startedAt || b.date || '').localeCompare(String(a.startedAt || a.date || '')));
}

/** Pace as seconds per distance unit. Null when duration or distance is missing. */
export function paceSecPerUnit(durationSec, distance) {
  const seconds = Number(durationSec);
  const dist = Number(distance);
  if (!(seconds > 0) || !(dist > 0)) return null;
  return seconds / dist;
}

/** Speed as distance units per hour. */
export function speedPerHour(durationSec, distance) {
  const seconds = Number(durationSec);
  const dist = Number(distance);
  if (!(seconds > 0) || !(dist > 0)) return null;
  return dist / (seconds / 3600);
}

export function formatPace(durationSec, distance, unit = 'mi') {
  const pace = paceSecPerUnit(durationSec, distance);
  if (pace == null) return '';
  const total = Math.round(pace);
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return `${min}:${String(sec).padStart(2, '0')} /${unit}`;
}

export function formatSpeed(durationSec, distance, unit = 'mi') {
  const speed = speedPerHour(durationSec, distance);
  if (speed == null) return '';
  const shown = Math.round(speed * 10) / 10;
  return `${shown} ${unit}/h`;
}

export function durationFromMinutes(minutes, seconds = 0) {
  const min = Number(minutes);
  const sec = Number(seconds) || 0;
  if (!Number.isFinite(min) || min < 0 || !Number.isFinite(sec) || sec < 0) return null;
  const total = Math.round(min * 60 + sec);
  return total > 0 ? total : null;
}

/**
 * @param {{ kind?: string, date?: string, durationSec?: any, distance?: any, distanceUnit?: string, notes?: string, id?: string, at?: string }} [fields]
 */
export function makeCardioSession({
  kind,
  date,
  durationSec,
  distance,
  distanceUnit,
  notes,
  id,
  at,
} = {}) {
  if (!isCardioKind(kind)) return null;
  const day = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const seconds = Number(durationSec);
  if (!(seconds > 0)) return null;
  const dist = distance == null || distance === '' ? null : Number(distance);
  if (dist != null && (!Number.isFinite(dist) || dist < 0)) return null;
  const stamp = at || nowIso();
  const startedAt = `${day}T12:00:00-05:00`;
  return {
    id: id || crypto.randomUUID(),
    updatedAt: stamp,
    kind,
    date: day,
    month: day.slice(0, 7),
    startedAt,
    durationSec: Math.round(seconds),
    distance: dist,
    distanceUnit: dist == null ? null : (distanceUnit === 'km' ? 'km' : 'mi'),
    notes: String(notes || '').slice(0, 400),
    deleted: false,
  };
}

export function upsertCardioSession(doc, session) {
  const records = (doc?.records || []).filter((record) => record.id !== session.id);
  records.push(session);
  records.sort((a, b) => String(a.startedAt || '').localeCompare(String(b.startedAt || '')));
  return {
    format: cardioFormat(session.kind),
    version: 1,
    timezone: TIME_ZONE,
    updatedAt: session.updatedAt || nowIso(),
    records,
  };
}
