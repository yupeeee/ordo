import { paperSource } from '../citations/identity.js';
import { referencePages } from '../citations/references.js';
import { deck } from '../deck/model.js';
import { elem } from '../editor/dom.js';
import { measure } from './frame.js';
import { boxAt } from './geometry.js';
import { render } from './page.js';

function renderReferences(host, page, kind, onFeedback) {
  const block = referencePages[page],
    index = deck.slides.length + page;
  // Use the standard page frame to keep global footer, font metrics and page
  // numbering identical to authored slides, including in the PDF.
  const paper = render(
    host,
    { id: 'statement', fields: { num: '', title: '', body: '' } },
    index,
    deck.settings,
    kind,
    onFeedback,
  );
  paper.classList.add('referencePaper');
  const classic = deck.settings.ratio === '4:3',
    entries = block.entries,
    n = entries.length;
  const position = (node, x, y, w, h) => {
    boxAt(node, x, y, w, h);
    node.style.position = 'absolute';
    paper.append(node);
    return node;
  };
  position(elem('div', 'bibTitle', 'References'), 43, 27, 760, 69);
  if (referencePages.length > 1)
    position(elem('div', 'bibCounter', page + 1 + ' / ' + referencePages.length), 785, 43, 132, 35);
  const top = classic ? 127 : 112,
    space = (classic ? 642 : 470) - top;
  const step = space / n;
  function line(text, cls, x, y, w, h, size, weight, url, lines = 1) {
    const area = position(elem('div', 'zone ' + cls), x, y, w, h);
    const body = elem('div', 'content');
    Object.assign(body.style, {
      fontSize: size + 'px',
      fontWeight: weight,
      lineHeight: '1.16',
      letterSpacing: '-.029em',
      whiteSpace: lines === 1 ? 'nowrap' : 'normal',
      overflowWrap: 'anywhere',
    });
    if (url && kind !== 'small') {
      const a = elem('a', 'citationLink', text);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = url;
      body.append(a);
    } else body.textContent = text;
    area.append(body);
    const maxHeight = () => Math.min(h, Math.ceil(size * 1.16 * lines) + 1);
    const over = () => body.scrollWidth > w + 1 || body.scrollHeight > maxHeight();
    while (over() && size > 17) {
      size -= 0.5;
      body.style.fontSize = size + 'px';
    }
    if (over()) {
      // Truncate only when necessary, preserving the full source in the link
      // and reference inspector without overlapping the next citation.
      const node = body.firstElementChild || body,
        chars = Array.from(text);
      let lo = 0,
        hi = chars.length;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        node.textContent = chars.slice(0, mid).join('').trimEnd() + '…';
        if (over()) hi = mid - 1;
        else lo = mid;
      }
      node.textContent = chars.slice(0, lo).join('').trimEnd() + '…';
      node.title = text;
    }
    return body;
  }
  entries.forEach((p, j) => {
    const y = top + j * step;
    const labelSize = n === 2 ? 32 : n === 3 ? 28 : 24,
      titleSize = n === 2 ? 29 : n === 3 ? 24 : n === 4 ? 21 : 20;
    const nameH = Math.ceil(labelSize * 1.22) + 2;
    const title = p.title || p.url;
    const source = p.venue || paperSource(p.url);
    const sourceW = Math.min(342, Math.max(124, Math.ceil(measure(source, 400, 18, -0.018) + 9)));
    line(String(block.offset + j + 1), 'bibOrdinal', 44, y + 1, 56, nameH, labelSize, 400);
    line(p.label, 'bibAuthor', 104, y, 798 - sourceW, nameH, labelSize, 700, p.url);
    line(
      source,
      'bibSource',
      917 - sourceW,
      y + Math.floor((labelSize - 18) * 0.7),
      sourceW,
      27,
      18,
      400,
      p.url,
    );
    line(
      title,
      'bibPaperTitle',
      104,
      y + nameH,
      812,
      Math.floor(step - nameH - 6),
      titleSize,
      400,
      p.url,
      n < 4 ? 3 : 2,
    );
  });
  return paper;
}

function paintOutput(host, i, kind) {
  if (i < deck.slides.length) return render(host, deck.slides[i], i, deck.settings, kind);
  return renderReferences(host, i - deck.slides.length, kind);
}

export { paintOutput, renderReferences };
