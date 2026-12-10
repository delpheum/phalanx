export const FUTURE_SLACK_MS = 24 * 60 * 60 * 1000;
export const CLOCK_SKEW_MS = 60 * 60 * 1000;

const CLOCK_WARNING = 'This phone\'s clock looks wrong. Phalanx is using the time from Google Drive.';

let offsetMs = 0;
let warned = false;

export function clockNow(localNow = new Date()) {
  return new Date(localNow.getTime() + offsetMs);
}

export function clockOffsetMs() {
  return offsetMs;
}

export function resetClockForTests() {
  offsetMs = 0;
  warned = false;
}

/** @param {string | null | undefined} iso @param {Date} [now] */
export function clampFutureTime(iso, now = clockNow()) {
  const parsed = Date.parse(iso || '');
  if (!Number.isFinite(parsed)) return { iso: iso || '', clamped: false };
  if (parsed - now.getTime() <= FUTURE_SLACK_MS) return { iso, clamped: false };
  return { iso: now.toISOString(), clamped: true };
}

/** @param {Date} localNow @param {string | null | undefined} driveDateHeader */
export function clockSkew(localNow, driveDateHeader) {
  const remote = Date.parse(driveDateHeader || '');
  if (!Number.isFinite(remote)) return { skewed: false, offsetMs: 0 };
  const delta = remote - localNow.getTime();
  return { skewed: Math.abs(delta) > CLOCK_SKEW_MS, offsetMs: delta };
}

/**
 * Remember Drive's Date header when this phone's clock is more than an hour off.
 * @param {string | null | undefined} header
 * @param {Date} [localNow]
 * @param {any} [doc]
 */
export function rememberDriveDate(header, localNow = new Date(), doc = globalThis.document) {
  const skew = clockSkew(localNow, header);
  if (!skew.skewed) return skew;
  offsetMs = skew.offsetMs;
  if (!warned) {
    warned = true;
    const node = doc?.getElementById?.('clock-warn');
    if (node) {
      node.hidden = false;
      node.textContent = CLOCK_WARNING;
    }
  }
  return { ...skew, warning: CLOCK_WARNING };
}

/**
 * Clamp updatedAt values more than 24 hours ahead. Future-format files are left alone.
 * @param {any} doc
 * @param {Date} [now]
 */
export function clampStoredDoc(doc, now = clockNow()) {
  const notes = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { doc, notes };
  const version = Number(doc.version);
  if (Number.isFinite(version) && version > 1) return { doc, notes };
  const next = clampNode(doc, now, notes);
  return { doc: notes.length ? next : doc, notes };
}

function clampNode(node, now, notes) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => clampNode(item, now, notes));
  const next = { ...node };
  if (typeof node.updatedAt === 'string') {
    const result = clampFutureTime(node.updatedAt, now);
    if (result.clamped) {
      notes.push({ id: typeof node.id === 'string' ? node.id : '', from: node.updatedAt, to: result.iso });
      next.updatedAt = result.iso;
    }
  }
  if (Array.isArray(node.records)) next.records = node.records.map((item) => clampNode(item, now, notes));
  if (Array.isArray(node.sets)) next.sets = node.sets.map((item) => clampNode(item, now, notes));
  return next;
}
