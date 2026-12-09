const LB_PER_KG = 0.45359237;

export function displayUnit(settings) {
  if (settings?.liftUnit === 'kg' || settings?.liftUnit === 'lb') return settings.liftUnit;
  return settings?.units === 'metric' ? 'kg' : 'lb';
}

export function bodyWeightUnit(settings) {
  if (settings?.bodyUnit === 'kg' || settings?.bodyUnit === 'lb') return settings.bodyUnit;
  return displayUnit(settings);
}

export function distancePreference(settings) {
  if (settings?.distanceUnit === 'km' || settings?.distanceUnit === 'mi') return settings.distanceUnit;
  return displayUnit(settings) === 'kg' ? 'km' : 'mi';
}

export function convertWeight(value, fromUnit, toUnit) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const from = fromUnit === 'kg' ? 'kg' : 'lb';
  const to = toUnit === 'kg' ? 'kg' : 'lb';
  if (from === to) return n;
  const kg = from === 'kg' ? n : n * LB_PER_KG;
  return to === 'kg' ? kg : kg / LB_PER_KG;
}

export function trimNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(n * 10) / 10;
  return String(rounded).replace(/\.0$/, '');
}

export function formatPlainNumber(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return String(Math.round(n * 100000) / 100000);
}
