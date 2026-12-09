const EQUIPMENT = [
  ['smith machine', 'Smith Machine'],
  ['kettlebell', 'Kettlebell'],
  ['dumbbell', 'Dumbbell'],
  ['barbell', 'Barbell'],
  ['cable', 'Cable'],
  ['machine', 'Machine'],
  ['band', 'Band'],
  ['ez bar', 'EZ-Bar'],
  ['ez-bar', 'EZ-Bar'],
  ['smith', 'Smith Machine'],
  ['bodyweight', ''],
];

const PREFIXES = ['Smith Machine', 'EZ-Bar', 'Kettlebell', 'Dumbbell', 'Barbell', 'Cable', 'Machine', 'Band'];

/** High confidence is saved without asking. A close runner-up stays on the pairing screen. */
export const PAIR_AUTO = 0.86;
export const PAIR_REASONABLE = 0.72;
export const PAIR_GAP = 0.08;

const EQUIPMENT_TOKENS = ['ezbar', 'kettlebell', 'dumbbell', 'barbell', 'smith', 'cable', 'machine', 'band', 'bodyweight', 'assisted'];
const EQUIPMENT_SET = new Set(EQUIPMENT_TOKENS);
const OPTIONAL = new Set(['bentover']);
const NOISE = new Set(['bar', 'straight', 'rope', 'grip', 'handle', 'attachment', 'wide', 'narrow', 'medium', 'underhand', 'overhand', 'pronated', 'supinated', 'neutral', 'close']);
const MODIFIERS = new Set(['incline', 'decline', 'assisted', 'preacher', 'reverse', 'hammer', 'romanian', 'sumo', 'hack', 'overhead', 'concentration', 'spider', 'deficit', 'pause', 'front', 'rear', 'upright', 'fly', 'skullcrusher']);

const SYNONYMS = {
  biceps: 'bicep',
  triceps: 'tricep',
  dumbbells: 'dumbbell',
  db: 'dumbbell',
  dbs: 'dumbbell',
  barbells: 'barbell',
  bb: 'barbell',
  kettlebells: 'kettlebell',
  kb: 'kettlebell',
  kbs: 'kettlebell',
  pullups: 'pullup',
  pushups: 'pushup',
  pulldowns: 'pulldown',
  pushdowns: 'pushdown',
  flye: 'fly',
  flyes: 'fly',
  flies: 'fly',
  flys: 'fly',
  skullcrushers: 'skullcrusher',
  extensions: 'extension',
  curls: 'curl',
  presses: 'press',
  raises: 'raise',
  rows: 'row',
  squats: 'squat',
  lunges: 'lunge',
  dips: 'dip',
  crunches: 'crunch',
  deadlifts: 'deadlift',
  rdls: 'rdl',
};

const CUSTOM_EQUIPMENT = {
  dumbbell: 'dumbbell',
  barbell: 'barbell',
  cable: 'cable',
  machine: 'machine',
  kettlebell: 'kettlebell',
  band: 'band',
  smith: 'smith',
  ezbar: 'ez-bar',
  bodyweight: 'bodyweight',
  assisted: 'assisted',
};

export function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function suggestStandardName(strongName) {
  const raw = String(strongName || '').trim();
  const match = raw.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (!match) return raw;
  const movement = match[1].trim();
  const equipmentKey = match[2].trim().toLowerCase();
  const known = EQUIPMENT.find(([key]) => key === equipmentKey);
  if (!known) return raw;
  const prefix = known[1];
  if (!prefix) return movement;
  if (movement.toLowerCase().startsWith(prefix.toLowerCase())) return movement;
  return `${prefix} ${movement}`;
}

export function matchExercise(name, exercises) {
  const result = classifyPairing(name, exercises);
  return result.status === 'matched' ? result.exercise : null;
}

/**
 * Decide whether a Strong name is a catalog exercise, an ambiguous guess, or a new custom exercise.
 * Exact text wins, then case, punctuation, parentheses, synonyms, and word order, then a fuzzy score.
 */
