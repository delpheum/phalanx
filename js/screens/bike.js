import { renderCardio } from './cardio.js';

export async function render(root, ctx) {
  return renderCardio(root, { ...ctx, kind: 'bike' });
}

export function destroy() {}
