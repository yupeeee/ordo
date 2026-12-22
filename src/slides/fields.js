import { splitOutsideMath } from '../text/math.js';

// Field descriptions are shared by the slide factories and their editing controls.

const field = (key, label, start = '', size = 1, options = {}) => ({
  key,
  label,
  start,
  size,
  ...options,
});
const box = (key, label, seed, n = 3, options = {}) => field(key, label, seed, n, options);
const photo = (key, label) => field(key, label, '', 0, { file: true });
const list = (key, label, items) =>
  box(key, label, items, Math.min(7, Math.max(4, items.split('\n').length + 1)), {
    hint: 'One entry per line.',
  });

const heading = (number, title, korean) => [
  field('num', 'Number', number),
  field('title', 'Heading', title, 1, { ko: { start: korean } }),
];

const cleanLines = (value) =>
  splitOutsideMath(value || '', /\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);

function clearText(str) {
  return (str || '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateFields(slide, fields) {
  return fields.every((f) => f.file || typeof slide.fields[f.key] === 'string');
}

export { box, cleanLines, clearText, field, heading, list, photo, validateFields };
