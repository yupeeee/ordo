import { readReviewBibtex } from '../citations/bibtex.js';
import {
  citationFallback,
  citationKey,
  paperKey,
  paperSource,
  paperURL,
} from '../citations/identity.js';
import { planCitation } from '../citations/insert.js';
import {
  cachedCitation,
  displayDetails,
  paperDetails,
  reviewNeedsDetails,
  reviewYear,
} from '../citations/metadata.js';
import { collectPapers } from '../citations/references.js';
import { resolvePaper } from '../citations/resolve.js';
import { activeSlide, deck } from '../deck/model.js';
import { $, elem, icon, isPresenting, toast } from './dom.js';
import {
  formatBar,
  formatSources,
  formatting,
  hideFormatBar,
  scheduleFormatBar,
  updateFormattingPanel,
} from './formatting.js';
import { endTyping } from './history.js';
import { t } from './language.js';
import { isOutlineOpen, syncOutlineMarks } from './outline.js';
import { repaint } from './preview.js';
import { syncReferenceView } from './references.js';
import { changed, selectSlide } from './session.js';
import { isReady } from './status.js';
import { initPaperBrowser, paperBrowser } from '../hosted/paper-browser.js';
import { clearText } from '../slides/fields.js';
import { gridCitationSource } from '../slides/table/selection.js';
import { clearPendingTextEdit, sourceMasks, storeMasks, writeInlineRefs } from '../text/ranges.js';

// The dialog edits a single occurrence. The library is rebuilt from the deck
// each time, so choosing an existing paper never requires a network request.

let citeDialog, citeQuery, citeButton;

let citeSession = null,
  committingReference = false;

