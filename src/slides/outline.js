import { outlineEntries } from '../deck/derive.js';
import { headingFormatLocation } from '../deck/headings.js';
import { deck } from '../deck/model.js';
import { $, elem, icon } from '../editor/dom.js';
import { openOutline } from '../editor/outline.js';
import { selectSlide } from '../editor/session.js';

function outlineType() {
  return {
    id: 'outline',
    name: 'Outline',
    category: 'Structure',
    fields: [],
    getTextFields: () => [],
    createEditor: outlinePanel,
    render: renderOutline,
  };
}

function renderOutline({ v, numbered }) {
  const entries = outlineEntries.filter((e) => e.title);
  const single = entries.length === 1;
  const style = {
    step: single ? 150 : v(90, 117),
    gap: 56,
    stair: true,
    size: single ? 118 : v(74, 86),
    weight: 800,
    numsize: single ? 51 : 33,
  };
  numbered(
    entries.map((e) => e.title),
    44,
    v(35, 48),
    870,
    v(416, 561),
    {
      ...style,
      center: true,
      labels: entries.map((e) => e.num),
      sources: entries.map((e) => headingFormatLocation(deck.slides[e.index], 'parent')),
    },
  );
}
function outlinePanel() {
  const panel = elem('section', 'linkedOutline');
  const head = elem('div', 'outlinePanelHead');
  head.append(elem('h3', '', 'Sections'), elem('span', '', String(outlineEntries.length)));
  panel.append(head);
  const edit = elem('button', 'openOutlineButton', 'Edit outline');
  edit.append(icon('chevron'));
  edit.onclick = () => openOutline();
  panel.append(edit);
  panel.append(elem('p', 'hint', 'Rename or move a section to update this outline.'));
  const links = elem('div', 'outlineLinks');
  for (const entry of outlineEntries) {
    const button = elem('button', 'sectionLink');
    button.type = 'button';
    button.setAttribute(
      'aria-label',
      'Edit section ' + [entry.num, entry.title].filter(Boolean).join(' '),
    );
    const label = elem('span', 'sectionLinkTitle', entry.title || 'Add a section title');
    if (!entry.title) label.classList.add('missingTitle');
    if (entry.num) button.append(elem('b', 'sectionLinkNumber', entry.num));
    button.append(label, icon('right'));
    button.onclick = () => {
      selectSlide(entry.index);
      const input = $('fields').querySelector('[data-key=title]');
      input?.focus({ preventScroll: true });
    };
    links.append(button);
  }
  panel.append(links);
  return panel;
}

export { outlineType };
