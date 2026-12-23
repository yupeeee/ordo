import { outputLength } from '../citations/references.js';
import { relinkSubsections, targetHeading } from '../deck/commands.js';
import { buildPositions, outlineEntries, positions } from '../deck/derive.js';
import { adjustSubsectionMarks, headingSlices, subNumber } from '../deck/headings.js';
import { activeSlide, deck, isContent, isEquation, isOutline } from '../deck/model.js';
import { $, dropdown, elem, icon, option, pad, toast } from './dom.js';
import { resetFormatPanel } from './formatting.js';
import { language, slidePosition, t } from './language.js';
import { moveToHeading } from './navigation.js';
import { openOutline } from './outline.js';
import { openPicker } from './picker.js';
import { repaint } from './preview.js';
import { activeReference, showReferencePanel } from './references.js';
import { selectedSlides } from './selection.js';
import { changed, selectSlide } from './session.js';
import { treeTarget } from './tree.js';
import { readingPictures, updateCloseWarning } from './unsaved.js';
import { acceptedImages, isHeif, readPicture } from '../files/images.js';
import { constrainMath } from '../render/math.js';
import { appendRich } from '../render/rich-text.js';
import { catalog, layoutName } from '../slides/catalog.js';
import { forgetExample } from '../slides/examples.js';
import { adjustMarks } from '../text/ranges.js';

function resetEditor() {
  const area = $('fields'),
    old = area.scrollTop;
  buildPositions();
  fillPanel();
  area.scrollTop = old;
  repaint();
  changed(true);
}
function headingSource(s) {
  const { section, selected } = positions.get(s);
  const range = selectedSlides();
  const mixed = range.some((slide) => {
    const info = positions.get(slide);
    return info.section !== section || info.selected?.key !== selected?.key;
  });
  const { wrap, select } = dropdown(t('Heading source', '연결된 제목'), 'headingMode');
  const block = elem('div', 'sourceBlock');
  block.append(wrap);
  // Keep every section selectable. Include the parent on each subsection so
  // a long menu still identifies the destination after the parent scrolls away.
  const choices = new Map();
  const current = selected && !mixed ? section.number + '/' + selected.key : '';
  if (!current) option(select, '', t('Choose a heading', '제목 선택')).disabled = true;
  for (const entry of outlineEntries) {
    const owner = deck.slides[entry.index],
      group = positions.get(owner).section,
      name = group.title || t('Untitled section', '제목 없는 섹션');
    for (const item of group.items) {
      const value = group.number + '/' + item.key;
      const parent = item.key === 'parent';
      const label = item.num + ' ' + (parent ? name : item.title + ' · ' + name);
      const choice = option(select, value, label);
      if (parent) choice.className = 'sectionOption';
      choice.title = label;
      choices.set(value, { section: owner, key: item.key });
    }
  }
  select.value = current;
  select.title = select.selectedOptions[0]?.textContent || '';
  select.disabled = !choices.size;
  select.onchange = () => {
    const target = choices.get(select.value),
      index = deck.slides.indexOf(s);
    if (!target || index < 0 || select.value === current) return;
    const focused = document.activeElement === select;
    moveToHeading(index, target);
    if (focused) $('headingMode')?.focus({ preventScroll: true });
  };
  if (choices.size > 1 || !selected || range.length) {
    const hint = elem(
      'p',
      'hint',
      range.length
        ? t(
            `Move all ${range.length} selected slides to a section or subsection.`,
            `선택한 슬라이드 ${range.length}장을 섹션 또는 하위 섹션으로 이동합니다.`,
          )
        : choices.size
          ? t(
              'Move this slide to any section or subsection.',
              '이 슬라이드를 원하는 섹션 또는 하위 섹션으로 이동합니다.',
            )
          : t(
              'Add a section to the outline to choose a heading.',
              '목차에 섹션을 추가하면 제목을 선택할 수 있습니다.',
            ),
    );
    hint.id = 'headingHint';
    select.setAttribute('aria-describedby', hint.id);
    block.append(hint);
  }
  const edit = elem(
    'button',
    'editSource',
    section ? t('Edit section', '섹션 편집') : t('Edit outline', '목차 편집'),
  );
  edit.type = 'button';
  edit.onclick = () => {
    if (section) selectSlide(section.index);
    else return openOutline();
    $('fields').querySelector('[data-key=title]')?.focus({ preventScroll: true });
  };
  block.append(edit);
  return block;
}
function equationControls(s) {
  const { wrap, select } = dropdown(t('Equation numbers', '수식 번호'), 'equationMode');
  option(select, 'auto', t('Automatic', '자동'));
  option(select, 'hidden', t('Off for this slide', '이 슬라이드에서 숨기기'));
  if (isEquation(s)) option(select, 'custom', t('Custom label', '직접 입력'));
  select.value = s.eqMode || 'auto';
  select.onchange = () => {
    s.eqMode = select.value;
    if (s.eqMode === 'custom' && !s.fields.tag) s.fields.tag = '(' + positions.get(s).start + ')';
    resetEditor();
    if (select.value === 'custom') $('fields').querySelector('[data-key=tag]')?.select();
  };
  return wrap;
}
function updateEquationUI() {
  const s = activeSlide(),
    info = positions.get(s),
    select = $('equationMode');
  if (!select || !info) return;
  const { total, start } = info;
  select.closest('label').hidden = !total && !isEquation(s);
  select.options[0].textContent =
    t('Automatic', '자동') +
    (total ? '  ·  (' + start + ')' + (total > 1 ? ' – (' + (start + total - 1) + ')' : '') : '');
  const detail = $('fields').querySelector('[data-key=tag]')?.closest('.fld');
  if (detail) detail.hidden = s.eqMode !== 'custom';
}

