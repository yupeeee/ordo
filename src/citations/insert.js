import { isMixedFormula, mathPieces, mathSource } from '../text/math.js';

// Resolve source offsets before editing a field. Equation delimiters, spaces
// and citation punctuation must survive a later removal or replacement.

function inlineLabel(label, parenthetical) {
  if (!parenthetical || /^\(.+\)$/.test(label)) return label;
  const match = label.match(/^(.+?)\s*\((\d{4}[a-z]?)\)$/iu);
  return '(' + (match ? match[1] + ', ' + match[2] : label) + ')';
}
function planCitation(s, paper) {
  const { src, chosen } = s,
    { text, key } = src;
  let a = src.start,
    b = src.end,
    mode = false,
    prefix = '',
    suffix = '',
    outer = false;
  if (chosen) {
    a = chosen.start;
    b = chosen.end;
    mode = !!chosen.parenthetical;
    if (!paper) {
      if (chosen.space && a > 0 && text[a - 1] === ' ') a--;
      if (chosen.tail && text[b] === ' ') b++;
      if (chosen.wrapped && /^\$\$[\s\S]*\$\$$/.test(text.slice(0, a)) && b === text.length)
        return {
          from: 0,
          to: text.length,
          value: (chosen.leftWrap || '') + text.slice(2, a - 2) + (chosen.rightWrap || ''),
          unwrap: true,
        };
      return { from: a, to: b, value: '' };
    }
  } else if (s.replaceSelection) {
    mode = !!text.slice(0, a).trim();
  } else {
    if (b > a) {
      while (b > a && /\s/.test(text[b - 1])) b--;
      while (b > a && /[.,;:!?。！？、，；：]/u.test(text[b - 1])) b--;
      if (b === a) b = src.end;
    }
    const isFormula = key === 'formula' && text.trim() && !src.owner.refs?.formula?.length;
    if (isFormula && !isMixedFormula(text) && !/^\s*\$\$[\s\S]*\$\$\s*$/.test(text)) {
      a = 0;
      b = text.length;
      mode = true;
      outer = true;
      prefix = '$$' + mathSource(text) + '$$ ';
    } else {
      let cursor = 0;
      for (const part of mathPieces(text)) {
        const last = cursor + part.raw.length;
        if (part.mode && cursor < b && b < last) b = last;
        cursor = last;
      }
      for (const r of src.owner.refs?.[key] || []) if (r.start < b && b < r.end) b = r.end;
      a = b;
      const before = text.slice(0, b).split('\n').at(-1);
      mode = !!before.trim();
      if (before && !/[\s([“‘]$/u.test(before)) prefix = ' ';
      if (text[b] && !/[\s.,;:!?)}\]。！？、，；：]/u.test(text[b])) suffix = ' ';
    }
  }
  const label = inlineLabel(paper.label, mode);
  const core = outer ? mathSource(text) : '',
    at = outer ? text.indexOf(core) : 0;
  const leftWrap = outer ? text.slice(0, at) : chosen?.leftWrap || '';
  const rightWrap = outer ? text.slice(at + core.length) : chosen?.rightWrap || '';
  return {
    from: a,
    to: b,
    value: prefix + label + suffix,
    leftWrap,
    rightWrap,
    outer,
    start: a + prefix.length,
    end: a + prefix.length + label.length,
    parenthetical: mode,
    wrapped: chosen?.wrapped || outer,
    space: chosen?.space || !!prefix,
    tail: chosen?.tail || !!suffix,
  };
}

export { planCitation };