function citationSelection(input) {
  if (
    !input ||
    !input.isConnected ||
    input.selectionStart == null ||
    input.readOnly ||
    input.disabled ||
    input.closest('.noFormat')
  )
    return null;
  if (input.matches('.tableCell') || input.dataset.key === 'rows')
    return gridCitationSource(input, activeSlide());
  const src = formatSources(input)[0];
  if (!src) return null;
  const from = input.selectionStart + src.offset,
    to = input.selectionEnd + src.offset;
  const start = Math.max(0, Math.min(src.text.length, from)),
    end = Math.max(start, Math.min(src.text.length, to));
  return { ...src, start, end };
}
function goToCitation({ owner, key, index, entry }) {
  const page = index < 0 ? 1 : deck.slides.indexOf(owner);
  if (page < 0) return;
  selectSlide(page);
  const rc = /^cell_(\d+)_(\d+)$/.exec(key);
  const input =
    index < 0
      ? $('footer')
      : rc
        ? $('fields').querySelector(
            '.tableCell[data-row="' + rc[1] + '"][data-col="' + rc[2] + '"]',
          )
        : Array.from($('fields').querySelectorAll('input,textarea')).find(
            (t) => t.dataset.key === key,
          );
  if (!input) return;
  input.focus({ preventScroll: true });
  input.setSelectionRange(entry.start, entry.end);
  input.scrollIntoView({ block: 'center', inline: 'nearest' });
  scheduleFormatBar();
}
function citationRange(src) {
  const list = src.owner.refs?.[src.key] || [];
  return list.find((r) =>
    src.start === src.end
      ? r.start < src.start && src.start < r.end
      : src.start >= r.start - 1 && src.end <= r.end + 1 && src.start < r.end && src.end > r.start,
  );
}
function openCitation(input, { headingButton, replaceSelection = false } = {}) {
  const src = citationSelection(input);
  if (!src || citeDialog.open) return;
  // A row action targets the entire heading without selecting the input.
  // Cancel returns to the button without raising the text formatting toolbar.
  if (headingButton) {
    src.start = 0;
    src.end = src.text.length;
  }
  const { text, start, end } = src;
  const chosen = citationRange(src);
  const url = chosen ? '' : paperURL(text.slice(start, end));
  const s = (citeSession = {
    input,
    src,
    chosen,
    value: input.value,
    from: input.selectionStart,
    to: input.selectionEnd,
    papers: collectPapers(),
    record: null,
    request: null,
    headingButton,
    replaceSelection: replaceSelection || !!url,
    timer: 0,
  });
  paperBrowser.reset();
  hideFormatBar();
  endTyping();
  const insertLabel = t('Insert citation', '인용 삽입');
  $('citeHeading').textContent = chosen ? t('Edit citation', '인용 편집') : insertLabel;
  $('citeRemove').hidden = !chosen;
  $('citeInsert').textContent = chosen ? t('Save changes', '변경 사항 저장') : insertLabel;
  citeQuery.value = chosen?.url || url;
  $('citeStatus').textContent = '';
  $('citeDetails').hidden = true;
  $('citeInsert').disabled = true;
  if (chosen) showCitationRecord(s, chosen, false);
  else searchCitations();
  citeDialog.showModal();
  citeQuery.focus({ preventScroll: true });
  if (chosen) citeQuery.select();
}
function cancelLookup(session) {
  clearTimeout(session?.timer);
  session?.request?.abort();
  if (session) session.request = null;
}
function closeCitation(restore = true) {
  const s = citeSession;
  if (!s) return;
  paperBrowser.stop();
  cancelLookup(s);
  citeSession = null;
  citeDialog.close();
  $('citeList').replaceChildren();
  if (restore && s.headingButton?.isConnected) {
    s.headingButton.focus({ preventScroll: true });
    return;
  }
  if (!s.input.isConnected) return;
  s.input.focus({ preventScroll: true });
  if (restore) {
    s.input.setSelectionRange(s.from, s.to);
    scheduleFormatBar();
  }
}
function citationStatus(message, action) {
  const note = $('citeStatus');
  note.replaceChildren();
  note.hidden = !message;
  if (message) note.append(elem('span', '', message));
  if (action) {
    const b = elem('button', '', t('Retry', '다시 시도'));
    b.type = 'button';
    b.onclick = action;
    note.append(b);
  }
}
function showCitationRecord(session, paper, match) {
  if (!session || session !== citeSession) return;
  paperBrowser.stop();
  session.offline = false;
  paperBrowser.view(false);
  session.record = {
    ...paperDetails(paper),
    url: paper.url,
    title: paper.title || '',
    label: paper.label,
    state: paper.state || 'ready',
  };
  $('citeClear').hidden = false;
  $('citeResults').hidden = true;
  $('citeDetails').hidden = false;
  $('citeLabel').value = paper.label;
  $('citeTitle').value = paper.title || '';
  const review = displayDetails(paper);
  $('citeVenueField').hidden = $('citeAuthorsField').hidden = !review;
  $('citeVenue').value = paper.venue || '';
  $('citeAuthors').value = paper.authors?.join('; ') || '';
  const id = citationKey(paper);
  const used = session.papers.some((p) => p.id === id);
  $('citeDetails').querySelector('small').textContent = used
    ? t('Shared across citations', '이 논문의 모든 인용에 적용')
    : t('For References', '참고 문헌용');
  $('citeInsert').disabled = !paper.label.trim();
  if (review && reviewNeedsDetails(paper))
    citationStatus(
      paper.state === 'missing'
        ? t(
            'No public match. Paste OpenReview BibTeX above or enter details.',
            '공개된 논문 정보를 찾지 못했습니다. 위에 OpenReview BibTeX를 붙여넣거나 정보를 직접 입력하세요.',
          )
        : t(
            'Some details are missing. Paste OpenReview BibTeX or edit the fields.',
            '일부 정보가 누락되었습니다. OpenReview BibTeX를 붙여넣거나 직접 수정하세요.',
          ),
      () => lookupCitation(session, paper.url, paper),
    );
  else if (paper.state === 'missing')
    citationStatus(
      t(
        'Details unavailable. Enter the author and year or retry.',
        '논문 정보를 가져오지 못했습니다. 저자와 발행 연도를 입력하거나 다시 시도하세요.',
      ),
      () => lookupCitation(session, paper.url),
    );
  else
    citationStatus(
      match
        ? t('This paper is already in your presentation.', '이 프레젠테이션에서 이미 인용한 논문입니다.')
        : paperSource(paper.url),
    );
}
async function lookupCitation(session, url, prior = null) {
  if (citeSession !== session) return;
  cancelLookup(session);
  const req = (session.request = new AbortController());
  $('citeResults').hidden = true;
  $('citeDetails').hidden = true;
  $('citeInsert').disabled = true;
  session.record = null;
  citationStatus(t('Finding the author, year, and paper title…', '저자, 발행 연도, 논문 제목을 찾는 중…'));
  let data;
  try {
    data = await resolvePaper(url, req.signal);
  } catch {}
  if (session !== citeSession || req.signal.aborted || session.request !== req) return;
  session.request = null;
  const paper = {
    ...paperDetails(data),
    url,
    label: data?.label || citationFallback(url),
    title: data?.title || '',
    state: data?.label ? 'ready' : 'missing',
  };
  if (prior && !data) {
    showCitationRecord(session, prior, false);
    return;
  }
  if (prior?.state === 'manual') {
    paper.label = prior.label;
    paper.state = 'manual';
  }
  showCitationRecord(session, paper, false);
}
function searchCitations() {
  const s = citeSession;
  if (!s) return;
  cancelLookup(s);
  s.record = null;
  const query = citeQuery.value.trim(),
    url = paperURL(query);
  if (query.startsWith('@') && applyReviewBibtex(query)) return;
  const list = $('citeList');
  list.replaceChildren();
  $('citeDetails').hidden = true;
  $('citeInsert').disabled = true;
  $('citeClear').hidden = !query;
  if (s.offline && !url) {
    paperBrowser.search(s, query);
    return;
  }
  paperBrowser.stop();
  s.offline = false;
  paperBrowser.view(false);
  if (url) {
    $('citeResults').hidden = true;
    const id = paperKey(url),
      known = s.papers.find(
        (p) =>
          (p.id === id || p.uses.some((x) => paperKey(x.entry.url) === id)) && cachedCitation(p),
      );
    if (known) {
      showCitationRecord(s, { ...known, url }, true);
      return;
    }
    citationStatus(t('Looking up the paper…', '논문을 찾는 중…'));
    s.timer = setTimeout(() => lookupCitation(s, url), 190);
    return;
  }
  const words = query.toLocaleLowerCase().split(/\s+/);
  const papers = s.papers.filter((p) => {
    const value = [p.label, p.title, p.venue, p.authors?.join(' '), p.url, paperSource(p.url)]
      .join(' ')
      .toLocaleLowerCase();
    return words.every((w) => value.includes(w));
  });
  $('citeResults').hidden = !papers.length;
  $('citeListCount').textContent = String(papers.length);
  for (const paper of papers) {
    const b = elem('button', 'paperChoice'),
      text = elem('span', 'paperName');
    b.type = 'button';
    text.append(
      elem('strong', '', [paper.label, paper.venue].filter(Boolean).join(' · ')),
      elem('span', '', paper.title || paperSource(paper.url)),
    );
    b.append(text, icon('chevron'));
    b.title = paper.url;
    b.onclick = () => commitCitation(paper);
    list.append(b);
  }
  citationStatus(
    papers.length
      ? ''
      : query
        ? t(
            'No match. Paste a paper link, DOI, or OpenReview BibTeX.',
            '검색 결과가 없습니다. 논문 링크, DOI 또는 OpenReview BibTeX를 붙여넣으세요.',
          )
        : t(
            'Use a paper link, DOI, or OpenReview BibTeX. Cited papers are available offline.',
            '논문 링크, DOI 또는 OpenReview BibTeX를 입력하세요. 인용한 논문은 오프라인에서도 사용할 수 있습니다.',
          ),
  );
}
function saveCitation() {
  const s = citeSession;
  if (!s) return;
  if (!s.record) {
    if (s.offline) {
      $('indexList').querySelector('.paperChoice')?.click();
      return;
    }
    const url = paperURL(citeQuery.value);
    if (!s.request && url) lookupCitation(s, url);
    else if (!$('citeResults').hidden && $('citeList').childElementCount === 1)
      $('citeList').firstElementChild.click();
    return;
  }
  const label = clearText($('citeLabel').value),
    title = clearText($('citeTitle').value);
  if (!label) return $('citeLabel').focus();
  const details = paperDetails(s.record);
  if (displayDetails(s.record)) {
    details.venue = clearText($('citeVenue').value);
    details.authors = $('citeAuthors').value.split(/[;\n]/u).map(clearText).filter(Boolean);
    details.year = reviewYear(details.venue) || reviewYear(label) || s.record.year || '';
  }
  const manual =
    s.record.label !== label ||
    s.record.title !== title ||
    (details.venue || '') !== (s.record.venue || '') ||
    JSON.stringify(details.authors || []) !== JSON.stringify(s.record.authors || []);
  commitCitation({
    ...s.record,
    ...details,
    label,
    title,
    state: manual ? 'manual' : s.record.state,
  });
}

