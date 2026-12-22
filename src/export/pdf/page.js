import { embedPdfFace, getPdfFace } from './fonts.js';
import { t } from '../../editor/language.js';
import { fileError } from '../../files/handles.js';

// KaTeX draws radicals, extensible accents, braces and arrows with SVG geometry.
// Resolve the browser's viewBox and aspect-ratio transform before writing paths.
function pdfMathSvg(svg, origin) {
  const box = svg.getBoundingClientRect(),
    left = origin.left ?? origin.x,
    top = origin.top ?? origin.y;
  if (!box.width || !box.height) return '';
  const out = ['q'],
    fmt = (v) => String(Math.round(v * 10000) / 10000);
  if (getComputedStyle(svg).overflow !== 'visible') {
    out.push(
      [box.left - left, box.top - top, box.width, box.height].map(fmt).join(' ') + ' re W n',
    );
  }
  for (const el of svg.querySelectorAll('path,line')) {
    const t = el.getScreenCTM(),
      style = getComputedStyle(el);
    if (!t || style.display === 'none' || style.visibility === 'hidden') continue;
    const at = (x, y) =>
      fmt(t.a * x + t.c * y + t.e - left) + ' ' + fmt(t.b * x + t.d * y + t.f - top);
    if (el.localName === 'line') {
      if (style.stroke === 'none') continue;
      const coord = (k) => fmt(el[k].baseVal.value);
      out.push(
        'q ' + [t.a, t.b, t.c, t.d, t.e - left, t.f - top].map(fmt).join(' ') + ' cm',
        fmt(parseFloat(style.strokeWidth)) + ' w',
        coord('x1') + ' ' + coord('y1') + ' m',
        coord('x2') + ' ' + coord('y2') + ' l S Q',
      );
      continue;
    }
    if (style.fill === 'none') continue;
    const tokens =
      (el.getAttribute('d') || '').match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
    let i = 0,
      x = 0,
      y = 0,
      startX = 0,
      startY = 0,
      ctrlX = 0,
      ctrlY = 0,
      command = '',
      prev = '';
    const read = () => Number(tokens[i++]);
    while (i < tokens.length) {
      if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
      const op = command.toLowerCase(),
        dx = command === op ? x : 0,
        dy = command === op ? y : 0;
      if (op === 'z') {
        x = startX;
        y = startY;
        out.push('h');
        command = '';
      } else if (op === 'c' || op === 's') {
        const smooth = prev === 's' || prev === 'c';
        const ax = op === 'c' ? dx + read() : smooth ? 2 * x - ctrlX : x;
        const ay = op === 'c' ? dy + read() : smooth ? 2 * y - ctrlY : y;
        ctrlX = dx + read();
        ctrlY = dy + read();
        x = dx + read();
        y = dy + read();
        out.push(at(ax, ay) + ' ' + at(ctrlX, ctrlY) + ' ' + at(x, y) + ' c');
      } else if (op === 'm' || op === 'l' || op === 'h' || op === 'v') {
        if (op !== 'v') x = dx + read();
        if (op !== 'h') y = dy + read();
        if (op === 'm') {
          startX = x;
          startY = y;
          command = command === 'm' ? 'l' : 'L';
        }
        out.push(at(x, y) + (op === 'm' ? ' m' : ' l'));
      } else throw Error('Unexpected math path command.');
    }
    out.push(style.fillRule === 'evenodd' ? 'f*' : 'f');
  }
  out.push('Q');
  return out.join('\n') + '\n';
}

function color(value) {
  const channels = value.match(/[\d.]+/g) || [0, 0, 0];
  return channels
    .slice(0, 3)
    .map((x) => number(Number(x) / 255))
    .join(' ');
}

function rect(x, y, w, h) {
  return [x, y, w, h].map(number).join(' ') + ' re';
}
const cc = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true });
let metrics;
const chars =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('en', { granularity: 'grapheme' })
    : null;
function pieces(s) {
  if (chars && /[\u0300-\u036f\u1100-\u11ff\u200d\ud800-\udfff\ufe0f]/.test(s))
    return Array.from(chars.segment(s), (v) => v.segment);
  return Array.from(s);
}

