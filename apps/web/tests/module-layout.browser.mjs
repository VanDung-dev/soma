import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

export async function checkModuleNavigation() {
  const { App } = await import('/src/app.tsx');
  const { getContent } = await import('/src/core.ts');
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
  const name = path.slice(1) || 'home';
  const documentBounds = document.documentElement;
  assert(documentBounds.scrollWidth === innerWidth && documentBounds.scrollHeight === innerHeight, 'Keep the document inside the viewport');
  if (!['home', 'anatomy', 'lessons', 'quiz', 'radiology'].includes(name)) {
    assert(root.childElementCount === 0, 'Keep unknown routes empty');
    return { path, empty: true, viewport: [innerWidth, innerHeight] };
  }
  const content = root.querySelector('.module-content');
  const space = content.querySelector(':scope > .model-space');
  assert(root.querySelectorAll('.model-space').length === 1, 'The shared layout must own the only workspace');
  assert(content.dataset.page === name, 'Render the module at its own URL');
  const currentNavigation = root.querySelector('.module-nav [aria-current="page"]');
  assert(currentNavigation.getAttribute('href') === '/' + name, 'Mark the current module in navigation');
  assert(JSON.stringify([...root.querySelectorAll('.module-nav a')].map(link => link.textContent)) === JSON.stringify(['Home', 'Anatomy', 'Lessons', 'Quiz', 'Radiology (X-quang)']), 'Show every module in navigation');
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
    let observer, timeout;
    try {
      await new Promise((resolve, reject) => {
        const ready = () => {
          if (space.querySelector('.model-error')) reject(Error('Model loading failed'));
          else if (space.querySelector('.model-canvas[aria-busy="false"]')) resolve();
        };
        observer = new MutationObserver(ready);
        observer.observe(space, { attributes: true, childList: true, subtree: true });
        timeout = setTimeout(() => reject(Error('Model loading timed out')), 20000);
        ready();
      });
    } finally { observer?.disconnect(); clearTimeout(timeout); }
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
    assert(JSON.stringify([...space.querySelectorAll('.home-modules a')].map(link => link.getAttribute('href'))) === JSON.stringify(['/anatomy', '/lessons', '/quiz', '/radiology']), 'Show every study module on Home');
    const images = [...space.querySelectorAll('.home-modules img')];
    assert(images.length === 3 && space.querySelector('.home-module-radiology .line-md-icon'), 'Show model covers and the Radiology icon');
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
    assert(workspace?.querySelector('h1')?.textContent === 'Lát cắt ngang não' && !space.querySelector('.radiology-library'), 'Open the Radiology workspace directly');
    const scanPanel = workspace.querySelector('#radiology-scan-panel');
    const toolsPanel = workspace.querySelector('#radiology-tools-panel');
    const range = toolsPanel.querySelector('.radiology-position input[type="range"]');
    const image = workspace.querySelector('.radiology-scan canvas');
    assert(range && image && !workspace.querySelector('.radiology-scan img'), 'Use a horizontal range with live simulated images');
    async function waitForSlice() {
      let observer, timeout;
      try {
        await new Promise((resolve, reject) => {
          const ready = () => {
            if (space.querySelector('.model-error')) reject(Error('Radiology model failed to load'));
            else if (!range.disabled) resolve();
          };
          observer = new MutationObserver(ready);
          observer.observe(space, { attributes: true, childList: true, subtree: true });
          timeout = setTimeout(() => reject(Error('Radiology model loading timed out')), 30000);
          ready();
        });
      } finally {
        observer?.disconnect();
        clearTimeout(timeout);
      }
    }
    await waitForSlice();
    const model = workspace.querySelector('.model-canvas');
    const modelBounds = model.getBoundingClientRect();
    assert(Math.abs(modelBounds.width - inner.width) < 1 && Math.abs(modelBounds.height - inner.height) < 1, 'Fill the workspace with the model canvas');
    const pixels = image.toDataURL();
    const rightVentricle = space.querySelector('.radiology-pin[aria-label="Não thất bên · phải"]');
    const leftVentricle = space.querySelector('.radiology-pin[aria-label="Não thất bên · trái"]');
    assert(rightVentricle && leftVentricle, 'Open the brain section at the lateral ventricles');
    assert(parseFloat(rightVentricle.style.left) < 50 && parseFloat(leftVentricle.style.left) > 50, 'Place the paired ventricles on their radiological sides');
    const pin = rightVentricle;
    const label = pin.getAttribute('aria-label');
    const list = workspace.querySelector('.radiology-structure-list');
    const listTop = list.getBoundingClientRect().top;
    const scanHeight = scanPanel.getBoundingClientRect().height;
    const clip = workspace.querySelector('#radiology-clip');
    const focus = workspace.querySelector('#radiology-focus');
    assert(!clip.checked && focus.disabled, 'Start with an unclipped model and wait for a selection before highlighting');
    flushSync(() => pin.click());
    assert(space.querySelector('.radiology-structures button[aria-pressed="true"]')?.textContent.includes(label), 'Synchronize a simulated pin with its structure row');
    assert(list.getBoundingClientRect().top === listTop, 'Keep structure information in place when selecting a pin');
    flushSync(() => clip.click());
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
    const toggle = workspace.querySelector('[aria-controls="radiology-tools-panel"]');
    range.focus();
    flushSync(() => range.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert(toolsPanel.hidden && document.activeElement === toggle, 'Close the tools panel and return focus to its toggle');
    flushSync(() => toggle.click());
    assert(!toolsPanel.hidden && range.value === '60', 'Reopen the tools panel with the current position');
    const search = toolsPanel.querySelector('input[type="search"]');
    const options = () => [...toolsPanel.querySelectorAll('.radiology-series-option')];
    const regions = () => [...toolsPanel.querySelectorAll('.radiology-region-heading')];
    const expandTargets = toolsPanel.querySelector('.radiology-series-toggle');
    assert(search && options().length > 1, 'Provide a searchable list of scan targets in Tools');
    assert(regions().map(region => region.textContent).join(', ') === 'Đầu – cổ, Ngực, Lưng, Chi trên, Bụng, Chi dưới, Chậu – đáy chậu'
      && options().length === 39, 'Show the primary scan targets in seven anatomical regions by default');
    flushSync(() => expandTargets.click());
    assert(expandTargets.getAttribute('aria-expanded') === 'true' && options().length === 62, 'Expand the list to include all catalog models');
    flushSync(() => expandTargets.click());
    assert(expandTargets.getAttribute('aria-expanded') === 'false' && options().length === 39, 'Collapse the list to the primary scan targets');
    function searchTarget(value) {
      flushSync(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, value);
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    searchTarget('spleen');
    assert(options().length === 1 && options()[0].textContent.includes('Lách') && regions()[0].textContent === 'Bụng', 'Find extended scan targets even while the list is collapsed');
    flushSync(() => options()[0].click());
    await waitForSlice();
    searchTarget('');
    assert(options().length === 40 && options().some(option => option.getAttribute('aria-pressed') === 'true' && option.textContent.includes('Lách')), 'Keep the selected extended target visible in the collapsed list');
    searchTarget('heart');
    assert(options().length === 1 && options()[0].textContent.includes('Tim'), 'Search scan targets by their alternate language');
    assert(regions().length === 1 && regions()[0].textContent === 'Ngực', 'Show only regions containing matching scan targets');
    flushSync(() => options()[0].click());
    assert(range.disabled && scanPanel.querySelector('canvas') !== image && !space.querySelector('.radiology-pin'), 'Clear the previous capture while loading a new model');
    await waitForSlice();
    assert(workspace.querySelector('h1').textContent.includes('Tim') && range.value === '45' && !clip.checked && focus.disabled, 'Load the heart with fresh scan controls');
    assert(space.querySelector('.radiology-pin[aria-label="Tâm thất trái"]') && !space.querySelector('.radiology-pin[aria-label="Não thất bên · phải"]'), 'Use only the structures of the selected scan target');
    searchTarget('nao');
    assert(options().length === 1, 'Search the original scan target without Vietnamese diacritics');
    flushSync(() => options()[0].click());
    await waitForSlice();
    assert(workspace.querySelector('h1').textContent === 'Lát cắt ngang não' && space.querySelector('.radiology-pin[aria-label="Não thất bên · phải"]'), 'Restore the original brain scan');
    searchTarget('');
    const plane = toolsPanel.querySelector('[aria-labelledby="radiology-plane-label"]');
    const technique = toolsPanel.querySelector('[aria-labelledby="radiology-technique-label"]');
    const currentImage = scanPanel.querySelector('canvas');
    const selectedOption = control => control.querySelector('button[aria-pressed="true"]')?.dataset.value;
    const selectOption = (control, value) => {
      flushSync(() => control.querySelector(`button[data-value="${value}"]`).click());
      assert(selectedOption(control) === value, 'Highlight the chosen scan option');
    };
    assert(plane?.querySelectorAll('button').length === 3 && technique?.querySelectorAll('button').length === 5, 'Offer the anatomical planes and imaging techniques as direct buttons');
    const axialImage = currentImage.toDataURL();
    selectOption(plane, 'coronal');
    const coronalImage = currentImage.toDataURL();
    assert(coronalImage !== axialImage && workspace.querySelector('.radiology-position-ends').textContent === 'TrướcSau', 'Render the coronal section with anterior-posterior controls');
    selectOption(plane, 'sagittal');
    assert(currentImage.toDataURL() !== coronalImage && scanPanel.querySelector('.radiology-side-right').textContent === 'Trước', 'Render sagittal sections in their anatomical orientation');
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
    assert(!scanPanel.querySelector('.radiology-pin'), 'Only mark available cardiovascular geometry in angiography');
    selectOption(technique, 'ct');
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(range, '45');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert(currentImage.toDataURL() === axialImage, 'Restore the original CT capture after switching techniques');
    selectOption(plane, 'coronal');
    selectOption(technique, 'mri');
    searchTarget('heart');
    flushSync(() => options()[0].click());
    await waitForSlice();
    assert(selectedOption(plane) === 'coronal' && selectedOption(technique) === 'mri', 'Keep the chosen plane and technique when switching targets');
    selectOption(plane, 'axial');
    selectOption(technique, 'ct');
    searchTarget('nao');
    flushSync(() => options()[0].click());
    await waitForSlice();
    searchTarget('');
  } else {
    assert(space.querySelector('.lessons-screen'), 'Render the library within the workspace');
  }
  return { path, singleWorkspace: true, contained: true, viewport: [innerWidth, innerHeight] };
}
