import { outputLength } from '../citations/references.js';
import { deck, replaceDeck, starter } from '../deck/model.js';
import { $, isPresenting, toast, waitFrame } from './dom.js';
import { editHistory, endTyping, initializeHistory } from './history.js';
import { readingPictures } from './inspector.js';
import { closeOutline, finishEmptyHeadings } from './outline.js';
import { changed, selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop, refreshGlobal } from './toolbar.js';
import { setTrayMobile } from './tree.js';
import { exportPdfDocument } from '../export/pdf/writer.js';
import { exportStandalone } from '../export/standalone.js';
import { save } from '../files/drafts.js';
import {
  activeFile,
  canceledPicker,
  choosePresentation,
  downloadBlob,
  fileError,
  fileSignature,
  portableName,
  rememberFile,
  selectSaveTarget,
  updateFileTarget,
  writePresentation,
} from '../files/handles.js';
import { projectBlob, readPortable } from '../files/project.js';
import { fileToken } from '../files/tokens.js';

let fileTask = null;
function fileProblem(title, detail) {
  $('fileTitle').textContent = title;
  $('fileNote').textContent = detail;
  $('fileProgress').hidden = true;
  $('fileCancel').textContent = 'Close';
  $('fileCancel').disabled = false;
  if (!$('fileStatus').open) $('fileStatus').showModal();
}

async function fileAction(label, operation, choose) {
  if (!isReady || fileTask || $('fileStatus').open) return;
  const task = new AbortController();
  fileTask = task;
  const progress = (text, at, total) => {
    if (task.signal.aborted) throw new DOMException('Canceled', 'AbortError');
    $('fileNote').textContent = text;
    if (total) {
      $('fileProgress').max = total;
      $('fileProgress').value = at;
    } else $('fileProgress').removeAttribute('value');
  };
  try {
    closePop();
    $('snack').hidden = true;
    // File pickers and permission prompts require the original user activation.
    const target = choose ? await choose() : null;
    if (target === canceledPicker) return;
    $('fileTitle').textContent = label;
    $('fileProgress').hidden = false;
    $('fileCancel').textContent = 'Cancel';
    progress(readingPictures.size ? 'Finishing image uploads…' : 'Preparing the presentation…');
    $('fileStatus').showModal();
    if (readingPictures.size) await Promise.all([...readingPictures]);
    await waitFrame();
    progress('Preparing the presentation…');
    const message = await operation(progress, task.signal, target);
    if (!task.signal.aborted) {
      $('fileStatus').close();
      if (message) toast(message);
    }
  } catch (err) {
    if (!task.signal.aborted) {
      fileProblem(
        'Could not finish',
        err?.userMessage || 'The file could not be created. Your slides are still here.',
      );
      console.warn('ordo file operation', err.message);
    }
  } finally {
    fileTask = null;
    $('fileCancel').disabled = false;
  }
}

function saveProject(asCopy = false) {
  finishEmptyHeadings();
  return fileAction(
    'Saving project',
    async (progress, signal, target) => {
      const project = await projectBlob();
      signal.throwIfAborted();
      if (target) {
        const message = await writePresentation(project, target, progress, signal);
        changed(true, false);
        return message;
      }
      progress('Downloading your project…');
      downloadBlob(project, portableName('ordo'));
      if (activeFile()) return 'Saved a copy. Save still updates ' + activeFile().handle.name + '.';
      return 'Downloaded a .ordo project. Open it with Load.';
    },
    () => selectSaveTarget(asCopy),
  );
}