async function sampledImage(pdf, ctx, alpha) {
  const { width: w, height: h } = ctx.canvas,
    rgba = ctx.getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(3 * w * h),
    mask = alpha ? new Uint8Array(w * h) : null;
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    rgb[j++] = rgba[i];
    rgb[j++] = rgba[i + 1];
    rgb[j++] = rgba[i + 2];
    if (mask) mask[i / 4] = rgba[i + 3];
  }
  const base =
    '/Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /BitsPerComponent 8';
  const smask = mask
    ? ' /SMask ' + ref(await pdf.stream(base + ' /ColorSpace /DeviceGray', mask))
    : '';
  return pdf.stream(base + ' /ColorSpace /DeviceRGB' + smask, rgb);
}
// Preserve ordinary RGB and grayscale JPEG streams. The canvas path handles
// EXIF rotation, embedded color profiles, transparency and other formats.
function originalJpeg(pdf, img, w, h) {
  const url = img.getAttribute('src');
  if (!url.startsWith('data:image/jpeg;base64,')) return;
  const encoded = url.slice(url.indexOf(',') + 1);
  let a;
  if (Uint8Array.fromBase64) a = Uint8Array.fromBase64(encoded);
  else {
    const raw = atob(encoded);
    a = new Uint8Array(raw.length);
    for (let i = 0; i < a.length; i++) a[i] = raw.charCodeAt(i);
  }
  if (a[0] !== 255 || a[1] !== 216) return;
  let components = 0;
  for (let j = 2; j + 4 < a.length;) {
    if (a[j++] !== 255) return;
    while (a[j] === 255) j++;
    const marker = a[j++];
    if (marker === 218) break;
    if (marker === 225 || marker === 226 || marker === 238) return;
    const length = a[j] * 256 + a[j + 1];
    if (length < 2 || j + length > a.length) return;
    if (marker === 192 || marker === 194) {
      if (a[j + 2] !== 8 || a[j + 3] * 256 + a[j + 4] !== h || a[j + 5] * 256 + a[j + 6] !== w)
        return;
      components = a[j + 7];
    }
    j += length;
  }
  if (components === 1 || components === 3) {
    const color = components === 3 ? '/DeviceRGB' : '/DeviceGray';
    return pdf.stream(
      '/Type /XObject /Subtype /Image /Width ' +
        w +
        ' /Height ' +
        h +
        ' /BitsPerComponent 8 /ColorSpace ' +
        color,
      a,
      'DCTDecode',
    );
  }
}
// Paint an image in full source resolution, in strips for large rasters.
async function sourceImage(pdf, img) {
  const w = img.naturalWidth,
    h = img.naturalHeight;
  if (!w || !h)
    throw fileError(
      t(
        'One of the figures could not be read. Replace that image and try again.',
        '그림을 읽을 수 없습니다. 해당 이미지를 교체한 후 다시 시도하세요.',
      ),
    );
  const direct = await originalJpeg(pdf, img, w, h);
  if (direct) return [{ x: 0, y: 0, w: 1, h: 1, id: direct }];
  const tiles = [],
    ctx = cc(),
    cw = Math.min(8192, w),
    ch = Math.max(1, Math.min(h, 8192, Math.floor(3000000 / cw)));
  for (let y = 0; y < h; y += ch)
    for (let x = 0; x < w; x += cw) {
      const tw = (ctx.canvas.width = Math.min(cw, w - x)),
        th = (ctx.canvas.height = Math.min(ch, h - y));
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, tw, th);
      ctx.drawImage(img, x, y, tw, th, 0, 0, tw, th);
      tiles.push({
        x: x / w,
        y: y / h,
        w: tw / w,
        h: th / h,
        id: await sampledImage(pdf, ctx, false),
      });
    }
  ctx.canvas.width = ctx.canvas.height = 1;
  return tiles;
}
function docContext(pdf, signal) {
  metrics ??= cc();
  const fonts = new Map(),
    images = new Map(),
    specials = new Map();
  function font(face) {
    if (!fonts.has(face)) fonts.set(face, { name: 'F' + (fonts.size + 1), codes: new Map() });
    return fonts.get(face);
  }
  async function writeFonts() {
    for (const [face, item] of fonts) {
      signal.throwIfAborted();
      const { id, codes } = await embedPdfFace(pdf, face, [...item.codes.keys()]);
      for (const [cp, code] of codes)
        if (item.codes.get(cp) !== code) throw Error('Inconsistent glyph order');
      item.id = id;
    }
  }
  async function page(paper) {
    const origin = paper.getBoundingClientRect(),
      ops = [],
      pageFonts = new Set(),
      pageImages = new Map(),
      links = [];
    const range = document.createRange();
    const push = (op) => ops.push(op);
    function citationLink(anchor, box) {
      let url;
      try {
        url = new URL(anchor.getAttribute('href'));
      } catch {
        return;
      }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
      // Annotations are in untransformed PDF points, with a bottom-left origin.
      // Clip the label (including any wrapped lines) to the visible text area.
      const clip = anchor.closest('.zone')?.getBoundingClientRect() || origin;
      const left = Math.max(origin.left, box.left, clip.left),
        top = Math.max(origin.top, box.top, clip.top);
      const right = Math.min(origin.right, box.right, clip.right),
        bottom = Math.min(origin.bottom, box.bottom, clip.bottom);
      if (right <= left || bottom <= top) return;
      const bounds = [
        left - origin.left,
        origin.bottom - bottom,
        right - origin.left,
        origin.bottom - top,
      ]
        .map((v) => number(v * 0.75))
        .join(' ');
      const uri = url.href.replace(/[()\\]/g, '\\$&');
      links.push(
        pdf.object(
          '<< /Type /Annot /Subtype /Link /Rect [' +
            bounds +
            '] /Border [0 0 0] /A << /S /URI /URI (' +
            uri +
            ') >> >>',
        ),
      );
    }
    function imageAt(id, x, y, w, h) {
      const name = 'Im' + id;
      pageImages.set(name, id);
      push('q ' + [w, 0, 0, -h, x, y + h].map(number).join(' ') + ' cm /' + name + ' Do Q');
    }
    async function figure(img) {
      try {
        await img.decode();
      } catch {
        throw fileError(
          t(
            'One of the figures could not be read. Replace the image and try again.',
            '그림을 읽을 수 없습니다. 해당 이미지를 교체한 후 다시 시도하세요.',
          ),
        );
      }
      const b = img.getBoundingClientRect(),
        factor = Math.min(b.width / img.naturalWidth, b.height / img.naturalHeight);
      const w = img.naturalWidth * factor,
        h = img.naturalHeight * factor;
      const x = b.left - origin.left + (b.width - w) / 2,
        y = b.top - origin.top + (b.height - h) / 2;
      const key = img.getAttribute('src');
      if (!images.has(key)) images.set(key, await sourceImage(pdf, img));
      for (const tile of images.get(key))
        imageAt(tile.id, x + w * tile.x, y + h * tile.y, w * tile.w, h * tile.h);
    }
    // A glyph outside the bundled alphabets (for instance, emoji) travels
    // as a transparent high-resolution image instead of a missing character.
    async function extraGlyph(t, css, x, y, size) {
      const key = [t, css.fontFamily, css.fontWeight, css.fontStyle, css.color].join('|');
      let id = specials.get(key);
      if (!id) {
        const c = cc();
        c.canvas.width = 768;
        c.canvas.height = 512;
        c.font = css.fontStyle + ' ' + css.fontWeight + ' 256px ' + css.fontFamily;
        c.fillStyle = css.color;
        c.fillText(t, 128, 340);
        id = await sampledImage(pdf, c, true);
        specials.set(key, id);
      }
      imageAt(id, x - 0.5 * size, y - (340 / 256) * size, 3 * size, 2 * size);
    }
    async function run(node, css, scale) {
      const source = node.data;
      if (!source || /^[\r\n\t\u200b-\u200f\u2060\ufeff]*$/.test(source)) return;
      const localSize = parseFloat(css.fontSize),
        size = localSize * scale;
      if (!Number.isFinite(size) || size <= 0) return;
      const weight = Number(css.fontWeight) || 400;
      const faces = [];
      for (const family of css.fontFamily.split(',')) {
        const f = await getPdfFace(family, weight, css.fontStyle);
        if (f && !faces.includes(f)) faces.push(f);
      }
      let fallback = null;
      metrics.font = css.fontStyle + ' ' + weight + ' ' + localSize + 'px ' + css.fontFamily;
      const tm = metrics.measureText('Hg');
      const ascent = tm.fontBoundingBoxAscent ?? Math.round((faces[0]?.ascent || 0.9) * localSize);
      const baseline = ascent * scale;
      const ink = color(css.color);
      let start = 0,
        line = null;
      function flush() {
        if (!line) return;
        const a = line;
        // The browser slants upright Pretendard for italic emphasis. Match
        // that shear while keeping searchable text and native KaTeX italics.
        const shear = css.fontStyle === 'italic' && a.face.style === 'normal' ? '0.25' : '0';
        push(
          ink +
            ' rg BT /' +
            a.name +
            ' ' +
            number(size) +
            ' Tf 1 0 ' +
            shear +
            ' -1 ' +
            number(a.x) +
            ' ' +
            number(a.y) +
            ' Tm [<' +
            a.text +
            '>] TJ ET',
        );
        line = null;
      }
      for (const raw of pieces(source)) {
        const i = start;
        start += raw.length;
        if (/^[\r\n\t\u200b-\u200f\u2060\ufeff]+$/.test(raw)) {
          flush();
          continue;
        }
        range.setStart(node, i);
        range.setEnd(node, start);
        const r = range.getClientRects()[0];
        if (!r || !r.height) continue;
        const x = r.left - origin.left,
          y = r.top - origin.top + baseline;
        const glyph = raw.normalize('NFC'),
          cp = glyph.codePointAt(0);
        let face = faces.find((f) => f.has(cp));
        if (!face) {
          fallback ??= await getPdfFace('Pretendard', weight, 'normal');
          if (fallback?.has(cp)) face = fallback;
        }
        if (!face || Array.from(glyph).length > 1) {
          flush();
          if (glyph.trim()) await extraGlyph(glyph, css, x, y, size);
          continue;
        }
        const entry = font(face);
        pageFonts.add(entry);
        if (!entry.codes.has(cp))
          entry.codes.set(cp, (entry.codes.size + 1).toString(16).toUpperCase().padStart(4, '0'));
        const code = entry.codes.get(cp);
        if (!line || line.name !== entry.name || Math.abs(y - line.y) > 0.01) {
          flush();
          line = { x, y, name: entry.name, face, text: '', end: x };
        }
        const adj = ((line.end - x) * 1000) / size;
        if (Math.abs(adj) > 0.01) line.text += '> ' + number(adj) + ' <';
        line.text += code;
        line.end = x + face.advance(cp) * size;
      }
      flush();
    }
    async function visit(el, parentScale = 1) {
      if (el.classList.contains('katex-mathml') || el.tagName === 'MATH' || el.hidden) return;
      const css = getComputedStyle(el);
      if (css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0') return;
      let scale = parentScale;
      if (css.transform && css.transform !== 'none')
        scale *= Math.abs(new DOMMatrix(css.transform).a);
      const b = el.getBoundingClientRect(),
        x = b.left - origin.left,
        y = b.top - origin.top,
        w = b.width,
        h = b.height;
      if (el.matches('a.citationLink[href]'))
        for (const rect of el.getClientRects()) citationLink(el, rect);
      if (el instanceof HTMLImageElement) {
        await figure(el);
        return;
      }
      if (el instanceof SVGSVGElement) {
        const paint = color(css.color);
        push('q ' + paint + ' rg ' + paint + ' RG\n' + pdfMathSvg(el, origin) + '\nQ');
        return;
      }
      const clip = el !== paper && ['hidden', 'clip'].includes(css.overflowX) && w > 0 && h > 0;
      if (clip) push('q ' + rect(x, y, w, h) + ' W n');
      const bg = css.backgroundColor;
      if (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && w && h)
        push(color(bg) + ' rg ' + rect(x, y, w, h) + ' f');
      // Each visual line of a wrapped inline highlight gets its own vector
      // underline, positioned from the same baseline as its glyphs.
      if (css.textDecorationLine.includes('underline') && css.display === 'inline') {
        const em = parseFloat(css.fontSize);
        metrics.font =
          css.fontStyle + ' ' + css.fontWeight + ' ' + css.fontSize + ' ' + css.fontFamily;
        const ascent = metrics.measureText('Hg').fontBoundingBoxAscent ?? Math.round(0.9 * em);
        const weight = parseFloat(css.textDecorationThickness) || 0.05 * em;
        const offset = parseFloat(css.textUnderlineOffset) || 0.07 * em;
        const lineColor = color(css.textDecorationColor || css.color);
        for (const fragment of el.getClientRects()) {
          if (!fragment.width || !fragment.height) continue;
          const top = fragment.top - origin.top + (ascent + offset) * scale;
          push(
            lineColor +
              ' rg ' +
              rect(fragment.left - origin.left, top, fragment.width, weight * scale) +
              ' f',
          );
        }
      }
      for (const side of ['Top', 'Bottom', 'Left', 'Right']) {
        const bw = parseFloat(css['border' + side + 'Width']) * scale;
        if (!bw) continue;
        const horizontal = side === 'Top' || side === 'Bottom';
        const bx = x + (side === 'Right' ? w - bw : 0),
          by = y + (side === 'Bottom' ? h - bw : 0);
        const c = color(css['border' + side + 'Color']);
        if (css['border' + side + 'Style'] === 'dashed') {
          const dx = horizontal ? w : 0,
            dy = horizontal ? 0 : h;
          push(
            'q ' +
              c +
              ' RG ' +
              number(bw) +
              ' w [4 4] 0 d ' +
              number(bx) +
              ' ' +
              number(by) +
              ' m ' +
              number(bx + dx) +
              ' ' +
              number(by + dy) +
              ' l S Q',
          );
        } else push(c + ' rg ' + rect(bx, by, horizontal ? w : bw, horizontal ? bw : h) + ' f');
      }
      for (const child of el.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) await run(child, css, scale);
        if (child.nodeType === Node.ELEMENT_NODE) await visit(child, scale);
      }
      if (clip) push('Q');
    }
    push('q 0.75 0 0 -0.75 0 ' + number(origin.height * 0.75) + ' cm');
    await visit(paper);
    push('Q');
    return {
      width: origin.width * 0.75,
      height: origin.height * 0.75,
      pageFonts,
      pageImages,
      links,
      contents: await pdf.stream('', ops.join('\n') + '\n'),
    };
  }
  return { writeFonts, page };
}

const number = (n) => Number(n.toFixed(5)).toString();
const ref = (id) => id + ' 0 R';

export { docContext, ref };
