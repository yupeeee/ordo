import { activeSlide } from '../deck/model.js';
import { openCitation } from '../editor/citation-dialog.js';
import { $, elem, icon } from '../editor/dom.js';
import { fillPanel, textField } from '../editor/inspector.js';
import { t } from '../editor/language.js';
import { repaint } from '../editor/preview.js';
import { changed } from '../editor/session.js';
import { ACC, DARK, boxAt } from '../render/geometry.js';
import { forgetExample, isExample, moveExample } from './examples.js';
import { box, field, heading } from './fields.js';

function pointData({ fields, pointCount }) {
  return Array.from({ length: pointCount }, (_, i) => ({
    index: i + 1,
    heading: fields['h' + (i + 1)],
    body: fields['p' + (i + 1)],
  }));
}

function pointTypes() {
  const common = {
    initialize(slide) {
      slide.pointCount = 2;
    },
    validate(s) {
      return (
        Number.isInteger(s.pointCount) &&
        s.pointCount > 0 &&
        s.pointCount <= Object.keys(s.fields).length / 2 &&
        typeof s.fields.num === 'string' &&
        typeof s.fields.title === 'string' &&
        pointData(s).every((o) => typeof o.heading === 'string' && typeof o.body === 'string')
      );
    },
    getTextFields: (s) =>
      Array.from({ length: s.pointCount }, (_, i) => ['h' + (i + 1), 'p' + (i + 1)]).flat(),
    createEditor: pointEditor,
    render: renderPoints,
  };
  return {
    points: {
      id: 'text',
      name: 'List',
      category: 'Text',
      fields: [
        ...heading('2.1', 'Key points', '핵심 내용'),
        field('h1', 'First point', 'First point', 1, { ko: { start: '첫 번째 요점' } }),
        box('p1', 'First explanation', 'State your main idea in one sentence.', 3, {
          ko: { start: '핵심 내용을 한 문장으로 정리하세요.' },
        }),
        field('h2', 'Second point', 'Second point', 1, { ko: { start: '두 번째 요점' } }),
        box('p2', 'Second explanation', 'Support it with a reason or an example.', 3, {
          ko: { start: '근거나 예시를 들어 설명하세요.' },
        }),
      ],
      ...common,
    },
    columns: {
      id: 'columns',
      name: 'Columns',
      category: 'Text',
      fields: [
        ...heading('2.2', 'Comparison', '비교'),
        field('h1', 'Left heading', 'Option 1', 1, { ko: { start: '대안 1' } }),
        box('p1', 'Left text', 'Describe the first option and its main benefit.', 3, {
          ko: { start: '첫 번째 대안과 주요 장점을 설명하세요.' },
        }),
        field('h2', 'Right heading', 'Option 2', 1, { ko: { start: '대안 2' } }),
        box('p2', 'Right text', 'Show how the second option differs.', 3, {
          ko: { start: '두 번째 대안은 어떤 점이 다른지 보여 주세요.' },
        }),
      ],
      ...common,
    },
  };
}

// Move the field text, formatting ranges and links together when a row is removed.
function removePoint(slide, index) {
  for (const prefix of ['h', 'p']) {
    forgetExample(slide, prefix + index);
    for (let i = index; i < slide.pointCount; i++)
      moveExample(slide, prefix + (i + 1), prefix + i);
  }
  for (const name of ['fields', 'marks', 'refs']) {
    const data = slide[name];
    if (!data) continue;
    for (const prefix of ['h', 'p']) {
      for (let i = index; i < slide.pointCount; i++) {
        const next = prefix + (i + 1);
        if (Object.hasOwn(data, next)) data[prefix + i] = data[next];
        else delete data[prefix + i];
      }
      delete data[prefix + slide.pointCount];
    }
    if (!Object.keys(data).length) delete slide[name];
  }
  slide.pointCount--;
}

