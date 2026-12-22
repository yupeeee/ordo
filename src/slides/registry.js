import { isDivider } from '../deck/model.js';
import { createFieldEditor } from '../editor/inspector.js';
import { catalog, order } from './catalog.js';
import { equationType } from './equations.js';
import { initializeField } from './examples.js';
import { validateFields } from './fields.js';
import { figureTypes } from './figures.js';
import { outlineType } from './outline.js';
import { pointTypes } from './points.js';
import { sectionType } from './section.js';
import { statementType } from './statement.js';
import { tableType } from './table/table.js';
import { titleType } from './title/title.js';

function registerSlideTypes() {
  const { points, columns } = pointTypes();
  const { figure, pair } = figureTypes();
  const structure = [titleType(), outlineType(), sectionType()];
  const layouts = [points, columns, statementType(), equationType(), tableType(), figure, pair];
  for (const type of [...structure, ...layouts]) addKind(type);
  order.push(...layouts.map((type) => type.id));
}

// The registry owns editor and render hooks. Saved slides contain only data.
function addKind(type) {
  const { id, fields, initialize, ...options } = type;
  if (Object.hasOwn(catalog, id)) throw Error('Duplicate slide type ' + id);
  catalog[id] = {
    id,
    fields,
    create() {
      const slide = { id, fields: {} };
      for (const field of fields) initializeField(slide, field);
      initialize?.(slide);
      if ('num' in slide.fields && !isDivider(slide)) slide.headingMode = 'parent';
      return slide;
    },
    validate: (slide) => validateFields(slide, fields),
    getTextFields: () => fields.map((f) => f.key).filter((k) => !['num', 'title'].includes(k)),
    createEditor: (slide) => createFieldEditor(slide, fields),
    ...options,
  };
}

export { registerSlideTypes };
