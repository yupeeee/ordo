import { buildPositions } from '../deck/derive.js';
import { deck } from '../deck/model.js';
import { t } from '../editor/language.js';
import { imageKeys } from '../slides/figure-layout.js';
import { fileError } from './handles.js';
import { optimizedPicture, smallerImage } from './images.js';
import { fileToken } from './tokens.js';
import { decodeProject, PROJECT_VERSION } from './validation.js';

function packProject(standalone, slides) {
  const { version, active, settings } = deck;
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
  for (const { fields } of slides) {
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
  }
  record.media = media;
  return record;
}

async function projectBlob(record) {
  const plain = new Blob([JSON.stringify(record)], { type: 'application/octet-stream' });
  if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function')
    return plain;
  return new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

// Legacy pictures are immutable. Reuse the result, including a decision to
// keep the original, without retaining images after they leave the editor.
const checkedPictures = new WeakMap();

// Prepare a snapshot for both editable formats. Leave the live presentation
// and its Undo history alone, including when a write fails or is canceled.
async function projectRecord(standalone, progress, signal) {
  buildPositions();
  const groups = new Map();
  const slides = deck.slides.map((slide) => {
    const fields = { ...slide.fields };
    for (const key of imageKeys) {
      const image = fields[key];
      if (!image?.data || image.optimized === true) continue;
      if (!groups.has(image.data)) groups.set(image.data, []);
      groups.get(image.data).push({ fields, key, image });
    }
    return { ...slide, fields };
  });
  let index = 0,
    reduced = false;
  // Process unique pictures sequentially to bound the number of decoded
  // full-resolution bitmaps in memory, even for a large project.
  for (const [data, uses] of groups) {
    signal.throwIfAborted();
    progress(
      t(
        `Compressing image ${index + 1} of ${groups.size}…`,
        `이미지 압축 중 (${index + 1}/${groups.size})…`,
      ),
      index,
      groups.size,
    );
    index++;
    const cached = uses.find(({ image }) => checkedPictures.has(image));
    const smaller = cached ? checkedPictures.get(cached.image) : await smallerImage(data);
    if (smaller) reduced = true;
    for (const { fields, key, image } of uses) {
      checkedPictures.set(image, smaller);
      fields[key] = smaller
        ? { ...image, ...optimizedPicture(image.name, smaller) }
        : { ...image, optimized: true };
    }
  }
  signal.throwIfAborted();
  return { record: packProject(standalone, slides), reduced };
}

async function readPortable(file, progress) {
  let next;
  try {
    const prefix = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const zipped = prefix[0] === 31 && prefix[1] === 139;
    let text;
    if (zipped) {
      if (typeof DecompressionStream !== 'function')
        throw fileError(
          t(
            'Open this compressed project in a recent browser.',
            '이 압축 프로젝트는 최신 버전의 브라우저에서 여세요.',
          ),
        );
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
    next = decodeProject(text).deck;
  } catch (e) {
    if (e.userMessage) throw e;
    throw fileError(
      t(
        'Choose a .ordo project or an editable HTML presentation. Your current slides were kept.',
        '.ordo 프로젝트나 편집 가능한 HTML 프레젠테이션을 선택하세요. 현재 슬라이드는 그대로 유지됩니다.',
      ),
    );
  }
  await checkFigures(next.slides, progress);
  progress(t('Opening slides…', '슬라이드 여는 중…'), next.slides.length, next.slides.length);
  return next;
}

async function checkFigures(slides, progress) {
  for (const [i, s] of slides.entries()) {
    for (const key of imageKeys) {
      const image = s.fields[key];
      if (!image) continue;
      progress?.(
        t(`Checking figures on slide ${i + 1}…`, `${i + 1}번 슬라이드의 그림 확인 중…`),
        i,
        slides.length,
      );
      const img = new Image();
      img.src = image.data;
      try {
        await img.decode();
      } catch {
        throw fileError(
          t(
            `A figure on slide ${i + 1} could not be loaded. The open presentation was kept.`,
            `${i + 1}번 슬라이드의 그림을 불러올 수 없습니다. 열려 있던 프레젠테이션은 그대로 유지됩니다.`,
          ),
        );
      }
    }
  }
}

export { checkFigures, projectBlob, projectRecord, readPortable };
