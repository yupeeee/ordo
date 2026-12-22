import { t } from '../editor/language.js';

const storedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const heifTypes = ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'];
const acceptedImages = [...storedTypes, ...heifTypes, '.heic', '.heif'].join(',');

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
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  try {
    const context = canvas.getContext('2d');
    if (bitmap) context.drawImage(bitmap, 0, 0);
    else context.putImageData(pixels, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), 'image/png');
    });
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}

async function readPicture(file) {
  const convert = isHeif(file);
  if (!convert && !storedTypes.includes(file.type))
    throw Error(
      t(
        'Choose a PNG, JPEG, WebP, GIF, HEIC or HEIF image.',
        'PNG, JPEG, WebP, GIF, HEIC 또는 HEIF 이미지를 선택하세요.',
      ),
    );
  if (file.size > 20 * 1024 * 1024)
    throw Error(t('Choose an image up to 20 MB.', '20MB 이하의 이미지를 선택하세요.'));
  let source = file;
  if (convert) {
    try {
      source = await convertHeif(file);
    } catch {
      throw Error(
        t(
          'Could not convert this photo. Try a different HEIC or HEIF file.',
          '사진을 변환할 수 없습니다. 다른 HEIC 또는 HEIF 파일을 선택하세요.',
        ),
      );
    }
  }
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error(t('The file could not be read.', '파일을 읽을 수 없습니다.')));
    reader.readAsDataURL(source);
  });
  const image = new Image();
  image.src = data;
  try {
    await image.decode();
  } catch {
    throw Error(
      t('The image could not be opened. Try another file.', '이미지를 열 수 없습니다. 다른 파일을 선택하세요.'),
    );
  }
  return { name: convert ? file.name.replace(/\.[^.]*$/, '') + '.png' : file.name, data };
}

export { acceptedImages, isHeif, readPicture };
