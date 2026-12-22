import { outputLength } from '../citations/references.js';
import { relinkSubsections, targetHeading } from '../deck/commands.js';
import { buildPositions, outlineEntries, positions } from '../deck/derive.js';
import { adjustSubsectionMarks, headingSlices, subNumber } from '../deck/headings.js';
import { activeSlide, deck, isContent, isEquation, isOutline } from '../deck/model.js';
import { $, dropdown, elem, icon, option, pad, toast } from './dom.js';
import { resetFormatPanel } from './formatting.js';
import { moveToHeading } from './navigation.js';
import { openOutline } from './outline.js';
import { openPicker } from './picker.js';
import { repaint } from './preview.js';
import { activeReference, showReferencePanel } from './references.js';
import { changed, selectSlide } from './session.js';
import { treeTarget } from './tree.js';
import { constrainMath } from '../render/math.js';
import { appendRich } from '../render/rich-text.js';
import { catalog } from '../slides/catalog.js';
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
  const { wrap, select } = dropdown('Heading source', 'headingMode');
  const block = elem('div', 'sourceBlock');
  block.append(wrap);
  // References are to actual section objects, so duplicate titles and matching
  // subsection numbers from different sections cannot select the wrong slide.
  const choices = new Map();
  if (!selected) option(select, '', 'Choose a heading').disabled = true;
  for (const entry of outlineEntries) {
    const owner = deck.slides[entry.index],
      group = positions.get(owner).section;
    const parent = outlineEntries.length > 1 ? elem('optgroup') : select;
    if (parent !== select) {
      parent.label = 'Section ' + group.number;
      select.append(parent);
    }
    for (const item of group.items) {
      const value = group === section ? item.key : group.number + '/' + item.key;
      const label = item.num + '  ' + (item.title || 'Untitled section');
      option(parent, value, label).title = label;
      choices.set(value, { section: owner, key: item.key });
    }
  }
  select.value = selected?.key || '';
  select.title = select.selectedOptions[0]?.textContent || '';
  select.disabled = !choices.size;
  select.onchange = () => {
    const target = choices.get(select.value),
      index = deck.slides.indexOf(s);
    if (!target || index < 0 || select.value === selected?.key) return;
    const focused = document.activeElement === select;
    moveToHeading(index, target);
    if (focused) $('headingMode')?.focus({ preventScroll: true });
  };
  if (choices.size > 1 || !selected) {
    const hint = elem(
      'p',
      'hint',
      choices.size
        ? 'Choosing a heading moves this slide under it.'
        : 'Add a section to the outline to choose a heading.',
    );
    hint.id = 'headingHint';
    select.setAttribute('aria-describedby', hint.id);
    block.append(hint);
  }
  const edit = elem('button', 'editSource', section ? 'Edit section' : 'Edit outline');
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
  const { wrap, select } = dropdown('Equation numbers', 'equationMode');
  option(select, 'auto', 'Automatic');
  option(select, 'hidden', 'Off for this slide');
  if (isEquation(s)) option(select, 'custom', 'Custom label');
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
    'Automatic' +
    (total ? '  ·  (' + start + ')' + (total > 1 ? ' – (' + (start + total - 1) + ')' : '') : '');
  const detail = $('fields').querySelector('[data-key=tag]')?.closest('.fld');
  if (detail) detail.hidden = s.eqMode !== 'custom';
}

const readingPictures = new Set();

