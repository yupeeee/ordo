import { accents, deck } from '../deck/model.js';
import { elem } from '../editor/dom.js';
import { boxAt } from './geometry.js';
import { mathSource } from '../text/math.js';
import { runsFor } from '../text/ranges.js';

function makeMathAtom(p) {
  const key = p.mode + ' ' + p.tex;
  if (!mathCache.has(key)) {
    const atom = elem('span', 'mathAtom');
    let error = '';
    try {
      katex.render(p.tex, atom, { ...mathSettings, displayMode: p.mode === 'display' });
    } catch (err) {
      error = String(err.message || 'Invalid LaTeX')
        .replace(/^KaTeX parse error:\s*/, '')
        .split(/\s+at position|\s+at end of input/)[0]
        .slice(0, 95);
    }
    if (mathCache.size >= 128) mathCache.delete(mathCache.keys().next().value);
    mathCache.set(key, { atom, error });
  }
  const { atom, error } = mathCache.get(key);
  return { atom: error ? null : atom.cloneNode(true), error };
}

// Scale an exceptionally wide equation independently so the prose stays readable.
function constrainMath(parent, width) {
  for (const node of parent.querySelectorAll('.mathAtom')) {
    const needed = Math.max(node.offsetWidth, node.scrollWidth);
    const tag = node.nextElementSibling;
    let usable = width;
    if (tag?.classList.contains('equationIndex')) {
      const inset = Math.min(width * 0.24, tag.offsetWidth + Math.min(12, width * 0.035));
      usable = width - 2 * inset;
      if (tag.offsetWidth > inset - 2)
        tag.style.fontSize = Math.max(0.2, ((inset - 2) / tag.offsetWidth) * 0.76) + 'em';
    }
    if (needed > usable - 3) node.style.fontSize = Math.max(0.015, (usable - 4) / needed) + 'em';
  }
}

function decorateFormula(tex, mask) {
  if (!mask || !tex.trim()) return tex;
  let inner = tex;
  if (mask & 16) inner = '\\mathrm{' + inner + '}';
  if (mask & 4) inner = '\\mathit{' + inner + '}';
  if (mask & 3) inner = '\\boldsymbol{' + inner + '}';
  if (mask & 8) inner = '\\underline{' + inner + '}';
  if (mask & 2) inner = '\\textcolor{' + accents[deck.settings.accent] + '}{' + inner + '}';
  return inner;
}
function formattedFormula(tex, flags) {
  if (!flags?.some(Boolean)) return tex;
  let out = '',
    before = 0;
  for (const { start, end, mask } of runsFor(flags)) {
    const token = tex.slice(start, end);
    if (!token.trim()) continue;
    // Preserve commands and grouped arguments. A split command must never
    // turn a valid formula into an error or change the stored LaTeX source.
    const cut = (i) =>
      i > 0 && i < tex.length && /\\[A-Za-z]*$/.test(tex.slice(0, i)) && /[A-Za-z]/.test(tex[i]);
    if (cut(start) || cut(end)) return decorateFormula(tex, mask);
    const styled = decorateFormula(token, mask);
    out +=
      tex.slice(before, start) + (/[_^]$/.test(tex.slice(0, start)) ? '{' + styled + '}' : styled);
    before = end;
  }
  return out + tex.slice(before);
}

function fitLatex(holder, formula, x, y, w, h, base, flags) {
  const area = boxAt(elem('div', 'formulaLine mathArea'), x, y, w, h);
  holder.append(area);
  if (!formula.trim()) return { error: '' };
  const source = mathSource(formula);
  const math = elem('div', 'mathBox');
  math.style.fontSize = base + 'px';
  area.appendChild(math);
  try {
    const renderExpr = (expr) => katex.render(expr, math, { ...mathSettings, displayMode: true });
    try {
      renderExpr(formattedFormula(source, flags));
    } catch (err) {
      if (!flags?.some(Boolean)) throw err;
      try {
        renderExpr(
          decorateFormula(
            source,
            flags.reduce((a, b) => a | b, 0),
          ),
        );
      } catch {
        renderExpr(source);
      }
    }
    const scale = Math.min(
      1,
      (w - 12) / Math.max(1, math.offsetWidth, math.scrollWidth),
      (h - 14) / Math.max(1, math.offsetHeight, math.scrollHeight),
    );
    if (scale < 1) math.style.transform = 'scale(' + scale + ')';
    return { error: '', small: scale * base < 18 };
  } catch (err) {
    area.replaceChildren(elem('div', 'mathIssue', 'Check the LaTeX expression'));
    const detail = String(err.message || 'Invalid expression')
      .replace(/^KaTeX parse error:\s*/, '')
      .split(/\s+at position|\s+at end of input/)[0]
      .slice(0, 125);
    return { error: detail };
  }
}

const mathCache = new Map();
const mathSettings = {
  throwOnError: true,
  trust: false,
  strict: 'ignore',
  maxExpand: 800,
  maxSize: 28,
  output: 'htmlAndMathml',
  globalGroup: false,
};

export { constrainMath, fitLatex, formattedFormula, makeMathAtom };