function commitCitation(data) {
  const s = citeSession;
  if (!s) return;
  const { input, src, chosen } = s;
  if (!input.isConnected || input.value !== s.value || (!data && !chosen)) {
    closeCitation();
    toast(t('The field changed. Select the text again.', '입력 내용이 바뀌었습니다. 텍스트를 다시 선택하세요.'));
    return;
  }
  const paper = data
    ? {
        ...paperDetails(data),
        url: data.url,
        label: clearText(data.label),
        title: clearText(data.title || ''),
        state: data.state || 'ready',
      }
    : null;
  if (paper && (!paperURL(paper.url) || !paper.label)) return;
  const edit = planCitation(s, paper);
  const pos = (p) => (src.mapPosition ? src.mapPosition(p) : p - src.offset);
  const from = pos(edit.from);
  const to = pos(edit.to);
  let value = edit.value;
  if (input.dataset.key === 'rows') {
    if (src.quoted) value = value.replace(/"/g, '""');
    else if (value.includes('|')) {
      citationStatus(
        t(
          'Use the Cells view to insert a label containing a vertical bar.',
          '세로줄(|)이 포함된 인용 표기는 셀 보기에서 삽입하세요.',
        ),
      );
      return;
    }
  }
  if (input.maxLength > 0 && input.value.length + value.length - (to - from) > input.maxLength) {
    citationStatus(
      t('Shorten the citation label or the text in this field.', '인용 표기나 이 입력란의 텍스트를 줄여 주세요.'),
    );
    return;
  }
  closeCitation(false);
  endTyping();
  replaceCitationText(s, edit, from, to, value);
  if (paper) attachCitation(src, edit, paper);
  if (isOutlineOpen()) syncOutlineMarks();
  if (paper && s.record) syncPaperDetails(s.record, paper);
  hideFormatBar();
  changed(true);
  repaint(true);
  syncReferenceView();
  updateFormattingPanel();
}

// Use normal input events to keep table quoting, outline titles and equation
// numbers in sync. Save one undo step after attaching the link.
function replaceCitationText(s, edit, from, to, value) {
  const { input, chosen, src } = s;
  const { owner, key } = src;
  const previous = owner.marks?.[key];
  if (chosen)
    writeInlineRefs(
      owner,
      key,
      (owner.refs?.[key] || []).filter((r) => r.start !== chosen.start || r.end !== chosen.end),
    );
  if (isOutlineOpen()) syncOutlineMarks();
  committingReference = true;
  try {
    input.setSelectionRange(from, to);
    const event = { bubbles: true, inputType: 'insertReplacementText', data: value };
    input.dispatchEvent(new InputEvent('beforeinput', event));
    input.setRangeText(value, from, to, 'end');
    input.dispatchEvent(new InputEvent('input', event));
  } finally {
    committingReference = false;
    clearPendingTextEdit();
  }
  if (previous?.length && (edit.outer || edit.unwrap)) {
    const shift = edit.outer ? 2 - edit.leftWrap.length : (chosen.leftWrap || '').length - 2;
    const next = new Uint8Array(input.value.length),
      flags = sourceMasks(s.value, previous);
    for (let k = 0; k < flags.length; k++)
      if (
        k + shift >= 0 &&
        k + shift < next.length &&
        (edit.unwrap ? k < chosen.start - 3 : k + shift < edit.start - 3)
      )
        next[k + shift] = flags[k];
    storeMasks(owner, key, next);
  }
}

function attachCitation({ owner, key }, edit, paper) {
  const record = {
    ...paper,
    start: edit.start,
    end: edit.end,
    parenthetical: edit.parenthetical,
    space: edit.space,
    tail: edit.tail,
    wrapped: edit.wrapped,
  };
  if (edit.wrapped) {
    record.leftWrap = edit.leftWrap;
    record.rightWrap = edit.rightWrap;
  }
  const list = (owner.refs?.[key] || []).filter(
    (r) => r.end <= record.start || r.start >= record.end,
  );
  list.push(record);
  list.sort((a, b) => a.start - b.start);
  writeInlineRefs(owner, key, list);
}

// Each occurrence retains its own wording and destination, such as a PDF page.
function syncPaperDetails(previous, paper) {
  const details = displayDetails(paper);
  if (!details && previous.title === paper.title) return;
  const id = citationKey(paper);
  const group = collectPapers().find((p) => p.id === id);
  for (const { entry } of group?.uses || []) {
    entry.title = paper.title;
    if (details) {
      entry.authors = paper.authors?.slice() || [];
      entry.venue = paper.venue || '';
      entry.year = paper.year || '';
    }
  }
  if (isOutlineOpen()) syncOutlineMarks();
}

function applyReviewBibtex(raw) {
  const s = citeSession;
  if (!s) return false;
  const data = readReviewBibtex(raw, s.record?.url || paperURL(citeQuery.value) || s.chosen?.url);
  if (!data) return false;
  cancelLookup(s);
  citeQuery.value = data.url;
  showCitationRecord(s, data, false);
  return true;
}

function refreshCitationLanguage() {
  const label = t('Insert or edit citation', '인용 삽입 또는 편집');
  citeButton.title = label + ' (⌘K / Ctrl+K)';
  citeButton.setAttribute('aria-label', label);
  citeButton.querySelector('span').textContent = t('Cite', '인용');
}

function initCitationDialog() {
  citeDialog = $('citeDialog');
  citeQuery = $('citeQuery');
  citeButton = elem('button', 'citeButton');

  citeButton.type = 'button';
  citeButton.id = 'citeButton';
  citeButton.setAttribute('aria-haspopup', 'dialog');
  citeButton.setAttribute('aria-keyshortcuts', 'Meta+k Control+k');
  citeButton.innerHTML =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M3 5h7.7v7.5c0 4-2 6.1-6.2 7.4l-1-2.4c2.6-1 3.7-2.3 3.8-4.4H3zm10.5 0h7.7v7.5c0 4-2 6.1-6.2 7.4l-1-2.4c2.6-1 3.7-2.3 3.8-4.4h-4.3z"/></svg><span></span>';
  refreshCitationLanguage();
  formatBar.append(citeButton);
  citeButton.onpointerdown = (e) => e.preventDefault();
  citeButton.onmousedown = (e) => e.preventDefault();
  citeButton.onclick = () => {
    if (formatting) openCitation(formatting.input);
  };

  citeQuery.onpaste = (e) => {
    const raw = e.clipboardData?.getData('text/plain');
    if (raw && applyReviewBibtex(raw)) e.preventDefault();
  };
  citeQuery.oninput = searchCitations;
  $('citeClear').onclick = () => {
    citeQuery.value = '';
    searchCitations();
    citeQuery.focus();
  };
  $('citeInsert').onclick = saveCitation;
  $('citeLabel').oninput = () => {
    $('citeInsert').disabled = !$('citeLabel').value.trim();
  };
  $('citeRemove').onclick = () => commitCitation(null);
  $('citeClose').onclick = $('citeCancel').onclick = () => closeCitation();
  citeDialog.oncancel = (e) => {
    e.preventDefault();
    closeCitation();
  };
  citeDialog.addEventListener('click', (e) => {
    if (e.target !== citeDialog) return;
    const r = citeDialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeCitation();
  });
  citeDialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter' && e.target.matches('input,textarea')) {
      e.preventDefault();
      saveCitation();
    }
  });
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !isReady ||
        isPresenting() ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        !(e.metaKey || e.ctrlKey) ||
        e.code !== 'KeyK' ||
        citeDialog.open
      )
        return;
      const input = document.activeElement;
      if (!citationSelection(input)) return;
      e.preventDefault();
      e.stopPropagation();
      openCitation(input);
    },
    true,
  );
}

function connectPaperBrowser() {
  initPaperBrowser({
    getSession: () => citeSession,
    citeQuery,
    citeDialog,
    searchCitations,
    showCitationRecord,
    citationStatus,
  });
}

export {
  citationSelection,
  citeButton,
  citeDialog,
  committingReference,
  connectPaperBrowser,
  goToCitation,
  initCitationDialog,
  openCitation,
  refreshCitationLanguage,
};
