import { reviewId } from './identity.js';
import { reviewLabel, reviewVenue } from './metadata.js';

/* A user can supply OpenReview's own BibTeX if its metadata API is unavailable.
   Read a single record locally, and never pair a URL with a different note. */
function parseReviewBibtex(raw, expectedId = '') {
  const validID = (id) => typeof id === 'string' && /^[-\w]{4,64}$/.test(id);
  if (typeof raw !== 'string' || raw.length > 131072 || (expectedId && !validID(expectedId)))
    return null;
  let text = raw.trim();
  if (text.startsWith('\x60\x60\x60') && text.endsWith('\x60\x60\x60'))
    text = text
      .slice(3, -3)
      .replace(/^(?:bibtex|bib)\b/i, '')
      .trim();
  const fields = Object.create(null);
  let i = 0;
  function skip() {
    while (i < text.length) {
      if (/\s/.test(text[i])) {
        i++;
        continue;
      }
      if (text[i] !== '%') break;
      const line = text.indexOf('\n', i);
      i = line === -1 ? text.length : line + 1;
    }
  }
  function token(pattern) {
    pattern.lastIndex = i;
    const m = pattern.exec(text);
    if (!m) return '';
    i = pattern.lastIndex;
    return m[0];
  }
  function value() {
    const opener = text[i];
    if (opener !== '{' && opener !== '"') return token(/[^\s,})#]+/y) || null;
    const start = ++i;
    let level = 0;
    while (i < text.length) {
      const c = text[i++];
      if (c === '\\') {
        i++;
        continue;
      }
      if (c === '{') level++;
      else if (c === '}' && level) level--;
      else if (level === 0 && c === (opener === '{' ? '}' : '"')) return text.slice(start, i - 1);
    }
    return null;
  }
  skip();
  const kind = token(/@[a-z]+/iy);
  if (!kind || /^@(string|comment|preamble)$/i.test(kind)) return null;
  skip();
  const close = text[i] === '{' ? '}' : text[i] === '(' ? ')' : '';
  if (!close) return null;
  i++;
  skip();
  if (!token(/[^\s,{}()]+/y)) return null;
  skip();
  if (text[i++] !== ',') return null;
  skip();
  while (i < text.length && text[i] !== close) {
    const name = token(/[a-z][\w.-]*/iy).toLowerCase();
    skip();
    if (!name || Object.hasOwn(fields, name) || text[i++] !== '=') return null;
    const values = [];
    do {
      skip();
      const v = value();
      if (v === null) return null;
      values.push(v);
      skip();
      if (text[i] !== '#') break;
      i++;
    } while (i < text.length);
    fields[name] = values.join('');
    if (text[i] === close) break;
    if (text[i++] !== ',') return null;
    skip();
  }
  if (text[i++] !== close) return null;
  skip();
  if (i !== text.length) return null;

  let url = '';
  if (Object.hasOwn(fields, 'url')) {
    const source = fields.url
      .trim()
      .replace(/^\\url\s*\{([^{}]+)\}$/, '$1')
      .replace(/\\([_#%&])/g, '$1');
    if (!source || source.length > 4096 || /[\s\\]/.test(source)) return null;
    let u;
    try {
      u = new URL(source);
    } catch {
      return null;
    }
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !/^(?:www\.)?openreview\.net$/i.test(u.hostname) ||
      !/^\/(?:forum|pdf|attachment)\/?$/.test(u.pathname) ||
      u.searchParams.getAll('id').length !== 1
    )
      return null;
    const id = u.searchParams.get('id');
    if (!validID(id) || (expectedId && id !== expectedId)) return null;
    url = u.href;
  } else if (expectedId) url = 'https://openreview.net/forum?id=' + expectedId;
  else return null;

  const accents = {
    "'": '\u0301',
    '"': '\u0308',
    '^': '\u0302',
    '~': '\u0303',
    '\x60': '\u0300',
    '.': '\u0307',
    '=': '\u0304',
    v: '\u030c',
    c: '\u0327',
    H: '\u030b',
    u: '\u0306',
    r: '\u030a',
    k: '\u0328',
    d: '\u0323',
  };
  const letters = {
    ss: 'ß',
    AA: 'Å',
    aa: 'å',
    AE: 'Æ',
    ae: 'æ',
    OE: 'Œ',
    oe: 'œ',
    l: 'ł',
    L: 'Ł',
    o: 'ø',
    O: 'Ø',
    i: 'ı',
    j: 'ȷ',
    ng: 'ŋ',
    NG: 'Ŋ',
    dh: 'ð',
    DH: 'Ð',
  };
  function plain(str) {
    const tokens = [];
    let next = 0;
    // Preserve math grouping and literal escaped punctuation.
    return str
      .replace(/\u0001/g, '')
      .replace(/\$[^$\n]*\$|\\[{}~%$&#_]/g, (s) => {
        tokens.push(s.startsWith('\\') ? s.slice(1) : s);
        return '\u0001';
      })
      .replace(
        /\\(?:text(?:it|bf|tt|rm|sf|sc|normal)|emph|textrm|mbox|protect|noopsort|LaTeX|TeX)\b\s*/g,
        (s) => (/TeX/.test(s) ? s.slice(1) : ''),
      )
      .replace(
        /\\(['"^~\x60.=]|[vcHurkd](?![a-zA-Z]))\s*(?:\{(\\[ij]|[a-zA-Z])\}|(\\[ij]|[a-zA-Z]))/g,
        (_, accent, a, b) => (a || b).replace('\\', '') + accents[accent],
      )
      .replace(/\\([a-zA-Z]+)\b/g, (s, k) => (Object.hasOwn(letters, k) ? letters[k] : s))
      .replace(/[{}]/g, '')
      .replace(/~/g, ' ')
      .replace(/\u0001/g, () => tokens[next++] || '')
      .replace(/[\s\u0000-\u001f]+/g, ' ')
      .trim()
      .normalize('NFC');
  }
  function splitNames(src, re) {
    const out = [];
    let begin = 0,
      level = 0;
    for (let j = 0; j < src.length; j++) {
      if (src[j] === '\\') {
        j++;
        continue;
      }
      if (src[j] === '{') level++;
      else if (src[j] === '}') level--;
      else if (!level) {
        re.lastIndex = j;
        if (re.test(src)) {
          out.push(src.slice(begin, j));
          begin = re.lastIndex;
          j = begin - 1;
        }
      }
    }
    out.push(src.slice(begin));
    return out;
  }
  const authors = splitNames(fields.author || '', /(?<=\s)and(?=\s)/iy).map((name) => {
    const parts = splitNames(name.trim(), /,/y).map(plain);
    if (parts.length === 2 || parts.length === 3) parts.unshift(parts.pop());
    return parts.filter(Boolean).join(' ');
  });
  const year = plain(fields.year || ''),
    title = plain(fields.title || '');
  if (
    !title ||
    title.length > 4000 ||
    authors.length > 1024 ||
    !/^(?:1\d{3}|20\d\d)$/.test(year) ||
    authors.some(
      (a) => !a || /^(?:anonymous|anonymi[sz]ed|others|unknown|redacted|n\/a)\b/i.test(a),
    )
  )
    return null;
  const label = reviewLabel(authors, year);
  if (!label) return null;
  const conference = plain(fields.booktitle || fields.journal || fields.venue || '');
  const venue = conference ? reviewVenue(conference, year) : '';
  return { label, title, authors, venue, year, url };
}

function readReviewBibtex(value, currentURL) {
  if (!/^\s*(?:@|\x60\x60\x60|%)/.test(value)) return null;
  const data = parseReviewBibtex(value) || parseReviewBibtex(value, reviewId(currentURL));
  if (data && reviewId(data.url) === reviewId(currentURL)) data.url = currentURL;
  return data;
}

export { parseReviewBibtex, readReviewBibtex };
