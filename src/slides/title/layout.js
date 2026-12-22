import { half, measurementContext } from '../../render/geometry.js';
import { inlineSourceLinks, measureRich } from '../../render/rich-text.js';
import { clearText } from '../fields.js';
import { mathPieces } from '../../text/math.js';
import { chunksFor, emphasisWeight, sourceMasks } from '../../text/ranges.js';

// Score line breaks against measured text and emphasis on a 960-unit grid.
// H leads the title, I indents, X takes the accent, and R follows it.

const styles = {
  H: { w: 800, kg: -0.046, c: 'dk1', align: 'l', factor: 1.09, ideal: 0.8, shift: 0 },
  I: { w: 300, kg: -0.032, c: 'dk1', align: 'l', factor: 0.83, ideal: 0.81, shift: 83 },
  X: { w: 800, kg: -0.045, c: 'accent1', align: 'r', factor: 1.3, ideal: 0.84, shift: 0 },
  R: { w: 400, kg: -0.033, c: 'dk1', align: 'r', factor: 0.82, ideal: 0.72, shift: 0 },
};

const mCache = new Map();
let titleCache = new WeakMap();

function resetTitleLayout() {
  mCache.clear();
  titleCache = new WeakMap();
}

function titleLayout(slide, title) {
  const key = JSON.stringify([title, slide.marks?.title, slide.refs?.title]);
  const cached = titleCache.get(slide);
  if (cached?.key === key) return cached;
  const record = {
    title,
    ranges: slide.marks?.title,
    links: inlineSourceLinks(title, slide, 'title'),
  };
  const layout = { key, ...(title.includes('$') ? coverMath(record) : formatCover(record)) };
  titleCache.set(slide, layout);
  return layout;
}

function em(text, fmt) {
  const key = fmt.w + '|' + text;
  if (!mCache.has(key)) {
    const canvasContext = measurementContext();
    canvasContext.font = fmt.w + ' 150px Pretendard';
    canvasContext.fontKerning = 'normal';
    if (mCache.size > 4600) mCache.clear();
    mCache.set(key, canvasContext.measureText(text).width / 150);
  }
  return mCache.get(key) + (text.length - 1) * fmt.kg;
}

const prep = new Set(
  'a an in of for towards toward under until across from to at on during into over and or but by as about through after without between above against beyond before among near via around with outside along within versus'.split(
    ' ',
  ),
);
const weak = new Set([
  ...prep,
  ...'do are the why than how does did can must is was our has have their these would could will should had which those may shall might its this that'.split(
    ' ',
  ),
]);
const verbs = new Set(
  'say forget affect affects shape shapes influence influences predict predicts explain explains when where what how why replace compare drive drives using measuring assessing predicting learning increase reduce improves improve find change changes help helps learn learns remember make tell shows reveal reveals control support understanding evaluating remain become persist fail between despite'.split(
    ' ',
  ),
);

function patterns(n, locked) {
  const standard =
    [
      null,
      ['X'],
      ['HX'],
      ['HXR', 'HIX'],
      ['HIXR', 'HXRR'],
      ['HIXRR', 'HIIXR'],
      ['HIIXRR', 'HIXRRR'],
      ['HIIXRRR'],
    ][n] || [];
  if (!locked) return standard;
  const options = new Set(standard);
  for (let nPre = 0; nPre < n; nPre++) {
    options.add((nPre ? 'H' + 'I'.repeat(nPre - 1) : '') + 'X' + 'R'.repeat(n - 1 - nPre));
  }
  return options;
}

