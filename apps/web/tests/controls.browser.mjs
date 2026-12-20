import { getWasm } from '../src/shared/core.ts';
import { appShortcuts } from '../src/shared/preferences/shortcuts.ts';
import { closeSettings, openSettings } from './settings.fixture.mjs';

// Run in Vite: (await import('/tests/controls.browser.mjs')).checkControls()
export async function checkControls() {
  const { AnatomyViewer } = await getWasm(), proto = AnatomyViewer.prototype;
  const canvas = document.querySelector('.model-canvas canvas');
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  assert(canvas && document.querySelector('.model-canvas').getAttribute('aria-busy') === 'false' && !document.querySelector('.model-error'), 'Wait for model loading to finish');
  const frames = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); };
  const send = (type, key, target = canvas, extra = {}) => {
    const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...extra });
    target.dispatchEvent(event); return event.defaultPrevented;
  };
  const calls = [], originals = {};
  let viewer, matrix, inverse;
  const gl = canvas.getContext('webgl2'), originalMatrix = gl.uniformMatrix4fv;
  gl.uniformMatrix4fv = function(...args) {
    originalMatrix.apply(this, args);
    const program = this.getParameter(this.CURRENT_PROGRAM);
    for (const name of ['view_projection', 'inverse_projection']) {
      const location = program && this.getUniformLocation(program, name);
      if (location) {
        const value = this.getUniform(program, location);
        if (name === 'view_projection') matrix = [...value]; else inverse = [...value];
      }
    }
  };
  for (const method of ['pan', 'rotate', 'zoom', 'zoom_at', 'inspect']) {
    originals[method] = proto[method];
    proto[method] = function(...args) { viewer = this; calls.push({ method, args }); return originals[method].apply(this, args); };
  }
  const input = document.createElement('input');
  document.body.append(input);
  try {
    const expected = [
      ['w', 'pan', [0, 0.06]], ['a', 'pan', [-0.06, 0]],
      ['s', 'pan', [0, -0.06]], ['d', 'pan', [0.06, 0]],
      ['ArrowUp', 'rotate', [0, Math.PI / 8]], ['ArrowLeft', 'rotate', [Math.PI / 8, 0]],
      ['ArrowDown', 'rotate', [0, -Math.PI / 8]], ['ArrowRight', 'rotate', [-Math.PI / 8, 0]],
      ['e', 'zoom', [1 / 1.2]], ['q', 'zoom', [1.2]], ['r', 'inspect', ['reset']],
    ];
    assert(!document.querySelector('.controls-guide'), 'Guide must start outside the workspace');
    assert(!document.querySelector('[data-control]'), 'Remove the full control buttons');
    const guide = (await openSettings('guide')).querySelector('.controls-guide');
    const mouse = guide.querySelector('[aria-label="Chuột"]').getBoundingClientRect();
    const hand = guide.querySelector('.guide-hand-camera').getBoundingClientRect();
    assert(mouse.bottom <= hand.top && !guide.querySelector('kbd'), 'Stack mouse and hand instructions and keep shortcuts separate');
    assert(guide.innerText.includes('Shift + kéo') && guide.innerText.includes('Cuộn chuột'), 'Document mouse gestures');
    const shortcuts = await openSettings('shortcuts');
    assert(shortcuts.querySelectorAll('[data-shortcut]').length === expected.length + Object.keys(appShortcuts).length, 'Expose camera and app shortcuts');
    await closeSettings();
    const shell = document.querySelector('.module-page');
    for (const control of [document.querySelector('.explode-control input'), document.querySelector('.folder-toggle'),
      document.querySelector('.catalog-panel .visibility-checkbox input')]) {
      control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      control.focus();
      control.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
      calls.length = 0;
      const checkbox = control.type === 'checkbox';
      assert(send('keydown', 'r', control) === checkbox, 'R must reset from a catalog checkbox while preserving other control shortcuts');
      send('keyup', 'r', control);
      const indicator = control.type === 'checkbox' ? control.nextElementSibling : control;
      assert(getComputedStyle(indicator).outlineStyle === 'none', 'R after a pointer click must not reveal a control outline');
      assert(calls.length === (checkbox ? 1 : 0) && document.activeElement === control, 'Reset must preserve control focus');
      for (const key of ['Tab', 'ArrowRight']) {
        send('keydown', key, control); send('keyup', key, control);
        assert(shell.dataset.focusSource === 'keyboard', 'Keyboard navigation must restore focus indicators');
      }
    }
    for (const [key, method, args] of expected) {
      canvas.focus(); calls.length = 0;
      assert(send('keydown', key), `${key}: prevent page scrolling`);
      await frames();
      assert(calls.length > 0 && calls.every(c => c.method === method), `${key}: keyboard mapping`);
      for (const call of calls) for (let i = 0; i < args.length; i++) {
        const reference = args[i], actual = call.args[i];
        if (method === 'zoom') assert((actual < 1) === (reference < 1), `${key}: zoom direction`);
        else if (typeof reference === 'number') assert(Math.sign(actual) === Math.sign(reference), `${key}: movement direction`);
        else assert(actual === reference, `${key}: reset`);
      }
      assert(!document.querySelector('.controls-info.is-active'), 'Remove key interaction feedback');
      send('keyup', key); await frames(1);
      const stopped = calls.length; await frames(2);
      assert(calls.length === stopped, `${key}: must stop on keyup`);
    }
    calls.length = 0;
    send('keydown', 'w'); send('keydown', 'd'); send('keydown', 'ArrowLeft'); send('keydown', 'r');
    await frames(5); send('keydown', 'r', canvas, { repeat: true });
    assert(calls.filter(c => c.method === 'pan').length >= 4 && calls.filter(c => c.method === 'rotate').length >= 2,
      'Hold camera movement and model rotation together');
    assert(calls.filter(c => c.method === 'inspect').length === 1, 'Reset must not repeat while another key is held');
    window.dispatchEvent(new Event('blur')); await frames(1);
    const stopped = calls.length; await frames(3);
    assert(calls.length === stopped && !document.querySelector('.controls-info.is-active'), 'Blur must release controls');
    input.focus(); calls.length = 0;
    assert(!send('keydown', 'w', input), 'Text input must retain its keys');
    await frames(2); assert(!calls.length, 'Do not move while typing');
    canvas.focus();
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'isComposing']) {
      assert(!send('keydown', 'q', canvas, { [modifier]: true }), 'Preserve shortcuts and IME');
    }
    const treeInput = document.querySelector('.catalog-panel .visibility-checkbox input');
    treeInput.focus(); assert(!send('keydown', 'ArrowDown', treeInput), 'Preserve catalog keyboard navigation');
    canvas.focus(); calls.length = 0;
    const transform = (matrix, point) => {
      const clip = [0, 1, 2, 3].map(row => [...point, 1].reduce((sum, value, col) => sum + matrix[col * 4 + row] * value, 0));
      return clip.slice(0, 3).map(value => value / clip[3]);
    };
    const anchorStays = async (x, y, action) => {
      viewer.render();
      const expected = [2 * x - 1, 1 - 2 * y];
      const point = transform(inverse, [...expected, 0.99]);
      const before = [...matrix];
      await action(); await frames(); viewer.render();
      const actual = transform(matrix, point);
      assert(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 2e-4,
        `Zoom must keep its screen anchor fixed: ${JSON.stringify({ expected, actual, point, call: calls.at(-1) })}`);
      assert(matrix.some((value, i) => Math.abs(value - before[i]) > 1e-5), 'Zoom must change the camera');
    };
    viewer.inspect('reset'); viewer.pan(0.12, -0.08); viewer.rotate(0.2, -0.1);
    const area = canvas.getBoundingClientRect();
    const frame = document.querySelector('.model-focus-frame').getBoundingClientRect();
    for (const [x, y, deltaY, deltaMode, ctrlKey = false] of [[0.3, 0.35, -100, 0], [0.7, 0.65, 6, 1], [0.5, 0.4, -0.1, 2],
      [0.4, 0.6, -100 * Math.log(1.2), 0, true], [0.6, 0.4, 100 * Math.log(1.2), 0, true]]) {
      const event = new WheelEvent('wheel', {
        clientX: frame.left + x * frame.width, clientY: frame.top + y * frame.height,
        deltaY, deltaMode, ctrlKey, bubbles: true, cancelable: true,
      });
      const cursorX = (event.clientX - area.left) / area.width, cursorY = (event.clientY - area.top) / area.height;
      await anchorStays(cursorX, cursorY, () => canvas.dispatchEvent(event));
      const call = calls.findLast(c => c.method === 'zoom_at');
      assert(call && Math.abs(call.args[0] - cursorX) < 1e-6 && Math.abs(call.args[1] - cursorY) < 1e-6,
        'Wheel must pass canvas-relative cursor coordinates');
      assert((call.args[2] < 1) === (deltaY < 0), 'Preserve wheel zoom direction');
      assert(event.defaultPrevented, 'Wheel and pinch must not magnify the page');
      if (ctrlKey) assert(Math.abs(call.args[2] - Math.exp(deltaY / 100)) < 1e-6, 'Pinch must preserve gesture scale');
    }
    for (const key of ['e', 'q']) await anchorStays(0.5, 0.5, async () => {
      send('keydown', key); await frames(4); send('keyup', key);
    });
    const matches = Object.getOwnPropertyDescriptor(MediaQueryList.prototype, 'matches');
    let reduced = false;
    Object.defineProperty(MediaQueryList.prototype, 'matches', { configurable: true,
      get() { return this.media === '(prefers-reduced-motion: reduce)' ? reduced : matches.get.call(this); } });
    const snapshot = () => { viewer.render(); return JSON.stringify(matrix); };
    const resetKey = () => { send('keydown', 'r'); send('keyup', 'r'); };
    try {
      const slider = document.querySelector('.explode-control input');
      for (const amount of [0,30]) {
        reduced = false;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,String(amount));
        slider.dispatchEvent(new Event('input',{ bubbles: true })); await frames();
        viewer.finish_explosion(); viewer.inspect('reset');
        const goal = snapshot(), selected = viewer.selected_id(), visible = viewer.visible_count();
        viewer.pan(0.14,-0.08); viewer.rotate(0.5,-0.2); viewer.zoom(0.7);
        const before = snapshot();
        resetKey();
        assert(snapshot() === before, `R must start from the displayed camera without jumping at ${amount}%`);
        await frames(2);
        const intermediate = snapshot();
        assert(intermediate !== before && intermediate !== goal, 'R must render intermediate camera positions');
        resetKey();
        assert(snapshot() === intermediate, 'Pressing R again must continue from the displayed position');
        for (let i = 0; i < 120 && snapshot() !== goal; i++) await frames(1);
        assert(snapshot() === goal, 'The render loop must finish reset at the exact original destination');
        assert(viewer.selected_id() === selected && viewer.visible_count() === visible && slider.value === String(amount),
          'R must preserve selection, visibility and separation');
        viewer.pan(0.12,-0.06); resetKey(); await frames(2);
        viewer.pan(0.02,-0.01); const manual = snapshot(); await frames(3);
        assert(snapshot() === manual, 'Manual movement must interrupt the reset animation');
        reduced = true; resetKey();
        assert(snapshot() === goal, 'Reduced motion must reset immediately');
      }
      for (const time of [NaN,Infinity,-1]) {
        const before = snapshot(); let rejected = false;
        try { viewer.inspect('reset',time); } catch { rejected = true; }
        assert(rejected && snapshot() === before, 'Reject invalid reset timestamps before changing the camera');
      }
    } finally { Object.defineProperty(MediaQueryList.prototype, 'matches', matches); }
    assert(canvas.getContext('webgl2').getError() === 0, 'No WebGL errors after keyboard and wheel interactions');
    return { mappings: expected.length, guide: true, twoColumns: true, noKeyFeedback: true, hold: true, simultaneous: true, resetOnce: true, blur: true, typing: true, shortcuts: true, mouseWheel: true, pointerAnchor: true, keyboardCenter: true,
      smoothReset: true, repeatedReset: true, resetSettles: true, resetInterrupt: true, reducedMotionReset: true, explodedReset: true };
  } finally {
    window.dispatchEvent(new Event('blur'));
    for (const [method, original] of Object.entries(originals)) proto[method] = original;
    gl.uniformMatrix4fv = originalMatrix;
    input.remove(); send('keydown', 'r'); send('keyup', 'r');
  }
}

