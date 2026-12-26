import { nowIso } from './time.js';

export const NUTRITION_LOG_FORMAT = 'phalanx.nutrition.log';

export const DEFAULT_TARGETS = {
  calories: 2200,
  protein: 160,
  carbs: 220,
  fat: 70,
};

export const STAPLES = [
  { id: 'eggs', name: 'Eggs (2)', calories: 140, protein: 12, carbs: 1, fat: 10 },
  { id: 'yogurt', name: 'Greek yogurt', calories: 130, protein: 17, carbs: 8, fat: 4 },
  { id: 'chicken', name: 'Chicken breast', calories: 180, protein: 35, carbs: 0, fat: 4 },
  { id: 'rice', name: 'Rice (1 cup)', calories: 200, protein: 4, carbs: 45, fat: 0 },
  { id: 'banana', name: 'Banana', calories: 105, protein: 1, carbs: 27, fat: 0 },
  { id: 'oats', name: 'Oatmeal', calories: 150, protein: 5, carbs: 27, fat: 3 },
  { id: 'shake', name: 'Protein shake', calories: 160, protein: 30, carbs: 8, fat: 3 },
  { id: 'pb', name: 'Peanut butter', calories: 190, protein: 8, carbs: 7, fat: 16 },
];

export function nutritionTargets(settings) {
  return {
    calories: positive(settings?.calorieTarget, DEFAULT_TARGETS.calories),
    protein: positive(settings?.proteinTarget, DEFAULT_TARGETS.protein),
    carbs: positive(settings?.carbTarget, DEFAULT_TARGETS.carbs),
    fat: positive(settings?.fatTarget, DEFAULT_TARGETS.fat),
  };
}

function positive(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function nonNeg(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

export function liveFood(records) {
  return (records || []).filter((record) => record && !record.deleted && record.date);
}

export function foodOnDate(records, date) {
  const day = String(date || '').slice(0, 10);
  return liveFood(records)
    .filter((record) => record.date === day)
    .sort((a, b) => String(a.loggedAt || a.updatedAt || '').localeCompare(String(b.loggedAt || b.updatedAt || '')));
}

export function dayTotals(records, date) {
  return foodOnDate(records, date).reduce((sum, item) => ({
    calories: sum.calories + nonNeg(item.calories),
    protein: sum.protein + nonNeg(item.protein),
    carbs: sum.carbs + nonNeg(item.carbs),
    fat: sum.fat + nonNeg(item.fat),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
}

/**
 * @param {{ name?: string, calories?: any, protein?: any, carbs?: any, fat?: any, date?: string, meal?: string, id?: string, at?: string }} [fields]
 */
export function makeFoodEntry({
  name,
  calories,
  protein,
  carbs,
  fat,
  date,
  meal = '',
  id,
  at = nowIso(),
} = {}) {
  const label = String(name || '').trim();
  const day = String(date || '').slice(0, 10);
  if (!label || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return {
    id: id || crypto.randomUUID(),
    updatedAt: at,
    loggedAt: at,
    date: day,
    name: label.slice(0, 80),
    meal: String(meal || '').trim().slice(0, 40),
    calories: nonNeg(calories),
    protein: nonNeg(protein),
    carbs: nonNeg(carbs),
    fat: nonNeg(fat),
    deleted: false,
  };
}

export function progressRatio(value, target) {
  if (!(target > 0)) return 0;
  return Math.max(0, Math.min(1, Number(value) / target));
}
