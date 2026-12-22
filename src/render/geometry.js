const ACC = 'var(--accent)',
  DARK = 'var(--slide-ink)';

const directions = { l: 'left', r: 'right', c: 'center' },
  vertical = { t: 'flex-start', c: 'center', b: 'flex-end' };
function boxAt(el, x, y, w, h) {
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  return el;
}

const half = (x) => Math.floor(x * 2) / 2;

let sharedContext;
function measurementContext() {
  return (sharedContext ??= document.createElement('canvas').getContext('2d'));
}

export { ACC, DARK, boxAt, directions, half, measurementContext, vertical };