export function classifyPairing(name, exercises) {
  const list = (exercises || []).filter((exercise) => exercise && !exercise.deleted && exercise.name);
  const ranked = list.map((exercise) => {
    const scored = scoreExerciseName(name, exercise);
    return { exercise, confidence: scored.confidence, method: scored.method };
  }).sort((a, b) => b.confidence - a.confidence || a.exercise.name.localeCompare(b.exercise.name));
  const best = ranked[0];
  const second = ranked[1];
  const confidence = best?.confidence || 0;
  const gap = confidence - (second?.confidence || 0);
  const alternatives = ranked.filter((row) => row.confidence > 0).slice(0, 4);
  if (best && confidence >= PAIR_AUTO && gap >= PAIR_GAP) {
    return {
      status: 'matched',
      confidence,
      method: best.method,
      exercise: best.exercise,
      custom: null,
      alternatives,
    };
  }
  if (best && confidence >= PAIR_REASONABLE) {
    return {
      status: 'ambiguous',
      confidence,
      method: best.method,
      exercise: best.exercise,
      custom: null,
      alternatives,
    };
  }
  return {
    status: 'create',
    confidence,
    method: 'none',
    exercise: null,
    custom: customExerciseFromStrong(name),
    alternatives,
  };
}

export function pairingDecision(strongName, exercises) {
  const result = classifyPairing(strongName, exercises);
  if (result.status === 'create') {
    return {
      strongName,
      status: 'create',
      exerciseId: '',
      exerciseName: result.custom.name,
      equipment: result.custom.equipment,
      type: result.custom.type,
      confidence: result.confidence,
      method: 'create',
      created: true,
    };
  }
  return {
    strongName,
    status: result.status,
    exerciseId: result.exercise.id,
    exerciseName: result.exercise.name,
    equipment: result.exercise.equipment || 'other',
    type: result.exercise.type || 'weights',
    confidence: result.confidence,
    method: result.method,
    created: false,
  };
}

export function bindingFromDecisions(decisions, uuid = () => '') {
  const binding = {};
  for (const decision of decisions || []) {
    if (!decision.exerciseId) decision.exerciseId = uuid();
    binding[decision.strongName] = {
      exerciseId: decision.exerciseId,
      exerciseName: decision.exerciseName || decision.strongName,
      equipment: decision.equipment,
      type: decision.type,
    };
  }
  return binding;
}

export function customExerciseFromStrong(strongName) {
  const name = String(strongName || '').trim() || 'Exercise';
  const equipment = CUSTOM_EQUIPMENT[analyze(name).equipment] || 'other';
  const type = equipment === 'bodyweight' ? 'bodyweight' : 'weights';
  return { name, equipment, type };
}

export function scoreExerciseName(queryName, exercise) {
  const query = analyze(queryName);
  let best = { confidence: 0, method: 'none' };
  const labels = [exercise?.name, ...(exercise?.aliases || [])].filter(Boolean);
  for (const label of labels) {
    const scored = scoreAgainstLabel(query, analyze(label), exercise);
    if (scored.confidence > best.confidence) best = scored;
  }
  return best;
}

/** Strong writes "Movement (Equipment)". Prefer a saved alias in that shape. */
export function toStrongExerciseName(exercise) {
  if (!exercise) return '';
  const alias = (exercise.aliases || []).find((item) => /^.+ \([^)]+\)$/.test(item));
  if (alias) return alias;
  const name = exercise.name || '';
  for (const prefix of PREFIXES) {
    if (name.startsWith(`${prefix} `)) return `${name.slice(prefix.length + 1)} (${prefix})`;
  }
  return name;
}

