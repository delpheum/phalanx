export function epley(weight, reps) {
  const load = Number(weight);
  const count = Number(reps);
  if (!(load > 0) || !(count > 0)) return null;
  if (count === 1) return load;
  return load * (1 + count / 30);
}

export function brzycki(weight, reps) {
  const load = Number(weight);
  const count = Number(reps);
  if (!(load > 0) || !(count > 0) || count >= 37) return null;
  if (count === 1) return load;
  return load * (36 / (37 - count));
}

export function estimate1RM(weight, reps, formula = 'epley') {
  if (formula === 'brzycki') return brzycki(weight, reps);
  if (formula === 'hybrid') {
    const left = epley(weight, reps);
    const right = brzycki(weight, reps);
    if (left == null) return right;
    if (right == null) return left;
    return (left + right) / 2;
  }
  return epley(weight, reps);
}
