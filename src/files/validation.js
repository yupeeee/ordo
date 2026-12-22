import { accents, DECK_VERSION, fixedOpening } from '../deck/model.js';
import { t } from '../editor/language.js';
import { catalog } from '../slides/catalog.js';
import { figureArrangements, imageKeys } from '../slides/figure-layout.js';
import { validInlineRefs, validMarks } from '../text/ranges.js';
import { isFileToken } from './tokens.js';

const PROJECT_VERSION = 1;
const reserved = new Set(['__proto__', 'prototype', 'constructor']);
const plain = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const formatted = (owner) => validMarks(owner) && validInlineRefs(owner);
const isString = (value) => typeof value === 'string';

function validSettings(settings) {
  return (
    plain(settings) &&
    ['4:3', '16:9'].includes(settings.ratio) &&
    typeof settings.pages === 'boolean' &&
    typeof settings.hideTitle === 'boolean' &&
    isString(settings.footer) &&
    isString(settings.accent) &&
    Object.hasOwn(accents, settings.accent) &&
    formatted(settings)
  );
}

function validField([key, value]) {
  if (!imageKeys.includes(key) || value === '') return isString(value);
  return (
    plain(value) &&
    isString(value.name) &&
    isString(value.data) &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/i.test(value.data)
  );
}

function validGrid(grid) {
  return (
    plain(grid) &&
    Array.isArray(grid.cells) &&
    grid.cells.length > 0 &&
    grid.cells.every((row) => Array.isArray(row) && row.every(isString)) &&
    (grid.hidden == null || (plain(grid.hidden) && Object.values(grid.hidden).every(isString)))
  );
}

function validFigures({ figureCount, figureLayout, figureChoices }) {
  return (
    Number.isInteger(figureCount) &&
    !!figureArrangements[figureCount]?.includes(figureLayout) &&
    (figureChoices == null ||
      (plain(figureChoices) &&
        Object.entries(figureChoices).every(
          ([count, layout]) =>
            Object.hasOwn(figureArrangements, count) && figureArrangements[count].includes(layout),
        )))
  );
}

function validSlide(slide) {
  if (!plain(slide) || !isString(slide.id) || !Object.hasOwn(catalog, slide.id)) return false;
  const { id, fields, headingLinks, sectionKey } = slide;
  if (!plain(fields) || !Object.entries(fields).every(validField) || !formatted(slide))
    return false;
  if (sectionKey != null && (!isString(sectionKey) || reserved.has(sectionKey))) return false;
  if (
    headingLinks != null &&
    (!plain(headingLinks) ||
      !Object.values(headingLinks).every(
        (link) => plain(link) && isString(link.key) && isString(link.title),
      ))
  )
    return false;
  if (id === 'pair' && !validFigures(slide)) return false;
  if (id === 'figure' && !['left', 'right'].includes(slide.figureSide)) return false;
  if (id === 'table' && slide.grid != null && !validGrid(slide.grid)) return false;
  return catalog[id].validate(slide);
}

// A deck has a fixed opening and one protected section, which can move.
function validDraft(deck) {
  if (!plain(deck) || deck.version !== DECK_VERSION || !validSettings(deck.settings)) return false;
  const { active, slides } = deck;
  if (!Array.isArray(slides) || !Number.isInteger(active) || active < 0 || active >= slides.length)
    return false;
  if (!fixedOpening.every((id, i) => slides[i]?.id === id && slides[i].required === true))
    return false;
  let protectedSection = false;
  for (const [i, slide] of slides.entries()) {
    if (!validSlide(slide)) return false;
    if (i < fixedOpening.length) continue;
    if (fixedOpening.includes(slide.id)) return false;
    if (slide.required) {
      if (slide.required !== true || slide.id !== 'section' || protectedSection) return false;
      protectedSection = true;
    }
  }
  return protectedSection;
}

function unpackFigures(slides, media) {
  if (!Array.isArray(media)) throw Error('Missing project figures');
  for (const slide of slides) {
    for (const key of imageKeys) {
      const image = slide?.fields?.[key];
      if (!plain(image) || !Object.hasOwn(image, 'media')) continue;
      const index = image.media;
      if (!Number.isSafeInteger(index) || index < 0 || index >= media.length)
        throw Error('Missing figure');
      image.data = media[index];
      delete image.media;
    }
  }
}

function parseRecord(raw) {
  return JSON.parse(raw, (key, value) => {
    if (reserved.has(key)) throw Error('Invalid ordo data');
    return value;
  });
}

// Both file types carry data only. Browser-local file handles never cross this boundary.
function decodeProject(raw) {
  const record = parseRecord(raw);
  if (
    !['ordo-project', 'ordo-slides'].includes(record?.format) ||
    record.version !== PROJECT_VERSION ||
    !isFileToken(record.id) ||
    !Array.isArray(record.deck?.slides)
  )
    throw Error('Invalid ordo data');
  const { version, active, settings, slides } = record.deck;
  if (record.format === 'ordo-project') unpackFigures(slides, record.media);
  record.deck = { version, active, settings, slides };
  if (!validDraft(record.deck)) {
    const error = new Error('Invalid ordo data');
    if (slides.some((slide) => isString(slide?.id) && !Object.hasOwn(catalog, slide.id)))
      error.userMessage = t(
        'This presentation uses an unsupported slide layout. Your current slides were kept.',
        '이 프레젠테이션에 지원되지 않는 슬라이드 레이아웃이 있습니다. 현재 슬라이드는 그대로 유지됩니다.',
      );
    throw error;
  }
  return record;
}

export { decodeProject, parseRecord, PROJECT_VERSION, validDraft, validSlide };
