import { $, isPresenting, toast } from './dom.js';
import { t } from './language.js';

const readingPictures = new Set();
let edited = false;

function warnBeforeLeaving(event) {
  // Only the browser can show a dialog while the page is closing.
  event.preventDefault();
  event.returnValue = true;

  // If the user stays, offer Save without interrupting the current edit.
  if (!event.isTrusted) return;
  requestAnimationFrame(() => {
    if (!edited && !readingPictures.size) return;
    if (isPresenting() || document.querySelector('dialog[open]')) return;
    toast(t('Save changes?', '변경 사항을 저장할까요?'), { save: true });
  });
}

function updateCloseWarning(changed = edited) {
  edited = changed;
  if (edited || readingPictures.size) {
    window.addEventListener('beforeunload', warnBeforeLeaving);
  } else {
    window.removeEventListener('beforeunload', warnBeforeLeaving);
    if (!$('toastSave').hidden) $('snack').hidden = true;
  }
}

export { readingPictures, updateCloseWarning };
