import aliasFile from '../data/aliases.json' with { type: 'json' };
import strongCatalog from '../data/catalog-strong.json' with { type: 'json' };

/** Stable ids for the built-in catalog. User-created records use crypto.randomUUID. */
export const ID = {
  squat: '8eada469-0d47-51e3-9955-2bc85a402cf2',
  legPress: '6a884293-d850-51c4-b20b-11702222b785',
  goblet: '07751e27-63e8-5946-8c85-aecdc08dd5c5',
  bench: '15acbd78-e9c8-5b2b-a2b2-0c75f75cea00',
  dbBench: 'dd349681-01fb-5113-960d-5dad22ff0ba7',
  machineChest: 'f4a6c73c-1fc3-5e08-9e80-35dd67dd1bf6',
  row: 'c5836f5b-135f-589b-98b4-0e2e860c83bf',
  cableRow: '6eb435da-b155-5e75-b67a-bc6aae0e7497',
  dbRow: '0203f86e-9bd7-5d27-b06a-36970129e189',
  rdl: '5fa6b7d2-c2a7-5d10-bddc-131c3238f24e',
  dbRdl: '9f16d5a9-b4de-5b8e-a28d-f223ed133341',
  deadlift: '33d17706-e1f9-5d28-b468-81a7044bbfcf',
  dbPress: 'eec2a47a-920b-56b5-bc22-0960c8e4c7b8',
  ohp: 'aa4ca3d6-82ba-5afb-9cd8-76821fa98c0a',
  machinePress: 'f45bceb4-4900-54e2-9068-d035c1c7da07',
  pulldown: '2796d1a7-d93a-5f70-ae88-1dcb4e66f7ae',
  pullup: '3eacb7d4-e17c-55bf-832e-c29992b3a4a8',
  lateral: '1040d627-ce76-5a23-9eeb-4d16f52c7043',
  pushdown: 'fcf28838-95bf-52ab-91f6-8d67380173bb',
  curl: '3b4dc997-6023-5696-a411-bca24e48b608',
  hammer: '25598c27-ee2a-5866-bf7c-d5c92519828c',
  facePull: 'fbacffe2-6daa-56eb-bd36-5ff8a60e19fc',
  legCurl: 'e139f3e6-b19f-533d-a192-c09f74f029a3',
  legExt: '07272baf-1f71-5428-8d59-d7889221a867',
  crunch: '344b6ffd-500a-5dfa-a8dd-e53dc1eb10dd',
  pushup: 'b6f7f750-6c16-503c-9777-bad1281fd356',
  bwSquat: '49e5db1e-5840-5079-8bc9-6f24dcdfdb20',
  reverseLunge: '6d3d9d4a-05b8-50ab-a13d-6b2c029cc897',
  pikePushup: '9223b1f6-bfc1-5d7d-a377-f2b80fdad04c',
  gluteBridge: 'ac71f40d-6866-5283-97e8-e4d5dd74b98d',
  superman: 'b6186eb2-7724-552c-87e0-da93ec862f65',
  deadBug: 'e72c0a32-4a38-5f18-b54e-84507ffd2dea',
  treadmill: '5f998cec-630f-57a4-ae85-dfcd8d6f8db0',
  run: '73dcf66f-4a62-579d-a370-fd04131af72c',
  bike: '36e20522-9b54-59fb-8011-94dedaed18b0',
  rower: 'f8bac4f6-3708-530c-b7c8-6f0296ef591f',
  stairs: 'fe4c6b7c-69e4-5597-b683-cb6a94f27589',
};

export const PROGRAM_ID = '2da423d6-5c9e-5889-b0ef-1e7abfb2db83';
export const PLAN_ID = '478500bc-d6db-5021-a20e-af5e9438fdf8';
export const PROFILE_ID = '7b31710f-41b0-526b-92ea-52970e8c57db';
export const SETTINGS_ID = 'de96733b-983b-5b25-bb8e-98f3c6d83cde';

