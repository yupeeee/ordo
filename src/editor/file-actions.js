import { outputLength } from '../citations/references.js';
import { deck, replaceDeck, starter } from '../deck/model.js';
import { $, isPresenting, toast, waitFrame } from './dom.js';
import { editHistory, endTyping, initializeHistory, markSaved } from './history.js';
import { t } from './language.js';
import { closeOutline, finishEmptyHeadings } from './outline.js';
import { changed, selectSlide } from './session.js';
import { isReady } from './status.js';
import { closePop, refreshGlobal } from './toolbar.js';
import { setTrayMobile } from './tree.js';
import { hasUnsavedChanges, readingPictures } from './unsaved.js';
import { exportPdfDocument } from '../export/pdf/writer.js';
import { exportStandalone } from '../export/standalone.js';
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
import { projectBlob, projectRecord, readPortable } from '../files/project.js';
import { fileToken } from '../files/tokens.js';

let fileTask = null;
function fileProblem(title, detail) {
  $('fileTitle').textContent = title;
  $('fileNote').textContent = detail;
  $('fileProgress').hidden = true;
  $('fileCancel').textContent = t('Close', '닫기');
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
    $('fileCancel').textContent = t('Cancel', '취소');
    const preparing = t('Preparing the presentation…', '프레젠테이션 준비 중…');
    progress(readingPictures.size ? t('Preparing images…', '이미지 준비 중…') : preparing);
    $('fileStatus').showModal();
    if (readingPictures.size) await Promise.all([...readingPictures]);
    await waitFrame();
    progress(preparing);
    const message = await operation(progress, task.signal, target);
    if (!task.signal.aborted) {
      $('fileStatus').close();
      if (message) toast(message);
      return true;
    }
  } catch (err) {
    if (!task.signal.aborted) {
      fileProblem(
        t('Could not finish', '작업을 완료하지 못했습니다.'),
        err?.userMessage ||
          t(
            'The file could not be created. Your slides are still here.',
            '파일을 만들 수 없습니다. 현재 슬라이드는 그대로 유지됩니다.',
          ),
      );
      console.warn('ordo file operation', err.message);
    }
  } finally {
    fileTask = null;
    $('fileCancel').disabled = false;
  }
}

// An older linked project may contain the user's only high-resolution copy.
// Ask before the first replacement. A successful write sets a fresh target.
async function confirmCompression(signal) {
  const button = $('confirmCompression');
  $('fileNote').textContent = t(
    'Saving will replace some embedded images with smaller versions. Fine detail may be lost when zooming in. To keep both projects, cancel and choose Save As.',
    '저장하면 일부 이미지가 압축되어 확대할 때 세부 정보가 손실될 수 있습니다. 기존 프로젝트도 보관하려면 취소하고 ‘다른 이름으로 저장’을 선택하세요.',
  );
  $('fileProgress').hidden = true;
  button.hidden = false;
  $('fileCancel').focus();
  await new Promise((resolve) => {
    button.onclick = resolve;
    signal.addEventListener('abort', resolve, { once: true });
  });
  button.onclick = null;
  button.hidden = true;
  $('fileProgress').hidden = false;
  signal.throwIfAborted();
}

function saveProject(asCopy = false) {
  finishEmptyHeadings();
  return fileAction(
    t('Saving project', '프로젝트 저장 중'),
    async (progress, signal, target) => {
      // Capture the editor state before the asynchronous image and file work.
      changed(true, false);
      const draft = editHistory.last;
      const { record, reduced } = await projectRecord(false, progress, signal);
      if (target?.loaded && reduced) await confirmCompression(signal);
      progress(t('Saving project…', '프로젝트 저장 중…'));
      const project = await projectBlob(record);
      signal.throwIfAborted();
      if (target) {
        const message = await writePresentation(project, target, progress, signal);
        markSaved(draft);
        return message;
      }
      progress(t('Downloading your project…', '프로젝트 다운로드 중…'));
      downloadBlob(project, portableName('ordo'));
      markSaved(draft);
      const current = activeFile();
      if (current)
        return t(
          `Saved a copy. Save still updates ${current.handle.name}.`,
          `사본을 저장했습니다. ‘저장’을 누르면 기존 파일 ‘${current.handle.name}’에 저장됩니다.`,
        );
      return t(
        'Downloaded a .ordo project. Open it with Load.',
        '.ordo 프로젝트를 다운로드했습니다. ‘불러오기’로 열 수 있습니다.',
      );
    },
    () => selectSaveTarget(asCopy),
  );
}

