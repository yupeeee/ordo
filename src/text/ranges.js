import { paperURL } from '../citations/identity.js';
import { validPaperDetails } from '../citations/metadata.js';

// A run describes one range of source text, with a bit per style. No markup
// is inserted into the text fields and LaTeX is kept in its original form.
const formatStyles = [
  { id: 'accent', name: 'Accent', bit: 2, glyph: 'A' },
  { id: 'bold', name: 'Bold', bit: 1, glyph: 'B' },
  { id: 'italic', name: 'Italic', bit: 4, glyph: 'I' },
  { id: 'underline', name: 'Underline', bit: 8, glyph: 'U' },
  { id: 'serif', name: 'Serif', bit: 16, glyph: 'Aa' },
];
const emphasisWeight = (mask) => (mask & 16 ? 700 : mask & 3 ? 800 : 400);
function applyEmphasis(span, mask) {
  if (mask)
    span.dataset.emphasis = formatStyles
      .filter((t) => t.bit & mask)
      .map((t) => t.id)
      .join(' ');
}

// Formatting runs and citation spans are ordered, non-overlapping source ranges.
function validRanges(fields, validItem) {
  if (fields == null) return true;
  if (typeof fields !== 'object' || Array.isArray(fields)) return false;
  return Object.entries(fields).every(([key, list]) => {
    if (!/^(?:[a-z][a-z0-9]*|cell_\d+_\d+)$/i.test(key) || !Array.isArray(list)) return false;
    let end = 0;
    return list.every((r) => {
      if (
        !r ||
        typeof r !== 'object' ||
        !Number.isSafeInteger(r.start) ||
        !Number.isSafeInteger(r.end) ||
        r.start < end ||
        r.start >= r.end
      )
        return false;
      end = r.end;
      return validItem(r);
    });
  });
}

function validMarks(owner) {
  return validRanges(owner.marks, ({ mask }) => Number.isInteger(mask) && mask >= 1 && mask <= 31);
}

function validInlineRefs(owner) {
  return validRanges(
    owner.refs,
    (r) =>
      (r.leftWrap == null || typeof r.leftWrap === 'string') &&
      (r.rightWrap == null || typeof r.rightWrap === 'string') &&
      validPaperDetails(r) &&
      !!paperURL(r.url) &&
      typeof r.title === 'string' &&
      typeof r.label === 'string' &&
      !!r.label.trim() &&
      ['ready', 'manual', 'missing'].includes(r.state),
  );
}

function sourceMasks(text, ranges, offset = 0) {
  const flags = new Uint8Array(text.length);
  for (const r of ranges || []) {
    if (r.end <= offset || r.start >= offset + flags.length) continue;
    flags.fill(r.mask, Math.max(0, r.start - offset), Math.min(flags.length, r.end - offset));
  }
  return flags;
}
function runsFor(flags) {
  const out = [];
  for (let i = 0, j; i < flags.length; i = j) {
    const mask = flags[i];
    j = i + 1;
    while (j < flags.length && flags[j] === mask) j++;
    if (mask) out.push({ start: i, end: j, mask });
  }
  return out;
}
function storeMasks(s, key, flags) {
  const list = runsFor(flags);
  if (list.length) {
    s.marks ??= {};
    s.marks[key] = list;
  } else if (s.marks) {
    delete s.marks[key];
    if (!Object.keys(s.marks).length) delete s.marks;
  }
}
// The browser knows where the edit actually happened, even within repeated
// words. Keep the style when a selected passage is retyped one key at a time.
let pendingTextEdit = null,
  retyping = null;

function initTextTracking() {
  document.addEventListener(
    'beforeinput',
    (e) => {
      const t = e.target;
      if (!t.matches?.('textarea,input[type=text]')) return;
      const data = {
        t,
        from: t.selectionStart,
        to: t.selectionEnd,
        text: t.value,
        kind: e.inputType,
      };
      pendingTextEdit = data;
      setTimeout(() => {
        if (pendingTextEdit === data) pendingTextEdit = null;
      }, 0);
    },
    true,
  );
  for (const ev of ['pointerdown', 'focusout'])
    document.addEventListener(
      ev,
      () => {
        retyping = null;
      },
      true,
    );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key.startsWith('Arrow') || ['Home', 'End', 'Escape', 'Tab'].includes(e.key))
        retyping = null;
    },
    true,
  );
}

