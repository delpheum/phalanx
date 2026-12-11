import { byteLength, countNewlines, importLimitMessage, PARSE_YIELD_ROWS } from './limits.js';
import { addSeconds, formatDuration, formatStrongStamp, offsetFromZoneLabel, wallClockToIso } from './time.js';
import { formatPlainNumber } from './units.js';

/** Legacy backup columns. Export still writes this list. */
export const STRONG_HEADER = [
  'Date',
  'Workout Name',
  'Duration',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Reps',
  'Distance',
  'Seconds',
  'Notes',
  'Workout Notes',
  'RPE',
];

/**
 * Column order Strong writes now. Weight and distance units sit in the header
 * ("Weight (lb)" or "Weight (kg)", "Distance (ft)" and the other distance units).
 */
export const STRONG_CURRENT_HEADER = [
  'Date',
  'Timezone',
  'Workout',
  'Workout Duration (s)',
  'Group',
  'Exercise',
  'Set',
  'Weight (lb)',
  'Reps',
  'RPE',
  'Distance (ft)',
  'Duration (s)',
  'Rest Timer (s)',
  'Workout Notes',
  'Exercise Notes',
];

const CURRENT_FIELD_BY_BASE = {
  date: 'date',
  timezone: 'timezone',
  workout: 'workoutName',
  'workout name': 'workoutName',
  'workout #': 'workoutNumber',
  'workout number': 'workoutNumber',
  'workout duration': 'duration',
  group: 'group',
  exercise: 'exerciseName',
  'exercise name': 'exerciseName',
  set: 'setOrder',
  'set order': 'setOrder',
  weight: 'weight',
  'weight unit': 'weightUnit',
  reps: 'reps',
  rpe: 'rpe',
  distance: 'distance',
  'distance unit': 'distanceUnit',
  duration: 'seconds',
  seconds: 'seconds',
  'rest timer': 'rest',
  notes: 'notes',
  'exercise notes': 'notes',
  'workout notes': 'workoutNotes',
};

const FIELD_BY_BASE = {
  date: 'date',
  'workout name': 'workoutName',
  'workout #': 'workoutNumber',
  'workout number': 'workoutNumber',
  duration: 'duration',
  'workout duration': 'duration',
  'exercise name': 'exerciseName',
  'set order': 'setOrder',
  weight: 'weight',
  'weight unit': 'weightUnit',
  reps: 'reps',
  rpe: 'rpe',
  distance: 'distance',
  'distance unit': 'distanceUnit',
  seconds: 'seconds',
  notes: 'notes',
  'workout notes': 'workoutNotes',
};

function stripBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

function sniffDelimiter(line) {
  let quoted = false;
  let semis = 0;
  let commas = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        i += 1;
        continue;
      }
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === ';') semis += 1;
    if (ch === ',') commas += 1;
  }
  return semis > commas ? ';' : ',';
}

export function parseCsv(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = text;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
          continue;
        }
        quoted = false;
        continue;
      }
      field += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      continue;
    }
    if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    field += ch;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ''));
}

function headerBase(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function headerUnit(header) {
  const match = String(header || '').match(/\(([^)]+)\)/);
  return match ? match[1].trim().toLowerCase() : '';
}

function normalizeUnit(unit) {
  const value = String(unit || '').trim().toLowerCase();
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(value)) return 'kg';
  if (['lb', 'lbs', 'pound', 'pounds'].includes(value)) return 'lb';
  if (['m', 'meter', 'meters', 'metre', 'metres'].includes(value)) return 'm';
  if (['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'].includes(value)) return 'km';
  if (['mi', 'mile', 'miles'].includes(value)) return 'mi';
  if (['ft', 'foot', 'feet'].includes(value)) return 'ft';
  return '';
}

