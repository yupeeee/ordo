import { deck } from '../deck/model.js';
import { $, elem } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { fileToken } from './tokens.js';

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
// Keep handles in this tab. The key follows Undo/Redo across loads.
const fileTargets = new Map();
const activeFile = () => fileTargets.get(deck.fileTargetId);

function initHandles() {
  deck.fileTargetId = fileToken();
  updateFileTarget();
}

function updateFileTarget() {
  const target = activeFile();
  document.title = (target?.handle?.name || t('Slide editor', '슬라이드 편집기')) + ' — ordo';
  $('saveProject').title = target
    ? t(`Save to ${target.handle.name} (⌘S / Ctrl+S)`, `${target.handle.name}에 저장 (⌘S / Ctrl+S)`)
    : t(
        'Save an editable .ordo project (⌘S / Ctrl+S)',
        '편집 가능한 .ordo 프로젝트 저장 (⌘S / Ctrl+S)',
      );
}
function rememberFile(target) {
  fileTargets.set(deck.fileTargetId, target);
  updateFileTarget();
}
async function fileSignature(blob) {
  if (!crypto.subtle) return null;
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
function pickerOptions(includeHtml = false) {
  const description = includeHtml
    ? t('ordo projects and HTML slides', 'ordo 프로젝트 및 HTML 슬라이드')
    : t('ordo project', 'ordo 프로젝트');
  const accept = { 'application/octet-stream': ['.ordo'] };
  if (includeHtml) accept['text/html'] = ['.html', '.htm'];
  return { id: 'ordo-projects', types: [{ description, accept }], excludeAcceptAllOption: true };
}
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
      t(
        `Write access to ${handle.name} is unavailable. Use Save As to choose another file.`,
        `‘${handle.name}’ 파일에 쓸 권한이 없습니다. ‘다른 이름으로 저장’에서 다른 파일을 선택하세요.`,
      ),
    );
  }
  if (typeof window.showSaveFilePicker !== 'function') return null;
  try {
    const handle = await window.showSaveFilePicker({
      ...pickerOptions(),
      suggestedName: portableName('ordo'),
    });
    if (!/\.ordo$/i.test(handle.name))
      throw fileError(
        t(
          'Choose a name ending in .ordo. The original file was kept.',
          '파일 이름이 .ordo로 끝나야 합니다. 원본 파일은 그대로 유지됩니다.',
        ),
      );
    // Save As can point back to the linked project. Preserve the conflict
    // check and any pending first-save warning in that case.
    const current = activeFile();
    if (current && (handle === current.handle || (await handle.isSameEntry?.(current.handle))))
      return { ...current, handle };
    return { handle };
  } catch (e) {
    if (e.name === 'AbortError') return canceledPicker;
    if (pickerUnavailable(e)) return null;
    if (e.userMessage) throw e;
    throw fileError(
      t(
        'The browser could not open the save dialog. Check file permissions and try again.',
        '브라우저에서 저장 창을 열 수 없습니다. 파일 접근 권한을 확인한 후 다시 시도하세요.',
      ),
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
    progress(t(`Saving ${handle.name}…`, `‘${handle.name}’ 파일 저장 중…`));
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
          t(
            `${handle.name} changed outside this editor. Use Save As to keep both versions or Load to open the latest one.`,
            `편집기 외부에서 ‘${handle.name}’ 파일이 변경되었습니다. 두 버전을 모두 보관하려면 ‘다른 이름으로 저장’을, 최신 버전을 열려면 ‘불러오기’를 선택하세요.`,
          ),
        );
    }
    signal.throwIfAborted();
    // Once the browser commits the replacement, cancellation is no longer possible.
    $('fileCancel').disabled = true;
    await stream.close();
    stream = null;
    rememberFile({ handle, signature: next });
    return t(`Saved to ${handle.name}`, `‘${handle.name}’ 파일에 저장했습니다.`);
  } catch (err) {
    if (stream)
      try {
        await stream.abort();
      } catch {}
    if (err.userMessage || signal.aborted) throw err;
    throw fileError(
      t(
        `Could not write ${handle.name}. Your slides are still open. Check file access or use Save As to choose a different location.`,
        `‘${handle.name}’ 파일에 저장할 수 없습니다. 슬라이드는 계속 열려 있습니다. 파일 접근 권한을 확인하거나 ‘다른 이름으로 저장’에서 다른 위치를 선택하세요.`,
      ),
    );
  }
}

async function choosePresentation() {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [handle] = await window.showOpenFilePicker({
        ...pickerOptions(true),
        multiple: false,
      });
      if (!handle) return canceledPicker;
      return { file: await handle.getFile(), handle };
    } catch (e) {
      if (e.name === 'AbortError') return canceledPicker;
      if (!pickerUnavailable(e))
        throw fileError(
          t(
            'The browser could not open that presentation. Check access and try again.',
            '브라우저에서 프레젠테이션을 열 수 없습니다. 접근 권한을 확인한 후 다시 시도하세요.',
          ),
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
  initHandles,
  portableName,
  rememberFile,
  selectSaveTarget,
  updateFileTarget,
  writePresentation,
};
