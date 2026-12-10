import { h } from './dom.js';

export function confirmedAsk(returnValue) {
  return returnValue === 'ok';
}

function closeOnBack(dialog) {
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dialog.close('');
  });
}

export function ask(root, { title, text, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, phrase = '', focusCancel = false }) {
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
    const keep = h('button', { type: 'submit', value: 'cancel', class: 'btn ghost' }, cancelLabel);
    if (input) {
      input.addEventListener('input', () => {
        ok.disabled = input.value.trim().toLowerCase() !== phrase;
      });
    }
    const dialog = h('dialog', { class: 'sheet' }, h('form', { method: 'dialog' },
      h('h2', {}, title),
      h('p', {}, text),
      input ? h('label', { class: 'field' }, `Type “${phrase}” to confirm`, input) : null,
      h('div', { class: 'actions' }, keep, ok),
    ));
    root.append(dialog);
    closeOnBack(dialog);
    dialog.addEventListener('close', () => {
      const yes = confirmedAsk(dialog.returnValue);
      dialog.remove();
      resolve(yes);
    }, { once: true });
    dialog.showModal();
    (input || (focusCancel ? keep : ok)).focus();
  });
}

let errorDialog = null;

/** Accessible notice with a dismiss button. One dialog at a time. */
export function tell(host, { title, text, dismissLabel = 'Dismiss' }) {
  const parent = host || (typeof document !== 'undefined' ? document.body : null);
  if (!parent) return Promise.resolve();
  return new Promise((resolve) => {
    const titleId = 'phalanx-dialog-title';
    const textId = 'phalanx-dialog-text';
    const dialog = h('dialog', {
      class: 'sheet',
      role: 'alertdialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': textId,
    }, h('h2', { id: titleId }, title),
      h('p', { id: textId }, text),
      h('form', { method: 'dialog' },
        h('div', { class: 'actions' },
          h('button', { type: 'submit', class: 'btn primary' }, dismissLabel),
        ),
      ),
    );
    parent.append(dialog);
    const done = () => {
      dialog.remove();
      resolve();
    };
    dialog.addEventListener('close', done, { once: true });
    closeOnBack(dialog);
    dialog.showModal();
    dialog.querySelector('button')?.focus();
  });
}

/** Returns the chosen action id, or "dismiss" if the dialog is closed. */
export function askText(root, { title, text = '', value = '', confirmLabel = 'Save', cancelLabel = 'Cancel', label = 'Name' }) {
  return new Promise((resolve) => {
    const input = h('input', {
      type: 'text',
      value,
      autocomplete: 'off',
      'aria-label': label,
    });
    const dialog = h('dialog', { class: 'sheet' }, h('form', { method: 'dialog' },
      h('h2', {}, title),
      text ? h('p', {}, text) : null,
      h('label', { class: 'field' }, label, input),
      h('div', { class: 'actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'btn ghost' }, cancelLabel),
        h('button', { type: 'submit', value: 'ok', class: 'btn primary' }, confirmLabel),
      ),
    ));
    (root || document.body).append(dialog);
    closeOnBack(dialog);
    dialog.addEventListener('close', () => {
      const saved = dialog.returnValue === 'ok' ? input.value : null;
      dialog.remove();
      resolve(saved);
    }, { once: true });
    dialog.showModal();
    input.focus();
  });
}

export function chooseAction(host, { title, text, actions }) {
  const parent = host || (typeof document !== 'undefined' ? document.body : null);
  if (!parent) return Promise.resolve('dismiss');
  return new Promise((resolve) => {
    const titleId = 'phalanx-dialog-title';
    const textId = 'phalanx-dialog-text';
    const buttons = (actions || [{ id: 'dismiss', label: 'Dismiss', primary: true }]).map((action) => h('button', {
      type: 'submit',
      value: action.id,
      class: action.primary ? 'btn primary' : 'btn ghost',
    }, action.label));
    const dialog = h('dialog', {
      class: 'sheet',
      role: 'alertdialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': textId,
    }, h('h2', { id: titleId }, title),
      h('p', { id: textId }, text),
      h('form', { method: 'dialog' }, h('div', { class: 'actions' }, buttons)),
    );
    parent.append(dialog);
    closeOnBack(dialog);
    dialog.addEventListener('close', () => {
      const value = dialog.returnValue || 'dismiss';
      dialog.remove();
      resolve(value);
    }, { once: true });
    dialog.showModal();
    (buttons.find((button) => button.classList.contains('primary')) || buttons[0])?.focus();
  });
}

export function reportError(text, title = 'Something went wrong') {
  const body = String(text || '').trim() || 'Something went wrong.';
  if (typeof document === 'undefined') return Promise.resolve();
  if (errorDialog) return errorDialog;
  errorDialog = tell(document.body, { title, text: body }).finally(() => {
    errorDialog = null;
  });
  return errorDialog;
}
