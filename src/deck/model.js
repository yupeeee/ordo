import { catalog, createSlide } from '../slides/catalog.js';
import { initializeField } from '../slides/examples.js';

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
const fixedOpening = ['title', 'outline'];

const isDivider = (s) => s.id === 'section';
const isEquation = (s) => s.id === 'equation';
const isOutline = (s) => s.id === 'outline';
const isContent = (s) => !isDivider(s) && !catalog[s.id].cover && !isOutline(s);

function starter() {
  const slides = [...fixedOpening, 'section'].map(createSlide);
  // Only the opening example needs guidance. Keep authored headings as entered.
  initializeField(slides.at(-1), {
    key: 'subs',
    start: 'First subsection\nSecond subsection',
    ko: { start: '첫 번째 하위 섹션\n두 번째 하위 섹션' },
  });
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
  fixedOpening,
  isContent,
  isDivider,
  isEquation,
  isOutline,
  replaceDeck,
  starter,
};
