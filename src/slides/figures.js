import { $, elem } from '../editor/dom.js';
import { mediaField, resetEditor, textField } from '../editor/inspector.js';
import { measure } from '../render/frame.js';
import { ACC, DARK } from '../render/geometry.js';
import { box, field, heading, photo } from './fields.js';
import { figureArrangements, imageKeys } from './figure-layout.js';

function figureTypes() {
  const figureFields = imageKeys
    .map((key, i) => [
      photo(key, 'Figure ' + (i + 1)),
      field('label' + (i + 1), 'Label', 'abcd'[i], 1, { optional: true }),
      field('caption' + (i + 1), 'Caption', 'Caption for figure ' + (i + 1), 1, {
        optional: true,
      }),
    ])
    .flat();
  return {
    figure: {
      id: 'figure',
      name: 'Figure with text',
      category: 'Research',
      fields: [
        ...heading('3.1', 'Your figure'),
        photo('image', 'Figure'),
        field('caption', 'Caption', 'Describe your figure here.', 1, { optional: true }),
        field('h1', 'Key point', 'Key takeaway'),
        box('p1', 'Explanation', 'Point out the detail you want your audience to notice.', 4),
      ],
      initialize: (s) => {
        s.figureSide = 'left';
      },
      render: renderFigures,
      createEditor: figureEditor,
    },
    pair: {
      id: 'pair',
      name: 'Figure grid',
      category: 'Research',
      fields: [...heading('3.2', 'Your figures'), ...figureFields],
      initialize: (s) => {
        s.figureCount = 2;
        s.figureLayout = '12';
        s.autoFirstLabel = true;
      },
      render: renderFigures,
      createEditor: figureEditor,
      getTextFields: (s) =>
        Array.from({ length: s.figureCount }, (_, i) => [
          'label' + (i + 1),
          'caption' + (i + 1),
        ]).flat(),
    },
  };
}

