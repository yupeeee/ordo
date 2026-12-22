import { outputLength } from '../../citations/references.js';
import { buildPositions } from '../../deck/derive.js';
import { deck } from '../../deck/model.js';
import { elem, waitFrame } from '../../editor/dom.js';
import { t } from '../../editor/language.js';
import { syncReferenceView } from '../../editor/references.js';
import { docContext, ref } from './page.js';
import { downloadBlob, fileError, portableName } from '../../files/handles.js';
import { paintOutput } from '../../render/references.js';

// Direct offline PDF output. Read line breaks and glyph origins from the same 960px
// layout that drives the editor. No screenshot of the slide or external service is used.

const utf8 = new TextEncoder();
function utf16(s) {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0');
  return '<' + hex + '>';
}
class PdfFile {
  constructor() {
    this.objects = [null];
  }
  object(content) {
    return this.objects.push(content) - 1;
  }
  async stream(dictionary, bytes, filter = 'FlateDecode') {
    if (typeof bytes === 'string') bytes = utf8.encode(bytes);
    if (filter === 'FlateDecode') {
      const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
      bytes = new Uint8Array(await new Response(compressed).arrayBuffer());
    }
    return this.object(
      new Blob([
        '<< ' +
          dictionary +
          ' /Length ' +
          bytes.byteLength +
          ' /Filter /' +
          filter +
          ' >>\nstream\n',
        bytes,
        '\nendstream',
      ]),
    );
  }
  finish(pages, root, title) {
    this.objects[root] =
      '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map(ref).join(' ') + '] >>';
    const catalog = this.object(
      '<< /Type /Catalog /Pages ' +
        ref(root) +
        ' /PageLayout /SinglePage /ViewerPreferences << /DisplayDocTitle true >> >>',
    );
    const info = this.object('<< /Title ' + utf16(title) + ' /Creator (Ordo) >>');
    const offsets = ['0000000000 65535 f \n'],
      chunks = [];
    let position = 0;
    function put(value) {
      const data = typeof value === 'string' ? utf8.encode(value) : value;
      chunks.push(data);
      position += data.size ?? data.byteLength;
    }
    put('%PDF-1.7\n%âãÏÓ\n');
    for (let i = 1; i < this.objects.length; i++) {
      offsets.push(String(position).padStart(10, '0') + ' 00000 n \n');
      put(i + ' 0 obj\n');
      put(this.objects[i]);
      put('\nendobj\n');
    }
    const xref = position;
    put(
      'xref\n0 ' +
        offsets.length +
        '\n' +
        offsets.join('') +
        'trailer\n<< /Size ' +
        offsets.length +
        ' /Root ' +
        ref(catalog) +
        ' /Info ' +
        ref(info) +
        ' >>\nstartxref\n' +
        xref +
        '\n%%EOF\n',
    );
    return new Blob(chunks, { type: 'application/pdf' });
  }
}

function resources(map) {
  return [...map.entries()].map(([name, id]) => '/' + name + ' ' + ref(id)).join(' ');
}

async function exportPdfDocument(progress, signal) {
  if (!window.DecompressionStream || !window.CompressionStream)
    throw fileError(
      t(
        'Open this file in a current version of Chrome, Edge, Firefox or Safari to export a PDF.',
        'PDF로 내보내려면 최신 버전의 Chrome, Edge, Firefox 또는 Safari에서 이 파일을 여세요.',
      ),
    );
  const pdf = new PdfFile(),
    root = pdf.object(''),
    pages = [],
    out = docContext(pdf, signal);
  const host = elem('div', 'pdfStage');
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  syncReferenceView();
  const total = outputLength();
  try {
    buildPositions();
    await document.fonts.ready;
    for (let i = 0; i < total; i++) {
      progress(
        t(`Rendering slide ${i + 1} of ${total}`, `슬라이드 렌더링 중 (${i + 1} / ${total})`),
        i,
        total + 1,
      );
      await waitFrame();
      signal.throwIfAborted();
      // A hidden slide may use a face for the first time during export.
      // Repeat text fitting once those fonts have their final metrics.
      let paper = paintOutput(host, i, 'export');
      while (document.fonts.status === 'loading') {
        await document.fonts.ready;
        signal.throwIfAborted();
        paper = paintOutput(host, i, 'export');
      }
      pages.push(await out.page(paper));
    }
    progress(
      t('Embedding fonts and finishing the file…', '글꼴을 포함하고 파일을 마무리하는 중…'),
      total,
      total + 1,
    );
    await waitFrame();
    await out.writeFonts();
    const ids = pages.map((page) => {
      const typefaces = [...page.pageFonts].map((f) => '/' + f.name + ' ' + ref(f.id)).join(' ');
      const annotations = page.links.length
        ? ' /Annots [' + page.links.map(ref).join(' ') + ']'
        : '';
      return pdf.object(
        '<< /Type /Page /Parent ' +
          ref(root) +
          ' /MediaBox [0 0 ' +
          page.width +
          ' ' +
          page.height +
          '] /Resources << /Font << ' +
          typefaces +
          ' >> /XObject << ' +
          resources(page.pageImages) +
          ' >> >> /Contents ' +
          ref(page.contents) +
          annotations +
          ' >>',
      );
    });
    signal.throwIfAborted();
    const blob = pdf.finish(ids, root, deck.slides[0].fields.title || 'Presentation');
    downloadBlob(blob, portableName('pdf'));
    return t(`PDF download started · ${total} slides`, `PDF 다운로드 시작 · 슬라이드 ${total}장`);
  } finally {
    host.remove();
  }
}

export { exportPdfDocument };
