import { language, setLanguage, t } from './language.js';

// These keys are the English labels in the pristine #ordoUI template.
const korean = {
  'Presentation settings': '프레젠테이션 설정',
  'Toggle slides': '슬라이드 목록 열기 또는 닫기',
  History: '편집 기록',
  Undo: '실행 취소',
  'Undo (⌘Z / Ctrl+Z)': '실행 취소 (⌘Z / Ctrl+Z)',
  Redo: '다시 실행',
  'Redo (⇧⌘Z / Ctrl+Shift+Z)': '다시 실행 (⇧⌘Z / Ctrl+Shift+Z)',
  'Add slide': '슬라이드 추가',
  'Slide aspect ratio': '슬라이드 화면 비율',
  Widescreen: '와이드스크린',
  Standard: '표준',
  'All slides': '모든 슬라이드',
  'Accent color': '강조색',
  Accent: '강조색',
  'Add footer': '바닥글 추가',
  'Footer text': '바닥글',
  'Editor language': '편집기 언어',
  'Presentation actions': '프레젠테이션 작업',
  'Open an ordo project or a saved HTML presentation (⌘O / Ctrl+O)':
    'ordo 프로젝트 또는 저장한 HTML 프레젠테이션 열기 (⌘O / Ctrl+O)',
  'Load presentation': '프레젠테이션 불러오기',
  Load: '불러오기',
  Save: '저장',
  'Unsaved changes': '저장하지 않은 변경 사항',
  'Import PDF figure': 'PDF 그림 불러오기',
  'Preparing page…': '페이지 준비 중…',
  'Previous page': '이전 페이지',
  'Next page': '다음 페이지',
  Page: '페이지',
  'Insert page': '페이지 삽입',
  'Quit ordo': 'ordo 종료',
  'Save before quitting?': '종료하기 전에 저장할까요?',
  'If you quit without saving, your changes will be lost.':
    '저장하지 않고 종료하면 변경 사항이 사라집니다.',
  'Don’t Save': '저장 안 함',
  'Save options': '저장 옵션',
  'Save As…': '다른 이름으로 저장…',
  'Save compressed': '압축하여 저장',
  'An editable copy with fonts and figures. The offline paper index stays in ordo.':
    '글꼴과 그림이 포함된 편집 가능한 사본입니다. 오프라인 논문 검색은 ordo에서만 사용할 수 있습니다.',
  'Export standalone HTML': '독립 실행형 HTML로 내보내기',
  'Export to PDF': 'PDF로 내보내기',
  'New presentation': '새 프레젠테이션',
  'Present from the beginning · Shift-click from this slide':
    '처음부터 발표 · Shift 키를 누른 채 클릭하면 현재 슬라이드부터 발표',
  Present: '발표',
  'Presentation options': '발표 옵션',
  'From the beginning': '처음부터',
  'From this slide': '현재 슬라이드부터',
  'Slide navigation': '슬라이드 탐색',
  Slides: '슬라이드',
  'Collapse sections': '섹션 모두 접기',
  'Close slide list': '슬라이드 목록 닫기',
  'Edit outline': '목차 편집',
  'Slides in presentation order': '발표 순서에 따른 슬라이드',
  Outline: '목차',
  Done: '완료',
  'Add a section below this group': '이 그룹 아래에 섹션 추가',
  Section: '섹션',
  'Make section (Shift+Tab)': '섹션으로 변경 (Shift+Tab)',
  'Make section': '섹션으로 변경',
  'Make subsection (Tab)': '하위 섹션으로 변경 (Tab)',
  'Make subsection': '하위 섹션으로 변경',
  'Section and subsection titles': '섹션 및 하위 섹션 제목',
  'New line': '줄 바꿈',
  Indent: '들여쓰기',
  Outdent: '내어쓰기',
  'Type here or paste a numbered outline. Each section gets a slide listing its subsections.':
    '직접 입력하거나 번호가 있는 목차를 붙여넣으세요. 섹션마다 하위 섹션 목록이 있는 슬라이드가 만들어집니다.',
  'Slide settings': '슬라이드 설정',
  'LaTeX help': 'LaTeX 도움말',
  Content: '내용',
  Emphasis: '강조',
  'Save a .ordo file before closing or reloading this tab.':
    '탭을 닫거나 새로고침하기 전에 .ordo 파일로 저장하세요.',
  'Save to keep edits': '변경 사항을 저장하세요',
  'Clear all content on this slide': '이 슬라이드의 내용 모두 지우기',
  'Clear all': '모두 지우기',
  'Slide preview': '슬라이드 미리 보기',
  'Preview navigation': '미리 보기 탐색',
  'Previous slide': '이전 슬라이드',
  'Next slide': '다음 슬라이드',
  'Present from this slide (Shift+F5)': '현재 슬라이드부터 발표 (Shift+F5)',
  'Present from this slide': '현재 슬라이드부터 발표',
  'LaTeX in text': '텍스트에 LaTeX 사용하기',
  'Close LaTeX help': 'LaTeX 도움말 닫기',
  Inline: '본문 내 수식',
  'The loss is $L(\\theta)$.': '손실 함수는 $L(\\theta)$입니다.',
  Display: '독립 수식',
  'Use these delimiters in any slide text, including table cells and footers. Type':
    '표의 셀과 바닥글을 포함한 모든 슬라이드 텍스트에 이 구분자를 사용할 수 있습니다. 달러 기호를 그대로 표시하려면',
  'for a literal dollar sign.': '를 입력하세요.',
  'The LaTeX equation field also accepts a formula without delimiters.':
    'LaTeX 수식 입력란에는 구분자 없이 수식만 입력해도 됩니다.',
  'Insert citation': '인용 삽입',
  'Close citation picker': '인용 선택 창 닫기',
  'Paper source': '논문 출처',
  'This presentation': '이 프레젠테이션',
  'Offline papers': '오프라인 논문',
  'Paper URL, DOI, OpenReview BibTeX, or search': '논문 URL, DOI, OpenReview BibTeX 또는 검색어',
  'Paste a link, BibTeX, or search papers': '링크나 BibTeX 붙여넣기 또는 논문 검색',
  'Clear search': '검색어 지우기',
  Venue: '학회·학술지',
  'Publication year': '발행 연도',
  'Citation label': '인용 표기',
  'Author (Year)': '저자 (연도)',
  'Conference or journal': '학회 또는 학술지',
  'Paper title': '논문 제목',
  'For References': '참고 문헌용',
  Authors: '저자',
  'Separate names with a semicolon': '이름은 세미콜론으로 구분',
  'Full author names': '저자 성명',
  'Cited in this presentation': '이 프레젠테이션에서 인용한 논문',
  'Remove citation': '인용 삭제',
  Cancel: '취소',
  'Close layout picker': '레이아웃 선택 창 닫기',
  'Filter templates': '템플릿 필터',
  'Preparing file': '파일 준비 중',
  'Slide show': '슬라이드 쇼',
};

// Bind only the cloned interface, before mounting. Dynamic fields, the slide
// canvas, project data and the template used for export are never traversed.
export function initLanguage(shell, refresh) {
  const labels = [];
  function bind(node) {
    const original = node.nodeValue;
    const key = original.trim();
    if (Object.hasOwn(korean, key)) labels.push([node, original, original.replace(key, korean[key])]);
  }
  const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) bind(walker.currentNode);
  for (const attr of ['aria-label', 'title', 'placeholder']) {
    for (const el of shell.querySelectorAll('[' + attr + ']')) bind(el.getAttributeNode(attr));
  }
  const toggle = shell.getElementById('languageToggle');
  const choices = shell.querySelectorAll('#languageMenu [data-language]');
  function apply() {
    document.documentElement.lang = language;
    for (const [node, en, ko] of labels) node.nodeValue = t(en, ko);
    toggle.textContent = t('ENG', '한');
    toggle.setAttribute('aria-description', t('English', '한국어'));
    for (const item of choices)
      item.setAttribute('aria-checked', String(item.dataset.language === language));
  }
  for (const item of choices) {
    item.onclick = () => {
      if (item.dataset.language === language) return;
      setLanguage(item.dataset.language);
      apply();
      refresh();
    };
  }
  apply();
}
