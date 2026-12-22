// Each page starts in English. Switching languages affects only this open editor.
let language = 'en';

function setLanguage(next) {
  if (next !== 'en' && next !== 'ko') return;
  language = next;
}

function t(english, korean) {
  return language === 'ko' ? korean : english;
}

function slidePosition(number, total) {
  return t(`Slide ${number} of ${total}`, `슬라이드 ${number} / ${total}`);
}

export { language, setLanguage, slidePosition, t };
