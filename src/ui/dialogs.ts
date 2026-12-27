// Small dialogs.
import { el, type Kid } from '../menu.ts';

export function dialog(...kids: Kid[]) {
  const d: HTMLDialogElement = el('dialog', { onclose: () => d.remove() }, ...kids);
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  d.showModal();
  return d;
}
export function ask(title: string, value: string, done: (typed: string) => void) {
  const input = el('input', { value, 'aria-label': title, required: true, maxLength: 60 });
  const d = dialog(
    el(
      'form',
      {
        onsubmit: (e) => {
          e.preventDefault();
          const v = input.value.trim();
          if (v) {
            d.close();
            done(v);
          }
        },
      },
      el('h2', {}, title),
      input,
      el(
        'div',
        { class: 'buttons' },
        el('button', { type: 'button', onclick: () => d.close() }, 'Cancel'),
        el('button', { class: 'primary' }, 'Save'),
      ),
    ),
  );
  input.select();
}
export function confirmThen(question: string, verb: string, run: () => void) {
  const d = dialog(
    el('h2', {}, question),
    el('p', {}, "This can't be undone."),
    el(
      'div',
      { class: 'buttons' },
      el('button', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Cancel'),
      el(
        'button',
        {
          type: 'button',
          class: 'primary danger',
          onclick: () => {
            d.close();
            run();
          },
        },
        verb,
      ),
    ),
  );
}