function openProject(file, launchHandle = null) {
  return fileAction(
    t('Loading presentation', '프레젠테이션 불러오는 중'),
    async (progress, signal, chosen) => {
      const { file: source, handle } = chosen;
      const next = await readPortable(source, progress);
      const signature = handle && /\.ordo$/i.test(handle.name) ? await fileSignature(source) : null;
      if (signal.aborted) return;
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
        throw fileError(
          t(
            'These slides could not be displayed. The open presentation was kept.',
            '슬라이드를 표시할 수 없습니다. 열려 있던 프레젠테이션은 그대로 유지됩니다.',
          ),
        );
      }
      if (handle && /\.ordo$/i.test(handle.name) && typeof handle.createWritable === 'function')
        rememberFile({ handle, signature, loaded: true });
      else updateFileTarget();
      changed(true);
      setTrayMobile(false);
      const count = outputLength();
      return t(
        `Loaded ${count} slides · Undo to go back`,
        `슬라이드 ${count}장을 불러왔습니다. ‘실행 취소’로 되돌릴 수 있습니다.`,
      );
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

function startNewPresentation() {
  closePop();
  closeOutline();
  replaceDeck(starter());
  deck.fileTargetId = fileToken();
  updateFileTarget();
  refreshGlobal();
  selectSlide(0, true, true);
  changed(true);
  setTrayMobile(false);
}

function closeWindow() {
  // Some browsers leave user-opened windows open even after an explicit close.
  window.close();
  if (!window.closed) toast(t('You can close this window now.', '이제 창을 닫아도 됩니다.'));
}

function requestQuit() {
  if (!isReady || fileTask || document.querySelector('dialog[open]')) return;
  closePop();
  $('snack').hidden = true;
  if (!hasUnsavedChanges()) return closeWindow();
  $('quitDialog').showModal();
}

function initQuit() {
  const dialog = $('quitDialog');
  $('quitOrdo').onclick = requestQuit;
  $('quitCancel').onclick = () => dialog.close();
  $('quitDiscard').onclick = () => {
    dialog.close();
    // Detach imports from the discarded deck. If the window stays open,
    // the starter presentation is clean and Undo can recover the previous one.
    readingPictures.clear();
    startNewPresentation();
    closeWindow();
  };
  $('quitSave').onclick = async () => {
    dialog.close();
    const saved = await saveProject();
    if (!saved || hasUnsavedChanges()) return;
    // A download request doesn't tell us whether the file reached disk.
    if (!activeFile()) {
      toast(t('Check your download before quitting.', '종료하기 전에 다운로드한 파일을 확인하세요.'));
      return;
    }
    closeWindow();
  };

  // macOS or the browser may consume these shortcuts before the page sees
  // a key event. Keep the native beforeunload fallback armed throughout.
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !event.cancelable ||
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        event.metaKey === event.ctrlKey ||
        !hasUnsavedChanges()
      )
        return;
      const key = event.key.toLowerCase();
      const quit = event.metaKey && (event.code === 'KeyQ' || key === 'q');
      const close = event.code === 'KeyW' || key === 'w';
      if (!quit && !close) return;
      event.preventDefault();
      if (!event.repeat) requestQuit();
    },
    true,
  );
}

function initFiles() {
  initQuit();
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
    fileAction(t('Exporting standalone HTML', '독립 실행형 HTML 내보내는 중'), exportStandalone);
  };
  $('newProject').onclick = () => {
    if (!isReady || fileTask) return;
    startNewPresentation();
    toast(
      t(
        'New presentation · Undo to go back',
        '새 프레젠테이션을 만들었습니다. ‘실행 취소’로 되돌릴 수 있습니다.',
      ),
    );
  };
  $('exportPDF').onclick = () => {
    finishEmptyHeadings();
    fileAction(t('Exporting PDF', 'PDF 내보내는 중'), exportPdfDocument);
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
      $('quitDialog').open ||
      $('pdfPicker').open ||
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
    else
      toast(
        t(
          'Drop a .ordo project or an editable HTML presentation.',
          '.ordo 프로젝트나 편집 가능한 HTML 프레젠테이션을 끌어다 놓으세요.',
        ),
      );
  });
}

// Start with a clean history only when the launched file actually opened.
async function openLaunchedProject(h, isFirstLaunch) {
  if (fileTask || document.querySelector('dialog[open]') || isPresenting()) {
    toast(
      t(
        'Finish the current action and use Load to open your project.',
        '현재 작업을 마친 후 ‘불러오기’로 프로젝트를 여세요.',
      ),
    );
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
    toast(t(`Opened ${h.name}`, `‘${h.name}’ 파일을 열었습니다.`));
  }

  return true;
}

export { fileProblem, initFiles, openLaunchedProject };
