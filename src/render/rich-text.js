import { paperURL } from '../citations/identity.js';
import { elem } from '../editor/dom.js';
import { ACC } from './geometry.js';
import { formattedFormula, makeMathAtom } from './math.js';
import { literalDollars, mathPieces, withoutNoTag } from '../text/math.js';
import { applyEmphasis } from '../text/ranges.js';

function styledSpan(type, text) {
  const span = elem('span', type & 2 ? 'accentWord' : type & 1 ? 'boldWord' : 'regularWord', text);
  applyEmphasis(span, type);
  return span;
}
// Derived headings and trimmed fields share the original field's source offsets.
function inlineSourceLinks(value, owner, key, offset) {
  const refs = owner?.refs?.[key];
  if (!refs?.length || !value) return [];
  const full = owner.fields?.[key] ?? owner[key];
  if (offset == null)
    offset = typeof full === 'string' && full !== value ? Math.max(0, full.indexOf(value)) : 0;
  const links = [];
  for (const r of refs) {
    const start = Math.max(0, r.start - offset),
      end = Math.min(value.length, r.end - offset);
    if (start >= end) continue;
    const url = paperURL(r.url);
    if (url) links.push({ start, end, url, title: r.title });
  }
  return links;
}
function inlineCitationNode(ref) {
  const a = elem('a', 'citationLink inlineCitation');
  a.href = ref.url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.title = ref.title || ref.url;
  return a;
}
function citationFragments(text, offset, refs, emit) {
  let from = offset;
  const until = offset + text.length;
  for (const ref of refs || []) {
    if (ref.start >= until) break;
    if (ref.end <= from) continue;
    const a = Math.max(from, ref.start),
      b = Math.min(until, ref.end);
    if (a > from) emit(text.slice(from - offset, a - offset), from, null);
    emit(text.slice(a - offset, b - offset), a, ref);
    from = b;
  }
  if (from < until) emit(text.slice(from - offset), from, null);
}
// Only a math atom receives KaTeX styling. Keep all neighboring runs in their original typography.
function appendRich(parent, value, report, parts = null, displayTag = null, refs = null) {
  const raw = parts ? parts.map((p) => p.text).join('') : String(value);
  if (!raw.includes('$') && !refs?.length) {
    if (parts) {
      for (const part of parts) parent.append(styledSpan(part.type, part.text));
    } else parent.append(document.createTextNode(raw));
    return false;
  }
  const pieces = mathPieces(raw);
  let mark = null;
  if (parts) {
    mark = new Uint8Array(raw.length);
    let start = 0;
    for (const part of parts) {
      mark.fill(part.type, start, start + part.text.length);
      start += part.text.length;
    }
  }
  function prose(text, offset) {
    citationFragments(text, offset, refs, (str, at, ref) => {
      const out = ref ? inlineCitationNode(ref) : parent;
      if (ref) parent.append(out);
      if (!mark) {
        out.append(document.createTextNode(literalDollars(str)));
        return;
      }
      for (let j = 0, k; j < str.length; j = k) {
        k = j + 1;
        while (k < str.length && mark[at + k] === mark[at + j]) k++;
        out.append(styledSpan(mark[at + j], literalDollars(str.slice(j, k))));
      }
    });
  }
  let offset = 0,
    hasMath = false;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i],
      a = offset;
    offset += p.raw.length;
    if (!p.mode) {
      let t = p.raw;
      // The block creates a line break itself. Consume one adjacent line break and its indentation.
      if (pieces[i - 1]?.mode === 'display') t = t.replace(/^[ \t]*(?:\r?\n[ \t]*)?/, '');
      const skip = p.raw.length - t.length;
      if (pieces[i + 1]?.mode === 'display') t = t.replace(/(?:[ \t]*\r?\n)?[ \t]*$/, '');
      if (t) prose(t, a + skip);
      continue;
    }
    const tag = p.mode === 'display' && displayTag ? displayTag(p.tex) : '';
    const original = p.mode === 'display' ? withoutNoTag(p.tex) : p.tex;
    const start = a + p.raw.indexOf(p.tex),
      flags = mark?.slice(start, start + p.tex.length);
    let out = makeMathAtom({ ...p, tex: formattedFormula(original, flags) });
    if (out.error && flags) out = makeMathAtom({ ...p, tex: original });
    const { atom, error } = out;
    if (error) {
      prose(p.raw, a);
      report?.(error);
      continue;
    }
    const wrapper = elem('span', p.mode === 'display' ? 'displayMath' : 'inlineMath');
    if (mark?.[a] & 2) wrapper.style.color = ACC;
    wrapper.append(atom);
    if (tag) wrapper.append(tag instanceof Node ? tag : elem('span', 'equationIndex', tag));
    parent.append(wrapper);
    hasMath = true;
  }
  return hasMath;
}

function measureRich(value, weight, size, track) {
  const probe = elem('span', 'textMeasure');
  Object.assign(probe.style, {
    fontSize: size + 'px',
    fontWeight: weight,
    letterSpacing: track + 'em',
  });
  appendRich(probe, value);
  document.body.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return Math.max(1, width);
}

export { appendRich, citationFragments, inlineCitationNode, inlineSourceLinks, measureRich };