function openProject(file, launchHandle = null) {
  return fileAction(
    'Loading presentation',
    async (progress, signal, chosen) => {
      const { file: source, handle } = chosen;
      const next = await readPortable(source, progress);
      const signature = handle && /\.ordo$/i.test(handle.name) ? await fileSignature(source) : null;
      if (signal.aborted) return;
      save();
      closeOutline();
      const before = deck;
      next.fileTargetId = fileToken();
      try {
        replaceDeck(next);
        refreshGlobal();
        selectSlide(deck.active, true, true);
      } catch {
        replaceDeck(before);
        refreshGlobal();
        selectSlide(deck.active, true, true);
        throw fileError('These slides could not be displayed. The open presentation was kept.');
      }
      if (handle && /\.ordo$/i.test(handle.name) && typeof handle.createWritable === 'function')
        rememberFile({ handle, signature });
      else updateFileTarget();
      changed(true);
      setTrayMobile(false);
      return 'Loaded ' + outputLength() + ' slides · Undo to go back';
    },
    file ? () => ({ file, handle: launchHandle }) : choosePresentation,
  );
}

// Import dropped files without assigning a save destination.
function droppedProject(e) {
  return (
    e.dataTransfer?.types.includes('Files') &&
    !isPresenting() &&
    !document.querySelector('dialog[open]')
  );
}

function initFiles() {
  $('fileCancel').onclick = () => {
    if (fileTask) fileTask.abort();
    $('fileStatus').close();
  };
  $('fileStatus').oncancel = (e) => {
    if ($('fileCancel').disabled) e.preventDefault();
    else fileTask?.abort();
  };

  $('openFile').onchange = () => {
    const file = $('openFile').files[0];
    $('openFile').value = '';
    if (file) openProject(file);
  };
  $('loadProject').onclick = () => openProject();
  $('saveProject').onclick = $('saveMenuItem').onclick = () => saveProject();
  $('saveAs').onclick = () => saveProject(true);
  $('exportHTML').onclick = () => {
    finishEmptyHeadings();
    fileAction('Exporting standalone HTML', exportStandalone);
  };
  $('newProject').onclick = () => {
    if (!isReady || fileTask) return;
    closePop();
    closeOutline();
    save();
    replaceDeck(starter());
    deck.fileTargetId = fileToken();
    updateFileTarget();
    refreshGlobal();
    selectSlide(0, true, true);
    changed(true);
    setTrayMobile(false);
    toast('New presentation · Undo to go back');
  };
  $('exportPDF').onclick = () => {
    finishEmptyHeadings();
    fileAction('Exporting PDF', exportPdfDocument);
  };
  document.addEventListener('keydown', (event) => {
    if (
      event.isComposing ||
      event.defaultPrevented ||
      event.altKey ||
      !(event.metaKey || event.ctrlKey)
    )
      return;
    const key = event.code === 'KeyS' ? 's' : event.code === 'KeyO' ? 'o' : event.key.toLowerCase();
    if (key !== 's' && (key !== 'o' || event.shiftKey)) return;
    event.preventDefault();
    if (
      !isReady ||
      fileTask ||
      event.repeat ||
      $('templates').open ||
      $('mathGuide').open ||
      $('gridDialog')?.open ||
      $('fileStatus').open
    )
      return;
    if (key === 's') saveProject(event.shiftKey);
    else openProject();
  });

  document.addEventListener('dragover', (e) => {
    if (droppedProject(e)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  document.addEventListener('drop', (e) => {
    if (!droppedProject(e)) return;
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && /\.(ordo|html?)$/i.test(f.name)) openProject(f);
    else toast('Drop a .ordo project or an editable HTML presentation.');
  });
}

// A launch from the installed app gets its own draft and starts with a
// clean history only when the selected file actually opened.
async function openLaunchedProject(h, isFirstLaunch) {
  if (fileTask || document.querySelector('dialog[open]') || isPresenting()) {
    toast('Finish the current action and use Load to open your project.');
    return;
  }
  const original = deck;
  const fresh = isFirstLaunch && editHistory.past.length === 0;
  await openProject(await h.getFile(), h);
  if (deck === original) return;
  if (fresh) {
    editHistory.past = [];
    editHistory.future = [];
    endTyping();
    initializeHistory();
    toast('Opened ' + h.name);
  }

  return true;
}

export { fileProblem, initFiles, openLaunchedProject };
