import { t } from '../editor/language.js';
import { gridCellSpans } from './table/model.js';

// Only examples created here follow the editor language. Project files contain
// plain text, so even a saved field identical to an example belongs to its author.
const examples = new WeakMap();

function initializeField(slide, field, key = field.key) {
  const localized = field.ko?.start !== undefined;
  const value = localized ? t(field, field.ko) : field;
  slide.fields[key] = value.start;
  if (value.marks) (slide.marks ??= {})[key] = value.marks.map((mark) => ({ ...mark }));
  if (localized) {
    if (!examples.has(slide)) examples.set(slide, new Map());
    examples.get(slide).set(key, { field, value });
  }
}

function forgetExample(slide, key) {
  examples.get(slide)?.delete(key);
}

function moveExample(slide, from, to) {
  const fields = examples.get(slide);
  if (!fields) return;
  if (fields.has(from)) fields.set(to, fields.get(from));
  else fields.delete(to);
  fields.delete(from);
}

function isExample(slide, key) {
  const example = examples.get(slide)?.get(key);
  if (!example || slide.fields[key] !== example.value.start || slide.refs?.[key]?.length)
    return false;
  // A table can be edited or annotated through its individual cells.
  if (key === 'rows' && (slide.grid || gridCellSpans(slide).length)) return false;
  const marks = slide.marks?.[key] || [];
  const initial = example.value.marks || [];
  return marks.length === initial.length && marks.every(({ start, end, mask }, i) =>
    start === initial[i].start && end === initial[i].end && mask === initial[i].mask,
  );
}

// History keeps its own record of which examples were still untouched.
function copyExamples(slide, snapshot) {
  const fields = examples.get(slide);
  if (!fields) return;
  for (const key of fields.keys()) if (!isExample(slide, key)) fields.delete(key);
  if (fields.size) examples.set(snapshot, new Map(fields));
}

function localizeExamples(slides) {
  const renamed = new Map();
  for (const slide of slides) {
    const fields = examples.get(slide);
    if (!fields) continue;
    for (const [key, { field, value }] of fields) {
      if (value === t(field, field.ko) || !isExample(slide, key)) continue;
      initializeField(slide, field, key);
      if (slide.id !== 'section') continue;
      if (!renamed.has(slide.sectionKey)) renamed.set(slide.sectionKey, new Map());
      const titles = renamed.get(slide.sectionKey);
      if (key === 'title') titles.set('parent', slide.fields.title);
      if (key === 'subs')
        slide.fields.subs.split('\n').forEach((title, i) => titles.set('sub:' + (i + 1), title));
    }
  }
  // Resolve by key before the normal heading pass can match a different
  // heading whose authored text happens to equal the old sample.
  if (renamed.size) {
    for (const slide of slides) {
      for (const [section, link] of Object.entries(slide.headingLinks || {})) {
        const title = renamed.get(section)?.get(link.key);
        if (title !== undefined) link.title = title;
      }
    }
  }
}

export { copyExamples, forgetExample, initializeField, isExample, localizeExamples, moveExample };
