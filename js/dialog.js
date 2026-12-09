import { h } from './dom.js';

export function ask(root, { title, text, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, phrase = '' }) {
  return new Promise((resolve) => {
    const input = phrase
      ? h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': `Type ${phrase}` })
      : null;
    const ok = h('button', {
      type: 'submit',
      value: 'ok',
      class: danger ? 'btn danger' : 'btn primary',
      disabled: Boolean(phrase),
    }, confirmLabel);
    if (input) {
      input.addEventListener('input', () => {
        ok.disabled = input.value.trim().toLowerCase() !== phrase;
      });
    }
    const dialog = h('dialog', { class: 'sheet' }, h('form', { method: 'dialog' },
      h('h2', {}, title),
      h('p', {}, text),
      input ? h('label', { class: 'field' }, `Type “${phrase}” to confirm`, input) : null,
      h('div', { class: 'actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'btn ghost' }, cancelLabel),
        ok,
      ),
    ));
    root.append(dialog);
    dialog.addEventListener('close', () => {
      const yes = dialog.returnValue === 'ok';
      dialog.remove();
      resolve(yes);
    }, { once: true });
    dialog.showModal();
    (input || ok).focus();
  });
}
