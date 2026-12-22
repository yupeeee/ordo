import { t } from '../../editor/language.js';
import { gridCellKey, parseTableRows } from './model.js';

function gridCellLabel(r, c) {
  return t(`Row ${r + 1}, column ${c + 1}`, `${r + 1}행 ${c + 1}열`);
}

// Keep one set of styles per logical cell, whether the user selects in the
// grid, the expanded editor or a tab/pipe-separated source string.
function gridFormatSources(
  input,
  s,
  from = input.selectionStart,
  to = input.selectionEnd,
  single = false,
) {
  const sources = [];
  function add(
    r,
    c,
    text,
    start = 0,
    escaped = '',
    quoted = false,
    cellStart = 0,
    cellEnd = text.length,
  ) {
    const stop = start + (escaped.length || text.length);
    if (single ? from < cellStart || to > cellEnd : !text || to <= start || from >= stop) return;
    const mapIndex = (pos) => {
      const length = Math.max(0, Math.min(stop, pos) - start);
      return escaped.length > text.length
        ? escaped.slice(0, length).replace(/""/g, '"').length
        : length;
    };
    const mapPosition = (pos) => {
      const length = Math.max(0, Math.min(text.length, pos));
      return start + (quoted ? text.slice(0, length).replace(/"/g, '""').length : length);
    };
    sources.push({
      owner: s,
      key: gridCellKey(r, c),
      text,
      offset: -start,
      mapIndex,
      mapPosition,
      quoted,
      label: gridCellLabel(r, c),
    });
  }
  if (input.matches('.tableCell'))
    add(Number(input.dataset.row), Number(input.dataset.col), input.value);
  else if (input.dataset.key === 'rows') {
    const rows = parseTableRows(input.value, add);
    if (
      single &&
      !sources.length &&
      from === to &&
      from === input.value.length &&
      input.value.endsWith('\n')
    ) {
      add(rows.length, 0, '', from, '', false, from, from);
    }
  }
  return sources;
}
// A citation belongs to a single cell. Unlike a style, it may be inserted
// at a caret in an empty cell, but it must never consume a cell delimiter.
function gridCitationSource(input, s, from = input.selectionStart, to = input.selectionEnd) {
  const [src] = gridFormatSources(input, s, from, to, true);
  return src ? { ...src, start: src.mapIndex(from), end: src.mapIndex(to) } : null;
}

export { gridCellLabel, gridCitationSource, gridFormatSources };