function prepare(value) {
  let text = String(value || '').toLowerCase().replace(/['’]/g, '');
  text = text.replace(/\bskull[\s-]*crushers?\b/g, 'skullcrusher');
  text = text.replace(/\bpull[\s-]*downs?\b/g, 'pulldown');
  text = text.replace(/\bpush[\s-]*downs?\b/g, 'pushdown');
  text = text.replace(/\bpull[\s-]*ups?\b/g, 'pullup');
  text = text.replace(/\bpush[\s-]*ups?\b/g, 'pushup');
  text = text.replace(/\bone[\s-]*arms?\b/g, 'onearm');
  text = text.replace(/\bsingle[\s-]*arms?\b/g, 'onearm');
  text = text.replace(/\bbent[\s-]*overs?\b/g, 'bentover');
  text = text.replace(/\bez[\s-]*bars?\b/g, 'ezbar');
  text = text.replace(/\bstraight[\s-]*bars?\b/g, ' ');
  text = text.replace(/\bv[\s-]*bars?\b/g, ' ');
  return text.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function synonym(token) {
  if (!token || NOISE.has(token)) return '';
  return SYNONYMS[token] || token;
}

function analyze(value) {
  const raw = String(value || '').trim();
  const prepared = prepare(raw);
  const tokens = prepared ? prepared.split(' ').map(synonym).filter(Boolean) : [];
  return { raw, tokens, equipment: detectEquipment(tokens) };
}

function detectEquipment(tokens) {
  for (const key of EQUIPMENT_TOKENS) {
    if (tokens.includes(key)) return key;
  }
  return null;
}

function movement(parsed) {
  return parsed.tokens.filter((token) => !OPTIONAL.has(token) && !EQUIPMENT_SET.has(token));
}

function modifiers(parsed) {
  return parsed.tokens.filter((token) => MODIFIERS.has(token));
}

function sameSet(a, b) {
  if (a.length !== b.length) return false;
  const other = new Set(b);
  return a.every((token) => other.has(token));
}

function mapStoredEquipment(value) {
  const key = String(value || '').toLowerCase();
  if (key === 'ez-bar') return 'ezbar';
  if (key === 'other' || key === '') return null;
  return key;
}

function pairRelation(left, right) {
  if (!left || !right) return 'missing';
  if (left === right) return 'same';
  if ((left === 'cable' && right === 'machine') || (left === 'machine' && right === 'cable')) return 'soft';
  if ((left === 'bodyweight' || left === 'none') && (right === 'bodyweight' || right === 'none')) return 'same';
  return 'conflict';
}

function relate(query, label, exercise) {
  const right = label.equipment || mapStoredEquipment(exercise?.equipment);
  return pairRelation(query.equipment, right);
}

function methodBetween(rawA, rawB) {
  if (rawA.trim() === rawB.trim()) return 'exact';
  if (rawA.trim().toLowerCase() === rawB.trim().toLowerCase()) return 'normalized';
  const preparedA = prepare(rawA);
  const preparedB = prepare(rawB);
  if (preparedA === preparedB) return 'normalized';
  const synA = preparedA.split(' ').map(synonym).filter(Boolean);
  const synB = preparedB.split(' ').map(synonym).filter(Boolean);
  const rawTokensA = preparedA.split(' ').filter((token) => token && !NOISE.has(token));
  const rawTokensB = preparedB.split(' ').filter((token) => token && !NOISE.has(token));
  const synonymChanged = rawTokensA.join(' ') !== synA.join(' ') || rawTokensB.join(' ') !== synB.join(' ');
  const word = synonymChanged ? 'synonym' : 'tokens';
  if (synA.join(' ') === synB.join(' ')) return synonymChanged ? 'synonym' : 'normalized';
  if (synA.slice().sort().join(' ') === synB.slice().sort().join(' ')) return word;
  const optA = synA.filter((token) => !OPTIONAL.has(token)).sort().join(' ');
  const optB = synB.filter((token) => !OPTIONAL.has(token)).sort().join(' ');
  if (optA && optA === optB) return word;
  return '';
}

function optionalDropped(rawA, rawB) {
  const synA = prepare(rawA).split(' ').map(synonym).filter(Boolean);
  const synB = prepare(rawB).split(' ').map(synonym).filter(Boolean);
  return synA.slice().sort().join(' ') !== synB.slice().sort().join(' ');
}

function scoreAgainstLabel(query, label, exercise) {
  if (!query.tokens.length || !label.tokens.length) return { confidence: 0, method: 'none' };
  const structured = methodBetween(query.raw, label.raw);
  if (structured === 'exact') return { confidence: 1, method: 'exact' };
  if (structured && relate(query, label, exercise) !== 'conflict') {
    const dropped = structured === 'tokens' && optionalDropped(query.raw, label.raw);
    const confidence = structured === 'normalized' ? 0.99 : structured === 'synonym' ? 0.96 : (dropped ? 0.93 : 0.97);
    return { confidence, method: structured };
  }
  if (sameSet(movement(query), movement(label)) && movement(query).length) {
    const relation = relate(query, label, exercise);
    if (relation === 'same') return { confidence: 0.95, method: 'tokens' };
    if (relation === 'missing') return { confidence: 0.9, method: 'normalized' };
    if (relation === 'soft' && sameSet(movement(query), movement(analyze(exercise.name)))) {
      return { confidence: 0.9, method: 'synonym' };
    }
    if (relation === 'conflict') return { confidence: 0.45, method: 'fuzzy' };
    if (relation === 'soft') return { confidence: 0.55, method: 'fuzzy' };
  }
  return fuzzyScore(query, label, exercise);
}

function identity(parsed) {
  return parsed.tokens.filter((token) => !OPTIONAL.has(token));
}

function fuzzyScore(query, label, exercise) {
  const left = identity(query);
  const right = identity(label);
  const aligned = alignScore(left, right);
  const grams = dice(bigrams(left.join(' ')), bigrams(right.join(' ')));
  let score = Math.max(aligned, aligned * 0.6 + grams * 0.4);
  if (!sameSet(modifiers(query), modifiers(label))) score *= 0.42;
  const relation = relate(query, label, exercise);
  if (relation === 'conflict') score *= 0.5;
  else if (relation === 'soft') score *= 0.9;
  else if (relation === 'missing') score *= 0.96;
  return { confidence: clamp(score), method: 'fuzzy' };
}

function alignScore(left, right) {
  if (!left.length || !right.length) return 0;
  const used = new Set();
  let sum = 0;
  for (const token of left) {
    let best = 0;
    let bestIndex = -1;
    for (let index = 0; index < right.length; index += 1) {
      if (used.has(index)) continue;
      const sim = token === right[index] ? 1 : typoSim(token, right[index]);
      if (sim > best) {
        best = sim;
        bestIndex = index;
      }
    }
    if (bestIndex >= 0 && best > 0) {
      used.add(bestIndex);
      sum += best;
    }
  }
  return (2 * sum) / (left.length + right.length);
}

function typoSim(left, right) {
  if (left === right) return 1;
  const max = Math.max(left.length, right.length);
  if (max < 5) return 0;
  const dist = levenshtein(left, right);
  if (dist === 1) return 0.92;
  if (dist === 2 && max >= 8) return 0.84;
  return 0;
}

function levenshtein(left, right) {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let row = 0; row < rows; row += 1) grid[row][0] = row;
  for (let col = 0; col < cols; col += 1) grid[0][col] = col;
  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      grid[row][col] = Math.min(
        grid[row - 1][col] + 1,
        grid[row][col - 1] + 1,
        grid[row - 1][col - 1] + cost,
      );
    }
  }
  return grid[left.length][right.length];
}

function dice(left, right) {
  if (!left.length && !right.length) return 1;
  if (!left.length || !right.length) return 0;
  const counts = new Map();
  for (const token of right) counts.set(token, (counts.get(token) || 0) + 1);
  let shared = 0;
  for (const token of left) {
    const count = counts.get(token) || 0;
    if (!count) continue;
    shared += 1;
    counts.set(token, count - 1);
  }
  return (2 * shared) / (left.length + right.length);
}

function bigrams(value) {
  const text = ` ${value} `;
  const grams = [];
  for (let index = 0; index < text.length - 1; index += 1) grams.push(text.slice(index, index + 2));
  return grams;
}

function clamp(value) {
  const rounded = Math.round(value * 1000) / 1000;
  if (rounded < 0) return 0;
  if (rounded > 1) return 1;
  return rounded;
}