async function readPic(file) {
  if (!file || !['image/jpeg', 'image/webp', 'image/png', 'image/gif'].includes(file.type))
    throw Error('Choose a PNG, JPEG, WebP or GIF image.');
  if (file.size > 20 * 1024 * 1024) throw Error('Please choose an image smaller than 20 MB.');
  const data = await new Promise((yes, no) => {
    const r = new FileReader();
    r.onload = () => yes(r.result);
    r.onerror = () => no(Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
  const test = new Image();
  test.src = data;
  try {
    await test.decode();
  } catch {
    throw Error('The image could not be opened. Try another file.');
  }
  return { name: file.name, data };
}
function mediaField(field, slide) {
  const wrap = elem('div', 'fld');
  wrap.append(elem('div', 'fldTitle', field.label));
  const file = elem('input');
  file.type = 'file';
  file.id = 'file-' + field.key;
  file.accept = 'image/png,image/jpeg,image/webp,image/gif';
  file.hidden = true;
  file.dataset.key = field.key;
  const strip = elem('div', 'fileStrip');
  function replaceButtons() {
    const fileData = slide.fields[field.key];
    strip.replaceChildren();
    if (fileData) {
      const prev = elem('img');
      prev.alt = fileData.name;
      prev.src = fileData.data;
      strip.append(prev);
    }
    const upload = elem('button', 'fileLaunch');
    upload.append(
      icon('picture'),
      document.createTextNode(fileData ? 'Replace image' : 'Choose image'),
    );
    upload.setAttribute(
      'aria-label',
      (fileData ? 'Replace ' : 'Choose ') + field.label.toLowerCase(),
    );
    upload.onclick = () => file.click();
    strip.append(upload);
    if (fileData) {
      const clear = elem('button', 'tool');
      clear.append(icon('x'));
      clear.title = 'Remove image';
      clear.setAttribute('aria-label', 'Remove ' + field.label.toLowerCase());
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
    if (!picked) return;
    file.value = '';
    try {
      const work = readPic(picked);
      readingPictures.add(work);
      const data = await work.finally(() => readingPictures.delete(work));
      if (!deck.slides.includes(slide)) return;
      slide.fields[field.key] = data;
      replaceButtons();
      repaint(true);
      changed(true);
    } catch (err) {
      toast(err.message);
    }
  };
  replaceButtons();
  wrap.append(strip, file);
  if (field.key === 'image')
    wrap.append(elem('p', 'hint', 'PNG, JPEG, WebP or GIF. Images are saved in the presentation.'));
  return wrap;
}
function textField(f, s) {
  const label = elem('label', 'fld' + (f.big || f.size > 3 ? ' wide' : ''));
  const caption = elem('div', 'fldTitle', f.label);
  if (f.optional) caption.append(elem('small', '', 'Optional'));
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

function subsectionPanel(panel, t) {
  const h = targetHeading(t);
  if (!h) return;
  const parent = positions.get(t.section).section;
  $('position').textContent =
    'Section ' + parent.number + (parent.title ? ' · ' + parent.title : '');
  $('selectedName').textContent = 'Subsection ' + h.num;
  const holder = elem('label', 'fld wide'),
    input = elem('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.value = h.title;
  input.setAttribute('aria-label', 'Subsection title');
  input.dataset.key = 'subTitle';
  input.placeholder = 'Subsection title';
  holder.append(elem('div', 'fldTitle', 'Title'), input);
  input.oninput = () => {
    if (!input.value.trim()) return;
    const old = t.section.fields.subs;
    const part = headingSlices(old).filter((row) => row.trimmed)[subNumber(t.key) - 1];
    if (!part) return;
    const value = old.slice(0, part.start) + input.value + old.slice(part.end);
    adjustMarks(t.section, 'subs', old, value);
    t.section.fields.subs = value;
    for (const slide of deck.slides) {
      const link = slide.headingLinks?.[parent.key];
      if (link?.key === t.key && positions.get(slide)?.section?.key === parent.key)
        link.title = input.value.trim();
    }
    buildPositions();
    repaint();
    changed();
  };
  input.onblur = () => {
    input.value = targetHeading(t)?.title || '';
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) input.blur();
  };
  const body = elem('div', 'linkedOutline subLinks'),
    edit = elem('button', 'openOutlineButton', 'Edit outline');
  edit.append(icon('chevron'));
  edit.onclick = openOutline;
  const head = elem('div', 'outlinePanelHead'),
    links = elem('div', 'outlineLinks');
  const group = deck.slides.filter(
    (s) =>
      positions.get(s)?.section?.key === t.section.sectionKey &&
      positions.get(s)?.selected?.key === t.key,
  );
  head.append(elem('h3', '', 'Slides'), elem('span', '', String(group.length)));
  for (const s of group) {
    const idx = deck.slides.indexOf(s),
      go = elem('button', 'sectionLink');
    go.append(
      elem('b', 'sectionLinkNumber', pad(idx + 1)),
      elem('span', 'sectionLinkTitle', catalog[s.id].name),
      icon('right'),
    );
    go.onclick = () => selectSlide(deck.slides.indexOf(s));
    links.append(go);
  }
  const add = elem('button', 'sectionLink subAdd', 'Add slide');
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
  panel.replaceChildren();
  $('position').textContent = 'Slide ' + (deck.active + 1) + ' of ' + outputLength();
  $('selectedName').textContent = type.name;
  if (treeTarget) subsectionPanel(panel, treeTarget);
  else {
    if (isContent(slide)) panel.append(headingSource(slide));
    panel.append(type.createEditor(slide));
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
  readingPictures,
  resetEditor,
  textField,
  updateEquationUI,
};
