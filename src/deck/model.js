import { catalog, createSlide } from '../slides/catalog.js';

// Only the active document lives here. History, selection gestures, storage
// handles and computed layout are managed by their respective modules.
let deck;
function replaceDeck(value) {
  deck = value;
}

const DECK_VERSION = 5;
const accents = {
  Cherry: '#D90B40',
  'Electric blue': '#0036ff',
  Violet: '#7000f4',
  Magenta: '#c00073',
  Emerald: '#007054',
  Azure: '#0062ae',
};

const defaultAccent = 'Cherry';
const defaultSectionTitle = 'Your section title';
const starterSubsections = ['First subsection', 'Second subsection'];
const fixedOpening = ['title', 'outline'];

const isDivider = (s) => s.id === 'section';
const isEquation = (s) => s.id === 'equation';
const isOutline = (s) => s.id === 'outline';
const isContent = (s) => !isDivider(s) && !catalog[s.id].cover && !isOutline(s);

function starter() {
  const slides = [...fixedOpening, 'section'].map(createSlide);
  // Only the opening example needs guidance. Leave headings created from an
  // outline, imported documents and restored drafts exactly as authored.
  slides.at(-1).fields.subs = starterSubsections.join('\n');
  for (const s of slides) s.required = true;
  return {
    version: DECK_VERSION,
    active: 0,
    settings: { ratio: '16:9', footer: '', pages: true, hideTitle: true, accent: defaultAccent },
    slides,
  };
}

const activeSlide = () => deck.slides[deck.active];

export {
  DECK_VERSION,
  accents,
  activeSlide,
  deck,
  defaultAccent,
  defaultSectionTitle,
  fixedOpening,
  isContent,
  isDivider,
  isEquation,
  isOutline,
  replaceDeck,
  starter,
  starterSubsections,
};
