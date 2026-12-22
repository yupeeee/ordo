import { citationKey, paperURL } from '../citations/identity.js';
import { $, elem, icon } from '../editor/dom.js';
import { t } from '../editor/language.js';
import { offlineIndex } from './offline-index.js';

// Keep conference browsing dormant until requested. Searches read volume by
// volume. An interrupted query has no access to the next dialog or its results.
let paperBrowser;

function initPaperBrowser({
  getSession,
  citeQuery,
  citeDialog,
  searchCitations,
  showCitationRecord,
  citationStatus,
}) {
  let catalog;
  const selectors = $('indexFilters'),
    choices = $('indexChoices');
  const tabs = $('citeTabs'),
    venue = $('indexVenue'),
    year = $('indexYear'),
    papers = $('indexList');
  const normal = (text) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const number = (x) => x.toLocaleString(t('en-US', 'ko-KR'));
  const paperCount = (n) => {
    const total = number(n);
    return t(`${total} papers`, `논문 ${total}편`);
  };
  function matchCount(count, shown) {
    const total = number(count);
    const matches = total + (count === 1 ? ' match' : ' matches');
    return count > shown
      ? t(`Top ${shown} of ${matches}`, `검색 결과 ${total}건 중 상위 ${shown}건`)
      : t(matches, `검색 결과 ${total}건`);
  }
  const dates = () => [
    ...new Set(
      catalog.volumes.filter((v) => !venue.value || v[1] === venue.value).map((v) => v[2]),
    ),
  ];
  function years() {
    const prior = year.value,
      values = dates();
    year.replaceChildren(
      new Option(t('All years', '전체 연도'), ''),
      ...values.map((v) => new Option(v, v)),
    );
    if (values.includes(prior)) year.value = prior;
  }
  function view(enabled) {
    $('citeCurrent').setAttribute('aria-pressed', String(!enabled));
    $('citeBrowse').setAttribute('aria-pressed', String(enabled));
    selectors.hidden = choices.hidden = !enabled;
    citeQuery.placeholder = enabled
      ? t('Title, author, or paper link', '제목, 저자 또는 논문 링크')
      : t('Paste a link, BibTeX, or search citations', '링크나 BibTeX 붙여넣기 또는 인용 검색');
    if (!enabled) papers.replaceChildren();
  }
  function stop() {
    const session = getSession();
    if (!session) return;
    clearTimeout(session.browseTimer);
    session.job = null;
  }
  async function reset() {
    stop();
    view(false);
    if (!catalog) {
      const session = getSession();
      const data = await offlineIndex.getCatalog();
      if (!data || getSession() !== session) return;
      catalog = data;
      initFilters();
      tabs.hidden = false;
    }
    venue.options[0].text = t('All venues', '모든 학회·학술지');
    venue.value = '';
    years();
    year.value = '';
  }
  function switchTo(on) {
    const s = getSession();
    if (!s) return;
    if (s.record || paperURL(citeQuery.value)) citeQuery.value = '';
    s.offline = on;
    view(on);
    searchCitations();
    citeQuery.focus({ preventScroll: true });
  }
  function select(s, paper) {
    if (getSession() !== s) return;
    const id = citationKey(paper);
    const old = s.papers.find((p) => p.id === id && p.state !== 'missing');
    citeQuery.value = paper.url;
    showCitationRecord(s, old ? { ...paper, ...old } : paper, !!old);
    citeDialog.querySelector('.citeBody').scrollTop = 0;
    $('citeInsert').focus({ preventScroll: true });
  }
  function paint(s, hits) {
    papers.replaceChildren();
    for (const { record } of hits) {
      const b = elem('button', 'paperChoice'),
        text = elem('span', 'paperName');
      b.type = 'button';
      b.title = record.authors.join(', ');
      text.append(
        elem('strong', '', record.title),
        elem('span', '', record.label + ' · ' + record.venue),
      );
      b.append(text, icon('chevron'));
      b.onclick = () => select(s, record);
      papers.append(b);
    }
  }
  async function run(s, job, list, query) {
    const words = query.split(/\s+/).filter(Boolean);
    const current = () => getSession() === s && s.job === job;
    let hits = [],
      count = 0;
    const report = (done) => {
      if (!current()) return;
      if (done || !papers.childElementCount) paint(s, hits);
      $('indexMatches').textContent = !done
        ? t('Searching offline…', '오프라인에서 검색 중…')
        : !count
          ? t(
              'No matches. Try fewer words or a different venue.',
              '검색 결과가 없습니다. 검색어를 줄이거나 다른 학회나 학술지를 선택하세요.',
            )
          : matchCount(count, hits.length);
    };
    try {
      for (const [i, v] of list) {
        if (!current()) return;
        const items = await offlineIndex.volume(i);
        if (!current()) return;
        const edition = normal(v[0]);
        for (const item of items) {
          const title = query ? normal(item[0]) : '',
            names = query ? normal(item[1].join(' ')) : '';
          if (!words.every((w) => title.includes(w) || names.includes(w) || edition.includes(w)))
            continue;
          const rank =
            (title === query
              ? 10000
              : title.startsWith(query)
                ? 750
                : title.includes(query)
                  ? 430
                  : names.includes(query)
                    ? 310
                    : 0) +
            words.reduce((n, w) => n + (title.includes(w) ? 9 : names.includes(w) ? 4 : 0), 0);
          count++;
          if (hits.length === 20 && hits[19].rank >= rank) continue;
          const record = offlineIndex.record(i, item);
          if (!record) continue;
          hits.push({ record, rank });
          hits.sort((a, b) => b.rank - a.rank);
          if (hits.length > 20) hits.pop();
        }
        if (hits.length && !papers.childElementCount) report(false);
      }
      report(true);
    } catch {
      if (current())
        $('indexMatches').textContent = t(
          'The index could not be read. Paste a paper link instead.',
          '논문 색인을 읽을 수 없습니다. 논문 링크를 붙여넣으세요.',
        );
    }
  }
  function search(s, query) {
    stop();
    const job = (s.job = {});
    $('citeResults').hidden = true;
    citationStatus('');
    papers.replaceChildren();
    const subset = catalog.volumes
      .map((v, i) => [i, v])
      .filter(
        ([, v]) => (!venue.value || venue.value === v[1]) && (!year.value || year.value === v[2]),
      );
    const total = subset.reduce((n, [, v]) => n + v[3], 0);
    const q = normal(query);
    const venues = new Set(subset.map(([, v]) => v[1])).size;
    $('indexMatches').textContent =
      paperCount(total) + ' · ' + (venue.value || t(`${venues} venues`, `학회·학술지 ${venues}곳`));
    if ((!q && !(venue.value && year.value)) || (q.length < 2 && /^[a-z]$/i.test(q))) {
      if (venue.value) {
        const byYear = new Map();
        for (const [, v] of subset) byYear.set(v[2], (byYear.get(v[2]) || 0) + v[3]);
        for (const [y, n] of byYear) {
          const b = elem('button', 'indexEdition');
          b.type = 'button';
          b.append(
            elem('strong', '', venue.value + ' ' + y),
            elem('span', '', paperCount(n)),
          );
          b.onclick = () => {
            year.value = y;
            searchCitations();
            citeQuery.focus();
          };
          papers.append(b);
        }
      } else {
        const hint = elem(
          'p',
          'indexHint',
          t(
            'Search by title or author. Choose a venue to see the available years.',
            '제목이나 저자로 검색하세요. 학회나 학술지를 선택하면 검색 가능한 연도가 표시됩니다.',
          ),
        );
        papers.append(hint);
      }
      return;
    }
    $('indexMatches').textContent = t(
      `Searching ${number(total)} papers…`,
      `논문 ${number(total)}편 검색 중…`,
    );
    s.browseTimer = setTimeout(() => run(s, job, subset, q), 205);
  }
  function initFilters() {
    venue.replaceChildren(new Option('', ''), ...catalog.venues.map((v) => new Option(v, v)));
    $('citeCurrent').onclick = () => switchTo(false);
    $('citeBrowse').onclick = () => switchTo(true);
    venue.onchange = () => {
      years();
      searchCitations();
    };
    year.onchange = searchCitations;
  }
  paperBrowser = { reset, view, stop, search };
}

export { initPaperBrowser, paperBrowser };