function design(title, widths, emphasis, lock) {
  if (!title) return null;
  const lengthOf = (txt, style) => {
    if (!widths?.size) return em(txt, style);
    let sum = 0,
      at = 0;
    for (let j = 0; j < txt.length; j++) {
      if (!widths.has(txt[j])) continue;
      if (j > at) sum += em(txt.slice(at, j), style);
      sum += widths.get(txt[j]);
      at = j + 1;
    }
    if (at < txt.length) sum += em(txt.slice(at), style);
    return sum;
  };
  const word = title.split(' '),
    count = word.length;
  if (count > 58) return null;
  const stripped = (s) => s.toLowerCase().replace(/^[“"‘(]+|[,.!?;:”)’"]+$/g, '');
  const strippedWords = word.map(stripped);
  const length = lengthOf(title, { w: 400, kg: -0.035 });
  const target = Math.max(2, Math.min(7, 1.01 + Math.sqrt(length * 0.23)));
  const gap = (end) => {
    if (end === count) return 0;
    if (emphasis?.barriers.has(end)) return 3.5;
    const last = strippedWords[end - 1],
      next = strippedWords[end];
    if (/[?:;!,]$/.test(word[end - 1])) return -0.85;
    if (
      end <= 3 &&
      ['how', 'why', 'what', 'when', 'where', 'which', 'who'].includes(strippedWords[0]) &&
      ['can', 'do', 'does', 'did', 'may', 'will', 'should', 'would', 'could'].includes(last)
    )
      return -0.28;
    if (weak.has(last)) return 4;
    if (next === 'they' || next === 'that' || next === 'we' || next === 'there') return 1.8;
    if (next === 'to') return 0.45;
    if (verbs.has(next) || prep.has(next)) return -0.44;
    if (verbs.has(last)) return -0.35;
    if (next === 'the' || next === 'a') return -0.25;
    return 1.04;
  };
  let best;
  for (let n = count === 1 ? 1 : 2; n <= Math.min(count, 7); n++) {
    if (n < target - 2.3 || n > target + 2.4) {
      if (!(count === 1 || lock)) continue;
    }
    for (const pattern of patterns(n, lock)) {
      const roles = [...pattern],
        total = roles.reduce((s, k) => s + styles[k].factor, 0);
      const base = Math.min(142, 350 / (1.075 * total));
      let scores = new Map([[0, { cost: 0, lines: [] }]]);
      for (const [index, k] of roles.entries()) {
        const style = styles[k],
          cap = base * style.factor,
          fillLimit = 860 - style.shift;
        const next = new Map();
        for (const [i, step] of scores)
          for (let j = i + 1; j <= count - (n - index - 1); j++) {
            if (index === n - 1 && j !== count) continue;
            if (lock && (k === 'X' ? i !== lock[0] || j !== lock[1] : i < lock[1] && j > lock[0]))
              continue;
            const txt = word.slice(i, j).join(' '),
              wd = lengthOf(txt, style);
            const fit = Math.min(1, fillLimit / (wd * cap));
            const covered = (wd * cap) / fillLimit;
            let cost =
              step.cost +
              gap(j) +
              Math.pow(Math.max(0, style.ideal - covered), 2) * 2.45 +
              Math.pow(Math.max(0, covered - 0.96), 2) * 3.1;
            if (j - i === 1 && n >= 3 && count > 6 && wd < 3.8) cost += 1.2;
            if (k === 'X' && j - i === 1 && weak.has(strippedWords[i])) cost += 5;
            if (k === 'X' && j - i === 1 && wd < 2.8) cost += 0.7;
            if (k === 'X' && verbs.has(strippedWords[i]) && j - i >= 2) cost += 0.85;
            if (emphasis?.accents.length && k === 'X') {
              if (emphasis.accents.some(([a, b]) => i <= a && j >= b)) cost -= 0.62;
              else cost += 0.36;
            }
            if (next.get(j)?.cost <= cost) continue;
            next.set(j, {
              cost,
              lines: step.lines.concat([{ text: txt, k, wd, cap, fit, fillLimit, ...style }]),
            });
          }
        scores = next;
      }
      const got = scores.get(count);
      if (!got) continue;
      const out = got.lines;
      let objective = got.cost + 0.95 * Math.pow(target - n, 2) + 0.26 * (n - 2);
      const focal = out.find((l) => l.k === 'X');
      if (focal && focal.fit < 0.74) objective += 0.2;
      if (best && best.cost <= objective) continue;
      let maxAvail = 350;
      out.forEach((l, i) => {
        if (n >= 3) {
          if (l.k === 'X') l.fillLimit = n === 3 ? 748 : 702;
          if (l.k === 'R') l.fillLimit = n === 3 ? 710 : 735;
        }
        l.safe = l.fillLimit / l.wd;
        l.maxSize = Math.min(l.safe, l.cap * 1.25);
        l.size = Math.min(l.safe, l.cap);
        l.lead = l.w === 800 ? 87 : 92;
        l.before = i === 0 ? 0 : n === 3 ? 13 : 9;
        maxAvail -= l.before;
      });
      function height() {
        return out.reduce((s, l) => s + l.size * l.lead * 0.012, 0);
      }
      for (let i = 0; i < 4; i++) {
        const ratio = maxAvail / height();
        out.forEach((l) => (l.size = Math.min(l.size * ratio, l.maxSize)));
      }
      const leading = out.find((l) => l.k === 'H');
      if (leading && out.length > 2 && focal)
        leading.size = Math.min(leading.size, 1.01 * focal.size);
      if (leading)
        for (const l of out)
          if (l.k === 'I' || l.k === 'R')
            l.size = Math.min(l.size, Math.max(46, leading.size * 0.92));
      for (const l of out)
        if (l.k === 'X' && /^(of|on|in|to|for|from|with|by|at|and|or) /i.test(l.text)) {
          const idx = l.text.indexOf(' ') + 1;
          l.prefix = l.text.slice(0, idx);
          if (out.length > 2)
            l.size = Math.min(
              l.size * 1.045,
              l.fillLimit /
                (lengthOf(l.text.slice(idx), l) + 0.78 * em(l.prefix, styles.I) + 0.045),
              l.size + 6,
            );
        }
      out.forEach((l) => {
        l.size = half(l.size);
        l.spc = Math.round(l.size * l.kg * 100);
        l.lineH = (1.2 * l.lead * l.size) / 100;
      });
      best = { lines: out, cost: objective };
    }
  }
  return best && best.lines.every((line) => line.size >= 26) ? best : null;
}

