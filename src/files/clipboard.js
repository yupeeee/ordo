import { DECK_VERSION, isContent, isDivider, isOutline } from '../deck/model.js';
import { parseRecord, validSlide } from './validation.js';

// The source deck owns its locks, section IDs and history of previous headings.
// Keep headingMode so children of a copied section retain their subsection.
function portableSlide(slide) {
  const copy = { ...slide };
  delete copy.required;
  delete copy.sectionKey;
  delete copy.pendingHeading;
  delete copy.headingLinks;
  delete copy.lastHeading;
  return copy;
}

function encodeSlides(slides) {
  return JSON.stringify({
    format: 'ordo-clipboard',
    version: DECK_VERSION,
    slides: slides.map(portableSlide),
  });
}

function decodeSlides(raw) {
  const record = parseRecord(raw);
  const slides = record?.slides;
  if (
    record?.format !== 'ordo-clipboard' ||
    record.version !== DECK_VERSION ||
    !Array.isArray(slides) ||
    !slides.length ||
    !slides.every(validSlide) ||
    isOutline(slides[0]) ||
    (slides.length > 1 && (!isDivider(slides[0]) || !slides.slice(1).every(isContent)))
  )
    throw Error('Invalid slide clipboard data');
  return slides.map(portableSlide);
}

export { decodeSlides, encodeSlides };
