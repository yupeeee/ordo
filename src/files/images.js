import { t } from '../editor/language.js';
import { encodeFigure, isStillImage } from './image-compression.js';
import { readPdfFigure } from './pdf-figure.js';

const storedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const heifTypes = ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'];
const acceptedImages = [...storedTypes, ...heifTypes, '.heic', '.heif', 'application/pdf', '.pdf'].join(',');

// A file picker can return a generic or empty MIME type for a phone photo.
function isHeif(file) {
  return heifTypes.includes(file.type) || /\.hei[cf]$/i.test(file.name);
}

async function decodeHeif(file) {
  const script = document.getElementById('ordoHeif');
  const { worker, decoder } = script.dataset;
  const embedded = worker
    ? null
    : URL.createObjectURL(new Blob([script.textContent], { type: 'text/javascript' }));
  let task, timeout;
  try {
    task = new Worker(worker || embedded);
    return await new Promise((resolve, reject) => {
      task.onmessage = ({ data }) => (data ? resolve(data) : reject());
      task.onmessageerror = task.onerror = reject;
      timeout = setTimeout(reject, 60000);
      task.postMessage({ file, decoder: decoder && new URL(decoder, document.baseURI).href });
    });
  } finally {
    clearTimeout(timeout);
    task?.terminate();
    if (embedded) URL.revokeObjectURL(embedded);
  }
}

async function convertHeif(file) {
  // Prefer the platform's native decoder when available.
  const bitmap =
    typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null;
  const pixels = bitmap || (await decodeHeif(file));
  try {
    return await encodeFigure(pixels);
  } finally {
    bitmap?.close();
  }
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error(t('The file could not be read.', '파일을 읽을 수 없습니다.')));
    reader.readAsDataURL(blob);
  });
}

async function decodedImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return image;
  } catch {
    throw Error(
      t('The image could not be opened. Try another file.', '이미지를 열 수 없습니다. 다른 파일을 선택하세요.'),
    );
  }
}

function encodedName(name, type) {
  return name.replace(/\.[^.]*$/, '') + (type === 'image/jpeg' ? '.jpg' : '.png');
}

// A new upload is a File. For a saved project, read just the beginning of
// the data URL to check for animation without building a second full buffer.
async function smallerImage(source, decoded) {
  const embedded = typeof source === 'string';
  const start = embedded ? source.indexOf(',') + 1 : 0;
  const bytes = embedded ? (source.length - start) * 0.75 : source.size;
  if (bytes < 128 * 1024) return null;
  try {
    const header = embedded
      ? Uint8Array.from(atob(source.slice(start, start + 65536)), (ch) => ch.charCodeAt(0))
      : new Uint8Array(await source.slice(0, 49152).arrayBuffer());
    if (!isStillImage(header)) return null;
    // Only accept a meaningful reduction. A highly optimized source can
    // easily be smaller than a canvas export, even after downsampling.
    const blob = await encodeFigure(decoded || (await decodedImage(source)), bytes * 0.9);
    if (!blob) return null;
    return { data: await dataUrl(blob), type: blob.type };
  } catch {
    // Compression is optional. Keep the original if the canvas cannot encode it.
    return null;
  }
}

function optimizedPicture(name, encoded) {
  return { name: encodedName(name, encoded.type), data: encoded.data, optimized: true };
}

async function readPicture(file) {
  const convert = isHeif(file);
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!pdf && !convert && !storedTypes.includes(file.type))
    throw Error(
      t(
        'Choose a PNG, JPEG, WebP, GIF, HEIC, HEIF or PDF file.',
        'PNG, JPEG, WebP, GIF, HEIC, HEIF 또는 PDF 파일을 선택하세요.',
      ),
    );
  if (file.size > 20 * 1024 * 1024)
    throw Error(t('Choose a file up to 20 MB.', '20MB 이하의 파일을 선택하세요.'));
  if (pdf) {
    const figure = await readPdfFigure(file);
    if (!figure) return null;
    const { name, blob } = figure;
    return optimizedPicture(name, { type: blob.type, data: await dataUrl(blob) });
  }
  if (convert) {
    try {
      const blob = await convertHeif(file);
      return optimizedPicture(file.name, { type: blob.type, data: await dataUrl(blob) });
    } catch {
      throw Error(
        t(
          'Could not convert this photo. Try a different HEIC or HEIF file.',
          '사진을 변환할 수 없습니다. 다른 HEIC 또는 HEIF 파일을 선택하세요.',
        ),
      );
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await decodedImage(url);
    const encoded = await smallerImage(file, image);
    if (encoded) return optimizedPicture(file.name, encoded);
    return { name: file.name, data: await dataUrl(file), optimized: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export { acceptedImages, isHeif, optimizedPicture, readPicture, smallerImage };
