import { mathPieces } from '../../text/math.js';
import { adjustMarks } from '../../text/ranges.js';

// Quoted cells allow literal pipes, tabs and line breaks in pasted tables.
function parseTableRows(source, visit) {
  const rows = [],
    line = [],
    str = source.replace(/\r\n?/g, '\n');
  const math = new Map();
  let index = 0;
  for (const part of mathPieces(str)) {
    if (part.mode) math.set(index, part.raw);
    index += part.raw.length;
  }
  let value = '',
    quoted = false,
    start = 0,
    escaped = '',
    cellStart = 0;
  function endCell(at) {
    const text = quoted ? value : value.trim();
    if (visit)
      visit(
        rows.length,
        line.length,
        text,
        quoted ? start : start + value.length - value.trimStart().length,
        escaped,
        quoted,
        cellStart,
        at,
      );
    line.push(text);
    value = '';
    quoted = false;
    cellStart = start = at + 1;
    escaped = '';
  }
  function endRow(at) {
    endCell(at);
    rows.push(line.splice(0));
  }
  for (let i = 0; i < str.length;) {
    const token = math.get(i);
    if (token) {
      value += token;
      i += token.length;
      continue;
    }
    const c = str[i];
    if (c === '"' && !value.trim() && !quoted) {
      const m = str.slice(i).match(/^"((?:""|[^"])*)"[ ]*(?=\t|\||\n|$)/);
      if (m) {
        quoted = true;
        start = i + 1;
        escaped = m[1];
        value = escaped.replace(/""/g, '"');
        i += m[0].length;
        continue;
      }
    }
    if (c === '\n') endRow(i);
    else if (c === '\t' || c === '|') endCell(i);
    else value += c;
    i++;
  }
  if (!rows.length || !str.endsWith('\n')) endRow(str.length);
  return rows;
}
const gridCellKey = (r, c) => 'cell_' + r + '_' + c;

// Move both kinds of ranges together and adjust offsets only once per cell.
function gridCellSpans(s) {
  const keys = new Set([...Object.keys(s.marks || {}), ...Object.keys(s.refs || {})]);
  return [...keys]
    .filter((key) => /^cell_\d+_\d+$/.test(key))
    .map((key) => [key, s.marks?.[key], s.refs?.[key]]);
}
function setGridCellSpans(s, key, marks, refs) {
  if (marks?.length) (s.marks ??= {})[key] = marks;
  else if (s.marks) delete s.marks[key];
  if (refs?.length) (s.refs ??= {})[key] = refs;
  else if (s.refs) delete s.refs[key];
}
// When a pasted row or column is inserted ahead of formatted cells, keep
// the unchanged prefix and suffix in their new positions.
function gridIndexMap(before, after, equal = (a, b) => a === b) {
  if (before.length === after.length) return (i) => i;
  let first = 0,
    left = before.length,
    right = after.length;
  while (first < left && first < right && equal(before[first], after[first])) first++;
  while (left > first && right > first && equal(before[left - 1], after[right - 1])) {
    left--;
    right--;
  }
  return (i) => (i >= left ? i + right - left : i < right ? i : -1);
}
function adjustGridSourceMarks(s, before, after, stored) {
  if (!s.marks && !s.refs) return;
  const rowIndex = gridIndexMap(
    before,
    after,
    (a, b) => a.length === b.length && a.every((v, i) => v === b[i]),
  );
  const moved = [],
    columns = new Map();
  for (const [key, marks, refs] of gridCellSpans(s)) {
    const [, r, c] = key.split('_').map(Number),
      hidden = stored[r + ',' + c];
    if (hidden !== undefined) {
      if (after[r]?.[c] !== undefined) adjustMarks(s, key, hidden, after[r][c]);
      continue;
    }
    const nr = rowIndex(r);
    setGridCellSpans(s, key);
    if (nr < 0 || !after[nr] || before[r]?.[c] === undefined) continue;
    if (!columns.has(r)) columns.set(r, gridIndexMap(before[r], after[nr]));
    const nc = columns.get(r)(c);
    if (nc >= 0 && after[nr][nc] !== undefined)
      moved.push([gridCellKey(nr, nc), marks, refs, before[r][c], after[nr][nc]]);
  }
  for (const [key, marks, refs, oldText, text] of moved) {
    setGridCellSpans(s, key, marks, refs);
    if (oldText !== text) adjustMarks(s, key, oldText, text);
  }
}
function encodeTableRows(rows) {
  return rows
    .map((row) =>
      row
        .map((s) => {
          if (/[\t\n"|]/.test(s) || s !== s.trim() || (!s && row.length === 1))
            return '"' + s.replace(/"/g, '""') + '"';
          return s;
        })
        .join('\t'),
    )
    .join('\n');
}
function tableData(s) {
  const source = s.fields.rows;
  if (s.grid?.source === source && Array.isArray(s.grid.cells)) return s.grid.cells;
  return parseTableRows(source);
}

export {
  adjustGridSourceMarks,
  encodeTableRows,
  gridCellKey,
  gridCellSpans,
  parseTableRows,
  setGridCellSpans,
  tableData,
};
