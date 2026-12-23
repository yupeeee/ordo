const $ = (id) => document.getElementById(id);
const elem = (tag, cls, text) => {
  let el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const pad = (i) => String(i).padStart(2, '0');

const waitFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function option(parent, value, text) {
  const item = elem('option', '', text);
  item.value = value;
  parent.append(item);
  return item;
}
function dropdown(label, id) {
  const wrap = elem('label', 'fld sourceSelect'),
    holder = elem('div', 'selectShell'),
    select = elem('select');
  select.id = id;
  select.setAttribute('aria-label', label);
  holder.append(select, icon('down'));
  wrap.append(elem('div', 'fldTitle', label), holder);
  return { wrap, select };
}

const icons = {
  eraser:
    '<path d="M5 19 2.6 16.6a2 2 0 0 1 0-2.8L14 2.4a2 2 0 0 1 2.8 0l4.7 4.7a2 2 0 0 1 0 2.8L12.4 19H5ZM8 8.4l8 7.1M5 19h16"/>',
  footer: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18"/>',
  align: '<path d="M4 5h16M4 10h10M4 15h16M4 20h10"/>',
  highlighter:
    '<path d="m8 13 8.5-9a2 2 0 0 1 2.9 0l.6.6a2 2 0 0 1 0 2.8L11 16l-3-3Zm0 0-4 5h5l2-2M3 21h17"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  edit: '<path d="M4 20h4L20 8a2.83 2.83 0 0 0-4-4L4 16Zm10-14 4 4"/>',
  play: '<path d="M6 4.6c0-.8.8-1.2 1.5-.8l12 7.4a.95.95 0 0 1 0 1.6l-12 7.4c-.7.4-1.5 0-1.5-.8Z" fill="currentColor" stroke="none"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  indent: '<path d="M3 4h18M3 20h18M12 9h9m-9 6h9M4 9l3 3-3 3"/>',
  outdent: '<path d="M3 4h18M3 20h18M12 9h9m-9 6h9M7 9l-3 3 3 3"/>',
  openFile:
    '<path d="M3 18V6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v1M3 19l3-8h16l-3 9H5a2 2 0 0 1-2-1Z"/>',
  pdf: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h6"/>',
  undo: '<path d="M9 5 3 11l6 6M3 11h11c4 0 7 2.6 7 7v1"/>',
  redo: '<path d="m15 5 6 6-6 6m6-6H10c-4 0-7 2.6-7 7v1"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  upArrow: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  fold: '<path d="m6 4 6 6 6-6M6 20l6-6 6 6"/>',
  unfold: '<path d="m6 9 6-6 6 6M6 15l6 6 6-6"/>',
  grip: '<path stroke-width="3" d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  right: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  x: '<path d="M6 6l12 12M6 18 18 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  picture:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 5"/>',
};
function icon(id) {
  const t = elem('template');
  t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" class="ico">' + icons[id] + '</svg>';
  return t.content.firstChild;
}

function initIcons() {
  document.querySelectorAll('[data-icon]').forEach((c) => c.replaceWith(icon(c.dataset.icon)));
}

let snackTimer;

function toast(message, { undo = false, save = false } = {}) {
  clearTimeout(snackTimer);
  $('toastMessage').textContent = message;
  $('toastUndo').hidden = !undo;
  $('toastSave').hidden = $('toastKeep').hidden = !save;
  $('snack').hidden = false;
  if (save) return;
  snackTimer = setTimeout(
    () => {
      $('snack').hidden = true;
    },
    undo ? 6500 : 2200,
  );
}

function isPresenting() {
  return !$('presentation').hidden;
}

export { $, dropdown, elem, icon, initIcons, isPresenting, option, pad, toast, waitFrame };