function clearPendingTextEdit() {
  pendingTextEdit = null;
}

function adjustMarks(s, key, before, after) {
  const ranges = s.marks?.[key];
  const links = s.refs?.[key];
  if (before === after || (!ranges?.length && !links?.length)) return;
  const left = before || '',
    right = after || '';
  let i = 0,
    a = left.length,
    b = right.length;
  const e = pendingTextEdit;
  const exact =
    e &&
    e.text === left &&
    e.t.value === right &&
    e.to - e.from + right.length - left.length >= 0 &&
    right.startsWith(left.slice(0, e.from)) &&
    right.endsWith(left.slice(e.to));
  if (exact) {
    i = e.from;
    a = e.to;
    b = a + right.length - left.length;
  } else {
    while (i < a && i < b && left[i] === right[i]) i++;
    while (i < a && i < b && left[a - 1] === right[b - 1]) {
      a--;
      b--;
    }
  }
  // Formatting and links must use the same span, even when words repeat.
  if (links?.length) adjustInlineRefs(s, key, links, i, a, b);
  if (!ranges?.length) return;
  const old = sourceMasks(left, ranges),
    next = new Uint8Array(right.length);
  next.set(old.subarray(0, i));
  next.set(old.subarray(a), b);
  if (b > i) {
    let inherited = 0;
    if (i === a) inherited = (old[i - 1] || 0) & (old[i] || 0);
    else {
      inherited = old[i];
      for (let k = i + 1; k < a && inherited; k++) inherited &= old[k];
    }
    // A full-field paste should not unintentionally style unrelated text.
    const writing =
      exact && ['insertText', 'insertCompositionText', 'insertReplacementText'].includes(e.kind);
    if (i === 0 && a === left.length && left.length > 1 && right.length > 1 && !writing)
      inherited = 0;
    const more =
      writing && retyping?.t === e.t && retyping.at === i && i === a && retyping.value === left;
    if (more) inherited = retyping.mask;
    retyping =
      writing && inherited && (i < a || more)
        ? { t: e.t, at: b, value: right, mask: inherited }
        : null;
    next.fill(inherited, i, b);
  }
  storeMasks(s, key, next);
}
function markedParts(value, owner, key, offset) {
  const ranges = owner?.marks?.[key];
  if (!ranges?.length || !value) return null;
  const full = owner.fields?.[key] ?? owner[key];
  if (offset == null)
    offset = typeof full === 'string' && full !== value ? Math.max(0, full.indexOf(value)) : 0;
  const marks = sourceMasks(value, ranges, offset);
  return marks.some(Boolean) ? chunksFor({ raw: value, marks }, 0, value.length) : null;
}

function writeInlineRefs(s, key, list) {
  if (list.length) {
    (s.refs ??= {})[key] = list;
    return;
  }
  if (s.refs) {
    delete s.refs[key];
    if (!Object.keys(s.refs).length) delete s.refs;
  }
}
function adjustInlineRefs(s, key, list, start, oldEnd, newEnd) {
  const result = [],
    delta = newEnd - oldEnd;
  for (const r of list) {
    if (r.end <= start) result.push(r);
    else if (r.start >= oldEnd) result.push({ ...r, start: r.start + delta, end: r.end + delta });
    // Altering the citation itself releases the link. A sidebar/dialog edit
    // writes the replacement link and the new label as a single undo step.
  }
  writeInlineRefs(s, key, result);
}

function chunksFor(plan, from, to) {
  const chunks = [];
  for (let k = from; k < to;) {
    const type = plan.marks[k];
    let end = k + 1;
    while (end < to && plan.marks[end] === type) end++;
    chunks.push({ text: plan.raw.slice(k, end), type });
    k = end;
  }
  return chunks;
}

export {
  adjustMarks,
  applyEmphasis,
  chunksFor,
  clearPendingTextEdit,
  emphasisWeight,
  formatStyles,
  initTextTracking,
  markedParts,
  runsFor,
  sourceMasks,
  storeMasks,
  validInlineRefs,
  validMarks,
  writeInlineRefs,
};
