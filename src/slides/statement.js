import { DARK } from '../render/geometry.js';
import { box, heading } from './fields.js';

function statementType() {
  return {
    id: 'statement',
    name: 'Statement',
    category: 'Text',
    fields: [
      ...heading('1.1', 'Key message'),
      box('body', 'Main text', 'Write the one idea you want your audience to remember.', 6, {
        big: true,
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
