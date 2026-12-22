import { headingFormatLocation } from '../deck/headings.js';
import { deck, isOutline } from '../deck/model.js';
import { $, elem } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { ACC, DARK, boxAt, directions, half, measurementContext, vertical } from './geometry.js';
import { constrainMath } from './math.js';
import { appendRich, inlineSourceLinks, measureRich } from './rich-text.js';
import { noTag } from '../text/math.js';
import { markedParts } from '../text/ranges.js';

function measure(txt, weight, size, sp = -0.03) {
  if (txt.includes('$')) return measureRich(txt, weight, size, sp);
  const canvasContext = measurementContext();
  canvasContext.font = weight + ' ' + size + 'px Pretendard';
  canvasContext.fontKerning = 'normal';
  return Math.max(
    1,
    canvasContext.measureText(txt).width + sp * size * Math.max(0, txt.length - 1),
  );
}
function one(txt, width, goal, weight, sp = -0.03) {
  return Math.max(
    0.5,
    Math.floor(Math.min(goal, (goal * width) / measure(txt, weight, goal, sp)) * 2) / 2,
  );
}

// These primitives share one coordinate system and equation counter across
// an entire page. Each new page gets its own callbacks and layout state.
function frameTools({ slide, d, kind, info, paper, linksEnabled, nextTag, mathIssue, warnDense }) {
  function put(value, x, y, w, h, size, weight = 400, ink = DARK, opt = {}) {
    if (value == null || !String(value).trim()) return;
    const frame = boxAt(elem('div', 'zone' + (opt.cls ? ' ' + opt.cls : '')), x, y, w, h);
    const inner = elem('div', 'content');
    Object.assign(inner.style, {
      fontWeight: weight,
      fontSize: size + 'px',
      textAlign: directions[opt.align || 'l'],
      color: ink,
      letterSpacing: (opt.track ?? (weight >= 700 ? -0.044 : -0.027)) + 'em',
      lineHeight: String(opt.lead || (weight > 600 ? 1.07 : 1.28)),
      whiteSpace: opt.single ? 'pre' : 'pre-wrap',
      overflowWrap: 'anywhere',
    });
    let firstInFormula = opt.cls === 'mixedFormula';
    function numberDisplay(tex) {
      const custom = firstInFormula && slide.eqMode === 'custom';
      const label = nextTag(tex, firstInFormula);
      if (!noTag(tex)) firstInFormula = false;
      if (custom && label && (slide.marks?.tag?.length || slide.refs?.tag?.length)) {
        const index = elem('span', 'equationIndex');
        appendRich(
          index,
          label,
          mathIssue,
          markedParts(label, slide, 'tag'),
          null,
          linksEnabled ? inlineSourceLinks(label, slide, 'tag') : null,
        );
        return index;
      }
      return label;
    }
    const src = opt.source;
    const parts =
      opt.parts ||
      (src
        ? markedParts(value, src.owner, src.key, src.offset)
        : opt.key
          ? markedParts(value, slide, opt.key)
          : null);
    const links = linksEnabled
      ? inlineSourceLinks(value, src?.owner || slide, src?.key || opt.key, src?.offset)
      : null;
    const mixed = appendRich(
      inner,
      value,
      opt.onError || mathIssue,
      parts,
      isOutline(slide) || opt.cls === 'footerText' || opt.cls === 'equationLabel'
        ? null
        : numberDisplay,
      links,
    );
    frame.style.justifyContent = vertical[opt.valign || 't'];
    frame.append(inner);
    paper.append(frame);
    if (mixed) constrainMath(inner, w);
    const over = () => inner.scrollHeight > Math.round(h) || inner.scrollWidth > Math.round(w);

    let overflowing = over();
    if (overflowing) {
      // Search the actual half-pixel sizes. Rounding after fitting can rewrap a line.
      let lo = 3,
        hi = Math.ceil(size * 2) / 2;
      while (hi - lo > 0.5) {
        const mid = half((lo + hi) / 2);
        inner.style.fontSize = mid + 'px';
        if (over()) hi = mid;
        else lo = mid;
      }
      inner.style.fontSize = lo + 'px';
      overflowing = over();
      if (lo < 14 || overflowing) warnDense();
    }
    // Descenders can paint beyond a fitted line box. Only clip genuinely oversized text.
    if (!overflowing) frame.style.overflow = 'visible';
    if (
      mixed &&
      [...inner.querySelectorAll('.mathAtom')].some(
        (node) => parseFloat(getComputedStyle(node).fontSize) < 13,
      )
    )
      warnDense();
    return frame;
  }
  function media(key, label, x, y, w, h) {
    const wrap = boxAt(elem('div', 'figure'), x, y, w, h);
    const src = d[key];
    if (src && src.data && /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(src.data)) {
      const im = elem('img');
      im.alt = src.name || label;
      im.src = src.data;
      im.draggable = false;
      wrap.append(im);
    } else {
      wrap.classList.add('empty');
      wrap.textContent = label;
      if (kind === 'live') {
        wrap.setAttribute('role', 'button');
        wrap.setAttribute('tabindex', '0');
        wrap.setAttribute('aria-label', t(`Choose ${label}`, `${label} 선택`));
        const open = () => $('file-' + key)?.click();
        wrap.addEventListener('click', open);
        wrap.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
          }
        });
      }
    }
    paper.append(wrap);
  }
  function numbered(rows, x, y, w, h, opts = {}) {
    if (!rows.length) return;
    const count = rows.length;
    const step = Math.min(opts.step || 46, h / count);
    const top = y + (opts.center ? (h - step * count) / 2 : 0);
    const labels = opts.labels,
      numCap = opts.numsize || (opts.stair ? 33 : 26);
    let gap = opts.gap || 46;
    if (labels) {
      const widths = labels
        .filter(Boolean)
        .map((value) => measure(value, opts.stair ? 800 : 400, Math.min(numCap, step * 0.7)));
      gap = widths.length ? Math.min(188, Math.max(gap, Math.ceil(Math.max(...widths)) + 19)) : 0;
    }
    let indent = opts.stair ? Math.min(123, 385 / Math.max(count - 1, 1)) : 0;
    if (opts.stair && count > 1) {
      const minSpan = Math.min(235, 48 * (count - 1));
      let span = indent * (count - 1);
      const preferred = Math.min(41, step * 0.73);
      for (let j = 1; j < count; j++) {
        const desired = measure(rows[j], 800, preferred, -0.049);
        span = Math.min(span, Math.max(minSpan, ((w - gap - desired) * (count - 1)) / j));
      }
      indent = span / (count - 1);
    }
    const baseFont = Math.min(opts.size || 36, step * 0.83);
    let size = baseFont;
    for (let j = 0; j < count; j++) {
      const limit = w - gap - indent * j;
      size = Math.min(
        size,
        one(rows[j], limit, baseFont, opts.weight || 400, opts.stair ? -0.049 : -0.031),
      );
    }
    if (size < 17) warnDense();
    for (let j = 0; j < count; j++) {
      const left = x + j * indent;
      let py = top + j * step;
      const nSize = opts.stair
        ? Math.min(numCap, step * 0.7, Math.max(18, size * 0.53))
        : Math.min(size * 0.76, numCap);
      let numOff = 0.35 * (size - nSize);
      const label = labels ? labels[j] : String(j + 1);
      if (label)
        put(label, left, py + numOff, gap - 7, step, nSize, opts.stair ? 800 : 400, ACC, {
          cls: opts.stair ? 'outlineNumber' : '',
          valign: 'c',
          single: true,
          lead: 1,
        });
      put(rows[j], left + gap, py, w - gap - indent * j, step, size, opts.weight || 400, DARK, {
        source: opts.sources?.[j],
        cls: opts.stair ? 'outlineTitle' : '',
        valign: 'c',
        single: true,
        lead: 1.08,
        track: opts.stair ? -0.049 : -0.031,
      });
    }
  }
  function normalHeader() {
    const has = d.num && d.num.trim();
    if (has) put(d.num, 43, 26, 78, 39, 27, 800, ACC, { single: true, valign: 'c', lead: 1 });
    put(d.title, has ? 135 : 43, 26, has ? 785 : 875, 39, 27, 400, DARK, {
      source: info?.selected
        ? headingFormatLocation(deck.slides[info.section.index], info.selected.key)
        : null,
      single: true,
      valign: 'c',
      lead: 1,
    });
  }
  return { put, media, numbered, normalHeader };
}

export { frameTools, measure };
