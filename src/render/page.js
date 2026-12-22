import { positions } from '../deck/derive.js';
import { deck, isContent } from '../deck/model.js';
import { elem } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { frameTools } from './frame.js';
import { ACC } from './geometry.js';
import { catalog } from '../slides/catalog.js';
import { hasTag, noTag } from '../text/math.js';

function render(host, slide, i, globals, kind, onFeedback) {
  host.replaceChildren();
  const paper = elem('div', 'paper');
  // Keep the type and image metrics in the same 960-unit grid in both formats.
  // Extra vertical space is assigned to each layout's content area.
  const classic = globals.ratio === '4:3',
    extra = classic ? 180 : 0;
  const v = (wide, standard) => (classic ? standard : wide);
  paper.style.height = 540 + extra + 'px';
  host.appendChild(paper);
  const info = positions.get(slide);
  const d = info?.d || slide.fields;
  const linksEnabled = ['live', 'export', 'show'].includes(kind);
  let eqSerial = info?.start || 1;
  function nextTag(tex, dedicated = false) {
    if (noTag(tex) || slide.eqMode === 'hidden') return '';
    const serial = eqSerial++;
    if (hasTag(tex)) return '';
    if (dedicated && slide.eqMode === 'custom') return d.tag.trim();
    return '(' + serial + ')';
  }
  const showFooter = !(catalog[slide.id].cover && globals.hideTitle);
  const footVisible = showFooter && (globals.pages || globals.footer.trim());
  let note = '';
  const warn = (msg) => {
    if (!note) note = msg;
  };
  const mathIssue = (error) => warn(t(`Check LaTeX. ${error}`, `LaTeX 수식을 확인하세요. ${error}`));
  const warnDense = () =>
    warn(
      t(
        'Some text is very small. Shorten it or split the content across slides.',
        '일부 글자가 너무 작습니다. 내용을 줄이거나 여러 슬라이드로 나누세요.',
      ),
    );
  const feedback = {};
  const frame = {
    slide,
    d,
    kind,
    info,
    paper,
    classic,
    extra,
    v,
    footVisible,
    linksEnabled,
    nextTag,
    warn,
    mathIssue,
    warnDense,
    feedback,
  };
  const tools = frameTools(frame);
  const { put, normalHeader } = tools;
  if (isContent(slide)) normalHeader();
  catalog[slide.id].render({ ...frame, ...tools });
  if (showFooter) {
    put(
      globals.footer.trim(),
      globals.pages ? 132 : 43,
      487 + extra,
      globals.pages ? 696 : 874,
      35,
      18,
      400,
      '#494e59',
      {
        source: { owner: deck.settings, key: 'footer' },
        cls: 'footerText',
        single: true,
        valign: 'c',
        track: -0.01,
        align: 'c',
      },
    );
    if (globals.pages)
      put(String(i + 1), 830, 487 + extra, 87, 35, 21, 700, ACC, {
        align: 'r',
        valign: 'c',
        cls: 'pageNumber',
        single: true,
      });
  }
  onFeedback?.({ ...feedback, note });
  const scale = host.getBoundingClientRect().width / 960;
  paper.style.transform = 'scale(' + scale + ')';
  return paper;
}

export { render };
