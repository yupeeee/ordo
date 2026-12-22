import { deck } from './deck/model.js';
import { connectPaperBrowser, initCitationDialog } from './editor/citation-dialog.js';
import { initClearSlide } from './editor/clear.js';
import { $, initIcons, toast } from './editor/dom.js';
import { fileProblem, initFiles, openLaunchedProject } from './editor/file-actions.js';
import { initFormatting } from './editor/formatting.js';
import { initHistory, initializeHistory } from './editor/history.js';
import { initMathGuide } from './editor/inspector.js';
import { initOutline } from './editor/outline.js';
import { initPicker } from './editor/picker.js';
import { initPreview } from './editor/preview.js';
import { changed, selectSlide } from './editor/session.js';
import { setReady } from './editor/status.js';
import { initMenus, initToolbar, refreshGlobal } from './editor/toolbar.js';
import { initTree, restoreSubsection } from './editor/tree.js';
import { mountShell } from './export/standalone.js';
import { embeddedIssue, initDrafts, loadDraft } from './files/drafts.js';
import { initFileTarget, initHandles } from './files/handles.js';
import { initOfflineIndex } from './hosted/offline-index.js';
import { initPresentation } from './present.js';
import { registerSlideTypes } from './slides/registry.js';
import { initTextTracking } from './text/ranges.js';

// Both the hosted app and a portable presentation run this entry point.
// The optional host bridge owns installation, the paper packs and file launches.
function mountEditor() {
  mountShell();
  registerSlideTypes();
  initTextTracking();
  initOfflineIndex();
  initIcons();
  initDrafts();
  initToolbar();
  initPreview();
  initPicker();
  initMathGuide();
  initHistory();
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

async function boot() {
  $('app').inert = true;
  await Promise.all([
    loadDraft(),
    document.fonts.load('700 65px "Bodoni Moda"', 'Title').catch(() => []),
    document.fonts.load('700 65px "Ordo Myeongjo"', '한글').catch(() => []),
    ...Array.from(document.fonts)
      .filter((f) => f.family.includes('KaTeX'))
      .map((f) => f.load().catch(() => null)),
    ...[300, 400, 700, 800].map((w) => document.fonts.load(w + ' 65px Pretendard').catch(() => [])),
  ]);
  await document.fonts.ready;
  await initFileTarget();
  setReady();
  refreshGlobal();
  $('app').inert = false;
  selectSlide(deck.active, true, true, restoreSubsection());
  initializeHistory();
  changed(true, false);
  if (embeddedIssue)
    fileProblem(
      'Could not open this presentation',
      'The embedded presentation data is missing or damaged. Try loading another saved copy.',
    );
}

export async function startEditor() {
  mountEditor();
  await boot();
  await window.ordoHosted?.start({ openLaunchedProject, fileProblem, toast });
}