export function parseNumber(raw) {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  let normalized = text;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) normalized = text.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) normalized = text.replace(/,/g, '');
  else if (text.includes(',') && !text.includes('.')) normalized = text.replace(',', '.');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function parseDuration(raw, asSeconds) {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (asSeconds || /^\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  const hours = text.match(/(\d+)\s*h/i);
  const minutes = text.match(/(\d+)\s*m/i);
  const seconds = text.match(/(\d+)\s*s/i);
  if (!hours && !minutes && !seconds) return null;
  return (hours ? Number(hours[1]) : 0) * 3600 + (minutes ? Number(minutes[1]) : 0) * 60 + (seconds ? Number(seconds[1]) : 0);
}

function kindFromLabel(label) {
  const text = String(label || '').trim();
  if (/^rest timer$/i.test(text)) return 'rest';
  if (/^w$/i.test(text)) return 'warmup';
  if (/^d$/i.test(text)) return 'drop';
  if (/^f$/i.test(text)) return 'failure';
  return 'work';
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** Stop a spreadsheet from treating a text cell as a formula. Numbers are not passed here. */
export function guardCsvText(value) {
  const text = value == null ? '' : String(value);
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function escapeField(value, delimiter) {
  const text = value == null ? '' : String(value);
  if (text.includes('"') || text.includes('\n') || text.includes('\r') || text.includes(delimiter)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function prepare(text) {
  let body = stripBom(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let delimiter = null;
  if (/^sep=.\n/i.test(body)) {
    delimiter = body[4];
    body = body.slice(6);
  }
  const headerLine = body.split('\n')[0] || '';
  return { body, delimiter: delimiter || sniffDelimiter(headerLine) };
}

function isCurrentLayout(bases) {
  if (bases.has('timezone') || bases.has('exercise notes')) return true;
  if (bases.has('exercise') && !bases.has('exercise name')) return true;
  if (bases.has('workout duration') && bases.has('duration') && !bases.has('exercise name')) return true;
  return false;
}

function headerMeansSeconds(header) {
  return Boolean(header && ['s', 'sec', 'second', 'seconds'].includes(header.unit));
}

function externalKeyFor(rec, startedAt) {
  const num = (rec.workoutNumber || '').trim();
  const name = (rec.workoutName || 'Workout').trim() || 'Workout';
  const offset = offsetFromZoneLabel(rec.timezone);
  if (offset) {
    const wall = String(rec.date || '').trim().replace('T', ' ').slice(0, 19);
    return `${num}::${wall}::${offset}::${name}`;
  }
  return `${num}::${formatStrongStamp(startedAt)}::${name}`;
}

/**
 * Read a Strong export.
 * Accepts the legacy comma layout, semicolon files, decimal commas, a leading sep= line,
 * the metric layout (Weight (kg), Duration (sec), Rest Timer rows), and the current
 * Strong header (Date, Timezone, Workout, Exercise, Set, with units in the column name).
 * The Timezone column's offset is the timestamp. Set values W, D, and F are warm-up,
 * drop, and failure. A number is a work set. Order follows the file, within each exercise.
 * Weight with no unit column uses options.weightUnit (pounds unless the caller says otherwise).
 */
export async function parseStrongCsv(text, options = {}) {
  const source = String(text ?? '');
  const blocked = importLimitMessage({ bytes: byteLength(source), rows: countNewlines(source) });
  if (blocked) {
    return { ok: false, error: blocked, sessions: [], restRowsSkipped: 0, warnings: [] };
  }
  const assumedWeight = options.weightUnit === 'kg' ? 'kg' : 'lb';
  const assumedDistance = options.distanceUnit || 'mi';
  const { body, delimiter } = prepare(text);
  const rows = parseCsv(body, delimiter);
  if (!rows.length) {
    return { ok: false, error: 'This file is empty.', sessions: [], restRowsSkipped: 0, warnings: [] };
  }
  const rawHeaders = rows[0].map((cell, index) => ({
    index,
    base: headerBase(cell),
    unit: headerUnit(cell),
  }));
  const layout = isCurrentLayout(new Set(rawHeaders.map((header) => header.base))) ? 'current' : 'legacy';
  const fieldMap = layout === 'current' ? CURRENT_FIELD_BY_BASE : FIELD_BY_BASE;
  const headers = rawHeaders.map((header) => ({
    ...header,
    field: fieldMap[header.base] || '',
  }));
  const fields = new Set(headers.map((header) => header.field).filter(Boolean));
  if (!fields.has('date') || !fields.has('exerciseName')) {
    return {
      ok: false,
      error: 'This file does not look like a Strong export. The header needs Date and Exercise Name.',
      sessions: [],
      restRowsSkipped: 0,
      warnings: [],
    };
  }
  const warnings = [];
  if (!fields.has('setOrder')) warnings.push('Set Order is missing. Sets are numbered in file order.');
  const weightHeader = headers.find((header) => header.field === 'weight' && header.unit)
    || headers.find((header) => header.field === 'weight');
  const distanceHeader = headers.find((header) => header.field === 'distance' && header.unit)
    || headers.find((header) => header.field === 'distance');
  const durationHeader = headers.find((header) => header.field === 'duration');
  const durationIsSeconds = layout === 'current' || headerMeansSeconds(durationHeader);

  const groups = new Map();
  let restRowsSkipped = 0;
  const exerciseCounts = new Map();

  const dataRows = rows.slice(1);
  const pause = options.pause;
  const yieldEvery = options.yieldEvery || PARSE_YIELD_ROWS;
  for (let rowIndex = 0; rowIndex < dataRows.length; rowIndex += 1) {
    if (pause && rowIndex > 0 && rowIndex % yieldEvery === 0) await pause();
    const cells = dataRows[rowIndex];
    const rec = {};
    for (const header of headers) {
      if (!header.field || rec[header.field] != null) continue;
      rec[header.field] = cells[header.index] == null ? '' : String(cells[header.index]);
    }
    const startedAt = wallClockToIso(rec.date, rec.timezone);
    if (!startedAt) {
      warnings.push(`Skipped a row with an unreadable date (${rec.date || 'blank'}).`);
      continue;
    }
    const label = (rec.setOrder || '').trim();
    const kind = kindFromLabel(label);
    const name = (rec.workoutName || 'Workout').trim() || 'Workout';
    const externalKey = externalKeyFor(rec, startedAt);
    if (!groups.has(externalKey)) {
      groups.set(externalKey, {
        externalKey,
        name,
        startedAt,
        notes: (rec.workoutNotes || '').trim(),
        durationSec: null,
        sets: [],
      });
    }
    const session = groups.get(externalKey);
    if (!session.notes && rec.workoutNotes) session.notes = rec.workoutNotes.trim();
    const duration = parseDuration(rec.duration, durationIsSeconds);
    if (duration != null) session.durationSec = duration;
    if (kind === 'rest') {
      restRowsSkipped += 1;
      continue;
    }
    const strongName = (rec.exerciseName || '').trim() || 'Exercise';
    const countKey = `${externalKey}::${strongName}`;
    const index = (exerciseCounts.get(countKey) || 0) + 1;
    exerciseCounts.set(countKey, index);
    const numericOrder = kind === 'work' ? parseNumber(label) : null;
    const rowWeightUnit = normalizeUnit(rec.weightUnit) || normalizeUnit(weightHeader?.unit) || assumedWeight;
    const rowDistanceUnit = normalizeUnit(rec.distanceUnit) || normalizeUnit(distanceHeader?.unit) || assumedDistance;
    session.sets.push({
      strongName,
      setKind: kind,
      setOrderLabel: label || String(index),
      setNumber: numericOrder != null ? numericOrder : index,
      order: index,
      sourceKey: `${strongName}::${label || index}::${index}`,
      weight: parseNumber(rec.weight),
      weightUnit: rowWeightUnit,
      reps: parseNumber(rec.reps),
      distance: parseNumber(rec.distance),
      distanceUnit: rowDistanceUnit,
      seconds: parseNumber(rec.seconds),
      notes: rec.notes || '',
      rpe: parseNumber(rec.rpe),
      restSec: parseNumber(rec.rest),
      group: (rec.group || '').trim(),
    });
  }

  const sessions = [...groups.values()].map((session) => ({
    ...session,
    endedAt: session.durationSec != null ? addSeconds(session.startedAt, session.durationSec) : null,
  }));
  return { ok: true, error: '', sessions, restRowsSkipped, warnings };
}

function setOrderForExport(set) {
  if (set.setKind === 'warmup') return 'W';
  if (set.setKind === 'drop') return 'D';
  if (set.setKind === 'failure') return 'F';
  if (set.setOrderLabel && /^[WDF]$/i.test(set.setOrderLabel) && set.setKind !== 'work') return set.setOrderLabel.toUpperCase();
  if (set.setNumber != null) return String(set.setNumber);
  return set.setOrderLabel || '';
}

/**
 * Write the legacy Strong columns (STRONG_HEADER), not the current Timezone layout.
 * That keeps backups in the shape Phalanx already round-trips. Rest timers, groups,
 * and header units are not written back. Numbers use the unit stored on the set.
 */
export function sessionsToStrongCsv(sessions, options = {}) {
  const nameForSet = options.nameForSet || ((set) => set.strongName || set.exerciseName || 'Exercise');
  const lines = [STRONG_HEADER.join(',')];
  for (const session of sessions || []) {
    if (!session || session.deleted || session.sample) continue;
    const sets = (session.sets || []).filter((set) => set && !set.deleted && set.setKind !== 'rest' && !set.skipped && set.completedAt);
    if (!sets.length) continue;
    const started = session.startedAt;
    const durationSec = session.durationSec != null
      ? session.durationSec
      : (session.endedAt ? Math.max(0, Math.round((Date.parse(session.endedAt) - Date.parse(started)) / 1000)) : null);
    for (const set of sets) {
      const cells = [
        formatStrongStamp(started),
        guardCsvText(session.name || 'Workout'),
        formatDuration(durationSec),
        guardCsvText(nameForSet(set, session)),
        setOrderForExport(set),
        formatPlainNumber(set.weight),
        formatPlainNumber(set.reps),
        formatPlainNumber(set.distance),
        formatPlainNumber(set.seconds),
        guardCsvText(set.notes || ''),
        guardCsvText(session.notes || ''),
        formatPlainNumber(set.rpe),
      ];
      lines.push(cells.map((cell) => escapeField(cell, ',')).join(','));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
