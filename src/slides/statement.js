import { DARK } from '../render/geometry.js';
import { box, heading } from './fields.js';

function statementType() {
  return {
    id: 'statement',
    name: 'Statement',
    category: 'Text',
    fields: [
      ...heading('1.1', 'Key message', '핵심 메시지'),
      box('body', 'Main text', 'Write the one idea you want your audience to remember.', 6, {
        big: true,
        ko: { label: '본문', start: '청중이 꼭 기억했으면 하는 한 가지를 적어 보세요.' },
      }),
    ],
    render: renderStatement,
  };
}

function renderStatement({ d, v, put }) {
  put(d.body, 44, v(144, 187), 865, v(304, 425), v(46, 51), 400, DARK, {
    key: 'body',
    lead: 1.23,
    track: -0.036,
  });
}

export { statementType };
