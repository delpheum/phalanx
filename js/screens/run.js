import { renderCardio } from './cardio.js';

export async function render(root, ctx) {
  return renderCardio(root, { ...ctx, kind: 'run' });
}

export function destroy() {}
