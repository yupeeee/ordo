import { t } from '../editor/language.js';
import { ACC, DARK } from '../render/geometry.js';
import { fitLatex } from '../render/math.js';
import { box, field, heading } from './fields.js';
import {
  hasTag,
  isMixedFormula,
  mathPieces,
  mathSource,
  noTag,
  withoutNoTag,
} from '../text/math.js';
import { sourceMasks } from '../text/ranges.js';

const formula = String.raw`\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i`;
function equationType() {
  return {
    id: 'equation',
    name: 'Equation',
    category: 'Research',
    fields: [
      ...heading('2.3', 'Your equation', '수식'),
      box('formula', 'LaTeX equation', formula, 3, {
        hint: 'Enter LaTeX directly. For example, \\frac{a}{b} or \\sum_{i=1}^{n} x_i.',
        ko: {
          label: 'LaTeX 수식',
          hint: 'LaTeX 수식을 직접 입력하세요. 예를 들어 \\frac{a}{b} 또는 \\sum_{i=1}^{n} x_i를 입력할 수 있습니다.',
        },
        maxlength: 4000,
      }),
      field('tag', 'Custom label', '', 1, {
        optional: true,
        placeholder: '(1a)',
        ko: { label: '사용자 지정 번호' },
      }),
      box('body', 'Interpretation', 'Explain what this equation tells your audience.', 4, {
        ko: { label: '해석', start: '이 수식이 무엇을 의미하는지 설명하세요.' },
      }),
    ],
    getTextFields({ eqMode, fields }) {
      const { formula } = fields;
      const showLabel =
        eqMode === 'custom' && formula.trim() && !noTag(formula) && !hasTag(formula);
      return showLabel ? ['formula', 'tag', 'body'] : ['formula', 'body'];
    },
    render: renderEquation,
  };
}

function renderEquation({ slide, d, v, put, paper, mathIssue, warn, nextTag, feedback }) {
  const x = 43,
    y = v(90, 100),
    w = 873,
    h = v(258, 383),
    base = v(78, 88);
  let status = { error: '' };
  const src = d.formula.trim();
  if (isMixedFormula(src) || slide.refs?.formula?.length) {
    put(src, x, y, w, h, mathPieces(src).length === 1 ? base : 42, 400, DARK, {
      key: 'formula',
      cls: 'mixedFormula',
      align: 'c',
      valign: 'c',
      onError: (e) => {
        status.error = e;
        mathIssue(e);
      },
    });
  } else {
    const tag = src ? nextTag(src, true) : '';
    const reserved = tag ? 95 : 0;
    const expr = withoutNoTag(d.formula),
      body = mathSource(expr);
    const flags = sourceMasks(body, slide.marks?.formula, Math.max(0, d.formula.indexOf(body)));
    status = fitLatex(paper, expr, x, y, w - reserved, h, base, flags);
    if (tag)
      put(tag, x + w - reserved + 6, y, reserved - 8, h, 32, 700, ACC, {
        key: 'tag',
        cls: 'equationLabel',
        align: 'r',
        valign: 'c',
        single: true,
      });
  }
  feedback.formula = status.error || '';
  if (status.small)
    warn(
      t(
        'The equation is very wide. Use an aligned environment to split it across lines.',
        '수식이 너무 깁니다. aligned 환경을 사용해 여러 줄로 나누세요.',
      ),
    );
  put(d.body, 45, v(383, 511), 871, v(87, 134), v(28, 31), 400, DARK, {
    key: 'body',
    lead: 1.27,
  });
}

export { equationType };
