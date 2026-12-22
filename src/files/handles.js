import { deck } from '../deck/model.js';
import { $, elem } from '../editor/dom.js';
import { fileToken, isFileToken } from './tokens.js';
import { localDB, storageRoot } from './drafts.js';

function portableName(extension) {
  const title = deck.slides[0].fields.title;
  let name = Array.from(
    title
      .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, 70)
    .join('')
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!name || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = 'ordo presentation';
  return name + '.' + extension;
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = elem('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Handles are browser-local. Each draft owns a private key, which follows
// Undo/Redo across loads but is never exported or accepted from imported HTML.
const fileTargets = new Map();
const fileTargetKey = (id) => 'ordo-target:' + storageRoot + ':' + id;
const activeFile = () => fileTargets.get(deck.fileTargetId);

let saveTitle;

function initHandles() {
  saveTitle = $('saveProject').title;
}

function updateFileTarget() {
  const target = activeFile();
  if (target?.signature) deck.fileRevision = target.signature;
  else delete deck.fileRevision;
  document.title = (target?.handle?.name || 'Slide editor') + ' — ordo';
  $('saveProject').title = target ? 'Save to ' + target.handle.name + ' (⌘S / Ctrl+S)' : saveTitle;
}
async function initFileTarget() {
  if (!isFileToken(deck.fileTargetId)) deck.fileTargetId = fileToken();
  else if (localDB) {
    const id = deck.fileTargetId;
    try {
      const stored = await new Promise((resolve, reject) => {
        const req = localDB.transaction('decks').objectStore('decks').get(fileTargetKey(id));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      // Another tab may have saved a different revision, or Save As may have
      // switched the destination while browser storage was unavailable.
      if (
        stored?.handle?.kind === 'file' &&
        /\.ordo$/i.test(stored.handle.name) &&
        stored.signature &&
        stored.signature === deck.fileRevision &&
        typeof stored.handle.createWritable === 'function'
      )
        fileTargets.set(id, stored);
    } catch {}
  }
  updateFileTarget();
}
function rememberFile(target) {
  const id = deck.fileTargetId;
  fileTargets.set(id, target);
  updateFileTarget();
  // Some contexts can write a file but cannot store its handle. In that case
  // the chosen file still works until this editor tab is closed.
  if (localDB)
    try {
      const tx = localDB.transaction('decks', 'readwrite');
      tx.objectStore('decks').put(target, fileTargetKey(id));
    } catch {}
}
async function fileSignature(blob) {
  if (!crypto.subtle) return null;
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
const htmlType = { description: 'Standalone slides', accept: { 'text/html': ['.html', '.htm'] } };
const projectType = {
  description: 'ordo project',
  accept: { 'application/octet-stream': ['.ordo'] },
};
const pickerOptions = { id: 'ordo-projects', types: [projectType], excludeAcceptAllOption: true };
const pickerUnavailable = (e) =>
  ['SecurityError', 'NotSupportedError', 'NotAllowedError', 'TypeError'].includes(e?.name);
const canceledPicker = Symbol('canceled');
async function selectSaveTarget(asCopy) {
  const existing = !asCopy && activeFile();
  if (existing) {
    const handle = existing.handle,
      mode = { mode: 'readwrite' };
    try {
      if (!handle.requestPermission || (await handle.requestPermission(mode)) === 'granted')
        return existing;
    } catch (e) {
      if (e.name === 'AbortError') return canceledPicker;
    }
    throw fileError(
      'Write access to ' + handle.name + ' is unavailable. Use Save As to choose another file.',
    );
  }
  if (typeof window.showSaveFilePicker !== 'function') return null;
  try {
    const handle = await window.showSaveFilePicker({
      ...pickerOptions,
      suggestedName: portableName('ordo'),
    });
    if (!/\.ordo$/i.test(handle.name))
      throw fileError('Choose a name ending in .ordo. The original file was kept.');
    return { handle };
  } catch (e) {
    if (e.name === 'AbortError') return canceledPicker;
    if (pickerUnavailable(e)) return null;
    if (e.userMessage) throw e;
    throw fileError(
      'The browser could not open the save dialog. Check file permissions and try again.',
    );
  }
}

function fileError(message) {
  return Object.assign(new Error(message), { userMessage: message });
}
async function writePresentation(project, target, progress, signal) {
  const { handle, signature } = target;
  let stream;
  try {
    progress('Saving ' + handle.name + '…');
    const next = await fileSignature(project);
    signal.throwIfAborted();
    stream = await handle.createWritable({ mode: 'exclusive' });
    // Write the temporary copy first. Check the original immediately before
    // committing, so an outside edit during a long write is preserved.
    await stream.write(project);
    signal.throwIfAborted();
    if (signature && handle.getFile) {
      const current = await handle.getFile();
      if ((await fileSignature(current)) !== signature)
        throw fileError(
          handle.name +
            ' changed outside this editor. Use Save As to keep both versions or Load to open the latest one.',
        );
    }
    signal.throwIfAborted();
    // Once the browser commits the replacement, cancellation is no longer possible.
    $('fileCancel').disabled = true;
    await stream.close();
    stream = null;
    rememberFile({ handle, signature: next });
    return 'Saved to ' + handle.name;
  } catch (err) {
    if (stream)
      try {
        await stream.abort();
      } catch {}
    if (err.userMessage || signal.aborted) throw err;
    throw fileError(
      'Could not write ' +
        handle.name +
        '. Your slides are still open. Check file access or use Save As to choose a different location.',
    );
  }
}

async function choosePresentation() {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        ...pickerOptions,
        types: [
          {
            description: 'ordo projects and HTML slides',
            accept: { ...projectType.accept, ...htmlType.accept },
          },
        ],
        multiple: false,
      });
      if (!handle) return canceledPicker;
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if (e.name === 'AbortError') return canceledPicker;
      if (!pickerUnavailable(e))
        throw fileError(
          'The browser could not open that presentation. Check access and try again.',
        );
    }
  }
  $('openFile').click();
  return canceledPicker;
}

export {
  activeFile,
  canceledPicker,
  choosePresentation,
  downloadBlob,
  fileError,
  fileSignature,
  initFileTarget,
  initHandles,
  portableName,
  rememberFile,
  selectSaveTarget,
  updateFileTarget,
  writePresentation,
};
