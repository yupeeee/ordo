// Source stays in the draft. Delimiters are interpreted only while painting slides.
function mathPieces(value) {
  const text = String(value ?? '');
  if (!text.includes('$')) return [{ raw: text }];
  const parts = [];
  let start = 0;
  for (let i = 0; i < text.length;) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] !== '$') {
      i++;
      continue;
    }
    const display = text[i + 1] === '$',
      len = display ? 2 : 1;
    let j = i + len;
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === '\\') {
        j++;
        continue;
      }
      if (!display && (ch === '\n' || ch === '\r')) break;
      if (ch === '$' && (!display || text[j + 1] === '$')) break;
    }
    if (j >= text.length || text[j] !== '$') {
      i += len;
      continue;
    }
    const body = text.slice(i + len, j);
    // Avoid turning two dollar amounts in a sentence into an expression.
    if (
      !body.trim() ||
      (!display &&
        /^\d[\d.,]*\s/.test(body) &&
        /\s$/.test(body) &&
        /[\p{L}\d\\{]/u.test(text[j + 1] || '')) ||
      (!display && /\s$/.test(body) && text[j + 1] === '$')
    ) {
      i += len;
      continue;
    }
    if (i > start) parts.push({ raw: text.slice(start, i) });
    parts.push({
      raw: text.slice(i, j + len),
      mode: display ? 'display' : 'inline',
      tex: body.trim(),
    });
    i = start = j + len;
  }
  if (start < text.length || !parts.length) parts.push({ raw: text.slice(start) });
  return parts;
}
function splitOutsideMath(value, separator) {
  const cells = [''];
  for (const p of mathPieces(value)) {
    if (p.mode) {
      cells[cells.length - 1] += p.raw;
      continue;
    }
    const pieces = p.raw.split(separator);
    cells[cells.length - 1] += pieces[0];
    for (let j = 1; j < pieces.length; j++) cells.push(pieces[j]);
  }
  return cells;
}
function literalDollars(str) {
  return str.replace(/(\\+)\$/g, (_, s) => '\\'.repeat(Math.floor(s.length / 2)) + '$');
}

const hasTag = (source) => /\\tag\*?\s*\{/.test(source);
const noTag = (source) => /\\(?:notag|nonumber)\b/.test(source);
const withoutNoTag = (s) => s.replace(/\\(?:notag|nonumber)\b/g, '');
function isMixedFormula(src) {
  const pieces = mathPieces(src.trim());
  return pieces.some((p) => p.mode) && (pieces.length > 1 || pieces[0].mode === 'inline');
}

function mathSource(text) {
  let v = text.trim();
  for (const [start, end] of [
    ['$$', '$$'],
    ['\\[', '\\]'],
    ['\\(', '\\)'],
    ['$', '$'],
  ]) {
    if (v.length >= start.length + end.length && v.startsWith(start) && v.endsWith(end)) {
      v = v.slice(start.length, -end.length).trim();
      break;
    }
  }
  const tagged = v.match(/^\\begin\{(equation\*?|displaymath)\}([\s\S]*?)\\end\{\1\}$/);
  if (tagged) v = tagged[2].trim();
  return v;
}

export {
  hasTag,
  isMixedFormula,
  literalDollars,
  mathPieces,
  mathSource,
  noTag,
  splitOutsideMath,
  withoutNoTag,
};
