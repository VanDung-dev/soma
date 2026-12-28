import { withDeadline } from '../wait.mjs';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

export async function checkModuleNavigation() {
  const { App } = await import('/src/app.tsx');
  const { getContent } = await import('/src/shared/core.ts');
  const catalog = (await getContent()).get_catalog();
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const originalTauri = Object.getOwnPropertyDescriptor(window, 'isTauri');
  const originalInternals = Object.getOwnPropertyDescriptor(window, '__TAURI_INTERNALS__');
  const originalTitle = document.title;
  const originalUrl = location.href;
  assert(['/', '/home', '/home/'].includes(location.pathname), 'Start the navigation probe on Home');
  let catalogCalls = 0;
  const openedDocuments = [];
  try {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {
      invoke: async (command, args) => {
        if (command === 'open_attribution') {
          openedDocuments.push(args.path);
          return;
        }
        assert(command === 'get_catalog', 'Only mock the catalog and attribution commands');
        catalogCalls++;
        return catalog;
      },
    } });
    for (const desktop of [false, true]) {
      Object.defineProperty(window, 'isTauri', { configurable: true, value: desktop });
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      const click = (target, patch = {}) => {
        let intercepted;
        host.addEventListener('click', event => {
          intercepted = event.defaultPrevented;
          event.preventDefault();
        }, { once: true });
        flushSync(() => {
          if (patch.detail !== 0) target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1, ...patch }));
        });
        return intercepted;
      };
      try {
        flushSync(() => root.render(createElement(App)));
        const frame = host.querySelector('.module-page');
        const header = host.querySelector('.module-header');
        const content = host.querySelector('.module-content');
        const credit = host.querySelector('.home-credit a');
        const creditHref = credit.getAttribute('href');
        assert(click(credit) === desktop, 'Open source links natively on desktop');
        if (desktop) {
          assert(openedDocuments.at(-1) === creditHref, 'Pass the document to the native editor command');
          assert(!host.querySelector('.source-document'), 'No in-app reader on desktop');
        }
        for (const path of ['/home/ATTRIBUTION.md', '/models/z-anatomy/ATTRIBUTION.md', '/missing/ATTRIBUTION.md']) {
          credit.href = path;
          credit.focus();
          assert(click(credit) === desktop, 'Fall back to native editor on desktop and retain browser links');
          if (desktop) {
            assert(openedDocuments.at(-1) === path, 'Pass the document path to the native editor');
            assert(!host.querySelector('.source-document'), 'No in-app reader popup on desktop');
          } else {
            assert(!host.querySelector('.source-document'), 'Keep native browser tab behavior');
          }
        }
        credit.setAttribute('href', creditHref);
        const check = page => {
          assert(location.href === originalUrl, 'Keep the desktop WebView URL unchanged');
          assert(host.querySelector('.module-page') === frame && host.querySelector('.module-header') === header && host.querySelector('.module-content') === content, 'Keep the same frame, header and content container');
          assert(content.dataset.page === page, 'Render the selected module');
          assert(host.querySelector('.module-nav [aria-current="page"]').pathname === '/' + page, 'Update the active navigation link');
          assert(document.title === 'Soma — ' + host.querySelector('.module-nav [aria-current="page"]').textContent, 'Update the window title');
        };
        for (const page of ['anatomy', 'radiology']) {
          assert(click(host.querySelector(`.home-module-${page} strong`)) === desktop, 'Intercept Home cards only on desktop, including nested targets');
          check(desktop ? page : 'home');
          if (desktop) {
            assert(frame.dataset.focusSource === 'pointer', 'Track pointer focus across the shared frame');
            assert(document.activeElement === host.querySelector('.module-nav [aria-current="page"]'), 'Restore keyboard focus to the active module');
            assert(getComputedStyle(document.activeElement).outlineStyle === 'none', 'Hide the focus outline after pointer navigation');
            assert(click(host.querySelector('.module-brand')), 'Return to Home inside the same WebView');
            check('home');
          }
        }
        for (const page of ['home', 'anatomy']) {
          assert(click(host.querySelector(`.module-nav a[href="/${page}"]`)) === desktop, 'Intercept header links only on desktop');
          check(desktop ? page : 'home');
        }
        const anatomy = host.querySelector('.module-nav a[href="/anatomy"]');
        if (desktop) {
          anatomy.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          assert(click(anatomy, { detail: 0 }), 'Allow keyboard activation');
          check('anatomy');
          const active = host.querySelector('.module-nav [aria-current="page"]');
          assert(document.activeElement === active && frame.dataset.focusSource === 'keyboard', 'Keep keyboard focus available');
          click(host.querySelector('.module-brand'));
          check('home');
          assert(getComputedStyle(document.activeElement).outlineStyle === 'none', 'Hide keyboard focus outlines again after a pointer click');
        }
        for (const patch of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
          assert(!click(anatomy, patch), 'Preserve modified and secondary clicks');
          check('home');
        }
        const link = document.createElement('a');
        frame.append(link);
        for (const href of ['/unknown', '#workspace', '/radiology?mode=test', '/radiology#section', 'https://example.com/radiology']) {
          link.href = href;
          assert(!click(link), 'Preserve non-module URLs');
          check('home');
        }
        link.href = '/radiology';
        link.target = '_blank';
        assert(!click(link), 'Preserve new-window links');
        link.removeAttribute('target');
        link.download = 'radiology';
        assert(!click(link), 'Preserve downloads');
        link.removeAttribute('download');
        link.addEventListener('click', event => event.preventDefault(), { once: true });
        click(link);
        check('home');
      } finally {
        flushSync(() => root.unmount());
        host.remove();
      }
    }
    await Promise.resolve();
    assert(catalogCalls === 3, 'Load the native catalog when entering Anatomy or Radiology');
    return { desktopInPlace: true, stableFrame: true, webLinksPreserved: true, keyboardFocus: true, linkExceptions: true,
      sourceDocuments: true, nativeEditorOpens: true };
  } finally {
    if (originalTauri) Object.defineProperty(window, 'isTauri', originalTauri); else delete window.isTauri;
    if (originalInternals) Object.defineProperty(window, '__TAURI_INTERNALS__', originalInternals); else delete window.__TAURI_INTERNALS__;
    document.title = originalTitle;
  }
}