function pointEditor(slide) {
  const noun = slide.id === 'columns' ? t('Column', '단') : t('Item', '항목');
  const count = slide.pointCount;
  const wrap = elem('div', 'points'),
    bar = elem('div', 'pointBar'),
    title = elem('b', '', noun + t('s', ''));
  const badge = elem('span', '', String(count));
  badge.id = 'pointCount';
  const add = elem('button');
  add.id = 'addPoint';
  add.type = 'button';
  add.append(icon('plus'), document.createTextNode(t('Add ' + noun.toLowerCase(), noun + ' 추가')));
  title.append(badge);
  bar.append(title, add);
  wrap.append(bar);
  function refresh(focus) {
    const fields = $('fields'),
      old = fields.scrollTop;
    fillPanel();
    fields.scrollTop = old;
    if (focus) {
      const target = fields.querySelector('[data-key=h' + focus + ']');
      target?.focus({ preventScroll: true });
      target?.closest('.pointItem')?.scrollIntoView({ block: 'nearest' });
    }
    changed(true);
    repaint(true);
  }
  add.onclick = () => {
    if (activeSlide() !== slide) return;
    const index = ++slide.pointCount;
    slide.fields['h' + index] = '';
    slide.fields['p' + index] = '';
    refresh(index);
  };
  for (let j = 1; j <= count; j++) {
    const item = elem('section', 'pointItem'),
      head = elem('div', 'pointHeader');
    const label = noun + ' ' + j,
      remove = elem('button');
    remove.type = 'button';
    remove.disabled = count === 1;
    remove.setAttribute('aria-label', t('Remove ' + label.toLowerCase(), label + ' 삭제'));
    remove.append(icon('x'), document.createTextNode(t('Remove', '삭제')));
    remove.onclick = () => {
      if (activeSlide() !== slide || slide.pointCount < 2) return;
      removePoint(slide, j);
      refresh();
    };
    head.append(elem('span', '', label), remove);
    const headingKey = 'h' + j;
    const headingInput = textField(
      field(headingKey, label + t(' heading', ' 제목'), '', 1, { placeholder: t('Heading', '제목') }),
      slide,
    );
    const bodyInput = textField(
      field('p' + j, label + t(' explanation', ' 설명'), '', 2, {
        placeholder: t('Explanation', '설명'),
      }),
      slide,
    );
    if (slide.id === 'text') {
      const cite = elem('button', 'citeBrowseRow', t('Cite', '인용'));
      cite.type = 'button';
      cite.title = t('Cite a paper in this heading', '이 제목에 논문 인용 삽입');
      cite.setAttribute('aria-label', t('Cite a paper in item ' + j, '항목 ' + j + '에 논문 인용 삽입'));
      cite.setAttribute('aria-haspopup', 'dialog');
      cite.onclick = () => {
        const input = headingInput.querySelector('input');
        // A sample heading stands in for the author and year. Keep any
        // custom heading and append a normal inline citation instead.
        openCitation(input, { headingButton: cite, replaceSelection: isExample(slide, headingKey) });
      };
      head.insertBefore(cite, remove);
    }
    item.append(head, headingInput, bodyInput);
    wrap.append(item);
  }
  return wrap;
}

