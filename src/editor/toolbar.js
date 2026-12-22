import { accents, deck, defaultAccent } from '../deck/model.js';
import { $, elem } from './dom.js';
import { t } from './language.js';
import { previewSize, repaint, resizeSmall } from './preview.js';
import { changed } from './session.js';
import { showSlide } from './tree.js';
import { adjustMarks } from '../text/ranges.js';

function closePop() {
  closeActionMenus();
  $('colors').hidden = true;
  $('chooseColor').setAttribute('aria-expanded', 'false');
}
function showColors() {
  closePop();
  $('colors').hidden = false;
  $('chooseColor').setAttribute('aria-expanded', 'true');
}

const shades = {
  Cherry: '체리',
  'Electric blue': '일렉트릭 블루',
  Violet: '보라',
  Magenta: '마젠타',
  Emerald: '에메랄드',
  Azure: '하늘색',
};

function updateColor() {
  const shade = deck.settings.accent;
  const root = document.documentElement;
  root.style.setProperty('--accent', accents[shade]);
  root.style.setProperty('--slide-ink', shade === defaultAccent ? 'var(--ink)' : '#101014');
  const label = t('Accent color', '강조색');
  const name = t(shade, shades[shade]);
  $('chooseColor').title = label + ' · ' + name;
  $('chooseColor').setAttribute('aria-label', label + ', ' + name);
  for (const b of $('colors').children) {
    b.querySelector('.colorName').textContent = t(b.dataset.color, shades[b.dataset.color]);
    b.setAttribute('aria-pressed', String(b.dataset.color === shade));
  }
}

function refreshGlobal() {
  applyRatio();
  $('footer').value = deck.settings.footer;
  updateColor();
}

function applyRatio() {
  const standard = deck.settings.ratio === '4:3';
  document.documentElement.style.setProperty('--format', standard ? '4 / 3' : '16 / 9');
  for (const button of $('ratioChoice').children)
    button.setAttribute('aria-pressed', String(button.dataset.ratio === deck.settings.ratio));
}

function initToolbar() {
  $('chooseColor').onclick = () => {
    if ($('colors').hidden) showColors();
    else closePop();
  };
  $('colorWrap').addEventListener('keydown', (e) => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    showColors();
    const choices = Array.from($('colors').children);
    let j = choices.indexOf(document.activeElement);
    if (j === -1) j = choices.findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    else j += e.key === 'ArrowUp' ? -1 : 1;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = choices.length - 1;
    choices[(j + choices.length) % choices.length].focus();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.popwrap')) closePop();
  });
  document.addEventListener('focusin', (e) => {
    if (!e.target.closest('.popwrap')) closePop();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('colors').hidden) {
      closePop();
      $('chooseColor').focus();
    }
  });

  for (let [name, code] of Object.entries(accents)) {
    const btn = elem('button'),
      dot = elem('span', 'dot');
    dot.style.background = code;
    btn.dataset.color = name;
    btn.append(dot, elem('span', 'colorName'));
    $('colors').appendChild(btn);
    btn.onclick = () => {
      if (deck.settings.accent !== name) {
        deck.settings.accent = name;
        updateColor();
        changed(true);
        repaint(true);
      }
      closePop();
      $('chooseColor').focus();
    };
  }

  $('footer').addEventListener('input', (e) => {
    adjustMarks(deck.settings, 'footer', deck.settings.footer, e.target.value);
    deck.settings.footer = e.target.value;
    repaint(true);
    changed(false);
  });

  for (const button of $('ratioChoice').children)
    button.onclick = () => {
      if (deck.settings.ratio === button.dataset.ratio) return;
      deck.settings.ratio = button.dataset.ratio;
      applyRatio();
      previewSize();
      repaint(true);
      changed(true);
      requestAnimationFrame(() => {
        resizeSmall();
        showSlide(deck.active);
      });
    };
}

// Keep menu commands separate from their triggers so Save and Present continue
// to run synchronously inside the user's click, including on touch screens.
function closeActionMenus() {
  for (const toggle of document.querySelectorAll('.bar .actionToggle[aria-expanded=true]')) {
    $(toggle.getAttribute('aria-controls')).hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }
}

function initMenus() {
  if (/Mac|iPhone|iPad/.test(navigator.platform)) {
    $('saveMenuItem').querySelector('kbd').textContent = '⌘S';
    $('saveAs').querySelector('kbd').textContent = '⇧⌘S';
    $('fromCurrent').querySelector('kbd').textContent = '⇧F5';
  }
  const focus = (el) => el.focus({ preventScroll: true });
  for (const toggle of document.querySelectorAll('.bar .actionToggle')) {
    const group = toggle.closest('.popwrap'),
      menu = $(toggle.getAttribute('aria-controls'));
    const items = Array.from(menu.querySelectorAll('button'));
    function show(i) {
      closePop();
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      focus(items[i]);
    }
    toggle.onclick = () => {
      if (menu.hidden) {
        const selected = items.findIndex((item) => item.getAttribute('aria-checked') === 'true');
        show(Math.max(0, selected));
      } else {
        closeActionMenus();
        focus(toggle);
      }
    };
    for (const event of ['pointerdown', 'focusin'])
      group.addEventListener(event, (e) => {
        if (!menu.contains(e.target) && !toggle.contains(e.target)) closePop();
        else if (menu.hidden) closePop();
      });
    // Restore focus before executing the command. Dialogs can then return to
    // a visible button after downloading a file or cancelling a save.
    menu.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('button')) {
          closeActionMenus();
          focus(toggle);
        }
      },
      true,
    );
    group.addEventListener('keydown', (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey) return;
      const key = e.key,
        step = key === 'ArrowUp' ? -1 : 1;
      if (
        key === 'ArrowUp' ||
        key === 'ArrowDown' ||
        (!menu.hidden && ['Home', 'End'].includes(key))
      ) {
        e.preventDefault();
        const pos = items.indexOf(document.activeElement);
        let i =
          pos < 0
            ? step === 1
              ? 0
              : items.length - 1
            : (pos + step + items.length) % items.length;
        if (key === 'Home') i = 0;
        if (key === 'End') i = items.length - 1;
        if (menu.hidden) show(i);
        else focus(items[i]);
      } else if (!menu.hidden && (key === 'Tab' || key === 'Escape')) {
        if (key === 'Escape') e.preventDefault();
        closeActionMenus();
        focus(toggle);
      } else if (!menu.hidden && (key === 'Backspace' || key === 'Delete')) {
        e.preventDefault();
      }
    });
  }
}

export { closePop, initMenus, initToolbar, refreshGlobal };