export async function checkModuleLayout() {
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const root = document.getElementById('root');
  const path = location.pathname.replace(/\/+$/, '');
  const moduleName = path.slice(1) || 'home';
  const name = ['lessons', 'quiz'].includes(moduleName) ? 'study' : moduleName;
  const documentBounds = document.documentElement;
  assert(documentBounds.scrollWidth === innerWidth && documentBounds.scrollHeight === innerHeight, 'Keep the document inside the viewport');
  if (!['home', 'anatomy', 'radiology', 'study'].includes(name)) {
    assert(root.childElementCount === 0, 'Keep unknown routes empty');
    return { path, empty: true, viewport: [innerWidth, innerHeight] };
  }
  const content = root.querySelector('.module-content');
  const space = content.querySelector(':scope > .model-space');
  assert(root.querySelectorAll('.model-space').length === 1, 'The shared layout must own the only workspace');
  assert(content.dataset.page === name, 'Render the module at its own URL');
  const currentNavigation = root.querySelector('.module-nav [aria-current="page"]');
  assert(currentNavigation.getAttribute('href') === '/' + name, 'Mark the current module in navigation');
  assert(JSON.stringify([...root.querySelectorAll('.module-nav a')].map(link => link.textContent)) === JSON.stringify(['Trang chủ', 'Giải phẫu', 'Chẩn đoán hình ảnh', 'Học tập']), 'Show every module in navigation');
  assert(root.querySelector('.module-brand').getAttribute('href') === '/home' && !root.querySelector('.brand-mark'), 'The brand must link to Home without a mark');
  const outer = content.getBoundingClientRect(), inner = space.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(space).left);
  assert(inset === 0 && getComputedStyle(content).boxShadow === 'none', 'Fill the module content without an outer border band');
  for (const gap of [inner.left - outer.left, inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom]) {
    assert(Math.abs(gap - inset) < .1, 'Use the same workspace inset on every side');
  }
  assert(parseFloat(getComputedStyle(content).borderRadius) === parseFloat(getComputedStyle(space).borderRadius) + inset, 'Keep nested corner radii aligned');
  assert(getComputedStyle(space).backgroundImage !== 'none', 'Apply the shared theme background');
  assert(outer.bottom <= innerHeight && inner.width > 0 && inner.height > 0, 'Keep the frame visible and usable');
  for (const control of root.querySelectorAll('.module-header a, .module-header button')) {
    const rect = control.getBoundingClientRect();
    assert(rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight, 'Keep navigation and preferences inside the viewport');
  }
  if (name === 'anatomy') {
    let observer;
    try {
      await withDeadline(new Promise((resolve, reject) => {
        const ready = () => {
          if (space.querySelector('.model-error')) reject(Error('Model loading failed'));
          else if (space.querySelector('.model-canvas[aria-busy="false"]')) resolve();
        };
        observer = new MutationObserver(ready);
        observer.observe(space, { attributes: true, childList: true, subtree: true });
        ready();
      }), 'Model loading timed out');
    } finally { observer?.disconnect(); }
    const canvas = space.querySelector('.model-canvas');
    assert(canvas.getAttribute('aria-busy') === 'false' && !space.querySelector('.model-error'), 'Wait for the model to finish loading');
    const bounds = canvas.getBoundingClientRect();
    assert(bounds.left === inner.left && bounds.top === inner.top && bounds.width === inner.width && bounds.height === inner.height, 'Fill the supplied workspace without another frame');
    const frame = space.querySelector('.model-focus-frame').getBoundingClientRect();
    assert(frame.width > 0 && frame.height > 0 && frame.left >= inner.left && frame.right <= inner.right && frame.top >= inner.top && frame.bottom <= inner.bottom, 'Keep camera interactions inside the viewer');
    for (const panel of space.querySelectorAll('.catalog-panel, .information-panel')) {
      if (getComputedStyle(panel).display === 'none') continue;
      const bounds = panel.getBoundingClientRect();
      assert(bounds.left >= inner.left && bounds.top >= inner.top && bounds.right <= inner.right && bounds.bottom <= inner.bottom, 'Keep open panels inside the workspace');
    }
  } else if (name === 'home') {
    assert(JSON.stringify([...space.querySelectorAll('.home-modules a')].map(link => link.getAttribute('href'))) === JSON.stringify(['/anatomy', '/radiology', '/study']), 'Show every module on Home');
    const images = [...space.querySelectorAll('.home-modules img')];
    assert(images.length === 3 && space.querySelector('.home-module-radiology img[src="/home/radiology-cover.png"]'), 'Show all model covers including the Radiology projection');
    await Promise.all(images.map(image => image.decode()));
    assert(images.every(image => image.naturalWidth > 0 && image.naturalHeight > 0), 'Load every model preview successfully');
    assert(!space.querySelector('canvas'), 'Use static previews without starting a 3D viewer on Home');
    assert(space.querySelector('.home-credit a').getAttribute('href') === '/home/ATTRIBUTION.md', 'Keep source credits available');
    for (const link of space.querySelectorAll('.home-modules a')) {
      const bounds = link.getBoundingClientRect();
      assert(bounds.left >= inner.left && bounds.top >= inner.top && bounds.right <= inner.right && bounds.bottom <= inner.bottom, 'Keep Home links visible inside the workspace');
    }
  } else if (name === 'radiology') {
    const workspace = space.querySelector('.radiology-workspace');
    const title = workspace.querySelector('.app-menu-title');
    assert(title.textContent === 'Không gian chẩn đoán hình ảnh' && !title.querySelector('button'), 'Show the fixed diagnostic imaging workspace title');
    assert(workspace.querySelector('.app-menu-history [aria-controls="radiology-regions-panel"]')
      && workspace.querySelector('.app-menu-actions [aria-controls="radiology-scan-panel"]'), 'Place the panel toggles on either side of the title');
    const scanPanel = workspace.querySelector('#radiology-scan-panel');
    const regionsPanel = workspace.querySelector('#radiology-regions-panel');
    const toolsPanel = scanPanel.querySelector('.radiology-scan-tools');
    const regionSelect = regionsPanel.querySelector('#radiology-region');
    const plane = workspace.querySelector('.radiology-focus-frame #radiology-plane');
    const technique = scanPanel.querySelector('#radiology-technique');
    assert(!technique.querySelector('.graphics-options-label') && !regionSelect.querySelector('.graphics-options-label'), 'Keep technique and region controls free of visible group labels');
    assert(technique.querySelector('[role="group"]').getAttribute('aria-label') === 'Kỹ thuật'
      && regionSelect.querySelector('[role="group"]').getAttribute('aria-label') === 'Vùng khảo sát', 'Keep accessible names on unlabeled controls');
    assert(technique.querySelector('[data-value="radiograph"]').textContent === 'X-quang', 'Show the localized X-ray option');
    assert(plane.getAttribute('aria-label') === 'Kiểu lát cắt và hướng nhìn'
      && [...plane.querySelectorAll('.graphics-options button')].map(option => option.textContent).join(',') === 'Lát ngang,Lát trán,Lát dọc'
      && plane.querySelector('.radiology-current-direction').textContent === 'Đang nhìn từ phía đầu'
      && plane.querySelector('.radiology-reverse-direction').textContent === 'Đổi hướng', 'Show three slice types and the current viewing direction');
    const range = workspace.querySelector('.radiology-position input[type="range"]');
    const image = workspace.querySelector('.radiology-scan canvas');
    assert(range && image && !workspace.querySelector('.radiology-scan img'), 'Use a horizontal range with live simulated images');
    async function waitForSlice() {
      let observer;
      try {
        await withDeadline(new Promise((resolve, reject) => {
          const ready = () => {
            if (space.querySelector('.model-error')) reject(Error('Radiology model failed to load'));
            else if (!range.disabled) resolve();
          };
          observer = new MutationObserver(ready);
          observer.observe(space, { attributes: true, childList: true, subtree: true });
          ready();
        }), 'Radiology model loading timed out', 30000);
      } finally {
        observer?.disconnect();
      }
    }
    await waitForSlice();
    const model = workspace.querySelector('.model-canvas');
    const modelBounds = model.getBoundingClientRect();
    assert(Math.abs(modelBounds.width - inner.width) < 1 && Math.abs(modelBounds.height - inner.height) < 1, 'Fill the workspace with the model canvas');
    const pixels = image.toDataURL();
    const markerToggle = toolsPanel.querySelector('#radiology-markers[role="switch"]');
    const markerCount = scanPanel.querySelectorAll('.radiology-pin').length;
    const structureCount = regionsPanel.querySelectorAll('.radiology-structures li').length;
    assert(markerToggle.checked && markerCount > 0, 'Show numbered markers initially');
    flushSync(() => markerToggle.click());
    assert(!markerToggle.checked && !scanPanel.querySelector('.radiology-pin'), 'Hide the numbered image markers');
    assert(image.toDataURL() === pixels && regionsPanel.querySelectorAll('.radiology-structures li').length === structureCount, 'Retain the image and structure list while markers are hidden');
    flushSync(() => markerToggle.click());
    assert(markerToggle.checked && scanPanel.querySelectorAll('.radiology-pin').length === markerCount, 'Restore numbered image markers');
    const pin = space.querySelector('.radiology-pin');
    assert(pin, 'Expose selectable structures intersecting the head scan');
    const label = pin.getAttribute('aria-label');
    const list = workspace.querySelector('.radiology-structure-list');
    if (matchMedia('(min-width: 1141px)').matches) {
      const regionsBounds = regionsPanel.getBoundingClientRect();
      const scanBounds = scanPanel.getBoundingClientRect();
      const frameBounds = workspace.querySelector('.radiology-focus-frame').getBoundingClientRect();
      const search = regionsPanel.querySelector('.structure-search');
      assert(regionsPanel.contains(list) && search.getBoundingClientRect().bottom <= list.getBoundingClientRect().top, 'Place structure search above the list');
      assert(regionsBounds.right <= frameBounds.left && frameBounds.right <= scanBounds.left, 'Reserve the center between the two panels for the model');
      const workspaceWidth = workspace.getBoundingClientRect().width;
      assert(Math.abs(regionsBounds.width - Math.max(250, workspaceWidth * 0.224)) <= 1, 'Allow room for the three-column region selector');
      assert(Math.abs(scanBounds.width - workspaceWidth * 0.46875) <= 2, 'Allocate twice the shared panel width to the scan');
      const toolsBounds = toolsPanel.getBoundingClientRect();
      assert(image.getBoundingClientRect().bottom <= toolsBounds.top && toolsBounds.bottom <= scanBounds.bottom, 'Place the scan controls below the image inside the scan panel');
      assert(Math.abs(image.getBoundingClientRect().width - image.getBoundingClientRect().height) < 1, 'Keep the scan image square');
      const position = range.closest('.radiology-position').getBoundingClientRect();
      const controls = plane.closest('.radiology-hud-controls').getBoundingClientRect();
      assert(position.left >= frameBounds.left && position.right <= frameBounds.right && Math.abs(controls.bottom - frameBounds.bottom) < 1, 'Place the slice controls at the bottom of the model viewport');
    }
    const listTop = list.getBoundingClientRect().top;
    const scanHeight = scanPanel.getBoundingClientRect().height;
    const clip = workspace.querySelector('#radiology-clip');
    const focus = workspace.querySelector('#radiology-focus');
    assert(clip.checked && focus.disabled, 'Start with the live head section and wait for a selection before highlighting');
    flushSync(() => pin.click());
    assert(space.querySelector('.radiology-structures button[aria-pressed="true"]')?.textContent.includes(label), 'Synchronize a simulated pin with its structure row');
    assert(list.getBoundingClientRect().top === listTop, 'Keep structure information in place when selecting a pin');
    flushSync(() => focus.click());
    assert(clip.checked && focus.checked, 'Enable cutting and highlighting together');
    flushSync(() => space.querySelector('.radiology-structures button[aria-pressed="true"]').click());
    assert(!space.querySelector('.radiology-pin[aria-pressed="true"]'), 'Clear the selection from the structure row');
    assert(clip.checked && focus.disabled && !focus.checked, 'Clear highlight with the selection while retaining the cut');
    assert(pixels === image.toDataURL(), 'Restore the grayscale capture');
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, '60');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert(space.querySelector('.radiology-position output').textContent === '60%' && pixels !== image.toDataURL(), 'Redraw the simulated section as the slider moves');
    assert(scanPanel.getBoundingClientRect().height === scanHeight, 'Keep the scan panel height as slice contents change');
    flushSync(() => clip.click());
    const toggle = workspace.querySelector('[aria-controls="radiology-scan-panel"]');
    markerToggle.focus();
    flushSync(() => markerToggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert(scanPanel.hidden && document.activeElement === toggle, 'Close the scan panel and return focus to its toggle');
    flushSync(() => toggle.click());
    assert(!scanPanel.hidden && range.value === '60', 'Reopen the scan panel with the current position');
    const selectedOption = control => control.querySelector('button[aria-pressed="true"]')?.dataset.value;
    const selectOption = (control, value) => {
      const option = control.querySelector(`button[data-value="${value}"]`);
      assert(option, 'Offer the chosen scan option');
      flushSync(() => option.click());
      assert(selectedOption(control) === value, 'Select the chosen scan option');
    };
    assert([...regionSelect.querySelectorAll('button')].map(option => option.dataset.value).join(',') === 'head,neck,thorax,abdomen,pelvis,right-upper-limb,left-upper-limb,right-lower-limb,left-lower-limb', 'Offer the nine spatial scan regions without isolated organs');
    assert(!toolsPanel.querySelector('input[type="search"]'), 'Keep the scan controls independent from the anatomy catalog');
    const selectRegion = id => {
      if (regionsPanel.hidden) flushSync(() => workspace.querySelector('[aria-controls="radiology-regions-panel"]').click());
      selectOption(regionSelect, id);
      assert(!scanPanel.hidden && scanPanel.querySelector('canvas') === image && workspace.querySelector('.model-canvas') === model && !range.disabled, 'Show the new region on the same scan canvas and viewer');
    };
    selectRegion('thorax');
    assert(title.textContent === 'Không gian chẩn đoán hình ảnh' && range.value === '50' && !clip.checked && focus.disabled, 'Move to the chest field of view without changing the workspace title');
    assert(list.textContent.includes('Left ventricle') && list.textContent.includes('lung') && list.textContent.includes('rib'), 'Include the heart, lungs and skeletal structures in the same thoracic slice');
    selectRegion('head');
    assert(title.textContent === 'Không gian chẩn đoán hình ảnh' && image.toDataURL() === pixels, 'Return to the original head field of view');
    const currentImage = scanPanel.querySelector('canvas');
    assert([...plane.querySelectorAll('.graphics-options button')].map(option => option.dataset.value).join(',') === 'axial,coronal,sagittal', 'Offer only the three slice types');
    const axialImage = currentImage.toDataURL();
    const reverseDirection = () => flushSync(() => plane.querySelector('.radiology-reverse-direction').click());
    reverseDirection();
    assert(currentImage.toDataURL() !== axialImage && scanPanel.querySelector('.radiology-side-right').textContent === 'Phải', 'Render the reverse axial view from inferior with matching side labels');
    selectOption(plane, 'coronal');
    const coronalImage = currentImage.toDataURL();
    assert(coronalImage !== axialImage && !workspace.querySelector('.radiology-position .viewer-range-endpoints'), 'Render the coronal section without endpoint labels');
    assert(plane.querySelector('.radiology-current-direction').textContent === 'Đang nhìn từ phía trước', 'Start each slice type at its default direction');
    reverseDirection();
    assert(currentImage.toDataURL() !== coronalImage && scanPanel.querySelector('.radiology-side-right').textContent === 'Trái', 'Render the reverse coronal view from posterior with matching side labels');
    selectOption(plane, 'sagittal');
    assert(currentImage.toDataURL() !== coronalImage && scanPanel.querySelector('.radiology-side-right').textContent === 'Trước', 'Render sagittal sections in their anatomical orientation');
    reverseDirection();
    assert(currentImage.toDataURL() !== axialImage && scanPanel.querySelector('.radiology-side-right').textContent === 'Sau', 'Render the reverse sagittal view from the right with matching side labels');
    selectOption(plane, 'axial');
    assert(currentImage.toDataURL() === axialImage, 'Recover the original axial section');
    selectOption(technique, 'mri');
    assert(currentImage.toDataURL() !== axialImage, 'Display MRI contrast for the same section');
    selectOption(technique, 'radiograph');
    const fullProjection = currentImage.toDataURL();
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, '70');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert(currentImage.toDataURL() === fullProjection, 'Keep an unclipped projection of the entire target as the guide moves');
    flushSync(() => clip.click());
    assert(currentImage.toDataURL() !== fullProjection, 'Project the remaining geometry when clipping is enabled');
    flushSync(() => clip.click());
    selectOption(technique, 'mammogram');
    assert(currentImage.toDataURL() !== fullProjection, 'Use a separate soft-tissue projection for mammography');
    selectOption(technique, 'angiography');
    assert(scanPanel.querySelector('.radiology-pin'), 'Find vascular intersections in the full head region during angiography');
    selectOption(technique, 'ct');
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, '50');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert(currentImage.toDataURL() === axialImage, 'Restore the original CT capture after switching techniques');
    selectOption(plane, 'coronal');
    selectOption(technique, 'mri');
    selectRegion('thorax');
    assert(selectedOption(plane) === 'coronal' && selectedOption(technique) === 'mri', 'Keep the chosen plane and technique when changing scan regions');
    selectOption(plane, 'axial');
    selectOption(technique, 'ct');
    selectRegion('head');
  } else {
    assert(space.querySelector('.lessons-screen'), 'Render the library within the workspace');
  }
  return { path, singleWorkspace: true, contained: true, viewport: [innerWidth, innerHeight] };
}