function renderPoints({ slide, put, classic, warn, paper }) {
  function columnHeading(value, x, key) {
    const numbered = !value.includes('$') && value.trim().match(/^(.{1,12}?)\s+([0-9]{1,3})$/u);
    if (!numbered || slide.marks?.[key]?.length || slide.refs?.[key]?.length)
      return put(value, x, v(87, 115), 410, v(148, 188), v(62, 69), 700, ACC, { key, valign: 'b' });
    const a = elem('span', '', numbered[1]),
      b = elem('span', '', numbered[2]),
      row = boxAt(elem('div', 'numberWord'), x, v(89, 157), 418, 154);
    Object.assign(a.style, { fontWeight: 400, fontSize: '43px', letterSpacing: '-.04em' });
    Object.assign(b.style, {
      fontWeight: 300,
      fontSize: '134px',
      letterSpacing: '-.06em',
      color: ACC,
    });
    Object.assign(row.style, {
      position: 'absolute',
      display: 'flex',
      alignItems: 'baseline',
      gap: '21px',
      paddingTop: '17px',
    });
    row.append(a, b);
    paper.append(row);
    if (row.scrollWidth > 410) {
      row.style.transformOrigin = 'left bottom';
      row.style.transform = 'scale(' + 410 / row.scrollWidth + ')';
    }
  }
  // Empty entries remain editable, but do not consume space on the slide.
  const entries = pointData(slide).filter((row) => row.heading.trim() || row.body.trim());
  const n = entries.length;
  if (!n) return;
  const v = (wide, tall) => (classic ? tall : wide);
  const dense = () =>
    warn(t('For larger text, split these points across slides.', '글자를 키우려면 항목을 여러 슬라이드에 나누세요.'));
  const x0 = 43,
    w = 874,
    bottom = v(470, 646);
  const heading = (key, text, x, y, width, height, size, align = 't') =>
    put(text, x, y, width, height, size, 800, ACC, {
      key,
      cls: 'pointHeading',
      track: -0.043,
      lead: 1.07,
      valign: align,
    });
  const body = (key, text, x, y, width, height, size, lead = 1.24, align = 't') =>
    put(text, x, y, width, height, size, 400, DARK, { key, cls: 'pointBody', lead, valign: align });
  if (slide.id === 'text') {
    const top =
      v([0, 173, 132, 99, 95, 94, 92], [0, 239, 183, 133, 121, 114, 110])[n] ?? v(90, 103);
    const step =
      v([0, 205, 171, 128, 95, 76, 63], [0, 293, 231, 174, 133, 107, 89])[n] ?? (bottom - top) / n;
    const [leftSize, rightSize] = v(
      [null, [51, 34], [44, 30], [38, 27], [33, 24], [28, 22], [25, 20]],
      [null, [53, 37], [46, 33], [40, 30], [35, 28], [32, 25], [29, 23]],
    )[n] ?? [Math.min(v(24, 28), step * 0.54), Math.min(v(19, 22), step * 0.46)];
    if (rightSize < 16 || step < 35) dense();
    entries.forEach(({ heading: h, body: b, index }, i) => {
      const y = top + i * step,
        hasLeft = !!h.trim(),
        hasRight = !!b.trim();
      const gap = n === 2 ? 18 : Math.min(8, step * 0.11),
        offset = n === 1 ? 10 : n === 2 ? 7 : n < 5 ? 4 : 1;
      const height = Math.min(step - gap, bottom - y);
      if (hasLeft) heading('h' + index, h, x0, y, hasRight ? 302 : w, height, leftSize);
      if (hasRight)
        body(
          'p' + index,
          b,
          hasLeft ? 364 : x0,
          y + offset,
          hasLeft ? 552 : w,
          height - offset,
          rightSize,
          n <= 2 ? 1.32 : 1.19,
        );
    });
    return;
  }
  // Two complete columns can use large numbered headings.
  if (n === 2 && entries.every((row) => row.heading.trim() && row.body.trim())) {
    entries.forEach(({ heading: h, body: b, index }, i) => {
      const x = i === 0 ? 42 : 494;
      const title = columnHeading(h, x, 'h' + index);
      title?.classList.add('pointHeading');
      body('p' + index, b, x + 2, v(271, 351), 414, v(187, 280), v(30, 34), 1.3);
    });
    return;
  }
  // Fill the slide from left to right. Distribute the last items across rows to avoid orphans.
  const columns =
    n <= 3
      ? n
      : n === 4
        ? 2
        : n <= 6 || n === 9 || (classic && n <= 9)
          ? 3
          : n <= 16
            ? 4
            : Math.ceil(Math.sqrt(n * 1.2));
  const rows = Math.ceil(n / columns),
    gutter = columns <= 2 ? 32 : columns === 3 ? 27 : Math.min(21, 120 / columns);
  const rowGap = rows === 1 ? 0 : Math.min(26, 68 / rows);
  const top = v(93, 116),
    height = (bottom - top - rowGap * (rows - 1)) / rows;
  const width = (w - (columns - 1) * gutter) / columns;
  const hs = Math.min(
    n === 1 ? 72 : columns === 2 ? 45 : columns === 3 ? 39 : 33,
    height * 0.25,
    width * 0.17,
  );
  const bs = Math.min(
    n === 1 ? 39 : columns === 2 ? 27 : columns === 3 ? 25 : 22,
    height * 0.17,
    width * 0.105,
  );
  if (bs < 16 || height < 98) dense();
  let start = 0;
  for (let r = 0; r < rows; r++) {
    const count = Math.ceil((n - start) / (rows - r));
    const chunk = entries.slice(start, start + count);
    start += count;
    const y = top + r * (height + rowGap);
    const anyHeads = chunk.some((e) => e.heading.trim()),
      anyBodies = chunk.some((e) => e.body.trim());
    const headH = anyHeads ? (anyBodies ? height * (rows === 1 ? 0.4 : 0.35) : height) : 0;
    const gap = anyHeads && anyBodies ? Math.min(rows === 1 ? 23 : 10, height * 0.06) : 0;
    const offset = ((columns - count) * (width + gutter)) / 2;
    chunk.forEach(({ heading: h, body: b, index }, i) => {
      const x = x0 + offset + i * (width + gutter);
      if (h.trim()) heading('h' + index, h, x, y, width, headH, hs, anyBodies ? 'b' : 'c');
      if (b.trim())
        body(
          'p' + index,
          b,
          x,
          y + headH + gap,
          width,
          height - headH - gap,
          bs,
          rows === 1 ? 1.28 : 1.18,
          anyHeads ? 't' : 'c',
        );
    });
  }
}

export { pointTypes };
