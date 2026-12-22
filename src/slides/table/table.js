import { box, heading } from '../fields.js';
import { createTableEditor } from './editor.js';
import { renderTable } from './render.js';

function tableType() {
  return {
    id: 'table',
    name: 'Table',
    category: 'Research',
    fields: [
      ...heading('2.2', 'Your table'),
      box(
        'rows',
        'Table data',
        'Group | Metric 1 | Metric 2\nGroup A | Value | Value\nGroup B | Value | Value',
        7,
        {
          hint: 'Paste tab-separated cells or use | between columns. The first row contains the column headings.',
          maxlength: 65536,
        },
      ),
      box('caption', 'Caption', 'Describe what the table compares.', 2, {
        optional: true,
        placeholder: 'Add a table caption',
      }),
    ],
    render: renderTable,
    createEditor: createTableEditor,
    getTextFields: (s) => [
      ...Object.keys(s.refs || {})
        .filter((k) => /^cell_/.test(k))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      'caption',
    ],
  };
}

export { tableType };