export async function checkPointerBounds() {
  const { AnatomyViewer } = await getWasm(), proto = AnatomyViewer.prototype;
  const canvas = document.querySelector('.model-canvas canvas');
  const frame = document.querySelector('.model-focus-frame').getBoundingClientRect();
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const inside = { clientX: frame.left + frame.width / 2, clientY: frame.top + frame.height / 2 };
  const outside = [
    { clientX: frame.left - 1, clientY: inside.clientY },
    { clientX: frame.right, clientY: inside.clientY },
    { clientX: inside.clientX, clientY: frame.top - 1 },
    { clientX: inside.clientX, clientY: frame.bottom },
  ];
  const pointer = (type, point, extra = {}) => canvas.dispatchEvent(new PointerEvent(type,
    { pointerId: 1, pointerType: 'mouse', bubbles: true, ...point, ...extra }));
  const wheel = point => {
    const event = new WheelEvent('wheel', { ...point, deltaY: -100, bubbles: true, cancelable: true });
    canvas.dispatchEvent(event); return event.defaultPrevented;
  };
  const calls = [], originals = {}, captures = new Set();
  const capture = canvas.setPointerCapture, release = canvas.releasePointerCapture, has = canvas.hasPointerCapture;
  canvas.setPointerCapture = id => captures.add(id);
  canvas.releasePointerCapture = id => captures.delete(id);
  canvas.hasPointerCapture = id => captures.has(id);
  for (const method of ['pick', 'rotate', 'pan', 'zoom', 'zoom_at']) {
    originals[method] = proto[method];
    proto[method] = function(...args) { calls.push(method); return method === 'pick' ? '' : originals[method].apply(this,args); };
  }
  try {
    for (const point of [inside, ...outside]) {
      calls.length = 0;
      pointer('pointerdown', point, { buttons: 1 });
      pointer('pointermove', { ...point, clientX: point.clientX + 10 }, { buttons: 1 });
      pointer('pointerup', point);
      assert(calls.includes('rotate'), 'Rotate anywhere on the canvas, including outside the focus frame');
      calls.length = 0;
      pointer('pointerdown', point, { button: 2, buttons: 2 });
      pointer('pointermove', { ...point, clientY: point.clientY + 10 }, { button: -1, buttons: 2 });
      pointer('pointerup', point, { button: 2 });
      assert(calls.includes('pan'), 'Pan anywhere on the canvas');
      const menu = new MouseEvent('contextmenu', { ...point, button: 2, bubbles: true, cancelable: true });
      canvas.dispatchEvent(menu);
      assert(menu.defaultPrevented, 'Avoid opening the native menu after a camera pan');
      const nativeMenu = new MouseEvent('contextmenu', { ...point, button: 2, shiftKey: true, bubbles: true, cancelable: true });
      canvas.dispatchEvent(nativeMenu);
      assert(nativeMenu.defaultPrevented, 'Shift-right-click must also keep the canvas free of browser menus');
      calls.length = 0;
      assert(wheel(point) && calls.includes('zoom_at'), 'Zoom anywhere on the canvas');
      pointer('pointerdown', point, { buttons: 1 }); pointer('pointerup', point);
      assert(calls.includes('pick'), 'Select outside the focus frame too');
      calls.length = 0;
      pointer('pointermove', point);
      await new Promise(resolve => setTimeout(resolve, 120));
      assert(calls.includes('pick'), 'Hover outside the focus frame too');
    }
    calls.length = 0;
    pointer('pointerdown', inside, { buttons: 1 });
    pointer('pointermove', outside[1], { buttons: 1 });
    assert(captures.size && calls.includes('rotate'), 'Keep dragging across the focus frame boundary');
    const count = calls.length;
    pointer('pointermove', { ...inside, clientX: inside.clientX + 20 }, { buttons: 1 });
    pointer('pointerup', inside);
    assert(calls.length > count, 'Crossing back must continue the same gesture');
    calls.length = 0;
    pointer('pointermove', inside); pointer('pointerleave', outside[0]);
    await new Promise(resolve => setTimeout(resolve, 120));
    assert(!calls.includes('pick'), 'Leaving the canvas must cancel pending hover picking');
    return { fullCanvasInteraction: true, dragAcrossFrame: true, canvasLeaveCancelsHover: true, canvasContextMenuSuppressed: true };
  } finally {
    pointer('pointercancel', inside); pointer('pointerleave', outside[0]);
    canvas.setPointerCapture = capture; canvas.releasePointerCapture = release; canvas.hasPointerCapture = has;
    for (const [method, original] of Object.entries(originals)) proto[method] = original;
    for (const back = document.querySelector('.app-menu-history .history-back'); !back.disabled;) { back.click(); await new Promise(requestAnimationFrame); }
  }
}