const pendingPictures = new WeakMap();

function mediaField(field, slide) {
  // The panel can be redrawn while a large photo is being converted.
  if (!pendingPictures.has(slide)) pendingPictures.set(slide, new Map());
  const pending = pendingPictures.get(slide);
  const wrap = elem('div', 'fld');
  wrap.append(elem('div', 'fldTitle', field.label));
  const file = elem('input');
  file.type = 'file';
  file.id = 'file-' + field.key;
  file.accept = acceptedImages;
  file.hidden = true;
  file.dataset.key = field.key;
  const strip = elem('div', 'fileStrip');
  strip.setAttribute('aria-live', 'polite');
  function replaceButtons() {
    const fileData = slide.fields[field.key];
    const job = pending.get(field.key);
    file.disabled = !!job;
    strip.replaceChildren();
    if (fileData) {
      const prev = elem('img');
      prev.alt = fileData.name;
      prev.src = fileData.data;
      strip.append(prev);
    }
    const upload = elem('button', 'fileLaunch');
    if (job) {
      job.refresh = replaceButtons;
      upload.disabled = true;
      upload.textContent = job.convert
        ? t('Converting photo…', '사진 변환 중…')
        : t('Preparing image…', '이미지 준비 중…');
      strip.append(upload);
      return;
    }
    const action = fileData
      ? t('Replace figure', '그림 교체')
      : t('Choose image or PDF', '이미지 또는 PDF 선택');
    upload.append(icon('picture'), document.createTextNode(action));
    upload.setAttribute('aria-label', action + ' · ' + field.label);
    upload.onclick = () => file.click();
    strip.append(upload);
    if (fileData) {
      const clear = elem('button', 'tool');
      clear.append(icon('x'));
      clear.title = t('Remove image', '이미지 삭제');
      clear.setAttribute(
        'aria-label',
        t('Remove ' + field.label.toLowerCase(), field.label + ' 삭제'),
      );
      clear.onclick = () => {
        slide.fields[field.key] = '';
        replaceButtons();
        changed(true);
        repaint();
      };
      strip.append(clear);
    }
  }
  file.onchange = async () => {
    const picked = file.files[0];
    if (!picked || pending.has(field.key)) return;
    file.value = '';
    const job = { convert: isHeif(picked) };
    pending.set(field.key, job);
    replaceButtons();
    const work = readPicture(picked);
    readingPictures.add(work);
    updateCloseWarning();
    try {
      const data = await work;
      if (!data || !deck.slides.includes(slide)) return;
      slide.fields[field.key] = data;
      repaint(true);
      changed(true);
    } catch (err) {
      if (deck.slides.includes(slide)) toast(err.message);
    } finally {
      readingPictures.delete(work);
      updateCloseWarning();
      pending.delete(field.key);
      job.refresh();
    }
  };
  replaceButtons();
  wrap.append(strip, file);
  if (field.key === 'image')
    wrap.append(
      elem(
        'p',
        'hint',
        t(
          'PNG, JPEG, WebP, GIF, HEIC, HEIF or PDF up to 20\u00a0MB. Choose one page per PDF figure.',
          'PNG, JPEG, WebP, GIF, HEIC, HEIF, PDF · 최대 20MB. PDF는 그림마다 한 페이지를 선택하세요.',
        ),
      ),
    );
  return wrap;
}
function textField(field, s) {
  // Registered fields outlive language changes. Resolve their UI text when drawing the panel.
  const f = language === 'ko' && field.ko ? { ...field, ...field.ko } : field;
  const label = elem('label', 'fld' + (f.big || f.size > 3 ? ' wide' : ''));
  const caption = elem('div', 'fldTitle', f.label);
  if (f.optional) caption.append(elem('small', '', t('Optional', '선택 사항')));
  const control = elem(f.size === 1 ? 'input' : 'textarea', f.big ? 'big' : '');
  if (f.key === 'email') {
    control.inputMode = 'email';
    control.autocapitalize = 'off';
    control.spellcheck = false;
  }
  if (f.size === 1) control.type = 'text';
  else control.rows = f.size;
  control.setAttribute('aria-label', f.label);
  control.dataset.key = f.key;
  control.autocomplete = 'off';
  control.value = s.fields[f.key];
  control.placeholder = f.placeholder || f.label;
  control.maxLength = f.maxlength ?? (f.size === 1 ? 500 : 2200);
  control.addEventListener('input', () => {
    forgetExample(s, f.key);
    if (f.key === 'subs') adjustSubsectionMarks(s, s.fields.subs, control.value);
    else if (f.key !== 'rows') adjustMarks(s, f.key, s.fields[f.key], control.value);
    s.fields[f.key] = control.value;
    if (f.key === 'subs') {
      delete s.emptySub;
      relinkSubsections(s);
    }
    if (f.key === 'label1') s.autoFirstLabel = false;
    changed();
    repaint();
  });
  label.append(caption, control);
  if (f.key === 'formula') {
    control.classList.add('latexSource');
    control.setAttribute('spellcheck', 'false');
    control.autocapitalize = 'off';
    control.setAttribute('autocorrect', 'off');
    const msg = elem('p', 'feedback');
    msg.id = 'latexStatus';
    msg.setAttribute('role', 'status');
    control.setAttribute('aria-describedby', 'latexStatus');
    label.append(elem('p', 'hint mathHelp', f.hint), msg);
  } else if (f.hint) label.append(elem('p', 'hint', f.hint));
  return label;
}
function fillPanel() {
  if (activeReference >= 0) {
    showReferencePanel();
    return;
  }
  fillContentPanel();
  resetFormatPanel();
}

