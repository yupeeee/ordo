import './precache.js';
import { language, t } from '../editor/language.js';

const screen = document.getElementById('opening');
const track = document.getElementById('openingTrack');
const bar = document.getElementById('openingBar');
const step = document.getElementById('openingStep');
const percent = document.getElementById('openingPercent');
document.documentElement.lang = language;
track.setAttribute('aria-label', t('Opening ordo', 'ordo 여는 중'));
document.getElementById('openingRetry').textContent = t('Retry', '다시 시도');

function progress(label, value) {
  if (step.textContent !== label) step.textContent = label;
  const amount = Math.round(value);
  track.setAttribute('aria-valuenow', amount);
  bar.style.transform = 'scaleX(' + amount / 100 + ')';
  percent.textContent = amount + '%';
}

// Count startup modules and styles once. The image worker is cached for
// offline use but only runs when importing a HEIF photo.
const { worker, decoder } = document.getElementById('ordoHeif').dataset;
const pending = new Set(
  self.ordoFiles
    .filter((path) => /\.(js|css)$/.test(path))
    .map((path) => new URL(path, document.baseURI).href),
);
for (const path of [worker, decoder]) pending.delete(new URL(path, document.baseURI).href);
const total = pending.size;
function countFiles(entries) {
  for (const entry of entries) pending.delete(entry.name);
  const styles = [...pending].some((url) => url.endsWith('.css'));
  progress(
    styles ? t('Loading styles…', '스타일 불러오는 중…') : t('Loading editor tools…', '편집 도구 불러오는 중…'),
    80 * (1 - pending.size / total),
  );
}
const observer = new PerformanceObserver((list) => countFiles(list.getEntries()));
observer.observe({ entryTypes: ['resource'] });
countFiles(performance.getEntriesByType('resource'));

function failed() {
  observer.disconnect();
  track.hidden = percent.hidden = true;
  step.textContent = t('Could not open the editor.', '편집기를 열 수 없습니다.');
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
  const label = t('Loading fonts…', '글꼴 불러오는 중…');
  progress(label, 85);
  const settled = () => {
    if (done < fonts.length) progress(label, 85 + 14 * (++done / fonts.length));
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
    progress(t('Preparing slides…', '슬라이드 준비 중…'), 80);
    // Give the browser a chance to paint before the synchronous first layout.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await start();
    const app = document.getElementById('app');
    app.inert = true;
    await waitForFonts();
    progress(t('Ready', '준비 완료'), 100);
    if (!document.hidden && matchMedia('(prefers-reduced-motion: no-preference)').matches)
      await screen.animate({ opacity: [1, 0] }, { duration: 160, fill: 'forwards' }).finished;
    screen.remove();
    app.inert = false;
  } catch (error) {
    failed();
    throw error;
  }
}
