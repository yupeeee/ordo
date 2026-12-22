import { elem } from '../../editor/dom.js';
import { t } from '../../editor/language.js';
import { ACC, DARK, boxAt } from '../../render/geometry.js';
import { gridCellKey, tableData } from './model.js';

function renderTable({ d, v, put, paper, slide, warn }) {
  const rows = tableData(slide);
  const cols = Math.max(1, ...rows.map((r) => r.length)),
    n = Math.max(1, rows.length);
  const room = d.caption.trim() ? v(301, 436) : v(376, 531);
  const cellWidth = 872 / cols,
    cellHeight = Math.min(v(88, 111), room / n);
  if (cols > 7 || n > 9)
    warn(t('For readability, split this table into smaller tables.', '읽기 쉽도록 표를 여러 개로 나누세요.'));
  const top = v(90, 106) + (room - n * cellHeight) / 2;
  rows.forEach((row, j) => {
    const mark = boxAt(
      elem('div', 'tableRule'),
      44,
      top + (j + 1) * cellHeight - 1,
      872,
      j === 0 ? 2 : 1,
    );
    mark.style.position = 'absolute';
    mark.style.background = j === 0 ? ACC : '#cfd4df';
    paper.append(mark);
    row.forEach((txt, k) =>
      put(
        txt,
        44 + k * cellWidth,
        top + j * cellHeight + 2,
        Math.max(3, cellWidth - 15),
        Math.max(4, cellHeight - 5),
        j === 0 ? v(28, 31) : v(25, 28),
        j === 0 ? 700 : 400,
        j === 0 ? ACC : DARK,
        { key: gridCellKey(j, k), valign: 'c', lead: 1.15 },
      ),
    );
  });
  put(d.caption, 44, v(414, 565), 869, v(55, 75), v(22, 24), 400, '#292930', { key: 'caption' });
}

export { renderTable };
