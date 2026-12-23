import { $ } from './dom.js';

const readingPictures = new Set();
let edited = false;
const hasUnsavedChanges = () => edited || readingPictures.size > 0;

function warnBeforeLeaving(event) {
  // Browser-owned closes get one native warning. Staying on the page
  // returns directly to the editor without queuing a second prompt.
  event.preventDefault();
  event.returnValue = true;
}

function updateCloseWarning(changed = edited) {
  edited = changed;
  const pending = hasUnsavedChanges();
  $('saveProject').toggleAttribute('data-unsaved', pending);
  $('saveHint').hidden = pending;
  $('unsavedLabel').hidden = !pending;
  if (pending) window.addEventListener('beforeunload', warnBeforeLeaving);
  else window.removeEventListener('beforeunload', warnBeforeLeaving);
}

export { hasUnsavedChanges, readingPictures, updateCloseWarning };
