import { buildPositions } from './deck/derive.js';
import { deck, replaceDeck, starter } from './deck/model.js';
import {
  connectPaperBrowser,
  initCitationDialog,
  refreshCitationLanguage,
} from './editor/citation-dialog.js';
import { initClearSlide, updateClearSlide } from './editor/clear.js';
import { initSlideClipboard } from './editor/clipboard.js';
import { $, initIcons, toast } from './editor/dom.js';
import { fileProblem, initFiles, openLaunchedProject } from './editor/file-actions.js';
import { initFormatting, refreshFormattingLanguage } from './editor/formatting.js';
import { initHistory, initializeHistory } from './editor/history.js';
import { fillPanel, initMathGuide } from './editor/inspector.js';
import { t } from './editor/language.js';
import { initOutline, refreshOutline } from './editor/outline.js';
import { initPicker, refreshPickerLanguage } from './editor/picker.js';
import { initPreview, paintPreview } from './editor/preview.js';
import { changed, selectSlide } from './editor/session.js';
import { initLanguage } from './editor/shell-language.js';
import { setReady } from './editor/status.js';
import { initMenus, initToolbar, refreshGlobal } from './editor/toolbar.js';
import { drawStrip, initTree, restoreSubsection } from './editor/tree.js';
import { mountShell } from './export/standalone.js';
import { initHandles, updateFileTarget } from './files/handles.js';
import { decodeProject } from './files/validation.js';
import { initOfflineIndex } from './hosted/offline-index.js';
import { initPresentation, updatePresentationLabels } from './present.js';
import { localizeExamples } from './slides/examples.js';
import { registerSlideTypes } from './slides/registry.js';
import { initTextTracking } from './text/ranges.js';

// Only standalone HTML carries a presentation into a new editor session.
function initialDeck() {
  const data = $('ordoData');
  const payload = data.textContent.trim();
  data.textContent = 'null';
  if (payload === 'null') return starter();
  try {
    return decodeProject(payload).deck;
  } catch {
    fileProblem(
      t('Could not open this presentation', '프레젠테이션을 열 수 없습니다.'),
      t(
        'The embedded presentation data is missing or damaged. Try loading another saved copy.',
        '프레젠테이션 데이터가 없거나 손상되었습니다. 다른 사본을 불러오세요.',
      ),
    );
    return starter();
  }
}

// Refresh the controls around the current slide without selecting a different
// slide, replacing the deck or recording a history entry.
function refreshLanguage() {
  const scroll = $('fields').scrollTop;
  localizeExamples(deck.slides);
  buildPositions();
  refreshGlobal();
  updateFileTarget();
  updatePresentationLabels();
  refreshPickerLanguage();
  refreshFormattingLanguage();
  refreshCitationLanguage();
  drawStrip();
  fillPanel();
  updateClearSlide();
  refreshOutline();
  paintPreview();
  $('fields').scrollTop = scroll;
}

// Both the hosted app and a portable presentation run this entry point.
// The optional host bridge owns installation, the paper packs and file launches.
function mountEditor() {
  const shell = mountShell();
  initLanguage(shell, refreshLanguage);
  $('ordoUI').after(shell);
  registerSlideTypes();
  initTextTracking();
  initOfflineIndex();
  initIcons();
  replaceDeck(initialDeck());
  initToolbar();
  initPreview();
  initPicker();
  initMathGuide();
  initHistory();
  initSlideClipboard();
  initClearSlide();
  initHandles();
  initFiles();
  initOutline();
  initPresentation();
  initMenus();
  initFormatting();
  initCitationDialog();
  connectPaperBrowser();

  initTree();
}

export async function startEditor() {
  mountEditor();
  setReady();
  refreshGlobal();
  selectSlide(deck.active, true, true, restoreSubsection());
  initializeHistory();
  changed(true, false);
  await window.ordoHosted?.start({ openLaunchedProject, fileProblem, toast });
}
