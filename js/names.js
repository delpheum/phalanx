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
  const wanted = normalizeName(name);
  if (!wanted) return null;
  const suggested = normalizeName(suggestStandardName(name));
  for (const exercise of exercises || []) {
    const names = [exercise.name, ...(exercise.aliases || [])];
    for (const candidate of names) {
      const norm = normalizeName(candidate);
      if (norm && (norm === wanted || norm === suggested)) return exercise;
    }
  }
  return null;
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