// Represent each equation as a single, measured character in the title layout algorithm.
function coverMath(d) {
  const parts = mathPieces(d.title),
    tokens = new Map(),
    widths = new Map(),
    same = new Map();
  let code = 0xe000,
    containsBlock = false;
  const title = parts
    .map((p) => {
      if (!p.mode) return p.raw;
      if (p.mode === 'display') containsBlock = true;
      if (same.has(p.raw)) return same.get(p.raw);
      while (d.title.includes(String.fromCharCode(code))) code++;
      const char = String.fromCharCode(code++);
      tokens.set(char, p.raw);
      same.set(p.raw, char);
      if (!containsBlock) widths.set(char, measureRich(p.raw, 400, 100, 0) / 100);
      return char;
    })
    .join('');
  const convert = (field) => {
    if (!field) return '';
    for (const [char, source] of tokens) field = field.split(source).join(char);
    return field;
  };
  const restore = (txt) => txt.replace(/[\ue000-\uf8ff]/g, (ch) => tokens.get(ch) ?? ch);
  const compressed = (list) =>
    (list || []).map((r) => ({
      ...r,
      start: convert(d.title.slice(0, r.start)).length,
      end: convert(d.title.slice(0, r.end)).length,
    }));
  const data = {
    ...d,
    title,
    ranges: compressed(d.ranges),
    links: compressed(d.links),
    mathWidths: widths,
  };
  const result = containsBlock
    ? { marks: highlightPlan(data), plan: null, notice: '' }
    : formatCover(data);
  if (!tokens.size) return result;
  if (result.plan) {
    for (const l of result.plan.lines) {
      l.text = restore(l.text);
      if (l.runs) for (const r of l.runs) r.text = restore(r.text);
    }
    result.plan.mixed = true;
  }
  const marks = result.marks;
  if (result.links)
    result.links = result.links.map((r) => ({
      ...r,
      start: restore(marks.raw.slice(0, r.start)).length,
      end: restore(marks.raw.slice(0, r.end)).length,
    }));
  result.mixedParts = marks.manual
    ? chunksFor(marks, 0, marks.raw.length).map((r) => ({ ...r, text: restore(r.text) }))
    : null;
  return result;
}
function layoutMathTitle(rows) {
  const sizes = rows.map(({ row, margin, gap }) => {
    row.style.transform = '';
    const scale = Math.min(1, (920 - margin) / Math.max(1, row.offsetWidth, row.scrollWidth));
    return { row, gap, scale, height: row.offsetHeight * scale };
  });
  const height = sizes.reduce((h, r) => h + r.gap + r.height, 0);
  const shrink = Math.min(1, 351 / Math.max(height, 1));
  let y = 207 - (height * shrink) / 2;
  for (const { row, gap, scale, height } of sizes) {
    y += gap * shrink;
    row.style.transformOrigin = (row.style.right ? 'right' : 'left') + ' top';
    row.style.transform = 'scale(' + scale * shrink + ')';
    row.style.top = y + 'px';
    y += height * shrink;
  }
}