function ex(id, name, aliases, fields) {
  return {
    id,
    name,
    aliases,
    role: fields.role || 'accessory',
    restSec: fields.role === 'main' ? 150 : 90,
    equipment: fields.equipment,
    type: fields.type || 'weights',
    muscles: fields.muscles,
    swapGroup: fields.swapGroup,
    category: fields.category || '',
    deleted: false,
  };
}

const BASE_EXERCISES = [
  ex(ID.squat, 'Barbell Squat', ['Squat (Barbell)', 'Back Squat', 'Barbell Back Squat'], { role: 'main', equipment: 'barbell', muscles: ['quads', 'glutes'], swapGroup: 'squat' }),
  ex(ID.legPress, 'Machine Leg Press', ['Leg Press', 'Leg Press (Machine)'], { equipment: 'machine', muscles: ['quads', 'glutes'], swapGroup: 'squat' }),
  ex(ID.goblet, 'Dumbbell Goblet Squat', ['Goblet Squat', 'Goblet Squat (Dumbbell)'], { equipment: 'dumbbell', muscles: ['quads'], swapGroup: 'squat' }),
  ex(ID.bench, 'Barbell Bench Press', ['Bench Press (Barbell)', 'Bench Press'], { role: 'main', equipment: 'barbell', muscles: ['chest', 'triceps'], swapGroup: 'h-press' }),
  ex(ID.dbBench, 'Dumbbell Bench Press', ['Bench Press (Dumbbell)'], { equipment: 'dumbbell', muscles: ['chest', 'triceps'], swapGroup: 'h-press' }),
  ex(ID.machineChest, 'Machine Chest Press', ['Chest Press (Machine)', 'Chest Press'], { equipment: 'machine', muscles: ['chest', 'triceps'], swapGroup: 'h-press' }),
  ex(ID.row, 'Barbell Bent-Over Row', ['Bent Over Row (Barbell)', 'Barbell Row', 'Bent-Over Row (Barbell)'], { role: 'main', equipment: 'barbell', muscles: ['back'], swapGroup: 'h-pull' }),
  ex(ID.cableRow, 'Cable Seated Row', ['Seated Cable Row', 'Seated Row (Cable)', 'Cable Row'], { equipment: 'cable', muscles: ['back'], swapGroup: 'h-pull' }),
  ex(ID.dbRow, 'Dumbbell One-Arm Row', ['Dumbbell Row', 'One Arm Dumbbell Row', 'Dumbbell Row (Single Arm)'], { equipment: 'dumbbell', muscles: ['back'], swapGroup: 'h-pull' }),
  ex(ID.rdl, 'Barbell Romanian Deadlift', ['Romanian Deadlift (Barbell)', 'Romanian Deadlift', 'RDL'], { equipment: 'barbell', muscles: ['hamstrings', 'glutes'], swapGroup: 'hinge' }),
  ex(ID.dbRdl, 'Dumbbell Romanian Deadlift', ['Romanian Deadlift (Dumbbell)'], { equipment: 'dumbbell', muscles: ['hamstrings', 'glutes'], swapGroup: 'hinge' }),
  ex(ID.deadlift, 'Barbell Deadlift', ['Deadlift (Barbell)', 'Deadlift', 'Conventional Deadlift'], { role: 'main', equipment: 'barbell', muscles: ['back', 'hamstrings'], swapGroup: 'hinge' }),
  ex(ID.dbPress, 'Dumbbell Shoulder Press', ['Shoulder Press (Dumbbell)', 'Dumbbell Overhead Press', 'Seated Dumbbell Press'], { equipment: 'dumbbell', muscles: ['shoulders'], swapGroup: 'v-press' }),
  ex(ID.ohp, 'Barbell Overhead Press', ['Overhead Press (Barbell)', 'Shoulder Press (Barbell)', 'Military Press'], { role: 'main', equipment: 'barbell', muscles: ['shoulders'], swapGroup: 'v-press' }),
  ex(ID.machinePress, 'Machine Shoulder Press', ['Shoulder Press (Machine)'], { equipment: 'machine', muscles: ['shoulders'], swapGroup: 'v-press' }),
  ex(ID.pulldown, 'Cable Lat Pulldown', ['Lat Pulldown (Cable)', 'Lat Pulldown', 'Cable Pulldown'], { equipment: 'cable', muscles: ['back'], swapGroup: 'v-pull' }),
  ex(ID.pullup, 'Pull-Up', ['Pull Up', 'Pullup', 'Pull Up (Bodyweight)', 'Pull-Up (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['back'], swapGroup: 'v-pull' }),
  ex(ID.lateral, 'Dumbbell Lateral Raise', ['Lateral Raise (Dumbbell)', 'Lateral Raise'], { equipment: 'dumbbell', muscles: ['shoulders'], swapGroup: 'raise' }),
  ex(ID.pushdown, 'Cable Triceps Pushdown', ['Triceps Pushdown', 'Tricep Pushdown (Cable)', 'Tricep Extension (Cable)'], { equipment: 'cable', muscles: ['triceps'], swapGroup: 'triceps' }),
  ex(ID.curl, 'Dumbbell Biceps Curl', ['Bicep Curl (Dumbbell)', 'Dumbbell Curl', 'Biceps Curl (Dumbbell)'], { equipment: 'dumbbell', muscles: ['biceps'], swapGroup: 'biceps' }),
  ex(ID.hammer, 'Dumbbell Hammer Curl', ['Hammer Curl (Dumbbell)', 'Hammer Curl'], { equipment: 'dumbbell', muscles: ['biceps'], swapGroup: 'biceps' }),
  ex(ID.facePull, 'Cable Face Pull', ['Face Pull', 'Face Pull (Cable)'], { equipment: 'cable', muscles: ['shoulders'], swapGroup: 'rear-delt' }),
  ex(ID.legCurl, 'Machine Leg Curl', ['Leg Curl (Machine)', 'Lying Leg Curl', 'Seated Leg Curl'], { equipment: 'machine', muscles: ['hamstrings'], swapGroup: 'curl' }),
  ex(ID.legExt, 'Machine Leg Extension', ['Leg Extension (Machine)', 'Leg Extension'], { equipment: 'machine', muscles: ['quads'], swapGroup: 'extension' }),
  ex(ID.crunch, 'Cable Crunch', ['Crunch (Cable)'], { equipment: 'cable', muscles: ['abs'], swapGroup: 'core' }),
  ex(ID.pushup, 'Push-Up', ['Push Up', 'Pushup', 'Push-Up (Bodyweight)', 'Push Up (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['chest'], swapGroup: 'h-press' }),
  ex(ID.treadmill, 'Treadmill Run', ['Treadmill', 'Running (Treadmill)'], { equipment: 'machine', type: 'cardio', muscles: ['legs'], swapGroup: 'run' }),
  ex(ID.run, 'Outdoor Run', ['Running', 'Run', 'Outdoor Running'], { equipment: 'none', type: 'cardio', muscles: ['legs'], swapGroup: 'run' }),
  ex(ID.bike, 'Stationary Bike', ['Bike', 'Cycling (Indoor)', 'Exercise Bike'], { equipment: 'machine', type: 'cardio', muscles: ['legs'], swapGroup: 'bike' }),
  ex(ID.rower, 'Rowing Machine', ['Rowing', 'Rower', 'Indoor Row'], { equipment: 'machine', type: 'cardio', muscles: ['back', 'legs'], swapGroup: 'row-cardio' }),
  ex(ID.stairs, 'Stair Climber', ['Stair Climber (Machine)', 'Stairmaster'], { equipment: 'machine', type: 'cardio', muscles: ['legs'], swapGroup: 'stairs' }),
  ex(ID.reverseLunge, 'Reverse Lunge', ['Reverse Lunge (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['quads', 'glutes'], swapGroup: 'lunge', category: 'Legs' }),
  ex(ID.pikePushup, 'Pike Push-Up', ['Pike Push Up', 'Pike Push Up (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['shoulders'], swapGroup: 'v-press', category: 'Shoulders' }),
  ex(ID.gluteBridge, 'Glute Bridge', ['Glute Bridge (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['glutes'], swapGroup: 'bridge', category: 'Legs' }),
  ex(ID.deadBug, 'Dead Bug', ['Dead Bug (Bodyweight)'], { equipment: 'bodyweight', type: 'bodyweight', muscles: ['abs'], swapGroup: 'core', category: 'Core' }),
];

/** Strong, Hevy, and other spellings live in data/aliases.json so a rename is one line. */
export function aliasEntry(id) {
  return aliasFile[id] || { strong: [], hevy: [], other: [] };
}

export function aliasLabels(id) {
  const entry = aliasEntry(id);
  return [...(entry.strong || []), ...(entry.hevy || []), ...(entry.other || [])];
}

function withAliasFile(exercise) {
  const labels = aliasLabels(exercise.id);
  return { ...exercise, aliases: labels.length ? labels : [...(exercise.aliases || [])] };
}

const STRONG_OWNER = new Map();
for (const [id, entry] of Object.entries(aliasFile)) {
  for (const name of entry.strong || []) STRONG_OWNER.set(name, id);
}

function ownedElsewhere(alias, id) {
  const owner = STRONG_OWNER.get(alias);
  return Boolean(owner && owner !== id);
}

export function strongOwnerId(name) {
  return STRONG_OWNER.get(name) || '';
}

export const EXERCISES = [...BASE_EXERCISES, ...strongCatalog].map(withAliasFile);

/** Catalog records plus anything saved on this phone. Built-in spellings come from the alias file. */
export function withCatalog(stored = []) {
  const byId = new Map(EXERCISES.map((exercise) => [exercise.id, {
    ...exercise,
    userAliases: [],
  }]));
  for (const record of stored || []) {
    if (!record?.id) continue;
    const base = byId.get(record.id);
    if (base) {
      byId.set(record.id, {
        ...base,
        ...record,
        name: base.name,
        equipment: base.equipment,
        type: base.type,
        muscles: base.muscles,
        role: base.role,
        restSec: record.restSec || base.restSec,
        swapGroup: base.swapGroup,
        aliases: [...new Set([
          ...base.aliases,
          ...(record.aliases || []).filter((alias) => !ownedElsewhere(alias, record.id)),
        ])],
        userAliases: [...(record.userAliases || [])],
        deleted: Boolean(record.deleted),
      });
    } else if (!record.deleted) {
      byId.set(record.id, { ...record, userAliases: [...(record.userAliases || [])] });
    }
  }
  return [...byId.values()].filter((exercise) => exercise && !exercise.deleted);
}

export const PLAN_EXERCISES = [
  { exerciseId: ID.squat, sets: 3, targetReps: 5, targetWeight: 95, unit: 'lb' },
  { exerciseId: ID.bench, sets: 3, targetReps: 5, targetWeight: 95, unit: 'lb' },
  { exerciseId: ID.row, sets: 3, targetReps: 8, targetWeight: 85, unit: 'lb' },
  { exerciseId: ID.rdl, sets: 3, targetReps: 8, targetWeight: 95, unit: 'lb' },
  { exerciseId: ID.dbPress, sets: 3, targetReps: 8, targetWeight: 30, unit: 'lb' },
  { exerciseId: ID.pulldown, sets: 3, targetReps: 10, targetWeight: 80, unit: 'lb' },
];

export function exerciseById(list = EXERCISES) {
  return new Map(list.map((exercise) => [exercise.id, exercise]));
}
