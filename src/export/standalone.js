import { $ } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { downloadBlob, portableName } from '../files/handles.js';
import { projectRecord } from '../files/project.js';

// Save the pristine template before any fields are populated. Hosted assets
// are gathered only on export. Re-exporting a portable file needs no network.
let ordoHead, ordoUI;

function mountShell() {
  ordoHead = document.head.cloneNode(true);
  ordoHead.querySelectorAll('[data-hosted]').forEach((node) => node.remove());
  ordoUI = $('ordoUI');
  return ordoUI.content.cloneNode(true);
}

async function exportStandalone(progress, signal) {
  const { record } = await projectRecord(true, progress, signal);
  const json = JSON.stringify(record)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  progress(t('Embedding the editor and fonts…', '편집기와 글꼴을 파일에 포함하는 중…'));
  const { head, ui, scripts } = window.ordoHosted
    ? await window.ordoHosted.portableAssets(
        ordoHead.cloneNode(true),
        ordoUI.cloneNode(true),
        signal,
      )
    : {
        head: ordoHead.outerHTML,
        ui: ordoUI.outerHTML,
        scripts: ['ordoMath', 'ordoModules', 'ordoCode'].map((id) => $(id).outerHTML).join('\n'),
      };
  signal.throwIfAborted();
  const html = new Blob(
    [
      '<!DOCTYPE html>\n<html lang="en">\n',
      head,
      '\n<body>\n',
      ui,
      '\n<script id="ordoData" type="application/json">',
      json,
      '</script>\n',
      scripts,
      '\n</body>\n</html>\n',
    ],
    { type: 'text/html;charset=utf-8' },
  );
  downloadBlob(html, portableName('html'));
  return t('Standalone HTML exported', '독립 실행형 HTML 파일을 내보냈습니다.');
}

export { exportStandalone, mountShell };
