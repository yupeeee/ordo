import { outputLength } from './citations/references.js';
import { buildPositions } from './deck/derive.js';
import { deck } from './deck/model.js';
import { $, elem, icon, isPresenting } from './editor/dom.js';
import { slidePosition, t } from './editor/language.js';
import { closeOutline } from './editor/outline.js';
import { outputIndex, selectOutput, syncReferenceView } from './editor/references.js';
import { isReady } from './editor/status.js';
import { closePop } from './editor/toolbar.js';
import { drag, setTrayMobile } from './editor/tree.js';
import { paintOutput } from './render/references.js';

function updatePresentationLabels() {
  const controls = $('presentation').querySelector('.showControls');
  controls.setAttribute('aria-label', t('Slide show controls', '슬라이드 쇼 컨트롤'));
  const label = (button, text) => {
    button.title = text;
    button.setAttribute('aria-label', text);
  };
  label($('showBack'), t('Previous slide', '이전 슬라이드'));
  label($('showNext'), t('Next slide', '다음 슬라이드'));
  const exit = $('showExit');
  label(exit, t('Exit presentation', '발표 종료'));
  exit.querySelector('span').textContent = t('Exit', '종료');
}

function initPresentation() {
  const stage = $('presentation'),
    start = $('present');
  const canvas = elem('div', 'showCanvas'),
    controls = elem('div', 'showControls');
  const count = elem('span', 'showCount');
  canvas.setAttribute('role', 'group');
  count.setAttribute('aria-live', 'polite');
  controls.setAttribute('role', 'group');
  const button = (id, symbol) => {
    const b = elem('button');
    b.id = id;
    b.type = 'button';
    b.append(icon(symbol));
    return b;
  };
  const back = button('showBack', 'left'),
    next = button('showNext', 'right');
  const exit = button('showExit', 'x');
  exit.append(elem('span'));
  controls.append(back, count, next, exit);
  stage.append(canvas, controls);
  updatePresentationLabels();
  let current = 0,
    native = false,
    hideTimer,
    press = null,
    hover = false,
    keys = false,
    swiped = false;
  const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
  const focus = (el) => el.focus({ preventScroll: true });
  const linkSelector = 'a.citationLink[href]';
  const citation = (e) => e.target?.closest?.(linkSelector);
  function fit() {
    if (!isPresenting()) return;
    const ratio = deck.settings.ratio === '4:3' ? 4 / 3 : 16 / 9;
    const w = Math.min(stage.clientWidth, stage.clientHeight * ratio);
    canvas.style.width = w + 'px';
    canvas.style.height = w / ratio + 'px';
    if (canvas.firstElementChild)
      canvas.firstElementChild.style.transform = 'scale(' + w / 960 + ')';
  }
  function hideControls() {
    clearTimeout(hideTimer);
    if (controls.contains(document.activeElement)) focus(stage);
    stage.classList.remove('showTools');
    controls.inert = true;
    keys = hover = false;
  }
  function reveal() {
    clearTimeout(hideTimer);
    controls.inert = false;
    stage.classList.add('showTools');
    if (!hover && !keys) hideTimer = setTimeout(hideControls, 2200);
  }
  function display(index) {
    current = Math.max(0, Math.min(index, outputLength() - 1));
    if (canvas.contains(document.activeElement)) focus(stage);
    paintOutput(canvas, current, 'show');
    canvas.setAttribute('aria-label', slidePosition(current + 1, outputLength()));
    count.textContent = current + 1 + ' / ' + outputLength();
    back.disabled = current === 0;
    next.disabled = current === outputLength() - 1;
  }
  function leaveNative() {
    if (fullscreen() !== stage) return;
    const close = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      close?.call(document)?.catch(() => {});
    } catch {}
  }
  function finish() {
    if (!isPresenting()) return;
    native = false;
    leaveNative();
    hideControls();
    press = null;
    stage.hidden = true;
    document.documentElement.classList.remove('presenting');
    $('app').inert = false;
    canvas.replaceChildren();
    selectOutput(current);
    focus(start);
  }
  // Escape or the browser's own fullscreen controls may exit without a key event.
  function changedScreen() {
    if (fullscreen() === stage) {
      if (!isPresenting()) return leaveNative();
      native = true;
    } else if (native) return finish();
    fit();
  }
  function begin(first) {
    if (!isReady || isPresenting() || document.querySelector('dialog[open]') || drag?.active)
      return;
    if (typeof closeOutline === 'function') closeOutline();
    setTrayMobile(false);
    closePop();
    $('snack').hidden = true;
    stage.hidden = false;
    native = false;
    swiped = false;
    document.documentElement.classList.add('presenting');
    $('app').inert = true;
    focus(stage);
    hideControls();
    // Request while the initiating click or keystroke still grants activation.
    // A denied or unsupported request leaves the same slide show filling the tab.
    const request = stage.requestFullscreen || stage.webkitRequestFullscreen;
    if (request)
      try {
        const result = request.call(stage, { navigationUI: 'hide' });
        result?.then(changedScreen).catch(() => fit());
      } catch {}
    buildPositions();
    syncReferenceView();
    fit();
    display(first ? 0 : outputIndex());
    if (matchMedia('(pointer:coarse)').matches) reveal();
  }
  start.onclick = (e) => begin(!e.shiftKey);
  $('fromBeginning').onclick = () => begin(true);
  $('fromCurrent').onclick = $('showCurrent').onclick = () => begin(false);
  start.setAttribute('aria-keyshortcuts', 'F5');
  const activated = (action) => (e) => {
    e.stopPropagation();
    if (!keys) focus(stage);
    action();
    if (isPresenting()) reveal();
  };
  back.onclick = activated(() => display(current - 1));
  next.onclick = activated(() => display(current + 1));
  exit.onclick = activated(finish);
  document.addEventListener('fullscreenchange', changedScreen);
  document.addEventListener('webkitfullscreenchange', changedScreen);
  document.fonts.addEventListener('loadingdone', () => {
    if (isPresenting()) display(current);
  });
  new ResizeObserver(fit).observe(stage);
  window.addEventListener('resize', fit);
  window.addEventListener(
    'keydown',
    (e) => {
      if (!isPresenting()) {
        if (
          e.key === 'F5' &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.isComposing &&
          !document.querySelector('dialog[open]')
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) begin(!e.shiftKey);
        }
        return;
      }
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        finish();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) {
        if (['s', 'o', 'p', 'z', 'y'].includes(e.key.toLowerCase())) e.preventDefault();
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        keys = true;
        reveal();
        const choices = [...canvas.querySelectorAll(linkSelector), back, next, exit].filter(
          (b) => !b.disabled,
        );
        const pos = choices.indexOf(document.activeElement);
        focus(
          choices[
            pos < 0
              ? e.shiftKey
                ? choices.length - 1
                : 0
              : (pos + (e.shiftKey ? -1 : 1) + choices.length) % choices.length
          ],
        );
        return;
      }
      if (citation(e) && (e.key === 'Enter' || e.key === ' ')) {
        if (e.repeat || e.key === ' ') e.preventDefault();
        if (!e.repeat && e.key === ' ') citation(e).click();
        return;
      }
      if (keys && controls.contains(e.target) && (e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      if (e.repeat && ['Enter', ' '].includes(e.key)) return;
      if ((e.key === 'ArrowRight' || e.key === 'Enter') && current === outputLength() - 1)
        return finish();
      let target = current;
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case 'Enter':
        case ' ':
          target++;
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
        case 'Backspace':
          target--;
          break;
        case 'Home':
          target = 0;
          break;
        case 'End':
          target = outputLength() - 1;
          break;
        default:
          return;
      }
      hideControls();
      display(target);
    },
    true,
  );
  controls.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') {
      hover = true;
      reveal();
    }
  });
  controls.addEventListener('pointerleave', () => {
    hover = false;
    if (stage.classList.contains('showTools')) reveal();
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !keys && (e.movementX || e.movementY)) reveal();
  });
  stage.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    keys = false;
    press = null;
    swiped = false;
    if (controls.contains(e.target) || citation(e)) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
  });
  stage.addEventListener('pointercancel', () => {
    press = null;
    swiped = true;
  });
  stage.addEventListener('pointerup', (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (citation(e)) {
      press = null;
      swiped = true;
      return;
    }
    const dx = e.clientX - press.x,
      dy = e.clientY - press.y;
    swiped = Math.hypot(dx, dy) > 12;
    if (!press.touch) return;
    if (swiped) {
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
        hideControls();
        display(current + (dx < 0 ? 1 : -1));
      }
    } else {
      const part = (e.clientX - stage.getBoundingClientRect().left) / stage.clientWidth;
      if (part > 0.33 && part < 0.67) {
        if (stage.classList.contains('showTools')) hideControls();
        else reveal();
      } else {
        hideControls();
        display(current + (part <= 0.33 ? -1 : 1));
      }
    }
    // A tap can fire a second click after the pointer event.
    press = null;
    swiped = true;
  });
  stage.addEventListener('click', (e) => {
    if (citation(e)) {
      // Preserve native link navigation and let the next presenter key advance.
      if (e.detail) focus(stage);
      return;
    }
    if (swiped || controls.contains(e.target) || e.button !== 0) return;
    press = null;
    hideControls();
    display(current + 1);
  });
}

export { initPresentation, updatePresentationLabels };
