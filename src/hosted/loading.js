import './precache.js';

const screen = document.getElementById('opening');
const track = document.getElementById('openingTrack');
const bar = document.getElementById('openingBar');
const step = document.getElementById('openingStep');
const percent = document.getElementById('openingPercent');

function progress(label, value) {
  if (step.textContent !== label) step.textContent = label;
  const amount = Math.round(value);
  track.setAttribute('aria-valuenow', amount);
  bar.style.transform = 'scaleX(' + amount / 100 + ')';
  percent.textContent = amount + '%';
}

// The offline inventory also lists the complete set of editor modules and styles.
// Count each URL once, including preloads completed before this script ran.
const pending = new Set(
  self.ordoFiles
    .filter((path) => /\.(js|css)$/.test(path))
    .map((path) => new URL(path, document.baseURI).href),
);
const total = pending.size;
function countFiles(entries) {
  for (const entry of entries) pending.delete(entry.name);
  const styles = [...pending].some((url) => url.endsWith('.css'));
  progress(styles ? 'Loading styles…' : 'Loading editor tools…', 80 * (1 - pending.size / total));
}
const observer = new PerformanceObserver((list) => countFiles(list.getEntries()));
observer.observe({ entryTypes: ['resource'] });
countFiles(performance.getEntriesByType('resource'));

function failed() {
  observer.disconnect();
  track.hidden = percent.hidden = true;
  step.textContent = 'Could not open the editor.';
}

function resourceError(event) {
  if (event.target.matches?.('script[type="module"]')) failed();
}
window.addEventListener('error', resourceError, true);

// Apply the preloaded styles in document order before measuring the first slide.
const stylesReady = Promise.all(
  Array.from(document.querySelectorAll('link[rel="preload"][as="style"]'), (link) => {
    return new Promise((resolve, reject) => {
      link.onload = resolve;
      link.onerror = reject;
      link.rel = 'stylesheet';
    });
  }),
).catch(failed);

async function waitForFonts() {
  const fonts = [...document.fonts].filter((face) => face.status === 'loading');
  if (!fonts.length) return;
  let done = 0;
  progress('Loading fonts…', 85);
  const settled = () => {
    if (done < fonts.length) progress('Loading fonts…', 85 + 14 * (++done / fonts.length));
  };
  for (const face of fonts) face.loaded.then(settled, settled);
  // Slow fonts can finish in the editor, which refits the slides on arrival.
  let timeout;
  const limit = new Promise((resolve) => {
    timeout = setTimeout(resolve, 2000);
  });
  await Promise.race([document.fonts.ready, limit]);
  clearTimeout(timeout);
  done = fonts.length;
}

export async function openEditor(start) {
  await stylesReady;
  observer.disconnect();
  window.removeEventListener('error', resourceError, true);
  if (track.hidden) return;
  if (!window.katex) return failed();
  try {
    progress('Preparing slides…', 80);
    // Give the browser a chance to paint before the synchronous first layout.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await start();
    const app = document.getElementById('app');
    app.inert = true;
    await waitForFonts();
    progress('Ready', 100);
    if (!document.hidden && matchMedia('(prefers-reduced-motion: no-preference)').matches)
      await screen.animate({ opacity: [1, 0] }, { duration: 160, fill: 'forwards' }).finished;
    screen.remove();
    app.inert = false;
  } catch (error) {
    failed();
    throw error;
  }
}
