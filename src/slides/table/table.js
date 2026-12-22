import { box, heading } from '../fields.js';
import { captureTableView, createTableEditor } from './editor.js';
import { renderTable } from './render.js';

function tableType() {
  return {
    id: 'table',
    name: 'Table',
    category: 'Research',
    fields: [
      ...heading('2.2', 'Your table', '표'),
      box(
        'rows',
        'Table data',
        'Group | Metric 1 | Metric 2\nGroup A | Value | Value\nGroup B | Value | Value',
        7,
        {
          hint: 'Paste tab-separated cells or use | between columns. The first row contains the column headings.',
          ko: {
            label: '표 데이터',
            start: '그룹 | 지표 1 | 지표 2\n그룹 A | 값 | 값\n그룹 B | 값 | 값',
            hint: '탭으로 구분된 셀을 붙여넣거나 열 사이에 |를 입력하세요. 첫 번째 행은 열 제목으로 사용됩니다.',
          },
          maxlength: 65536,
        },
      ),
      box('caption', 'Caption', 'Describe what the table compares.', 2, {
        optional: true,
        placeholder: 'Add a table caption',
        ko: {
          label: '캡션',
          placeholder: '표 캡션 추가',
          start: '이 표에서 무엇을 비교하는지 설명하세요.',
        },
      }),
    ],
    render: renderTable,
    captureView: captureTableView,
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