function subsectionPanel(panel, target) {
  const h = targetHeading(target);
  if (!h) return;
  const parent = positions.get(target.section).section;
  $('position').textContent =
    t('Section ', '섹션 ') + parent.number + (parent.title ? ' · ' + parent.title : '');
  $('selectedName').textContent = t('Subsection ', '하위 섹션 ') + h.num;
  const holder = elem('label', 'fld wide'),
    input = elem('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.value = h.title;
  input.placeholder = t('Subsection title', '하위 섹션 제목');
  input.setAttribute('aria-label', input.placeholder);
  input.dataset.key = 'subTitle';
  holder.append(elem('div', 'fldTitle', t('Title', '제목')), input);
  input.oninput = () => {
    if (!input.value.trim()) return;
    const old = target.section.fields.subs;
    const part = headingSlices(old).filter((row) => row.trimmed)[subNumber(target.key) - 1];
    if (!part) return;
    const value = old.slice(0, part.start) + input.value + old.slice(part.end);
    adjustMarks(target.section, 'subs', old, value);
    target.section.fields.subs = value;
    for (const slide of deck.slides) {
      const link = slide.headingLinks?.[parent.key];
      if (link?.key === target.key && positions.get(slide)?.section?.key === parent.key)
        link.title = input.value.trim();
    }
    buildPositions();
    repaint();
    changed();
  };
  input.onblur = () => {
    input.value = targetHeading(target)?.title || '';
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) input.blur();
  };
  const body = elem('div', 'linkedOutline subLinks'),
    edit = elem('button', 'openOutlineButton', t('Edit outline', '목차 편집'));
  edit.append(icon('chevron'));
  edit.onclick = openOutline;
  const head = elem('div', 'outlinePanelHead'),
    links = elem('div', 'outlineLinks');
  const group = deck.slides.filter(
    (s) =>
      positions.get(s)?.section?.key === target.section.sectionKey &&
      positions.get(s)?.selected?.key === target.key,
  );
  head.append(elem('h3', '', t('Slides', '슬라이드')), elem('span', '', String(group.length)));
  for (const s of group) {
    const idx = deck.slides.indexOf(s),
      go = elem('button', 'sectionLink');
    go.append(
      elem('b', 'sectionLinkNumber', pad(idx + 1)),
      elem('span', 'sectionLinkTitle', layoutName(s.id)),
      icon('right'),
    );
    go.onclick = () => selectSlide(deck.slides.indexOf(s));
    links.append(go);
  }
  const add = elem('button', 'sectionLink subAdd', t('Add slide', '슬라이드 추가'));
  add.prepend(icon('plus'));
  add.onclick = openPicker;
  links.append(add);
  body.append(edit, head, links);
  panel.append(holder, body);
}

