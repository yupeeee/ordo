// PDF uses the same TrueType outlines as the editor. Each export embeds just the
// glyphs used in the document, including the parts of composite characters.

const bytesOf = (a) => new DataView(a.buffer, a.byteOffset, a.byteLength);
const align4 = (n) => (n + 3) & ~3;
const hex = (n) => n.toString(16).padStart(4, '0').toUpperCase();
const text = new TextEncoder();
const weightOf = (w) => (w === 'bold' ? 700 : parseInt(w, 10) || 400);
const families = new Map(),
  matches = new Map(),
  details = new WeakMap();
let scanned = false;
function discover() {
  for (const sheet of document.styleSheets) {
    // Hosted font subsets accelerate first paint. PDFs need the complete character set.
    if (sheet.ownerNode?.hasAttribute('data-hosted')) continue;
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (rule.type !== CSSRule.FONT_FACE_RULE) continue;
      const s = rule.style,
        family = s.fontFamily.replace(/["']/g, ''),
        key = family.toLowerCase();
      if (!families.has(key)) families.set(key, []);
      families.get(key).push({
        family,
        style: s.fontStyle || 'normal',
        weight: weightOf(s.fontWeight),
        src: s.getPropertyValue('src'),
        stylesheet: sheet.href,
      });
    }
  }
  scanned = true;
}
async function getPdfFace(family, weight = 400, style = 'normal') {
  if (!scanned) discover();
  family = family.replace(/["']/g, '').trim().toLowerCase();
  weight = weightOf(weight);
  if (style.startsWith('oblique')) style = 'italic';
  const key = family + '/' + weight + '/' + style;
  if (matches.has(key)) return matches.get(key);
  const set = families.get(family);
  if (!set) return null;
  const rank = (f) => {
    const w = f.weight;
    let delta;
    if (weight >= 400 && weight <= 500)
      delta = w >= weight && w <= 500 ? w - weight : w < weight ? 500 - w : w;
    else if (weight < 400) delta = w <= weight ? weight - w : w;
    else delta = w >= weight ? w - weight : 1000 - w;
    return delta + (f.style === style ? 0 : 2000);
  };
  const best = set.reduce((a, b) => (rank(a) <= rank(b) ? a : b));
  const loading = (best.loading ??= loadFace(best));
  matches.set(key, loading);
  try {
    return await loading;
  } catch (error) {
    // A temporary network failure must not prevent another export attempt.
    if (best.loading === loading) best.loading = null;
    matches.delete(key);
    throw error;
  }
}
function decode64(data) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(data);
  const s = atob(data),
    b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
async function unpack(data) {
  const w = bytesOf(data),
    tables = {};
  if (w.getUint32(0) !== 0x774f4646 || w.getUint32(4) !== 0x10000)
    throw Error('Expected a TrueType web font.');
  const keep = new Set([
    'head',
    'hhea',
    'maxp',
    'OS/2',
    'hmtx',
    'cmap',
    'loca',
    'glyf',
    'name',
    'post',
    'cvt ',
    'fpgm',
    'prep',
    'gasp',
  ]);
  await Promise.all(
    Array.from({ length: w.getUint16(12) }, async (_, i) => {
      const pos = 44 + i * 20,
        tag = String.fromCharCode(...data.subarray(pos, pos + 4));
      if (!keep.has(tag)) return;
      const offset = w.getUint32(pos + 4),
        length = w.getUint32(pos + 8),
        full = w.getUint32(pos + 12);
      let a = data.slice(offset, offset + length);
      if (length !== full) {
        const stream = new Blob([a]).stream().pipeThrough(new DecompressionStream('deflate'));
        a = new Uint8Array(await new Response(stream).arrayBuffer());
      }
      if (a.length !== full) throw Error('Incomplete font data.');
      tables[tag] = a;
    }),
  );
  return tables;
}
function readMap(a) {
  const d = bytesOf(a),
    map = new Map();
  let format = 0,
    p = 0;
  for (let j = 0; j < d.getUint16(2); j++) {
    const index = d.getUint32(8 + j * 8),
      type = d.getUint16(index);
    if (type === 12 || (type === 4 && format === 0)) {
      format = type;
      p = index;
    }
  }
  if (format === 12) {
    const groups = d.getUint32(p + 12);
    for (let i = 0; i < groups; i++) {
      const j = p + 16 + i * 12,
        start = d.getUint32(j),
        end = d.getUint32(j + 4),
        gid = d.getUint32(j + 8);
      for (let c = start; c <= end; c++) if (gid + c - start) map.set(c, gid + c - start);
    }
  } else if (format === 4) {
    const count = d.getUint16(p + 6) / 2;
    for (let i = 0; i < count; i++) {
      const j = p + 16 + i * 2,
        start = d.getUint16(j + 2 * count),
        end = d.getUint16(j - 2),
        delta = d.getInt16(j + 4 * count);
      const offsetPos = j + 6 * count,
        off = d.getUint16(offsetPos);
      for (let c = start; c <= end && c < 65535; c++) {
        const value = off ? d.getUint16(offsetPos + off + 2 * (c - start)) : c;
        const gid = (value + delta) & 65535;
        if (gid && (!off || value)) map.set(c, gid);
      }
    }
  } else throw Error('Missing font character map.');
  return map;
}
async function woffBytes(src, stylesheet) {
  // Portable presentations carry all fonts inline and never need a network.
  const inline = src.match(/data:font\/woff;base64,([a-z0-9+/=]+)/i);
  if (inline) return decode64(inline[1]);

  // The hosted editor uses paths relative to each CSS file, including KaTeX.
  const match = src.match(/url\(\s*["']?([^"')]+\.woff(?:[?#][^"')]*)?)["']?\s*\)/i);
  if (!match) return null;
  const url = new URL(match[1], stylesheet || document.baseURI);
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null;
  const response = await fetch(url, { mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw Error('Could not load PDF font ' + url.pathname);
  return new Uint8Array(await response.arrayBuffer());
}

async function loadFace({ family, weight, style, src, stylesheet }) {
  const data = await woffBytes(src, stylesheet);
  if (!data) return null;
  const t = await unpack(data),
    map = readMap(t.cmap);
  const head = bytesOf(t.head),
    hhea = bytesOf(t.hhea),
    metrics = bytesOf(t.hmtx),
    os = bytesOf(t['OS/2']);
  const units = head.getUint16(18),
    full = hhea.getUint16(34);
  const advance = (gid) => metrics.getUint16(4 * Math.min(gid, full - 1));
  const bearing = (gid) => metrics.getInt16(gid < full ? 4 * gid + 2 : 4 * full + 2 * (gid - full));
  const face = {
    family,
    weight,
    style,
    ascent: hhea.getInt16(4) / units,
    descent: hhea.getInt16(6) / units,
    has: (cp) => map.has(cp),
    advance: (cp) => advance(map.get(cp) || 0) / units,
  };
  const post = bytesOf(t.post);
  // A PDF font name is a single token, even when the CSS family has spaces.
  const label =
    family.replace(/[^A-Za-z0-9_-]/g, '') +
    '-' +
    (weight === 300 ? 'Light' : weight === 800 ? 'ExtraBold' : weight >= 700 ? 'Bold' : '') +
    (style === 'italic' ? 'Italic' : weight === 400 ? 'Regular' : '');
  details.set(face, {
    t,
    map,
    advance,
    bearing,
    label,
    units,
    cap: os.byteLength >= 90 ? os.getInt16(88) : hhea.getInt16(4),
    angle: post.getInt32(4) / 65536,
    mono: post.getUint32(12) !== 0,
    box: [36, 38, 40, 42].map((i) => head.getInt16(i)),
  });
  return face;
}
// Rebuild both the BMP and full Unicode subtables with compact glyph indices.
function subsetMap(pairs) {
  const groups = [];
  for (const [cp, gid] of pairs) {
    const g = groups.at(-1);
    if (g && cp === g[1] + 1 && gid === g[2] + cp - g[0] && cp !== 65535) g[1] = cp;
    else groups.push([cp, cp, gid]);
  }
  const bmp = groups.filter((g) => g[1] < 65535);
  bmp.push([65535, 65535, 0]);
  const n = bmp.length,
    len4 = 16 + n * 8 <= 65535 ? 16 + n * 8 : 0,
    len12 = 16 + groups.length * 12;
  const a = new Uint8Array((len4 ? 20 : 12) + len4 + len12),
    d = bytesOf(a);
  d.setUint16(2, len4 ? 2 : 1);
  if (len4) {
    d.setUint16(4, 3);
    d.setUint16(6, 1);
    d.setUint32(8, 20);
    const p = 20,
      k = Math.floor(Math.log2(n)),
      power = 2 ** k;
    d.setUint16(p, 4);
    d.setUint16(p + 2, len4);
    d.setUint16(p + 6, 2 * n);
    d.setUint16(p + 8, 2 * power);
    d.setUint16(p + 10, k);
    d.setUint16(p + 12, 2 * (n - power));
    bmp.forEach(([start, end, gid], i) => {
      d.setUint16(p + 14 + 2 * i, end);
      d.setUint16(p + 16 + 2 * (n + i), start);
      d.setUint16(p + 16 + 2 * (2 * n + i), gid - start);
    });
  }
  const r = len4 ? 12 : 4,
    p = r + 8 + len4;
  d.setUint16(r, 3);
  d.setUint16(r + 2, 10);
  d.setUint32(r + 4, p);
  d.setUint16(p, 12);
  d.setUint32(p + 4, len12);
  d.setUint32(p + 12, groups.length);
  groups.forEach((g, i) => g.forEach((value, j) => d.setUint32(p + 16 + 12 * i + 4 * j, value)));
  return a;
}
function sfnt(tables) {
  const keys = Object.keys(tables).sort(),
    n = keys.length,
    selector = Math.floor(Math.log2(n));
  const header = 12 + 16 * n,
    end = header + keys.reduce((sum, k) => sum + align4(tables[k].length), 0);
  const a = new Uint8Array(end),
    d = bytesOf(a);
  const sum = (start, len) => {
    let total = 0;
    for (let p = start; p < start + len; p += 4) total += d.getUint32(p);
    return total >>> 0;
  };
  d.setUint32(0, 0x10000);
  d.setUint16(4, n);
  d.setUint16(6, 16 * 2 ** selector);
  d.setUint16(8, selector);
  d.setUint16(10, 16 * (n - 2 ** selector));
  let p = header,
    check;
  keys.forEach((tag, i) => {
    const j = 12 + 16 * i,
      b = tables[tag];
    a.set(b, p);
    a.set(text.encode(tag), j);
    if (tag === 'head') {
      check = p + 8;
      d.setUint32(check, 0);
    }
    d.setUint32(j + 4, sum(p, b.length));
    d.setUint32(j + 8, p);
    d.setUint32(j + 12, b.length);
    p += align4(b.length);
  });
  d.setUint32(check, 0xb1b0afba - sum(0, end));
  return a;
}
function subset(font, points) {
  const { t, map, advance, bearing } = font;
  const loca = bytesOf(t.loca);
  const offset =
    bytesOf(t.head).getInt16(50) === 1
      ? (gid) => loca.getUint32(4 * gid)
      : (gid) => 2 * loca.getUint16(2 * gid);
  const original = [],
    compact = new Map(),
    glyphs = [];
  function assign(gid) {
    if (!compact.has(gid)) {
      compact.set(gid, original.length);
      original.push(gid);
    }
    return compact.get(gid);
  }
  assign(0);
  const pairs = points
    .slice()
    .sort((a, b) => a - b)
    .map((cp) => [cp, assign(map.get(cp))]);
  let size = 0;
  // Composite glyphs can recursively reference more components. Extend the queue as we go.
  for (let i = 0; i < original.length; i++) {
    const id = original[i],
      glyph = t.glyf.slice(offset(id), offset(id + 1));
    glyphs.push(glyph);
    size += align4(glyph.length);
    if (!glyph.length) continue;
    const data = bytesOf(glyph);
    if (data.getInt16(0) < 0) {
      let pos = 10,
        flags;
      do {
        flags = data.getUint16(pos);
        data.setUint16(pos + 2, assign(data.getUint16(pos + 2)));
        pos += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 64 ? 4 : flags & 128 ? 8 : 0);
      } while (flags & 32);
    }
  }
  const n = glyphs.length;
  const out = {
    head: t.head.slice(),
    hhea: t.hhea.slice(),
    maxp: t.maxp.slice(),
    'OS/2': t['OS/2'].slice(),
    hmtx: new Uint8Array(n * 4),
    cmap: subsetMap(pairs),
    loca: new Uint8Array(4 * (n + 1)),
    glyf: new Uint8Array(size),
    name: t.name,
    post: t.post.slice(0, 32),
  };
  for (const tag of ['cvt ', 'fpgm', 'prep', 'gasp']) if (t[tag]) out[tag] = t[tag];
  bytesOf(out.head).setInt16(50, 1);
  bytesOf(out.maxp).setUint16(4, n);
  bytesOf(out.hhea).setUint16(34, n);
  bytesOf(out.post).setUint32(0, 0x30000);
  const os = bytesOf(out['OS/2']);
  os.setUint16(64, Math.min(pairs[0][0], 65535));
  os.setUint16(66, Math.min(pairs.at(-1)[0], 65535));
  const metrics = bytesOf(out.hmtx),
    locations = bytesOf(out.loca);
  let pos = 0;
  glyphs.forEach((glyph, j) => {
    metrics.setUint16(4 * j, advance(original[j]));
    metrics.setInt16(4 * j + 2, bearing(original[j]));
    locations.setUint32(4 * j, pos);
    out.glyf.set(glyph, pos);
    pos += align4(glyph.length);
  });
  locations.setUint32(4 * n, pos);
  const indices = new Uint8Array((points.length + 1) * 2),
    g = bytesOf(indices);
  points.forEach((cp, i) => g.setUint16(2 * (i + 1), compact.get(map.get(cp))));
  return { file: sfnt(out), indices };
}
function unicodeMap(points) {
  const lines = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
  ];
  for (let start = 0; start < points.length; start += 100) {
    const stop = Math.min(points.length, start + 100);
    lines.push(stop - start + ' beginbfchar');
    for (let i = start; i < stop; i++) {
      const cp = points[i],
        u = cp <= 65535 ? hex(cp) : hex(0xd800 + ((cp - 65536) >> 10)) + hex(0xdc00 + (cp & 1023));
      lines.push('<' + hex(i + 1) + '> <' + u + '>');
    }
    lines.push('endbfchar');
  }
  lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end', '');
  return text.encode(lines.join('\n'));
}
function subsetTag(label, points) {
  let n = 0;
  for (const v of label) n = (n * 31 + v.charCodeAt(0)) >>> 0;
  for (const p of points) n = (n * 31 + p) >>> 0;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (n % 26));
    n = Math.floor(n / 26);
  }
  return tag;
}
async function embedPdfFace(pdf, face, codepoints) {
  const font = details.get(face),
    points = Array.from(new Set(codepoints));
  if (!font || !points.length || points.length > 65535 || !points.every(face.has))
    throw Error('A character cannot be embedded in this font.');
  const codes = new Map(points.map((cp, i) => [cp, hex(i + 1)]));
  const { file, indices } = subset(font, points);
  const idFile = await pdf.stream('/Length1 ' + file.length, file);
  const idIndex = await pdf.stream('', indices);
  const idText = await pdf.stream('', unicodeMap(points));
  const units = (n) => Math.round((n * 1000) / font.units);
  const name = '/' + subsetTag(font.label, points) + '+' + font.label;
  const flags = 4 + (face.style === 'italic' ? 64 : 0) + (font.mono ? 1 : 0);
  const widths = points.map((cp) => Math.round(1e6 * face.advance(cp)) / 1000);
  const descriptor = pdf.object(
    '<< /Type /FontDescriptor /FontName ' +
      name +
      ' /Flags ' +
      flags +
      ' /FontBBox [' +
      font.box.map(units).join(' ') +
      '] /ItalicAngle ' +
      font.angle +
      ' /Ascent ' +
      Math.round(face.ascent * 1000) +
      ' /Descent ' +
      Math.round(face.descent * 1000) +
      ' /CapHeight ' +
      units(font.cap) +
      ' /StemV ' +
      Math.round(face.weight * 0.2) +
      ' /FontFile2 ' +
      idFile +
      ' 0 R >>',
  );
  const descendant = pdf.object(
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont ' +
      name +
      ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
      ' /FontDescriptor ' +
      descriptor +
      ' 0 R /CIDToGIDMap ' +
      idIndex +
      ' 0 R /W [1 [' +
      widths.join(' ') +
      ']] >>',
  );
  const id = pdf.object(
    '<< /Type /Font /Subtype /Type0 /BaseFont ' +
      name +
      ' /Encoding /Identity-H /DescendantFonts [' +
      descendant +
      ' 0 R] /ToUnicode ' +
      idText +
      ' 0 R >>',
  );
  return { id, codes };
}

export { embedPdfFace, getPdfFace };
