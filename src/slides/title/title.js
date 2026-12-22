import { elem } from '../../editor/dom.js';
import { t } from '../../editor/language.js';
import { ACC, DARK, half } from '../../render/geometry.js';
import { appendRich, citationFragments, inlineCitationNode } from '../../render/rich-text.js';
import { box, field } from '../fields.js';
import { layoutMathTitle, titleLayout } from './layout.js';
import { applyEmphasis, chunksFor } from '../../text/ranges.js';

function titleType() {
  const coverFields = [
    box('title', 'Title', 'Write your title here', 3, {
      // The two sample styles are ordinary editable selections in each language.
      marks: [
        { start: 11, end: 16, mask: 1 }, // title
        { start: 17, end: 21, mask: 2 }, // here
      ],
      big: true,
      maxlength: 650,
      placeholder: 'Presentation title',
      hint: 'Select text to apply Bold or Accent.',
      ko: {
        label: '제목',
        start: '발표 제목을 입력하세요',
        marks: [
          { start: 3, end: 5, mask: 1 }, // 제목
          { start: 7, end: 12, mask: 2 }, // 입력하세요
        ],
        placeholder: '발표 제목',
        hint: '텍스트를 선택하면 굵게 표시하거나 강조색을 적용할 수 있습니다.',
      },
    }),
    field('name', 'Presenter(s)', 'Your name here', 1, {
      optional: true,
      placeholder: 'Your name',
      ko: { label: '발표자', placeholder: '이름', start: '발표자 이름' },
    }),
    field('affiliation', 'Affiliation(s)', 'Your affiliation here', 1, {
      optional: true,
      placeholder: 'Department or institution',
      ko: { label: '소속', placeholder: '학과 또는 기관', start: '소속 기관' },
    }),
    field('email', 'Email(s)', 'your@email.here', 1, {
      optional: true,
      placeholder: 'Email address',
      ko: { label: '이메일', placeholder: '이메일 주소', start: 'name@example.com' },
    }),
  ];
  return {
    id: 'title',
    name: 'Title',
    category: 'Structure',
    fields: coverFields,
    cover: true,
    getTextFields: () => coverFields.map((f) => f.key),
    render: renderTitle,
  };
}

const contactFields = [
  { key: 'name', cls: 'presenter', size: 26, h: 33, weight: 700 },
  { key: 'affiliation', cls: 'affiliation', size: 21, h: 28, weight: 400 },
  { key: 'email', cls: 'contactEmail', size: 22, h: 28, weight: 400 },
];

function renderTitle({
  slide,
  d,
  put,
  classic,
  extra,
  footVisible,
  paper,
  linksEnabled,
  mathIssue,
  warn,
}) {
  function titleLine(q, baseline, margin, offset, links) {
    const row = elem('div', 'titleLine');
    Object.assign(row.style, {
      position: 'absolute',
      whiteSpace: 'pre',
      top: '0px',
      lineHeight: '0',
      fontSize: '0',
      fontFamily: 'Pretendard, sans-serif',
    });
    row.style[q.align === 'r' ? 'right' : 'left'] = margin + 'px';
    const segments =
      q.runs ||
      (q.prefix
        ? [
            {
              ...q,
              text: q.prefix,
              w: 300,
              size: half(q.size * 0.67),
              c: 'dk1',
              spc: Math.round(-3.2 * half(q.size * 0.67)),
            },
            { ...q, text: q.text.slice(q.prefix.length) },
          ]
        : [q]);
    let previous = null,
      anchor;
    for (const seg of segments) {
      citationFragments(seg.text, offset, links, (text, _, ref) => {
        const txt = elem(
          'span',
          seg.c === 'accent1' ? 'accentWord' : seg.w >= 700 ? 'boldWord' : 'regularWord',
        );
        applyEmphasis(txt, seg.type);
        appendRich(
          txt,
          text,
          mathIssue,
          seg.type && text.includes('$') ? [{ text, type: seg.type }] : null,
        );
        Object.assign(txt.style, {
          color: ref ? 'inherit' : seg.c === 'dk1' ? DARK : ACC,
          fontSize: seg.size + 'px',
          fontWeight: seg.w,
          letterSpacing: seg.spc / 100 + 'px',
          fontKerning: 'normal',
          lineHeight: '1',
        });
        if (ref && ref !== previous) {
          anchor = inlineCitationNode(ref);
          Object.assign(anchor.style, { fontSize: seg.size + 'px', lineHeight: '1' });
          row.append(anchor);
        }
        (ref ? anchor : row).append(txt);
        previous = ref;
      });
      offset += seg.text.length;
    }
    const pin = elem('span');
    Object.assign(pin.style, {
      display: 'inline-block',
      height: '0',
      width: '0',
      verticalAlign: 'baseline',
    });
    row.append(pin);
    paper.append(row);
    row.style.top = baseline - pin.offsetTop + 'px';
    const maxW = Math.min(884, 920 - margin);
    if (row.offsetWidth > maxW) {
      row.style.transformOrigin = (q.align === 'r' ? 'right' : 'left') + ' center';
      row.style.transform = 'scale(' + maxW / row.offsetWidth + ')';
    }
    return row;
  }
  const contact = contactFields.filter(({ key }) => d[key].trim());
  if (d.title.trim()) {
    const { marks, notice, plan, links, mixedParts } = titleLayout(slide, d.title);
    if (notice)
      warn(t(notice, '제목이 너무 길어 자동으로 배치할 수 없습니다. 제목을 줄이면 계단식 배치가 복원됩니다.'));
    if (plan) {
      let cursor = 207 - plan.lines.reduce((a, l) => a + l.lineH + l.before, 0) / 2;
      const rows = [];
      let offset = 0;
      for (const l of plan.lines) {
        cursor += l.before + l.lineH;
        const margin = 38 + l.shift;
        const row = titleLine(
          l,
          cursor - 0.2 * l.size - 1,
          margin,
          offset,
          linksEnabled ? links : null,
        );
        offset += l.text.length + 1;
        if (plan.mixed) rows.push({ row, margin, gap: l.before });
      }
      if (rows.length) layoutMathTitle(rows);
    } else
      put(d.title, 40, 28, 880, 364, 86, 800, DARK, {
        key: 'title',
        valign: 'c',
        lead: 1.07,
        parts: slide.refs?.title?.length
          ? null
          : mixedParts || (marks.manual ? chunksFor(marks, 0, marks.raw.length) : null),
      });
  }
  if (classic) {
    const offset = contact.length ? 76 : footVisible ? 114 : 90;
    for (const el of paper.children) el.style.top = parseFloat(el.style.top) + offset + 'px';
  }
  if (contact.length) {
    if (footVisible && contact.length === contactFields.length) {
      for (const el of paper.children) el.style.top = parseFloat(el.style.top) - 12 + 'px';
    }
    const end = (footVisible ? 468 : 503) + extra;
    let y = end - contact.reduce((sum, r) => sum + r.h, 0);
    for (const { key, cls, h, size, weight } of contact) {
      put(d[key], 40, y, 876, h, size, weight, DARK, {
        key,
        cls,
        track: key === 'email' ? 0 : -0.02,
        valign: 'c',
        single: true,
        lead: 1.05,
      });
      y += h;
    }
  } else if (!footVisible)
    for (const el of paper.children) el.style.top = parseFloat(el.style.top) + 62 + 'px';
}

export { titleType };