function initMathGuide() {
  const guide = $('mathGuide');
  function paintExamples() {
    if (!guide.open) return;
    for (const sample of guide.querySelectorAll('.mathSample')) {
      sample.replaceChildren();
      appendRich(sample, sample.previousElementSibling.textContent);
      constrainMath(sample, sample.clientWidth);
    }
  }
  document.fonts.addEventListener('loadingdone', paintExamples);
  $('mathTips').onclick = () => {
    guide.showModal();
    paintExamples();
  };
  $('closeMath').onclick = () => guide.close();
  guide.addEventListener('click', (e) => {
    if (e.target !== guide) return;
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      e.target.close();
  });
}

function fillContentPanel() {
  const slide = activeSlide(),
    type = catalog[slide.id],
    panel = $('fields');
  const view = type.captureView?.(panel, slide);
  panel.replaceChildren();
  $('position').textContent = slidePosition(deck.active + 1, outputLength());
  $('selectedName').textContent = layoutName(slide.id);
  if (treeTarget) subsectionPanel(panel, treeTarget);
  else {
    if (isContent(slide)) panel.append(headingSource(slide));
    panel.append(type.createEditor(slide, view));
    if (!isOutline(slide)) {
      if (!isEquation(slide)) panel.append(equationControls(slide));
      updateEquationUI();
    }
  }
  panel.scrollTop = 0;
}

// Heading fields on content slides resolve from a section or subsection.
// The inspector supplies their heading picker separately.
function createFieldEditor(slide, fields) {
  const fragment = document.createDocumentFragment();
  for (const f of fields) {
    if (f.key === 'num' || (f.key === 'title' && isContent(slide))) continue;
    if (f.key === 'tag') fragment.append(equationControls(slide));
    fragment.append(f.file ? mediaField(f, slide) : textField(f, slide));
  }
  return fragment;
}

export {
  createFieldEditor,
  fillPanel,
  initMathGuide,
  mediaField,
  resetEditor,
  textField,
  updateEquationUI,
};
