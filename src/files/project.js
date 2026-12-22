import { buildPositions } from '../deck/derive.js';
import { deck } from '../deck/model.js';
import { imageKeys } from '../slides/figure-layout.js';
import { embeddedId, save } from './drafts.js';
import { fileError } from './handles.js';
import { fileToken } from './tokens.js';
import { decodeProject, PROJECT_VERSION } from './validation.js';

function projectRecord(standalone = false) {
  buildPositions();
  save();
  const { version, active, settings, slides } = deck;
  const record = {
    format: standalone ? 'ordo-slides' : 'ordo-project',
    version: PROJECT_VERSION,
    id: fileToken(),
    deck: { version, active, settings, slides },
  };
  if (standalone) return record;
  // Each picture is stored once, even when multiple slides share a figure.
  const media = [],
    byValue = new Map();
  const packed = slides.map((slide) => {
    const fields = { ...slide.fields };
    for (const field of imageKeys) {
      const src = fields[field];
      if (!src?.data) continue;
      if (!byValue.has(src.data)) {
        byValue.set(src.data, media.length);
        media.push(src.data);
      }
      const { data, ...rest } = src;
      fields[field] = { ...rest, media: byValue.get(data) };
    }
    return { ...slide, fields };
  });
  record.deck.slides = packed;
  record.media = media;
  return record;
}
async function projectBlob() {
  const plain = new Blob([JSON.stringify(projectRecord())], { type: 'application/octet-stream' });
  if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function')
    return plain;
  return new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

async function readPortable(file, progress) {
  let next;
  try {
    const prefix = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const zipped = prefix[0] === 31 && prefix[1] === 139;
    let text;
    if (zipped) {
      if (typeof DecompressionStream !== 'function')
        throw fileError('Open this compressed project in a recent browser.');
      text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } else text = await file.text();
    if (!zipped && !text.trimStart().startsWith('{')) {
      const match = /<script\s+id="ordoData"\s+type="application\/json"\s*>/i.exec(text);
      if (!match) throw Error('No slides');
      const start = match.index + match[0].length,
        end = text.indexOf('</scr' + 'ipt>', start);
      if (end < 0) throw Error('Truncated file');
      text = text.slice(start, end);
    }
    const record = decodeProject(text);
    next = record.deck;
    if (embeddedId && record.id !== embeddedId) next.openedId = record.id;
  } catch (e) {
    if (e.userMessage) throw e;
    throw fileError(
      'Choose a .ordo project or an editable HTML presentation. Your current slides were kept.',
    );
  }
  for (let i = 0; i < next.slides.length; i++) {
    const s = next.slides[i];
    for (const key of imageKeys) {
      const image = s.fields[key];
      if (!image) continue;
      progress('Checking figures on slide ' + (i + 1) + '…', i, next.slides.length);
      const img = new Image();
      img.src = image.data;
      try {
        await img.decode();
      } catch {
        throw fileError(
          'A figure on slide ' + (i + 1) + ' could not be loaded. The open presentation was kept.',
        );
      }
    }
  }
  progress('Opening slides…', next.slides.length, next.slides.length);
  return next;
}

export { projectBlob, projectRecord, readPortable };