function highlightPlan(d) {
  const source = d.title,
    raw = clearText(source),
    chars = sourceMasks(source, d.ranges);
  const marks = new Uint8Array(raw.length),
    barriers = new Set(),
    accents = [];
  let n = 0;
  for (let i = 0; i < source.length; i++) {
    if (/[\s\u0000-\u001f]/.test(source[i])) {
      if (n && n < raw.length && raw[n] === ' ') marks[n++] = chars[i];
    } else marks[n++] = chars[i];
  }
  let word = 0,
    focus = -1;
  for (let i = 0; i < raw.length; i++) {
    if (marks[i] & 2 && focus < 0) focus = word;
    if (focus >= 0 && !(marks[i + 1] & 2)) {
      accents.push([focus, word + 1]);
      focus = -1;
    }
    if (raw[i] === ' ') {
      word++;
      if (marks[i]) barriers.add(word);
    }
  }
  return { raw, marks, barriers, accents, manual: marks.some(Boolean) };
}

function formatCover(d) {
  const marks = highlightPlan(d);
  // Stepped titles fold whitespace. Rebase labels to the same character stream
  // as the title runs and discourage line breaks through an author and year.
  const links = [];
  for (const ref of d.links || []) {
    const text = clearText(d.title.slice(ref.start, ref.end));
    if (!text) continue;
    const end = clearText(d.title.slice(0, ref.end)).length,
      start = end - text.length;
    links.push({ ...ref, start, end });
    const first = marks.raw.slice(0, start).split(' ').length;
    const last = marks.raw.slice(0, end).split(' ').length;
    for (let j = first; j < last; j++) marks.barriers.add(j);
  }
  // A single short accent can occupy its own line. If it won't fit,
  // retry with unrestricted breaks, preserving the marked text in both cases.
  const accent = marks.accents.length === 1 ? marks.accents[0] : null;
  let plan = null;
  if (accent) {
    const length = accent[1] - accent[0];
    if (length <= 6 && length < marks.raw.split(' ').length)
      plan = design(marks.raw, d.mathWidths, marks, accent);
  }
  plan ??= design(marks.raw, d.mathWidths, marks);
  if (!plan && (marks.barriers.size || marks.accents.length))
    plan = design(marks.raw, d.mathWidths);
  // A short title or a locked emphasis can still force a break inside a
  // citation. Retry with its spaces masked, then restore the original text.
  if (plan && links.length) {
    let cursor = 0;
    const split = plan.lines.some((l) => {
      const end = cursor + l.text.length;
      cursor = end + 1;
      return links.some((r) => r.start < end && end < r.end);
    });
    if (split) {
      const words = marks.raw.split('');
      for (const r of links)
        for (let i = r.start; i < r.end; i++) if (words[i] === ' ') words[i] = '·';
      const grouped = design(words.join(''), d.mathWidths);
      if (grouped) {
        let at = 0;
        for (const l of grouped.lines) {
          l.text = marks.raw.slice(at, at + l.text.length);
          at += l.text.length + 1;
        }
        plan = grouped;
      }
    }
  }
  if (marks.manual && plan) {
    let start = 0;
    for (const l of plan.lines) {
      const parts = chunksFor(marks, start, start + l.text.length);
      const dominant = parts.some((k) => k.type & 2);
      const pre = l.prefix && parts[0]?.type === 0 ? l.prefix : '';
      l.runs = parts.flatMap(({ text, type }, idx) => {
        const segs = [];
        const make = (part, weight, size, kind) => ({
          text: part,
          w: weight,
          size,
          c: kind & 2 ? 'accent1' : 'dk1',
          spc: Math.round(
            size * (kind & 16 ? -2.8 : weight >= 700 ? -4.5 : weight === 300 ? -3.1 : -3.3),
          ),
          type: kind,
        });
        if (idx === 0 && pre && text.startsWith(pre)) {
          segs.push(make(pre, 300, half(l.size * 0.67), 0));
          text = text.slice(pre.length);
        }
        const size = type === 0 && dominant ? half(l.size * 0.84) : l.size;
        if (text)
          segs.push(
            make(text, type === 0 ? (l.k === 'I' ? 300 : 400) : emphasisWeight(type), size, type),
          );
        return segs;
      });
      start += l.text.length + 1;
    }
  }
  const notice = plan
    ? ''
    : 'This title is too long for automatic layout. Shorten it to restore the stepped design.';
  return { plan, marks, notice, links };
}

export { layoutMathTitle, resetTitleLayout, titleLayout };