export async function checkHudCentering() {
  const { AnatomyViewer } = await getWasm(), proto = AnatomyViewer.prototype;
  const originalCenter = proto.center;
  const originalAdvance = proto.advance_camera;
  let cameraMoving = false, cameraDone;
  proto.advance_camera = function(...args) {
    cameraMoving = originalAdvance.apply(this,args);
    if (!cameraMoving) { cameraDone?.(); cameraDone = undefined; }
    return cameraMoving;
  };
  const gl = document.querySelector('.model-canvas canvas').getContext('webgl2');
  const originalMatrix = gl.uniformMatrix4fv;
  let viewMatrix, beforeExpand;
  gl.uniformMatrix4fv = function(...args) {
    const result = originalMatrix.apply(this,args);
    const program = this.getParameter(this.CURRENT_PROGRAM);
    const location = program && this.getUniformLocation(program,'view_projection');
    if (location) viewMatrix = JSON.stringify([...this.getUniform(program,location)]);
    return result;
  };
  let center, calls = 0;
  proto.center = function(...args) { center = args; calls++; return originalCenter.apply(this,args); };
  const panel = document.querySelector('.information-panel');
  const readerToggle = panel.querySelector('.information-width-toggle');
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const settleCamera = async () => {
    if (cameraMoving) await new Promise((resolve,reject) => {
      const timeout = setTimeout(() => { cameraDone = undefined; reject(Error('Camera transition did not finish')); },3000);
      cameraDone = () => { clearTimeout(timeout); resolve(); };
    });
    await frames();
  };
  const states = [];
  try {
    if (panel.classList.contains('reader-expanded')) {
      readerToggle.click(); await frames();
      await settleCamera();
    }
    const collapsedWidth = panel.getBoundingClientRect().width;
    document.querySelector('.folder-row .tree-name').click(); await frames();
    for (let i = 0; i < 12 && document.querySelectorAll('.part-row .tree-name').length < 2; i++) {
      document.querySelector('.folder-toggle[aria-expanded="false"]').click(); await frames();
    }
    const parts = [...document.querySelectorAll('.part-row .tree-name')].slice(0,2);
    assert(parts.length === 2, 'Find two anatomical structures to check selection changes');
    let before = calls;
    for (const part of parts) { part.click(); await frames(); }
    assert(calls === before, 'Normal information view must not recenter when the selection changes');
    assert(readerToggle && !readerToggle.disabled,
      'Keep reading controls visible and enabled for ordinary structures');
    let movingPart;
    const enableReading = async part => {
      part.click(); await frames();
      const canvas = document.querySelector('.model-canvas canvas');
      const id = part.closest('[data-structure-id]').dataset.structureId;
      const pick = proto.pick, capture = canvas.setPointerCapture;
      const bounds = canvas.getBoundingClientRect();
      const point = { pointerId: 999, pointerType: 'mouse', button: 0,
        clientX: bounds.left + bounds.width / 2, clientY: bounds.top + bounds.height / 2, bubbles: true };
      try {
        proto.pick = function() { this.select(id); return id; };
        canvas.setPointerCapture = () => {};
        canvas.dispatchEvent(new PointerEvent('pointerdown', { ...point, buttons: 1 }));
        await new Promise(resolve => setTimeout(resolve, 1100));
        canvas.dispatchEvent(new PointerEvent('pointerup', point)); await frames();
        assert(canvas.dataset.moving === 'true', 'Holding a structure enables reading');
        movingPart = part;
      } finally {
        canvas.dispatchEvent(new PointerEvent('pointercancel', point));
        proto.pick = pick; canvas.setPointerCapture = capture;
      }
    };
    await enableReading(parts[1]);
    for (const expanded of [true, false, true, false]) {
      before = calls;
      if (expanded) beforeExpand = viewMatrix;
      readerToggle.click();
      await frames();
      await Promise.all(panel.getAnimations().map(animation => animation.finished.catch(() => {})));
      await frames();
      await settleCamera();
      assert(panel.classList.contains('reader-expanded') === expanded, 'Toggle the real information panel state');
      const panelBounds = panel.getBoundingClientRect();
      if (panelBounds.width) {
        const tab = readerToggle.getBoundingClientRect();
        const centerY = tab.top + tab.height / 2;
        assert(tab.left < panelBounds.left && Math.abs(tab.right - panelBounds.left) <= 2
          && Math.abs(centerY - (panelBounds.top + panelBounds.height / 2)) <= 1
          && readerToggle.contains(document.elementFromPoint(tab.left + tab.width / 2, centerY)),
          'The reader toggle stays clickable at the center of the left edge');
      }
      assert(expanded ? calls > before : calls === before,
        'Automatic centering must run only while the information panel is expanded');
      if (!expanded) assert(beforeExpand && viewMatrix === beforeExpand,
        'Closing the expanded information panel must redraw the exact camera from before opening');
      before = calls;
      const next = parts.find(part => part !== movingPart);
      next.click(); await frames();
      await settleCamera();
      assert(calls === before && !panel.classList.contains('reader-expanded') && !readerToggle.disabled,
        'Selecting an ordinary structure must close reading without recentering');
      if (expanded) {
        await enableReading(next); await settleCamera(); beforeExpand = viewMatrix;
        readerToggle.click(); await frames();
        await Promise.all(panel.getAnimations().map(animation => animation.finished.catch(() => {})));
        await settleCamera();
        assert(calls > before, 'Reopening reading for a separated structure must center it');
      }
      const desktop = matchMedia('(min-width: 1141px)').matches;
      if (!desktop) {
        document.querySelector('.explode-control').scrollIntoView({ block: 'center' });
        await frames();
      }
      const area = document.querySelector('.model-canvas').getBoundingClientRect();
      const left = desktop ? document.querySelector('.catalog-panel').getBoundingClientRect().right : area.left;
      const right = desktop ? panel.getBoundingClientRect().left : area.right;
      const expected = (left + right) / 2;
      const hud = document.querySelector('.model-hud').getBoundingClientRect();
      if (expanded) {
        assert(center && Math.abs(area.left + center[0] * area.width - expected) < 1,
        `Center the anatomy in the same remaining 3D area as the controls: ${JSON.stringify({center,expected,area:area.toJSON()})}`);
        assert(Math.abs(area.top + center[1] * area.height - (area.top + 110 + hud.top - 12) / 2) < 1,
        'Center the anatomy above the HUD and below the page heading');
      }
      for (const selector of ['.explode-control']) {
        const control = document.querySelector(selector), bounds = control.getBoundingClientRect();
        assert(Math.abs(bounds.x + bounds.width / 2 - expected) < 1, 'Center controls in the remaining 3D area');
        assert(bounds.left >= left && bounds.right <= right, 'Keep controls outside both panels');
        assert(control.contains(document.elementFromPoint(expected, bounds.y + bounds.height / 2)),
          'Expanded information must not cover the controls');
      }
      assert(document.querySelector('.explode-control').getBoundingClientRect().width >= 179,
        'Keep the slider usable on narrow desktop layouts');
      if (desktop && expanded) assert(panel.getBoundingClientRect().width >= collapsedWidth,
        'Expanding the reader must not shrink it');
      states.push({ expanded, center: expected });
    }
    return { viewport: innerWidth, centeredAndClickable: true, expandedOnlyFocus: true,
      normalSelectionKeepsView: true, closeRestoresCamera: true, states };
  } finally {
    if (panel.classList.contains('reader-expanded')) {
      readerToggle.click(); await frames();
      await settleCamera();
    }
    document.querySelector('canvas').focus();
    document.querySelector('canvas').dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
    proto.center = originalCenter;
    proto.advance_camera = originalAdvance;
    gl.uniformMatrix4fv = originalMatrix;
  }
}
