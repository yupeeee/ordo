import { t } from '../editor/language.js';

const catalog = {},
  order = [];

const koreanNames = {
  title: '제목',
  outline: '목차',
  section: '섹션',
  text: '목록',
  columns: '단 나누기',
  statement: '핵심 문장',
  equation: '수식',
  table: '표',
  figure: '그림과 텍스트',
  pair: '그림 모음',
};

function layoutName(id) {
  const { name } = catalog[id];
  return t(name, koreanNames[id] || name);
}

function createSlide(id) {
  return catalog[id].create();
}

export { catalog, createSlide, layoutName, order };
