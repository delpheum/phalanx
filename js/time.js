import { TIME_ZONE } from '../config.js';
import { clockNow } from './clock.js';

export { TIME_ZONE };

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function tzOffsetMinutes(date, timeZone = TIME_ZONE) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = {};
  for (const part of dtf.formatToParts(date)) parts[part.type] = part.value;
  const hour = parts.hour === '24' ? 0 : Number(parts.hour);
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hour, Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - date.getTime()) / 60000);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

export function formatOffset(minutes) {
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export function nowIso(date = clockNow()) {
  const offset = tzOffsetMinutes(date);
  const shifted = new Date(date.getTime() + offset * 60000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${formatOffset(offset)}`;
}

export function etDate(date = new Date()) {
  return nowIso(date).slice(0, 10);
}

export function etWeekday(date = new Date()) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'long' }).format(date);
  return name.toLowerCase();
}

/** Offset inside a Strong zone label, such as "America/New_York (-05:00) [device]". */
export function offsetFromZoneLabel(text) {
  const match = String(text || '').match(/\(([+-]\d{2}:\d{2})\)/);
  return match ? match[1] : null;
}

/**
 * Wall-clock date plus the offset printed in the Timezone column.
 * Rows with no readable offset are treated as Eastern Time.
 */
export function wallClockToIso(text, zoneLabel) {
  const match = String(text || '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!match) return null;
  const offset = offsetFromZoneLabel(zoneLabel);
  if (offset) return `${match[1]}T${match[2]}${offset}`;
  return naiveEtToIso(text);
}

export function naiveEtToIso(text) {
  const match = String(text || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (!match) return null;
  const [, ys, ms, ds, hs, mins, ss] = match;
  const y = Number(ys);
  const m = Number(ms);
  const d = Number(ds);
  const h = Number(hs);
  const min = Number(mins);
  const s = Number(ss);
  const wall = Date.UTC(y, m - 1, d, h, min, s);
  let offset = tzOffsetMinutes(new Date(wall));
  let utc = wall - offset * 60000;
  const offset2 = tzOffsetMinutes(new Date(utc));
  if (offset2 !== offset) {
    offset = offset2;
    utc = wall - offset * 60000;
  }
  return `${ys}-${ms}-${ds}T${hs}:${mins}:${ss}${formatOffset(offset)}`;
}

export function formatStrongStamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return nowIso(date).replace('T', ' ').slice(0, 19);
}

export function formatDisplayDate(isoOrDate) {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatDisplayTime(iso, mode = '12') {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
    hour12: mode !== '24',
  }).format(date);
}

export function addSeconds(iso, seconds) {
  return nowIso(new Date(new Date(iso).getTime() + seconds * 1000));
}

export function compareTime(a, b) {
  const ta = Date.parse(a || '');
  const tb = Date.parse(b || '');
  const na = Number.isFinite(ta) ? ta : 0;
  const nb = Number.isFinite(tb) ? tb : 0;
  if (na === nb) return 0;
  return na > nb ? 1 : -1;
}

export function laterTimestamp(a, b) {
  return compareTime(a, b) >= 0 ? a || b || '' : b || a || '';
}

/** Week key is the calendar date of the first day of the week in ET. */
export function weekStartKey(isoOrDate, weekStartsOn = 'monday') {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const ymd = etDate(date);
  const [y, m, d] = ymd.split('-').map(Number);
  const weekday = WEEKDAYS.indexOf(etWeekday(date));
  const start = weekStartsOn === 'sunday' ? 0 : 1;
  const back = (weekday - start + 7) % 7;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - back);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function formatDuration(total) {
  if (total == null || total === '') return '';
  const s = Math.max(0, Math.round(Number(total)));
  if (!Number.isFinite(s)) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (sec || parts.length === 0) parts.push(`${sec}s`);
  return parts.join(' ');
}

export function stampCompact(date = new Date()) {
  return nowIso(date).replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}
