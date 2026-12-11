function osk() {
  if (document.getElementById('osk')) return;
  const oskElement = document.createElement('div');
  oskElement.id = 'osk';
  document.body.appendChild(oskElement);
  const keysContainer = document.createElement('div');
  keysContainer.id = 'osk-keys';
  oskElement.appendChild(keysContainer);

  let isShift = false;
  let isNumMode = false;
  let isCtrl = false;
  let lastKeyTime = 0;
  let targetEl = null;
  let savedRange = null;
  let savedSel = null;

  function captureSelection() {
    const active = document.activeElement;
    if (!active) return;
    const isEditable = active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable;
    if (!isEditable) return;
    if (oskElement.contains(active)) return;
    targetEl = active;
    if (active.isContentEditable) {
      const sel = window.getSelection();
      if (sel.rangeCount > 0) savedRange = sel.getRangeAt(0).cloneRange();
    } else {
      savedSel = { start: active.selectionStart, end: active.selectionEnd };
    }
  }

  function restoreSelection() {
    if (!targetEl) return false;
    targetEl.focus({ preventScroll: true });
    if (targetEl.isContentEditable && savedRange) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(savedRange);
    } else if (savedSel) {
      targetEl.selectionStart = savedSel.start;
      targetEl.selectionEnd = savedSel.end;
    }
    return true;
  }

  captureSelection();

  document.addEventListener('selectionchange', captureSelection);
  oskElement._selectionHandler = captureSelection;
  oskElement.addEventListener('mousedown', captureSelection, true);

  const controlKeys = ['Num', 'Shift', '', 'Del', '←', 'Enter', 'Ctrl', '↑', '↓'];

  let currentLayout = [
    ['-', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', ',', '.', '←', 'Del', 'Num'],
    ['Shift', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'Enter', "'", '"', '!', '?'],
    ['Ctrl', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '', '‹', '›', '↑', '↓']
  ];

  let numLayout = [
    ['-', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', ',', '.', '←', 'Del', 'Num'],
    ['Shift', '@', '#', '£', '$', '%', '^', '&', '*', '/', 'Enter', ';', ':', '+', '='],
    ['Ctrl', '~', '_', '`', '|', '[', ']', '\\', '', '(', ')', '{', '}']
  ];

  function createKeyboard() {
    keysContainer.innerHTML = '';
    const layout = isNumMode ? numLayout : currentLayout;
    layout.forEach(row => {
      const rowDiv = document.createElement('div');
      rowDiv.className = 'osk-row';

      row.forEach(key => {
        const btn = document.createElement('button');
        let displayKey = key;
        if (isShift && !controlKeys.includes(key)) {
          displayKey = key.toUpperCase();
        }

        btn.textContent = displayKey;
        btn.className = 'osk-key';

        if (key === '') btn.classList.add('osk-space');
        else if (key === 'Shift') btn.classList.add('osk-shift');
        else if (key === 'Enter') btn.classList.add('osk-enter');
        else if (key === '←') btn.classList.add('osk-back');
        else if (key === 'Del') btn.classList.add('osk-del');
        else if (key === 'Ctrl') btn.classList.add('osk-ctrl');
        else if (key === 'Num') btn.classList.add('osk-num');
        else if (controlKeys.includes(key)) btn.classList.add('osk-control');
        if ((key === 'Shift' && isShift) || (key === 'Ctrl' && isCtrl) || (key === 'Num' && isNumMode)) {
          btn.classList.add('active');
        }

        btn.setAttribute('tabindex', '-1');
        btn.addEventListener('mousedown', e => e.preventDefault());

        let pressTimer;
        let repeatTimer;

        btn.addEventListener('mousedown', () => {
          if (['Shift', 'Num'].includes(key)) {
            pressTimer = setTimeout(() => {
              btn.classList.add('locked');
              if (key === 'Shift') window.shiftLocked = true;
              if (key === 'Num') window.numLocked = true;
            }, 320);
            return;
          }

          if (key === '↑' || key === '↓' || /^[a-z]$/i.test(key)) {
            pressTimer = setTimeout(() => {
              if (gesture > 1) return;
              const shiftArrow = key === '↑' || key === '↓';
              if (shiftArrow) isShift = true;
              handleKey(/^[a-z]$/i.test(key) ? key.toUpperCase() : key, btn);
              if (shiftArrow) isShift = false;
              btn.dataset.fired = '1';
            }, 280);
          }
        });

        btn.addEventListener('mouseup', () => {
          clearTimeout(pressTimer);
          clearTimeout(repeatTimer);
          if (gesture > 1 || btn.dataset.fired) {
            delete btn.dataset.fired;
            return;
          }
          const cap = longClick && /^[a-z]$/i.test(key);
          handleKey(cap ? key.toUpperCase() : key, btn);
          if (!['Num', 'Shift', 'Ctrl', '↑', '↓', '‹', '›', 'Del', 'Enter'].includes(key)) setTimeout(captureSelection, 8);
        });

        btn.addEventListener('mouseleave', () => clearTimeout(repeatTimer));

        btn.addEventListener('mousedown', () => {
          if (key !== '←') return;
          const repeat = () => {
            handleKey('←', btn);
            repeatTimer = setTimeout(repeat, 60);
          };
          repeatTimer = setTimeout(repeat, 300);
        });

        rowDiv.appendChild(btn);
      });
      keysContainer.appendChild(rowDiv);
    });
  }

  function handleKey(key, btn) {
    if (!targetEl) return;
    if (!restoreSelection()) return;
    btn.classList.add('highlight');
    setTimeout(() => btn.classList.remove('highlight'), 120);
    lastKeyTime = Date.now();

    if (key === 'Ctrl') {
      isCtrl = !isCtrl;
      createKeyboard();
      return;
    }
    if (key === 'Shift') {
      isShift = !isShift;
      if (!isShift) window.shiftLocked = false;
      createKeyboard();
      return;
    }
    if (key === 'Num') {
      isNumMode = !isNumMode;
      if (!isNumMode) window.numLocked = false;
      createKeyboard();
      return;
    }

    const active = targetEl;
    let char = key;

    if (isCtrl && key.length === 1) {
      const lowerKey = key.toLowerCase();

      if (lowerKey === 'x') {
        document.execCommand('cut');
        isCtrl = false;
        createKeyboard();
        return;
      }

      if (lowerKey === 'c') {
        document.execCommand('copy');
        isCtrl = false;
        createKeyboard();
        return;
      }

      if (lowerKey === 'v') {
        navigator.clipboard
          .readText()
          .then(text => {
            if (text) document.execCommand('insertText', false, text);
          })
          .catch(() => {
            document.execCommand('paste');
          });
        isCtrl = false;
        createKeyboard();
        return;
      }

      const ev = new KeyboardEvent('keydown', { key: lowerKey, ctrlKey: true, bubbles: true });
      active.dispatchEvent(ev);
      isCtrl = false;
      createKeyboard();
      return;
    }

    if (key === '↑' || key === '↓') {
      const ev = new KeyboardEvent('keydown', {
        key: key === '↑' ? 'ArrowUp' : 'ArrowDown',
        code: key === '↑' ? 'ArrowUp' : 'ArrowDown',
        shiftKey: isShift || window.shiftLocked,
        bubbles: true
      });
      active.dispatchEvent(ev);
      if (ev.defaultPrevented) return;
    }

    if (key === '‹' || key === '›' || key === '↑' || key === '↓') {
      if (!restoreSelection()) return;
      const active = targetEl;
      const isCE = active.isContentEditable;
      if (isCE) {
        const sel = window.getSelection();
        if (sel.rangeCount) {
          try {
            const dir = key === '↑' || key === '↓' ? 'line' : 'character';
            const forward = key === '↓' || key === '›';
            sel.modify('move', forward ? 'forward' : 'backward', dir);
          } catch (_) {}
        }
      } else {
        let pos = active.selectionStart ?? 0;
        const len = active.value.length;
        if (key === '‹') pos = Math.max(0, pos - 1);
        else if (key === '›') pos = Math.min(len, pos + 1);
        active.selectionStart = active.selectionEnd = pos;
      }
      captureSelection();
      return;
    }

    if (key === '') char = ' ';
    else if (key === '←') {
      const ev = new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', bubbles: true, cancelable: true });
      active.dispatchEvent(ev);
      captureSelection();
      return;
    } else if (key === 'Del') {
      if (active.isContentEditable) document.execCommand('forwardDelete');
      else {
        let pos = active.selectionStart ?? 0;
        active.value = active.value.slice(0, pos) + active.value.slice(pos + 1);
        active.selectionStart = active.selectionEnd = pos;
      }
      captureSelection();
      return;
    } else if (key === 'Enter') {
      const event = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
      active.dispatchEvent(event);
      captureSelection();
      return;
    } else {
      if (isShift) {
        const shiftMap = { ';': ':', ',': '<', '.': '>', "'": '"', '-': '_', '?': '/', '£': '~' };
        char = shiftMap[key] || key.toUpperCase();
      } else char = key !== key.toLowerCase() ? key : key.toLowerCase();
    }

    if (active.isContentEditable) {
      document.execCommand('insertText', false, char);
    } else {
      let pos = active.selectionStart ?? active.value.length;
      active.value = active.value.slice(0, pos) + char + active.value.slice(active.selectionEnd);
      active.selectionStart = active.selectionEnd = pos + 1;
    }
    captureSelection();

    if ((isShift && !window.shiftLocked) || (isCtrl && !window.ctrlLocked) || (isNumMode && !window.numLocked)) {
      isShift = isCtrl = isNumMode = false;
      window.shiftLocked = window.ctrlLocked = window.numLocked = false;
      setTimeout(createKeyboard);
    }
  }

  if (!oskElement.style.position) oskElement.style.position = 'fixed';

  oskElement.addEventListener('contextmenu', e => e.preventDefault(), true);

  function positionKeyboard() {
    const kbRect = oskElement.getBoundingClientRect();
    const kbHeight = kbRect.height || 220;
    const kbWidth = kbRect.width || 400;
    let left = xPos - kbWidth / 3;
    let top = yPos + 42;
    const clone = document.getElementById('myVoiceInput');
    if (clone) {
      const r = clone.getBoundingClientRect();
      left = Math.max(8, Math.min(r.left, innerWidth - kbWidth - 8));
      top = r.bottom + 12;
    } else if (overBlock) {
      const block = overBlock?.getBoundingClientRect();
      left = block.left + block.width / 2 - kbWidth / 2;
      top = block.bottom + 12;
    }
    top = Math.max(8, Math.min(top, innerHeight - kbHeight - 8));
    oskElement.style.left = left + 'px';
    oskElement.style.top = top + 'px';
  }
  createKeyboard();
  positionKeyboard();
  restoreSelection();
}

function closeOsk() {
  const oskEl = document.getElementById('osk');
  if (oskEl) {
    if (oskEl._selectionHandler) {
      document.removeEventListener('selectionchange', oskEl._selectionHandler);
    }
    if (oskEl._inputHandler) {
      document.removeEventListener('input', oskEl._inputHandler);
    }
    isShift = isCtrl = isNumMode = false;
    window.shiftLocked = window.ctrlLocked = window.numLocked = false;
    oskEl.remove();
    title.blur();
    return 1;
  }
}
