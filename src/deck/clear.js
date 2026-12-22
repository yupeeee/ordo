import { catalog } from '../slides/catalog.js';
import { isContent } from './model.js';
import { encodeTableRows, tableData } from '../slides/table/model.js';

// A content slide inherits its heading. The cover owns its title directly.
function linkedHeading(slide, key) {
  return slide.id !== 'title' && (key === 'num' || key === 'title');
}

const annotations = ['marks', 'refs'];

function supportsClearSlide(slide) {
  return (
    !!slide?.fields &&
    Object.hasOwn(catalog, slide.id) &&
    (slide.id === 'title' || isContent(slide))
  );
}

function canClearSlide(slide) {
  if (!supportsClearSlide(slide)) return false;
  for (const [key, value] of Object.entries(slide.fields)) {
    if (linkedHeading(slide, key)) continue;
    if (slide.id === 'table' && key === 'rows') {
      // Tabs, row separators and quoted empty cells carry the table dimensions.
      if (tableData(slide).some((row) => row.some(Boolean))) return true;
      if (Object.values(slide.grid?.hidden || {}).some(Boolean)) return true;
    } else if (value) return true;
  }
  return annotations.some((key) => slide[key] && Object.keys(slide[key]).length);
}

// Replacing the slide also detaches any pending file reads or citation requests
// that belong to its old content. Keep layout and navigation settings intact.
function clearedSlide(slide) {
  if (!canClearSlide(slide)) return null;
  const next = { ...slide, fields: { ...slide.fields } };
  for (const key of Object.keys(next.fields)) {
    if (!linkedHeading(slide, key)) next.fields[key] = '';
  }
  for (const key of annotations) delete next[key];
  if (slide.headingLinks) {
    next.headingLinks = Object.fromEntries(
      Object.entries(slide.headingLinks).map(([key, link]) => [key, { ...link }]),
    );
  }
  if (slide.id === 'pair') {
    if (slide.figureChoices) next.figureChoices = { ...slide.figureChoices };
    // Increasing the figure count should not bring back the first label.
    next.autoFirstLabel = false;
  }
  if (slide.id === 'table') {
    const cells = tableData(slide).map((row) => Array(Math.max(1, row.length)).fill(''));
    const source = encodeTableRows(cells);
    next.fields.rows = source;
    next.grid = { source, cells, hidden: {} };
  }
  return next;
}

export { canClearSlide, clearedSlide, supportsClearSlide };
