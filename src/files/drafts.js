import { deck, replaceDeck, starter } from '../deck/model.js';
import { $, toast } from '../editor/dom.js';
import { isReady } from '../editor/status.js';
import { isFileToken } from './tokens.js';
import { decodeProject, validDraft } from './validation.js';

let saveTimer,
  pending = 0,
  savedSequence = 0,
  localDB = null,
  storageMode = 'off',
  storageRoot;

let embeddedIssue = false,
  embeddedId = '';

// Loading another file into a saved presentation must not replace the original
// presentation's local draft. A reload of this tab resumes the file being edited.
let draftSlot = '';

function initDrafts() {
  replaceDeck(starter());

  try {
    const payload = $('ordoData').textContent.trim();
    if (payload !== 'null') {
      const bundle = decodeProject(payload);
      replaceDeck(bundle.deck);
      embeddedId = bundle.id;
    }
  } catch {
    embeddedIssue = true;
  }
  $('ordoData').textContent = 'null';

  storageRoot =
    'ordo:' +
    (window.ordoHosted?.slot || location.pathname) +
    (embeddedId ? ':' + embeddedId : embeddedIssue ? ':unreadable' : '');

  try {
    if (
      embeddedId &&
      history.state?.ordoSource === embeddedId &&
      isFileToken(history.state.ordoSlot)
    )
      draftSlot = history.state.ordoSlot;
  } catch {}

  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save();
  });
}

function draftLocation() {
  return storageRoot + (draftSlot ? ':opened:' + draftSlot : '');
}
function switchDraft() {
  const next =
    embeddedId && isFileToken(deck.openedId) && deck.openedId !== embeddedId ? deck.openedId : '';
  if (next === draftSlot) return;
  draftSlot = next;
  try {
    history.replaceState({ ...history.state, ordoSource: embeddedId, ordoSlot: draftSlot }, '');
  } catch {}
}

function indicator(state, message) {
  $('saveIndicator').dataset.state = state;
  $('saveText').textContent = message;
  $('saveIndicator').title =
    state === 'error' ? message : 'Save a .ordo project to edit on any computer with ordo.';
}
function openDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject();
      return;
    }
    let req = indexedDB.open('ordo', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('decks')) req.result.createObjectStore('decks');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(req.error);
  });
}
async function loadDraft() {
  let found;
  const storageKey = draftLocation();
  try {
    localDB = await openDB();
    found = await new Promise((yes, no) => {
      const req = localDB.transaction('decks').objectStore('decks').get(storageKey);
      req.onsuccess = () => yes(req.result);
      req.onerror = () => no(req.error);
    });
    storageMode = 'idb';
  } catch {
    try {
      found = JSON.parse(localStorage.getItem(storageKey) || 'null');
      storageMode = 'local';
    } catch {
      storageMode = 'off';
    }
  }
  if (found == null) return;
  if (validDraft(found)) {
    replaceDeck(found);
  } else {
    // Leave an unreadable draft untouched, even after the first autosave.
    storageMode = 'off';
    toast('This browser draft could not be opened. Use Save to keep new edits.');
  }
}
function save() {
  clearTimeout(saveTimer);
  if (!isReady || savedSequence === pending) return;
  switchDraft();
  const storageKey = draftLocation(),
    seq = pending;
  const ok = () => {
    if (seq === pending) {
      savedSequence = seq;
      indicator('ok', 'Draft saved locally');
    }
  };
  const failed = () => {
    if (seq === pending) indicator('error', 'Use Save to keep your edits.');
  };
  try {
    if (storageMode === 'idb') {
      let tx = localDB.transaction('decks', 'readwrite');
      tx.objectStore('decks').put(deck, storageKey);
      tx.oncomplete = ok;
      tx.onabort = tx.onerror = failed;
    } else if (storageMode === 'local') {
      localStorage.setItem(storageKey, JSON.stringify(deck));
      ok();
    } else failed();
  } catch {
    failed();
  }
}

function scheduleDraft(immediate) {
  pending++;
  clearTimeout(saveTimer);
  if (storageMode !== 'off') indicator('busy', 'Saving draft…');
  if (immediate) save();
  else saveTimer = setTimeout(save, 220);
}

export {
  embeddedId,
  embeddedIssue,
  initDrafts,
  loadDraft,
  localDB,
  save,
  scheduleDraft,
  storageRoot,
};
