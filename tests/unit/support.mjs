import { registerSlideTypes } from '../../src/slides/registry.js';
import { starter } from '../../src/deck/model.js';

// Use the same registry as the editor. No browser, storage, or network is needed.
registerSlideTypes();

export function project(...extraSlides) {
  const deck = starter();
  deck.slides.push(...extraSlides);
  return {
    format: 'ordo-project',
    version: 1,
    id: '0123456789abcdef0123456789abcdef',
    deck,
    media: [],
  };
}

export function reference(start = 0) {
  return {
    start,
    end: start + 3,
    label: 'Lee',
    url: 'https://arxiv.org/abs/2401.12345',
    title: 'A study',
    state: 'ready',
  };
}
