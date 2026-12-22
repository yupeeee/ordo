import { canClearSlide, clearedSlide, supportsClearSlide } from '../deck/clear.js';
import { activeSlide, deck } from '../deck/model.js';
import { $, toast } from './dom.js';
import { t } from './language.js';
import { activeReference } from './references.js';
import { selectSlide } from './session.js';
import { treeTarget } from './tree.js';

// A generated References page leaves deck.active on the previous authored
// slide. Never use that index as the target of an action on a generated page.
function currentTarget() {
  if (activeReference >= 0 || treeTarget) return null;
  const slide = activeSlide();
  return supportsClearSlide(slide) ? slide : null;
}

function updateClearSlide() {
  const slide = currentTarget();
  const button = $('clearSlide');
  button.hidden = !slide;
  button.disabled = !canClearSlide(slide);
  if (!slide) return;
  button.title =
    {
      title: t(
        'Clear the title and presenter details on this slide',
        '이 슬라이드의 제목과 발표자 정보를 지웁니다.',
      ),
      table: t(
        'Clear all cells, including hidden values, and the caption. Keep the table size.',
        '숨겨진 값을 포함해 모든 셀의 내용과 캡션을 지웁니다. 표 크기는 유지됩니다.',
      ),
      figure: t(
        'Clear the image and text on this slide',
        '이 슬라이드의 이미지와 텍스트를 지웁니다.',
      ),
      pair: t(
        'Clear all images, labels and captions on this slide, including hidden figures',
        '숨겨진 그림을 포함해 이 슬라이드의 모든 이미지, 라벨, 캡션을 지웁니다.',
      ),
    }[slide.id] ||
    t(
      'Clear all content on this slide. Keep the layout and linked heading.',
      '이 슬라이드의 내용을 모두 지웁니다. 레이아웃과 연결된 제목은 유지됩니다.',
    );
}

function initClearSlide() {
  $('clearSlide').onclick = (event) => {
    if ($('fields').hidden) return;
    const slide = currentTarget();
    const blank = clearedSlide(slide);
    if (!blank) return;

    deck.slides[deck.active] = blank;
    // Rebuild dependent numbering and references, and record one history step.
    selectSlide(deck.active, true);
    const number = deck.active + 1;
    toast(t(`Slide ${number} cleared`, `${number}번 슬라이드의 내용을 지웠습니다.`), { undo: true });

    // Give keyboard users a starting point. Avoid opening a phone keyboard
    // or moving the viewport just because the user tapped Clear all.
    if (event.detail === 0) {
      const first = $('fields').querySelector(
        '.fileLaunch, .tableCell, input[type=text][data-key], textarea[data-key]',
      );
      first?.focus({ preventScroll: true });
    }
  };
}

export { initClearSlide, updateClearSlide };
