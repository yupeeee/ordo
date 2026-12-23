import { $ } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { encodeFigure, presentationScale } from './image-compression.js';

// Hosted pages load the two local modules on demand. An exported HTML
// presentation carries the same modules as data URLs in an inert bundle.
let tools;
function bytes(encoded) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
  const binary = atob(encoded);
  const data = new Uint8Array(binary.length);
  for (let i = 0; i < data.length; i++) data[i] = binary.charCodeAt(i);
  return data;
}

async function loadTools() {
  const source = $('ordoPdf');
  let assets = source.dataset;
  if (!assets.library) {
    let bundle = new Blob([bytes(source.textContent)]).stream();
    if (assets.gzip) bundle = bundle.pipeThrough(new DecompressionStream('gzip'));
    assets = await new Response(bundle).json();
  }
  const script = document.createElement('script');
  script.type = 'module';
  script.src = assets.library;
  try {
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  } finally {
    script.remove();
  }
  const library = window.pdfjsLib;
  library.GlobalWorkerOptions.workerSrc = assets.worker;
  // Packed CMaps, fallback fonts and image decoders. Resolve filenames
  // against a fixed table so PDF data can never choose a network URL.
  let resources;
  async function loadResources() {
    if (typeof assets.resources !== 'string') return assets.resources;
    const response = await fetch(assets.resources);
    if (!response.ok) throw Error('Missing PDF resources');
    return response.json();
  }
  class BinaryDataFactory {
    async fetch({ filename }) {
      resources ??= loadResources().catch((error) => {
        resources = null;
        throw error;
      });
      const { files } = await resources;
      if (!Object.hasOwn(files, filename)) throw Error('Unknown PDF resource');
      return bytes(files[filename]);
    }
  }
  return { library, BinaryDataFactory };
}

function renderPage(page, canvas) {
  const { width, height } = page.getViewport({ scale: 1 });
  if (!(width > 0 && height > 0 && Number.isFinite(width + height))) throw Error('Invalid page');
  // Render vectors directly at the maximum figure size, including PDFs
  // whose physical page is only a few centimeters across.
  const viewport = page.getViewport({ scale: presentationScale(width, height) });
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  return page.render({ canvas, viewport, background: 'white' });
}

// Render only the requested page. The preview is also the source of the
// imported pixels, so a PDF never needs to be embedded in the project.
function choosePage(pdf, signal) {
  const pageField = $('pdfPage');
  const insert = $('pdfInsert');
  const previous = $('pdfPrevious');
  const next = $('pdfNext');
  const single = pdf.numPages === 1;
  pageField.max = pdf.numPages;
  pageField.value = '1';
  $('pdfTotal').textContent = '/ ' + pdf.numPages;
  $('pdfPages').hidden = insert.hidden = single;
  return new Promise((resolve, reject) => {
    let current = 0;
    let rendering;
    signal.addEventListener('abort', () => rendering?.cancel(), { once: true });
    async function show(number) {
      const request = ++current;
      rendering?.cancel();
      rendering = null;
      insert.onclick = null;
      insert.disabled = true;
      previous.disabled = number <= 1;
      next.disabled = number >= pdf.numPages;
      $('pdfPreview').querySelector('canvas')?.remove();
      const valid = Number.isInteger(number) && number >= 1 && number <= pdf.numPages;
      $('pdfProgress').hidden = !valid;
      if (!valid) return;
      try {
        const page = await pdf.getPage(number);
        if (signal.aborted || current !== request) return;
        const canvas = document.createElement('canvas');
        try {
          rendering = renderPage(page, canvas);
          await rendering.promise;
        } finally {
          if (current === request) rendering = null;
          page.cleanup();
        }
        if (signal.aborted || current !== request) return;
        const result = { number, canvas };
        if (single) return resolve(result);
        $('pdfProgress').hidden = true;
        $('pdfPreview').append(canvas);
        insert.onclick = () => resolve(result);
        insert.disabled = false;
      } catch (error) {
        if (!signal.aborted && request === current) reject(error);
      }
    }
    function step(amount) {
      const value = pageField.valueAsNumber;
      const target = Number.isFinite(value) ? Math.round(value) + amount : 1;
      pageField.value = Math.min(pdf.numPages, Math.max(1, target));
      show(pageField.valueAsNumber);
    }
    previous.onclick = () => step(-1);
    next.onclick = () => step(1);
    pageField.oninput = () => show(pageField.valueAsNumber);
    pageField.onkeydown = (event) => {
      if (event.key === 'Enter') insert.click();
    };
    show(1);
  });
}

async function readPdfFigure(file) {
  const dialog = $('pdfPicker');
  const controller = new AbortController();
  const { signal } = controller;
  const canceled = new Promise((resolve) => {
    $('pdfCancel').onclick = dialog.oncancel = (event) => {
      event.preventDefault();
      controller.abort();
      resolve(null);
    };
  });
  $('pdfFile').textContent = file.name;
  $('pdfProgress').hidden = false;
  $('pdfPages').hidden = $('pdfInsert').hidden = true;
  dialog.showModal();
  let task;
  try {
    tools ??= loadTools().catch((error) => {
      tools = null;
      throw error;
    });
    const input = await Promise.race([Promise.all([tools, file.arrayBuffer()]), canceled]);
    if (!input) return null;
    const [{ library, BinaryDataFactory }, data] = input;
    task = library.getDocument({ data, BinaryDataFactory, useWorkerFetch: false });
    const pdf = await Promise.race([task.promise, canceled]);
    if (!pdf) return null;
    const selected = await Promise.race([choosePage(pdf, signal), canceled]);
    if (!selected) return null;
    $('pdfInsert').disabled = $('pdfPrevious').disabled = $('pdfNext').disabled = true;
    $('pdfPage').disabled = true;
    const blob = await encodeFigure(selected.canvas);
    if (signal.aborted) return null;
    const suffix = pdf.numPages > 1 ? '-p' + selected.number : '';
    return { name: file.name.replace(/\.pdf$/i, '') + suffix + '.pdf', blob };
  } catch (error) {
    if (signal.aborted) return null;
    if (error?.name === 'PasswordException')
      throw Error(t('Choose a PDF without a password.', '암호가 없는 PDF를 선택하세요.'));
    throw Error(t('Could not open this PDF. Try another file.', 'PDF를 열 수 없습니다. 다른 파일을 선택하세요.'));
  } finally {
    controller.abort();
    task?.destroy().catch(() => {});
    $('pdfPreview').querySelector('canvas')?.remove();
    $('pdfPage').disabled = false;
    for (const id of ['pdfPrevious', 'pdfNext', 'pdfInsert', 'pdfCancel']) $(id).onclick = null;
    $('pdfPage').oninput = $('pdfPage').onkeydown = dialog.oncancel = null;
    dialog.close();
  }
}

export { readPdfFigure };
