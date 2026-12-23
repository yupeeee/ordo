import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isStillImage,
  looksLikePhoto,
  presentationSize,
  similarPixels,
} from '../../src/files/image-compression.js';

test('Figure sizing keeps small originals and fits either 4K slide layout without cropping', () => {
  assert.deepEqual(presentationSize(64, 48), { width: 64, height: 48 });
  // The widest grid cell is 872 units at 4×. The tallest is 536 at 3×.
  assert.deepEqual(presentationSize(8000, 2000), { width: 3488, height: 872 });
  assert.deepEqual(presentationSize(3000, 6000), { width: 804, height: 1608 });
  assert.equal(presentationSize(1, 8000).width, 1);
});

function pixels(colorAt) {
  const data = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++)
    data.set([...colorAt(i % 64, Math.floor(i / 64)), 255], 4 * i);
  return data;
}

test('Flat chart backgrounds and sharp line patterns stay lossless', () => {
  const chart = pixels((x, y) => (x === 6 || y === 58 || x === y ? [25, 40, 80] : [255, 255, 255]));
  const lines = pixels((x) => (x % 2 ? [0, 0, 0] : [255, 255, 255]));
  assert.equal(looksLikePhoto(chart), false);
  assert.equal(looksLikePhoto(lines), false);
});

test('A textured photo is eligible for JPEG unless even one pixel has transparency', () => {
  const photo = pixels((x, y) => {
    const detail = (13 * x + 7 * y) % 31;
    return [70 + x + detail, 80 + y + detail, 100 + detail];
  });
  assert.equal(looksLikePhoto(photo), true);
  photo[photo.length - 1] = 128;
  assert.equal(looksLikePhoto(photo), false);
});

test('JPEG comparison catches local damage even when the average difference is tiny', () => {
  const before = pixels(() => [70, 70, 70]);
  const near = pixels(() => [72, 69, 73]);
  const shifted = pixels(() => [76, 76, 76]);
  const blurredLine = pixels((x, y) => (y === 50 && x >= 32 ? [70, 130, 70] : [70, 70, 70]));
  assert.equal(similarPixels(before, near, 64), true);
  assert.equal(similarPixels(before, shifted, 64), false);
  assert.equal(similarPixels(before, blurredLine, 64), false);
});

// The detector gets a prefix of a decoded file. Only chunk framing matters here.
function pngHeader(...chunks) {
  const parts = [Buffer.from('89504e470d0a1a0a', 'hex')];
  for (const [tag, data] of [['IHDR', Buffer.alloc(13)], ...chunks]) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    parts.push(length, Buffer.from(tag), data, Buffer.alloc(4));
  }
  return Buffer.concat(parts);
}

test('PNG detection follows chunk boundaries and skips animations and incomplete prefixes', () => {
  const text = ['tEXt', Buffer.from('Comment\0acTL')];
  const image = ['IDAT', Buffer.alloc(4)];
  assert.equal(isStillImage(pngHeader(text, image)), true);
  assert.equal(isStillImage(pngHeader(text, ['acTL', Buffer.alloc(8)], image)), false);
  assert.equal(isStillImage(pngHeader(text)), false);
  assert.equal(isStillImage(pngHeader(text, image).subarray(0, 45)), false);
});

function webpHeader(kind, flags = 0) {
  const header = Buffer.alloc(30);
  header.write('RIFF');
  header.writeUInt32LE(22, 4);
  header.write('WEBP' + kind, 8);
  header.writeUInt32LE(10, 16);
  header[20] = flags;
  return header;
}

test('WebP detection distinguishes animation from other extended features', () => {
  assert.equal(isStillImage(webpHeader('VP8 ')), true);
  assert.equal(isStillImage(webpHeader('VP8L')), true);
  assert.equal(isStillImage(webpHeader('VP8X', 0x10)), true); // Alpha only
  assert.equal(isStillImage(webpHeader('VP8X', 0x12)), false); // Alpha and animation
  assert.equal(isStillImage(webpHeader('VP8X', 0x02)), false);
  assert.equal(isStillImage(webpHeader('JUNK')), false);
});

test('JPEG is eligible while GIF, unknown and short headers are preserved', () => {
  const jpeg = Buffer.alloc(32);
  jpeg.writeUInt16BE(0xffd8);
  assert.equal(isStillImage(jpeg), true);
  const gif = Buffer.alloc(32);
  gif.write('GIF89a');
  assert.equal(isStillImage(gif), false);
  assert.equal(isStillImage(Buffer.alloc(32)), false);
  assert.equal(isStillImage(webpHeader('VP8X').subarray(0, 20)), false);
});
