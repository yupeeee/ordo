import { headingFormatLocation } from '../deck/headings.js';
import { ACC, DARK } from '../render/geometry.js';
import { cleanLines, field, list } from './fields.js';

function sectionType() {
  return {
    id: 'section',
    name: 'Section',
    category: 'Structure',
    fields: [
      field('num', 'Number', ''),
      field('title', 'Section title', 'Your section title', 1, {
        ko: { label: '섹션 제목', start: '섹션 제목을 입력하세요' },
      }),
      {
        ...list('subs', 'Subsections', ''),
        placeholder: 'Add one subsection per line',
        optional: true,
        ko: {
          label: '하위 섹션',
          placeholder: '한 줄에 하위 섹션 하나씩 추가',
          hint: '한 줄에 한 항목씩 입력하세요.',
        },
      },
    ],
    getTextFields: () => ['title', 'subs'],
    render: renderSection,
  };
}

function renderSection({ d, v, slide, put, numbered, footVisible }) {
  put(d.num, 34, v(23, 39), 382, v(211, 255), v(208, 240), 300, ACC, {
    lead: 1,
    track: -0.064,
    single: true,
  });
  const subsections = cleanLines(d.subs);
  const nums = subsections.map((_, i) => d.num + '.' + (i + 1));
  numbered(subsections, 457, v(34, 50), 461, v(215, 286), {
    size: v(36, 39),
    step: v(56, 64),
    gap: 49,
    numsize: 24,
    labels: nums,
    sources: subsections.map((_, j) => headingFormatLocation(slide, 'sub:' + (j + 1))),
  });
  put(
    d.title,
    35,
    v(255, 348),
    892,
    footVisible ? v(205, 292) : v(234, 321),
    v(124, 132),
    800,
    DARK,
    { key: 'title', valign: 'b', track: -0.058, lead: 1.01 },
  );
}

export { sectionType };
