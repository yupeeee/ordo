import { elem } from '../../editor/dom.js';
import { copyDraft } from '../../editor/history.js';
import { textField } from '../../editor/inspector.js';
import { repaint } from '../../editor/preview.js';
import { changed } from '../../editor/session.js';
import { save } from '../../files/drafts.js';
import { catalog } from '../catalog.js';
import {
  adjustGridSourceMarks,
  encodeTableRows,
  gridCellKey,
  gridCellSpans,
  parseTableRows,
  setGridCellSpans,
  tableData,
} from './model.js';
import { adjustMarks } from '../../text/ranges.js';

function createTableEditor(slide) {
  const caption = catalog.table.fields.find((f) => f.key === 'caption');
  const panel = document.createDocumentFragment();
  panel.append(tableEditor(slide), textField(caption, slide));
  return panel;
}

function tableEditor(s) {
  const wrap = elem('section', 'tableEditor'),
    body = elem('div', 'gridBody'),
    sizeBar = elem('div', 'gridSize');
  const toolbar = elem('div', 'gridToolbar'),
    tabs = elem('div', 'gridTabs'),
    viewport = elem('div', 'gridScroll');
  const hint = elem(
    'p',
    'hint',
    'The first row contains the headings. You can paste cells from a spreadsheet.',
  );
  const alert = elem('p', 'gridNote'),
    hiddenNote = elem('p', 'gridHidden');
  alert.setAttribute('role', 'status');
  const dialog = elem('dialog', 'gridDialog'),
    header = elem('div', 'dialogHeader');
  dialog.id = 'gridDialog';
  dialog.setAttribute('aria-labelledby', 'gridHeading');
  const heading = elem('h2', '', 'Edit table');
  heading.id = 'gridHeading';
  const button = (id, label, cls = '') => {
    const b = elem('button', cls, label);
    b.type = 'button';
    b.id = id;
    return b;
  };
  const done = button('gridDone', 'Done', 'primary'),
    expand = button('expandTable', 'Expand');
  const gridTab = button('gridCells', 'Cells'),
    pasteTab = button('gridPaste', 'Paste text');
  const textBox = textField(
      catalog.table.fields.find((f) => f.key === 'rows'),
      s,
    ),
    raw = textBox.querySelector('textarea');
  raw.spellcheck = false;
  raw.wrap = 'off';
  textBox.classList.add('gridPlain');
  const actions = elem('div', 'gridActions'),
    clear = button('gridClear', 'Clear values'),
    restore = button('gridRestore', 'Restore cells');
  clear.title = 'Clear visible cells only. Keep the caption and hidden cells.';
  restore.hidden = true;
  actions.append(clear, restore);
  header.append(heading, done);
  dialog.append(header);
  tabs.append(gridTab, pasteTab);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>';
  expand.prepend(svg);
  expand.setAttribute('aria-label', 'Expand table editor');
  expand.setAttribute('aria-haspopup', 'dialog');
  toolbar.append(tabs, expand);
  wrap.append(body, dialog);
  body.append(sizeBar, toolbar, viewport, textBox, hint, actions, alert, hiddenNote);
  let rows = tableData(s),
    columns = width(rows),
    stored = s.grid?.source === s.fields.rows ? s.grid.hidden || {} : {},
    previous = null;
  const maxRows = Math.max(50, rows.length),
    maxCols = Math.max(26, columns);
  function width(data) {
    return data.reduce((n, row) => Math.max(n, row.length), 1);
  }
  function field(label, max) {
    const group = elem('div', 'gridDimension'),
      id = 'table' + label,
      title = elem('label', 'fldTitle', label);
    title.htmlFor = id;
    const controls = elem('div', 'gridStepper'),
      input = elem('input');
    input.type = 'number';
    input.value = 1;
    input.min = 1;
    input.max = max;
    input.step = 1;
    input.id = id;
    input.inputMode = 'numeric';
    const less = button(id + 'Less', '−'),
      more = button(id + 'More', '+');
    less.setAttribute('aria-label', 'Decrease ' + label.toLowerCase());
    more.setAttribute('aria-label', 'Increase ' + label.toLowerCase());
    const count = () => (label === 'Rows' ? rows.length : columns);
    function apply(n) {
      if (Number.isInteger(n) && n > 0 && n <= max && n !== count()) {
        if (label === 'Rows') resize(n, columns);
        else resize(rows.length, n);
        commit();
        draw();
      }
    }
    less.onclick = () => apply(count() - 1);
    more.onclick = () => apply(count() + 1);
    input.oninput = () => apply(input.valueAsNumber);
    input.onblur = () => {
      input.value = count();
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter') input.blur();
    };
    controls.append(less, input, more);
    group.append(title, controls);
    sizeBar.append(group);
    return () => {
      input.value = count();
      less.disabled = count() <= 1;
      more.disabled = count() >= max;
    };
  }
  const syncRows = field('Rows', maxRows),
    syncColumns = field('Columns', maxCols);
  function resize(h, w) {
    for (let r = 0; r < rows.length; r++)
      for (let c = 0; c < rows[r].length; c++) {
        if ((r >= h || c >= w) && rows[r][c]) stored[r + ',' + c] = rows[r][c];
      }
    rows = Array.from({ length: h }, (_, r) =>
      Array.from({ length: w }, (_, c) => {
        const key = r + ',' + c,
          value = rows[r]?.[c] ?? stored[key] ?? '';
        delete stored[key];
        return value;
      }),
    );
    columns = w;
  }
  function commit() {
    const source = encodeTableRows(rows);
    s.fields.rows = source;
    s.grid = { source, cells: rows, hidden: stored };
    raw.value = source;
    alert.textContent = '';
    changed();
    repaint();
  }
  function forget() {
    previous = null;
    restore.hidden = true;
  }
  function snapshot() {
    previous = {
      rows: rows.map((r) => r.slice()),
      hidden: { ...stored },
      spans: copyDraft(gridCellSpans(s)),
    };
    restore.hidden = false;
  }
  restore.onclick = () => {
    if (!previous) return;
    for (const [key] of gridCellSpans(s)) setGridCellSpans(s, key);
    for (const record of previous.spans) setGridCellSpans(s, ...record);
    rows = previous.rows;
    columns = width(rows);
    stored = previous.hidden;
    forget();
    commit();
    draw();
  };
  clear.onclick = () => {
    snapshot();
    for (const [key] of gridCellSpans(s)) {
      const [, r, c] = key.split('_');
      if (rows[r]?.[c] !== undefined) setGridCellSpans(s, key);
    }
    rows = Array.from({ length: rows.length }, () => Array(columns).fill(''));
    commit();
    draw();
    focusCell(0, 0);
  };
  function focusCell(r, c) {
    const target = viewport.querySelector('[data-row="' + r + '"][data-col="' + c + '"]');
    if (target) {
      target.focus();
      target.select();
    }
  }
  function pasteCells(e, r, c) {
    const text = e.clipboardData?.getData('text/plain');
    if (!text || !/[\t\n\r]/.test(text)) return;
    const data = parseTableRows(text);
    if (data.length === 1 && data[0].length === 1) return;
    e.preventDefault();
    const h = Math.max(rows.length, r + data.length),
      w = Math.max(columns, c + width(data));
    if (h > maxRows || w > maxCols) {
      alert.textContent = 'This range is too large. Paste a smaller selection.';
      return;
    }
    snapshot();
    resize(h, w);
    data.forEach((line, i) =>
      line.forEach((v, j) => {
        adjustMarks(s, gridCellKey(r + i, c + j), rows[r + i][c + j], v);
        rows[r + i][c + j] = v;
      }),
    );
    commit();
    draw();
    focusCell(r, c);
  }
  function draw() {
    syncRows();
    syncColumns();
    const table = elem('table', 'gridTable');
    table.setAttribute('aria-label', 'Table cells');
    table.style.setProperty('--columns', columns);
    const head = elem('thead'),
      content = elem('tbody');
    table.append(head, content);
    const oversized =
      rows.length * columns > Math.max(1500, maxRows * maxCols) ||
      rows.length > maxRows ||
      columns > maxCols;
    gridTab.disabled = oversized;
    if (oversized) {
      mode(false);
      alert.textContent = 'Use fewer rows or columns to edit individual cells.';
      return;
    }
    rows.forEach((line, r) => {
      const tr = elem('tr');
      for (let c = 0; c < columns; c++) {
        const cell = elem(r ? 'td' : 'th'),
          input = elem('textarea', 'tableCell');
        input.rows = 1;
        input.value = line[c] || '';
        input.setAttribute('aria-label', 'Row ' + (r + 1) + ', column ' + (c + 1));
        input.dataset.row = r;
        input.dataset.col = c;
        input.placeholder = r ? '' : 'Header';
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.wrap = 'off';
        input.title = input.value;
        input.oninput = () => {
          forget();
          while (line.length < columns) line.push('');
          adjustMarks(s, gridCellKey(r, c), line[c], input.value);
          line[c] = input.value;
          input.title = input.value;
          commit();
        };
        input.onchange = save;
        input.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault();
            focusCell(r + (e.shiftKey ? -1 : 1), c);
          }
        };
        input.onpaste = (e) => pasteCells(e, r, c);
        cell.append(input);
        tr.append(cell);
      }
      (r ? content : head).append(tr);
    });
    viewport.replaceChildren(table);
    hiddenNote.textContent = Object.keys(stored).length
      ? 'Increase the table size to restore hidden cells.'
      : '';
  }
  function mode(cells) {
    viewport.hidden = hint.hidden = actions.hidden = !cells;
    textBox.hidden = cells;
    gridTab.setAttribute('aria-pressed', String(cells));
    pasteTab.setAttribute('aria-pressed', String(!cells));
  }
  gridTab.onclick = () => mode(true);
  pasteTab.onclick = () => {
    mode(false);
    raw.focus();
    raw.select();
  };
  raw.addEventListener(
    'input',
    () => {
      forget();
      const next = parseTableRows(raw.value);
      adjustGridSourceMarks(s, rows, next, stored);
      rows = next;
      columns = width(rows);
      for (const key of Object.keys(stored)) {
        const [r, c] = key.split(',').map(Number);
        if (rows[r]?.[c] !== undefined) delete stored[key];
      }
      s.grid = { source: raw.value, cells: rows, hidden: stored };
      alert.textContent = '';
      draw();
    },
    true,
  );
  expand.onclick = () => {
    const spacer = elem('div');
    spacer.style.height = body.offsetHeight + 'px';
    wrap.prepend(spacer);
    expand.hidden = true;
    dialog.append(body);
    dialog.showModal();
    dialog.onclose = () => {
      spacer.replaceWith(body);
      expand.hidden = false;
      expand.focus({ preventScroll: true });
    };
    if (viewport.hidden) raw.focus();
    else focusCell(0, 0);
  };
  done.onclick = () => dialog.close();
  dialog.onclick = (e) => {
    if (e.target !== dialog) return;
    const b = dialog.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      dialog.close();
  };
  mode(true);
  draw();
  return wrap;
}

export { createTableEditor };
