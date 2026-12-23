// In a 3840 × 2160 presentation the widest figure spans 872 of 960 slide
// units. The tallest spans 536 of 720 on a 4:3 slide. Allow either layout
// because the user can change the aspect ratio or grid after importing.
function presentationScale(width, height) {
  return Math.min(3488 / width, 1608 / height);
}

function presentationSize(width, height) {
  const scale = Math.min(1, presentationScale(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// Only transcode known still images. Stop at the first PNG data chunk:
// an animated PNG has an acTL chunk before it. Leave ambiguous headers alone.
function isStillImage(bytes) {
  if (bytes.length < 24) return false;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint16(0) === 0xffd8) return true;
  const tag = (offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const kind = tag(12);
    return kind === 'VP8 ' || kind === 'VP8L' || (kind === 'VP8X' && !(bytes[20] & 2));
  }
  if (header.getUint32(0) !== 0x89504e47) return false;
  for (let offset = 8; offset + 8 <= bytes.length; offset += 12 + header.getUint32(offset)) {
    const chunk = tag(offset + 4);
    if (chunk === 'acTL') return false;
    if (chunk === 'IDAT') return true;
  }
  return false;
}

// Diagrams and screenshots tend to have large flat regions or many sharp
// edges. Use PNG for those and for any transparency, including thin cutouts.
function looksLikePhoto(rgba) {
  let flat = 0,
    edges = 0,
    samples = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) return false;
    if (i % 32 || i + 7 >= rgba.length) continue;
    const delta = Math.max(
      Math.abs(rgba[i] - rgba[i + 4]),
      Math.abs(rgba[i + 1] - rgba[i + 5]),
      Math.abs(rgba[i + 2] - rgba[i + 6]),
    );
    if (delta <= 2) flat++;
    if (delta >= 64) edges++;
    samples++;
  }
  return flat < samples * 0.5 && edges < samples * 0.06;
}

async function drawSource(context, source, width, height) {
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  if (!(source instanceof ImageData)) {
    context.drawImage(source, 0, 0, width, height);
    return;
  }
  // The HEIF worker supplies raw pixels. putImageData ignores transforms.
  if (source.width === width && source.height === height) {
    context.putImageData(source, 0, 0);
    return;
  }
  // Avoid a full-resolution canvas for large phone images when possible.
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(source, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'high',
    }).catch(() => null);
    if (bitmap) {
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      return;
    }
  }
  const full = document.createElement('canvas');
  full.width = source.width;
  full.height = source.height;
  try {
    full.getContext('2d').putImageData(source, 0, 0);
    context.drawImage(full, 0, 0, width, height);
  } finally {
    full.width = full.height = 0;
  }
}

// Compare the decoded JPEG with the pixels we would present. A good average
// can hide color bleed on a single axis label or a fine annotation. Reject
// clusters of large changes in any 32 × 32 area of the comparison grid.
function similarPixels(before, after, width) {
  const outliers = new Uint16Array(Math.ceil(width / 32));
  let error = 0;
  for (let row = 0; row < before.length; row += width * 4) {
    if (row % (width * 4 * 32) === 0) outliers.fill(0);
    for (let x = 0, i = row; x < width; x++, i += 4) {
      const r = Math.abs(before[i] - after[i]);
      const g = Math.abs(before[i + 1] - after[i + 1]);
      const b = Math.abs(before[i + 2] - after[i + 2]);
      error += r + g + b;
      if (Math.max(r, g, b) > 40 && ++outliers[x >> 5] > 16) return false;
    }
  }
  const pixelCount = before.length / 4;
  return error / (pixelCount * 3) <= 4;
}

async function checkJpeg(context, pixels, blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    context.drawImage(image, 0, 0);
    const decoded = context.getImageData(0, 0, pixels.width, pixels.height);
    return similarPixels(pixels.data, decoded.data, pixels.width);
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasBlob(canvas, type) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), type, 0.92);
  });
}

async function encodeFigure(source, limit = Infinity) {
  const { width, height } = presentationSize(
    source.naturalWidth || source.width,
    source.naturalHeight || source.height,
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    await drawSource(context, source, width, height);
    const pixels = width * height > 65536 && context.getImageData(0, 0, width, height);
    if (pixels && looksLikePhoto(pixels.data)) {
      const jpeg = await canvasBlob(canvas, 'image/jpeg');
      if (jpeg.size > limit) return null;
      if (await checkJpeg(context, pixels, jpeg)) return jpeg;
      // Restore the uncompressed pixels before trying lossless encoding.
      context.putImageData(pixels, 0, 0);
    }
    const png = await canvasBlob(canvas, 'image/png');
    return png.size <= limit ? png : null;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export { encodeFigure, isStillImage, looksLikePhoto, presentationScale, presentationSize, similarPixels };