function figureEditor(s) {
  const panel = elem('div', 'figureEditor');
  function chooser(id, label, options, current, key, apply) {
    const group = elem('div', 'figureControl'),
      name = elem('div', 'fldTitle', label),
      choices = elem('div', 'figureSegments');
    choices.id = id;
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', label);
    for (const [value, description, content] of options) {
      const button = elem('button');
      button.type = 'button';
      button.dataset[key] = value;
      button.title = description;
      button.setAttribute('aria-label', description);
      button.setAttribute('aria-pressed', String(value === current));
      button.append(content);
      button.onclick = () => {
        if (value === current) return;
        apply(value);
        resetEditor();
        $(id)?.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      };
      choices.append(button);
    }
    group.append(name, choices);
    panel.append(group);
  }
  function diagram(pattern) {
    const preview = elem('span', 'figureDiagram');
    preview.setAttribute('aria-hidden', 'true');
    for (const row of pattern.split('/')) {
      const strip = elem('span');
      for (let i = 0; i < row.length; i++) strip.append(elem('i'));
      preview.append(strip);
    }
    return preview;
  }
  if (s.id === 'figure') {
    const choices = ['left', 'right'].map((side) => {
      const text = 'Figure ' + side,
        sideIcon = elem('span', 'sideDiagram');
      sideIcon.setAttribute('aria-hidden', 'true');
      sideIcon.append(elem('i'), elem('i'));
      const item = elem('span', 'sideOption');
      item.append(sideIcon, document.createTextNode(text));
      return [side, text, item];
    });
    chooser('figureSide', 'Placement', choices, s.figureSide, 'side', (side) => {
      s.figureSide = side;
    });
    const upload = mediaField(photo('image', 'Figure'), s);
    const caption = textField(
      field('caption', 'Caption', '', 1, { optional: true, placeholder: 'Add a caption' }),
      s,
    );
    const heading = textField(field('h1', 'Key point'), s);
    const text = textField(box('p1', 'Explanation', '', 4), s);
    panel.append(upload, caption, heading, text);
    return panel;
  }
  const count = s.figureCount;
  chooser(
    'figureCount',
    'Figures',
    [1, 2, 3, 4].map((i) => [i, i + ' figure' + (i === 1 ? '' : 's'), String(i)]),
    count,
    'count',
    (i) => {
      // Keep files, labels, captions and row arrangements when changing the visible count.
      s.figureChoices ??= {};
      s.figureChoices[count] = s.figureLayout;
      if (s.autoFirstLabel) s.fields.label1 = i === 1 ? '' : 'a';
      s.figureCount = i;
      s.figureLayout = s.figureChoices[i] || figureArrangements[i][0];
    },
  );
  if (count > 2) {
    const options = figureArrangements[count].map((pattern) => {
      const rows = pattern.split('/');
      const description =
        rows.length === 1
          ? 'All in one row'
          : rows[0].length + ' above, ' + rows[1].length + ' below';
      return [pattern, description, diagram(pattern)];
    });
    chooser('figureLayout', 'Layout', options, s.figureLayout, 'layout', (pattern) => {
      s.figureLayout = pattern;
    });
  }
  const hint = elem('p', 'hint', 'Labels and captions are optional.');
  panel.append(hint);
  for (let i = 1; i <= count; i++) {
    const title = 'Figure ' + i,
      section = elem('section', 'figureItem'),
      pair = elem('div', 'figureDetails');
    const upload = mediaField(photo(imageKeys[i - 1], title), s);
    upload.querySelector('.hint')?.remove();
    const letter = textField(field('label' + i, 'Label', '', 1, { placeholder: 'abcd'[i - 1] }), s);
    const caption = textField(
      field('caption' + i, 'Caption', '', 1, { placeholder: 'Add a caption' }),
      s,
    );
    letter.querySelector('input').setAttribute('aria-label', title + ' label');
    caption.querySelector('input').setAttribute('aria-label', title + ' caption');
    pair.append(letter, caption);
    section.append(upload, pair);
    panel.append(section);
  }
  return panel;
}
function renderFigures({ slide, d, put, media, classic }) {
  const top = classic ? 106 : 92,
    bottom = classic ? 642 : 469;
  const left = 44,
    total = 872,
    area = bottom - top;
  if (slide.id === 'figure') {
    const flipped = slide.figureSide === 'right';
    const textX = flipped ? left : 582,
      figureX = flipped ? 413 : left;
    const cap = (d.caption || '').trim(),
      hasTitle = d.h1.trim(),
      hasBody = d.p1.trim();
    const capH = cap ? (classic ? 80 : 62) : 0;
    media('image', 'Figure', figureX, top, 503, area - (capH ? capH + 12 : 0));
    if (cap)
      put(d.caption, figureX, bottom - capH, 503, capH, classic ? 24 : 22, 400, '#292930', {
        key: 'caption',
        cls: 'figureCaption',
        lead: 1.2,
      });
    const split = classic ? 302 : 225;
    if (hasTitle)
      put(d.h1, textX, top, 334, hasBody ? split - top : area, classic ? 47 : 43, 800, ACC, {
        valign: hasBody ? 'b' : 'c',
        key: 'h1',
        cls: 'figureHeadline',
      });
    const bodyTop = hasTitle ? split + 21 : top;
    if (hasBody)
      put(d.p1, textX, bodyTop, 334, bottom - bodyTop, classic ? 30 : 28, 400, DARK, {
        valign: hasTitle ? 't' : 'c',
        key: 'p1',
        cls: 'figureBody',
      });
    return;
  }
  const rows = slide.figureLayout.split('/'),
    stacked = rows.length > 1;
  const rowGap = classic ? 24 : 18,
    rowH = (area - (rows.length - 1) * rowGap) / rows.length;
  for (const [r, pattern] of rows.entries()) {
    const n = pattern.length,
      gutter = n === 2 ? 30 : n === 3 ? 22 : 16,
      width = (total - (n - 1) * gutter) / n;
    const y = top + r * (rowH + rowGap);
    const font = (stacked ? 20 : n <= 2 ? 24 : n === 3 ? 22 : 20) + (classic ? 2 : 0),
      labelFont = font + (stacked ? 4 : 7);
    // Share the caption baseline within each row without reserving unused caption space.
    const items = [...pattern].map((index) => {
      const label = (d['label' + index] || '').trim(),
        caption = (d['caption' + index] || '').trim();
      const lw = label
        ? Math.min(width * 0.35, Math.max(labelFont * 0.8, measure(label, 800, labelFont) + 4))
        : 0;
      const inset = label && caption ? lw + 10 : 0;
      const lines = caption
        ? Math.max(1, Math.ceil(measure(caption, 400, font, -0.02) / (width - inset)))
        : 0;
      const needed = Math.max(
        label ? Math.ceil(labelFont * 1.16) : 0,
        lines ? Math.ceil(lines * font * 1.2) + 6 : 0,
      );
      return { index: Number(index), label, caption, lw, inset, needed };
    });
    const capH = Math.min(
      stacked ? (classic ? 76 : 56) : classic ? 104 : 85,
      Math.max(...items.map((i) => i.needed)),
    );
    const imageH = rowH - (capH ? capH + (stacked ? 7 : 12) : 0),
      capY = y + rowH - capH;
    for (const [column, { index, label, caption, lw, inset }] of items.entries()) {
      const x = left + column * (width + gutter);
      media(
        imageKeys[index - 1],
        slide.figureCount === 1 ? 'Figure' : 'Figure ' + index,
        x,
        y,
        width,
        imageH,
      );
      if (label)
        put(label, x, capY, caption ? lw : width, capH, labelFont, 800, ACC, {
          key: 'label' + index,
          cls: 'figureLabel',
          single: true,
          lead: 1.08,
        });
      if (caption)
        put(
          caption,
          x + inset,
          capY + (label ? 3 : 0),
          width - inset,
          capH - (label ? 3 : 0),
          font,
          400,
          '#292930',
          { key: 'caption' + index, cls: 'figureCaption', lead: 1.16 },
        );
    }
  }
}

export { figureTypes };
