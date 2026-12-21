import { addLessonSection, lessonBody, lessonOutlineToggle, openLessonOutline, savedLesson, saveLessonDraft, setReadingProgress, selectLessonOutlineSection, openStudyReader, openStudyEditor } from './lesson-editor-tools.mjs';
import assert from 'node:assert/strict';

function expectedLessonWidths(shell) {
  return shell.evaluate(node => {
    const style = getComputedStyle(node);
    const width = node.getBoundingClientRect().width;
    const gap = parseFloat(style.getPropertyValue('--panel-gap'));
    const inset = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const contentWidth = Math.round(width * .3675);
    return [Math.round(width - inset - gap) - contentWidth, contentWidth];
  });
}

export async function checkLessonResponsiveLayout(page) {
  const text = vi => ({ vi, en: '' });
  const modelId = 'collection:baf3076d0495a617';
  const lesson = {
    id: 'responsive-lesson-check', version: 1, title: text('Bài học co giãn'), summary: text(''), modelId,
    steps: [
      { id: 'observe', kind: 'observe', title: text('Quan sát'), instruction: text('Nội dung quan sát.'), targetId: modelId },
      { id: 'read', kind: 'observe', modelIds: [], targetId: '', title: text('Đọc'), instruction: text('Nội dung kiểm tra cuộn.\n\n'.repeat(100)) },
    ],
  };
  const sizes = [[1280, 800], [1440, 900], [1600, 1000], [1920, 1200]];
  const viewPath = `/lessons/${lesson.id}`;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(lesson => {
    localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson));
    localStorage.setItem('soma.lesson-progress-v1:' + lesson.id, JSON.stringify({ read: ['observe'], answers: {} }));
  }, lesson);
  const observeCamera = () => page.evaluate(async () => {
    const { getWasm } = await import('/src/shared/core.ts');
    const { AnatomyViewer } = await getWasm();
    const reframe = AnatomyViewer.prototype.reframe;
    AnatomyViewer.prototype.reframe = function (...frame) {
      window.responsiveLessonViewer = this;
      window.responsiveLessonFrame = frame;
      return reframe.apply(this, frame);
    };
  });
  await page.goto(`${viewPath}/edit`);
  await observeCamera();
  const outline = editor => page.locator(editor ? '#lesson-author-outline' : '.lesson-reader-outline');
  const model = editor => page.locator(editor ? '.lesson-scene-region' : '.lesson-player .lesson-model');
  const content = editor => page.locator(editor ? '#lesson-author-writing' : '.lesson-player .lesson-step');
  const bounds = async locator => Object.values(await locator.boundingBox()).map(value => Math.round(value));
  const checkStepActions = async () => {
    const writing = content(true);
    const [setup, remove] = await Promise.all([
      writing.getByRole('button', { name: 'Thiết lập 3D', exact: true }),
      writing.getByRole('button', { name: 'Xóa mục', exact: true }),
    ].map(bounds));
    assert.equal(setup[1], remove[1], 'The section actions share a row');
    assert(setup[0] + setup[2] <= remove[0], '3D settings stay to the left of Delete');
  };
  const requireAutoFit = async () => {
    const result = await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
      const canvas = document.querySelector('.model-canvas canvas');
      const gl = canvas.getContext('webgl2');
      const { width, height } = canvas;
      window.responsiveLessonViewer.render();
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let left = width, right = -1, top = height, bottom = -1;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 255) continue;
        const pixel = (i - 3) / 4;
        const x = pixel % width, y = height - 1 - Math.floor(pixel / width);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      const [x, y, w, h] = window.responsiveLessonFrame;
      return { center: [((left + right + 1) / (2 * width) - x) / w, ((top + bottom + 1) / (2 * height) - y) / h],
        fill: Math.max((right - left + 1) / (width * w), (bottom - top + 1) / (height * h)) };
    });
    assert(result.center.every(value => Math.abs(value - 0.5) < 0.04), `Fit centered within the 3D frame: ${JSON.stringify(result)}`);
    assert(result.fill > 0.77 && result.fill <= 0.86, `Fit within 85% of the 3D frame, allowing for geometry and rasterization: ${JSON.stringify(result)}`);
  };
  const measure = async mode => {
    const editor = mode === 'edit';
    await page.locator('.model-canvas[aria-busy="false"] canvas').waitFor({ state: 'attached' });
    const shell = page.locator('.lesson-workspace-shell');
    assert.equal(await shell.locator(':scope > .lesson-header').count(), 1);
    assert.equal(await shell.locator(':scope > .lesson-workspace-body > .lesson-outline-panel').count(), 1);
    assert.equal(await shell.locator('.lesson-workspace-main > .lesson-content-panel > .lesson-step-navigation').count(), 1);
    const frame = model(editor).locator('.model-focus-frame');
    assert.equal(await shell.locator('.lesson-header .sidebar-toggle').count(), 0);
    assert(await lessonOutlineToggle(page).isVisible());
    assert.equal(await shell.locator('.lesson-author-width-toggle').count(), 0);
    const results = [];
    for (const size of [...sizes, ...sizes.slice(0, -1).reverse()]) {
      const [width, height] = size;
      await page.setViewportSize({ width, height });
      const panels = await Promise.all([model(editor), content(editor), frame].map(bounds));
      assert.deepEqual([panels[0][2], panels[1][2]], await expectedLessonWidths(shell), `Panel widths at ${width}px`);
      assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false', 'The outline starts collapsed');
      if (results.length === 0) {
        const [railX, railY, railWidth, railHeight] = await bounds(outline(editor));
        await openLessonOutline(page);
        const [outlineX, outlineY, outlineWidth, outlineHeight] = await bounds(outline(editor));
        assert.deepEqual([outlineX, outlineY, outlineHeight], [railX, railY, railHeight], 'The outline keeps its left edge and height when expanded');
        assert(outlineWidth > railWidth, 'The outline expands to the right');
        assert.deepEqual(await Promise.all([model(editor), content(editor), frame].map(bounds)), panels,
          'Opening the outline preserves the model and content bounds');
        assert(await content(editor).evaluate(node => {
          const { right, top, width, height } = node.getBoundingClientRect();
          return node.contains(node.ownerDocument.elementFromPoint(right - width / 4, top + height / 2))
            && !node.closest('[inert]');
        }), 'The content remains interactive with the outline open');
        await lessonOutlineToggle(page).click();
        await lessonOutlineToggle(page).and(page.locator('[aria-expanded="false"]')).waitFor();
        const sheet = content(editor).locator('.lesson-content-sheet');
        await sheet.waitFor();
        assert.deepEqual(await sheet.evaluate(node => {
          const root = node.ownerDocument.documentElement;
          const original = root.getAttribute('data-theme');
          try {
            return ['light', 'dark'].map(theme => {
              root.dataset.theme = theme;
              return getComputedStyle(node).backgroundColor;
            });
          } finally {
            if (original === null) root.removeAttribute('data-theme');
            else root.setAttribute('data-theme', original);
          }
        }), ['rgb(255, 255, 255)', 'rgb(46, 49, 47)']);
        if (!editor) {
          assert(await sheet.evaluate(node => Math.abs(node.getBoundingClientRect().bottom
            - node.parentElement.getBoundingClientRect().bottom) <= 1), 'Short content fills the reading area');
        }
      }
      const [modelX, modelY, paneWidth, paneHeight] = panels[0];
      const [statusX, statusY, statusWidth, statusHeight] = await bounds(model(editor).locator('.lesson-model-hud > .model-status').first());
      assert(Math.abs(statusX + statusWidth / 2 - modelX - paneWidth / 2) <= 1, 'Model status stays centered in the 3D pane');
      const statusBottom = modelY + paneHeight - statusY - statusHeight;
      const [creditX, creditY, creditWidth, creditHeight] = await bounds(model(editor).locator('.study-model-credit'));
      const creditInset = [modelX + paneWidth - creditX - creditWidth, modelY + paneHeight - creditY - creditHeight];
      assert.deepEqual(creditInset, [10, 10], 'Model attribution stays in the bottom-right corner');
      if (editor) {
        await page.getByRole('button', { name: 'Thiết lập 3D', exact: true }).click();
        const settings = page.locator('.lesson-model-settings[data-open="true"]');
        await settings.waitFor();
        assert.deepEqual(await bounds(settings), panels[1], '3D settings share the writing panel bounds');
        assert.deepEqual(await bounds(frame), panels[2], 'Opening settings preserves the model frame');
        const tree = settings.locator(':scope > .lesson-scene-tree');
        const controls = settings.locator(':scope > .lesson-model-settings-controls');
        const actions = settings.locator(':scope > .guide-heading .lesson-model-settings-actions');
        await tree.locator('.structure-tree > li').first().waitFor();
        assert.equal(await tree.locator('.structure-tree > li').count(), 9);
        assert.equal(await controls.locator('.lesson-inspector-actions').count(), 1);
        const [treeBounds, controlsBounds, actionsBounds] = await Promise.all([tree, controls, actions].map(bounds));
        assert(treeBounds[1] + treeBounds[3] <= controlsBounds[1], 'The structure tree is above the model controls');
        const scroll = await tree.evaluate(node => {
          node.scrollTop = node.scrollHeight;
          return {
            overflow: getComputedStyle(node).overflowY,
            scrollTop: node.scrollTop,
            scrollMax: node.scrollHeight - node.clientHeight,
          };
        });
        assert.equal(scroll.overflow, 'auto');
        assert(Math.abs(scroll.scrollTop - scroll.scrollMax) <= 1, 'Overflow scrolls inside the structure tree');
        assert.deepEqual(await bounds(controls), controlsBounds, 'The model controls stay in place while the tree scrolls');
        assert.deepEqual(await bounds(actions), actionsBounds, 'The header actions stay in place while the tree scrolls');
        await settings.getByRole('button', { name: 'Hủy', exact: true }).click();
        const closingTree = page.locator('.lesson-model-settings[data-open="false"] > .lesson-scene-tree');
        assert.equal(await closingTree.evaluate(node => Math.round(node.getBoundingClientRect().height)), treeBounds[3],
          'Closing 3D settings keeps the structure tree height stable');
      }
      if (width === 1280) await requireAutoFit();
      results.push({ panels, statusBottom, creditInset });
    }
    if (editor) {
      for (const width of [1366, 1369]) {
        await page.setViewportSize({ width, height: 854 });
        const [, writingWidth] = await expectedLessonWidths(shell);
        assert.equal((await content(editor).boundingBox()).width, writingWidth, `Writing width rounds to a whole pixel at ${width}px`);
      }
    }
    for (const [width, height] of [[912, 570], [800, 500], [1280, 800], [1920, 1200]]) {
      await page.setViewportSize({ width, height });
      await requireAutoFit();
    }
    for (const [width, height] of [[800, 500], [901, 500], [1024, 640]]) {
      await page.setViewportSize({ width, height });
      const [scene, document] = await Promise.all([model(editor).boundingBox(), content(editor).boundingBox()]);
      assert(scene.width >= 240 && scene.x + scene.width <= document.x, `Usable side-by-side model at ${width}px`);
      assert(document.y + document.height <= height, `Writing or reading stays within ${width}×${height}`);
      if (editor) {
        await checkStepActions();
      } else {
        assert((await page.locator('.lesson-reader-body').boundingBox()).height >= 200, `Usable reading height at ${width}px`);
      }
    }
    await page.setViewportSize({ width: 1920, height: 1200 });
    const workspace = page.locator(editor ? '.lesson-editor' : '.lesson-player');
    await workspace.evaluate(node => { node.style.width = 'calc(100% - 480px)'; });
    assert.deepEqual([(await bounds(model(editor)))[2], (await bounds(content(editor)))[2]],
      await expectedLessonWidths(shell), 'Column widths follow the workspace even when it is narrower than the viewport');
    await workspace.evaluate(node => { node.style.removeProperty('width'); });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openLessonOutline(page);
    const layoutAnimations = await outline(editor).locator('.lesson-outline-row').filter({ hasText: 'Đọc' }).evaluate(async button => {
      const main = button.closest('.lesson-workspace-body').querySelector('.lesson-workspace-main');
      button.click();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const panel = main.querySelector(':scope > .lesson-content-panel');
      return [...main.getAnimations(), ...panel.getAnimations()].length;
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(layoutAnimations, 0, 'Changing section does not animate the content panel');
    await model(editor).waitFor({ state: 'hidden' });
    const [contentX, , contentWidth] = await bounds(content(editor));
    const [mainX, , mainWidth] = await bounds(shell.locator('.lesson-workspace-main'));
    assert.equal(contentWidth, (await expectedLessonWidths(shell))[1]);
    assert(Math.abs(2 * (contentX - mainX) + contentWidth - mainWidth) <= 1,
      'A step with 3D hidden stays centered in the main workspace');
    if (editor) await checkStepActions();
    else {
      assert(await page.locator('.lesson-reader-body').evaluate(node => {
        node.scrollTop = node.scrollHeight;
        return node.scrollTop > 0;
      }));
      assert(await page.getByRole('button', { name: 'Hoàn thành', exact: true }).isVisible());
    }
    return results;
  };

  await selectLessonOutlineSection(page, 'Quan sát');
  await measure('edit');
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStudyReader(page);
  await selectLessonOutlineSection(page, 'Quan sát');
  const fromEditor = await measure('view');
  await openStudyEditor(page);
  assert.equal(await page.getByLabel('Tên mục').inputValue(), 'Đọc');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/lessons');
  await observeCamera();
  await page.locator('.study-card[data-kind="lesson"]').filter({ hasText: 'Bài học co giãn' }).getByRole('button', { name: 'Vào học', exact: true }).click();
  await selectLessonOutlineSection(page, 'Quan sát');
  assert.deepEqual(await measure('view'), fromEditor, 'The reader uses the same layout and camera frame from either entry point');
}

export async function checkLessonEditorLayout(page) {
  const text = vi => ({ vi, en: '' });
  const lesson = {
    id: 'persistent-editor-check', version: 1, title: text('Soạn bài liên tục'), summary: text(''),
    modelId: 'collection:cc46df69f8495544',
    steps: ['Một', 'Hai', 'Ba'].map((name, i) => ({ id: 'step-' + i, kind: 'observe',
      title: text(name), instruction: text('Nội dung ' + name), targetId: 'collection:cc46df69f8495544' })),
  };
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), lesson);
  await page.goto('/lessons/' + lesson.id + '/edit');
  const outline = page.locator('#lesson-author-outline');
  const settings = page.locator('.lesson-management-actions');
  const document = page.locator('#lesson-author-writing');
  const model = page.locator('.lesson-scene-region');
  const saved = () => savedLesson(page, lesson.id);
  const outlineOrder = () => outline.locator('[data-lesson-step]').evaluateAll(rows => rows.map(row => row.dataset.lessonStep));
  const waitForOutlineOrder = order => page.waitForFunction(order => {
    const rows = [...document.querySelectorAll('#lesson-author-outline [data-lesson-step]')];
    return JSON.stringify(rows.map(row => row.dataset.lessonStep)) === JSON.stringify(order);
  }, order);
  const saveDraft = async () => {
    await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
    await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
    return saved();
  };
  const choose = name => selectLessonOutlineSection(page, name);
  await page.getByLabel('Tên bài học').waitFor();
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await document.getByRole('button', { name: 'Thêm mục', exact: true }).isVisible());
  assert.deepEqual(await document.evaluate(node => [...node.classList].filter(name => name.startsWith('lesson-author-document--'))), ['lesson-author-document--details']);
  assert.equal(await settings.count(), 0);
  assert(await model.isHidden(), 'Lesson details keep the model controls hidden');
  await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
  await page.evaluate(() => { window.editorCanvas = document.querySelector('.lesson-editor > .model-canvas canvas'); });
  await choose('Một');
  assert(await outline.getByRole('button', { name: 'Thêm mục', exact: true }).isVisible(), 'Adding sections remains available with the outline collapsed');
  await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
  assert.deepEqual(await document.evaluate(node => [...node.classList].filter(name => name.startsWith('lesson-author-document--'))), ['lesson-author-document--step']);
  assert.deepEqual(await page.evaluate(() => ['.lesson-scene-region', '#lesson-author-writing']
    .map(selector => Math.round(document.querySelector(selector).getBoundingClientRect().width))),
    await expectedLessonWidths(page.locator('.lesson-editor')));
  const stepLabel = await document.getAttribute('aria-label');
  assert.match(stepLabel, /^(Mục|Section) 1 · Một$/);
  await page.getByRole('button', { name: 'Thiết lập 3D', exact: true }).click();
  const cancelModelSettings = page.locator('#lesson-model-settings').getByRole('button', { name: 'Hủy', exact: true });
  await cancelModelSettings.waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector('#lesson-model-settings .lesson-model-settings-actions > :first-child'));
  await document.locator('.jodit-toolbar__box').waitFor();
  const coversToolbar = await page.locator('.lesson-model-settings[data-open="true"]').evaluate(async panel => {
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
    const writing = window.document.getElementById('lesson-author-writing');
    const toolbar = writing.querySelector('.jodit-toolbar__box');
    const { x, y, width, height } = toolbar.getBoundingClientRect();
    const wasInert = writing.inert;
    writing.inert = false;
    try {
      return panel.contains(window.document.elementFromPoint(x + width / 2, y + height / 2));
    } finally {
      writing.inert = wasInert;
    }
  });
  assert(coversToolbar, '3D settings cover the writing toolbar');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('.lesson-model-settings')?.dataset.open === 'false'
    && document.activeElement === document.querySelector('.lesson-model-settings-trigger'));
  assert(await page.evaluate(() => window.editorCanvas === document.querySelector('.lesson-editor > .model-canvas canvas')));
  await lessonBody(page).fill('Đã sửa nội dung Một');
  await choose('Hai');
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await settings.isVisible());
  assert.equal(await lessonBody(page).innerText(), 'Nội dung Hai');
  await openLessonOutline(page);
  const handle = outline.getByRole('button', { name: 'Kéo để sắp xếp “Hai”', exact: true });
  const start = await handle.boundingBox();
  const firstRow = await outline.locator('[data-lesson-step="step-0"]').boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(firstRow.x + firstRow.width / 2, firstRow.y + 5, { steps: 10 });
  await page.mouse.up();
  await waitForOutlineOrder(['step-1', 'step-0', 'step-2']);
  assert.deepEqual(await outlineOrder(), ['step-1', 'step-0', 'step-2'], 'Pointer reorder updates the visible draft');
  assert.deepEqual((await saved()).steps.map(step => step.id), ['step-0', 'step-1', 'step-2'], 'Reordering stays staged until Save');
  assert.equal(await page.getByLabel('Tên mục').inputValue(), 'Hai', 'Reordering must preserve the active step');
  await handle.focus();
  await handle.press('Space');
  await handle.press('End');
  await handle.press('Space');
  await waitForOutlineOrder(['step-0', 'step-2', 'step-1']);
  assert.deepEqual(await outlineOrder(), ['step-0', 'step-2', 'step-1'], 'Keyboard reorder updates the visible draft');
  assert.deepEqual((await saved()).steps.map(step => step.id), ['step-0', 'step-1', 'step-2'], 'Keyboard reorder stays staged until Save');
  const reordered = await saveDraft();
  assert.deepEqual(reordered.steps.map(step => step.id), ['step-0', 'step-2', 'step-1']);
  const listed = await page.evaluate(async id => {
    const { listStudyDocuments } = await import('/src/study/shared/storage/source.ts');
    return (await listStudyDocuments()).documents.find(item => item.id === id);
  }, lesson.id);
  assert(listed);
  assert(listed.steps[0].instruction.vi.includes('Đã sửa nội dung Một'), 'Saved rich text remains readable from the lesson source');
  assert.deepEqual(reordered.steps[0].instruction.html, ['vi']);
  assert.deepEqual(reordered.steps[1], lesson.steps[2], 'Moving a step must preserve its content and scene');
  await openLessonOutline(page);
  await handle.press('Space');
  await handle.press('Home');
  await handle.press('Escape');
  assert.equal(await handle.getAttribute('aria-pressed'), 'false', 'Escape ends keyboard reordering');
  assert(await outline.locator('.catalog-tree').isVisible(), 'Cancelling a reorder keeps the outline open');
  assert.deepEqual(await outlineOrder(), ['step-0', 'step-2', 'step-1'], 'Escape cancels keyboard reordering');
  assert.deepEqual(await saved(), reordered, 'Escape must cancel keyboard reordering');
  await page.keyboard.press('Escape');
  await lessonOutlineToggle(page).and(page.locator('[aria-expanded="false"]')).waitFor();
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await lessonOutlineToggle(page).evaluate(button => button === button.ownerDocument.activeElement), 'Closing the outline returns focus to its toggle');
  assert.equal(await page.getByLabel('Tên mục').inputValue(), 'Hai');
  await document.getByRole('button', { name: 'Mục trước', exact: true }).click();
  assert.equal(await page.getByLabel('Tên mục').inputValue(), 'Ba');
  await model.locator('.orientation-axes [data-axis="Y"][data-direction="1"] .orientation-hit-target').click();
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await settings.isVisible());
  assert(await page.evaluate(() => window.editorCanvas === document.querySelector('.lesson-editor > .model-canvas canvas')));
  await page.reload();
  await page.getByLabel('Tên bài học').waitFor();
  assert(await outline.locator('.catalog-tree').isVisible());
  assert.equal(await settings.count(), 0);
  await choose('Hai');
  await addLessonSection(document);
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await settings.isVisible());
  assert.equal(await page.getByLabel('Tên mục').inputValue(), '', 'Adding a step opens a new draft');
  assert.equal(await document.getByRole('tab', { name: 'Câu hỏi', exact: true }).count(), 0);
  await page.getByLabel('Tên mục').fill('Bốn');
  await lessonBody(page).fill('Nội dung Bốn');
  assert.equal(await outline.locator('[data-lesson-step]').count(), 4, 'The added draft appears in the outline');
  assert.equal(await outline.locator('.lesson-outline-status:visible').count(), 4, 'Every draft section has a compact outline indicator');
  assert(await outline.locator('.lesson-outline-row[aria-current="true"]').filter({ hasText: 'Bốn' }).locator('.lesson-outline-status').isVisible());
  await saveLessonDraft(page);
  const authored = await savedLesson(page);
  await setReadingProgress(page, authored, authored.steps.find(step => step.title.vi === 'Bốn').id);
  await openStudyReader(page);
  await page.getByRole('heading', { name: 'Bốn', exact: true }).waitFor();
  await selectLessonOutlineSection(page, 'Ba');
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  await openLessonOutline(page);
  await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
  await page.getByRole('heading', { name: 'Hai', exact: true }).waitFor();
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  await openStudyEditor(page);
  await page.getByLabel('Tên mục').waitFor();
  assert.equal(await page.getByLabel('Tên mục').inputValue(), 'Hai');
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await settings.isVisible());
  await openStudyReader(page);
  await selectLessonOutlineSection(page, 'Một');
  await page.setViewportSize({ width: 390, height: 844 });
  const playerModel = page.locator('.lesson-player .lesson-model');
  await page.getByRole('button', { name: 'Thu gọn mô hình 3D', exact: true }).click();
  await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
  await playerModel.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Hiện mô hình 3D', exact: true }).click();
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await page.locator('.lessons-screen').evaluate(node => node.scrollWidth <= node.clientWidth));
  await openStudyEditor(page);
  await page.getByLabel('Tên mục').waitFor();
  await openLessonOutline(page);
  assert((await outline.locator('.catalog-tree').boundingBox()).height >= 70, 'Mobile outline needs usable space for selecting steps');
  await choose('Một');
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await outline.locator('.catalog-tree').isVisible());
  assert(await settings.isVisible());
  await openStudyReader(page);
  await openStudyEditor(page);
  await page.getByLabel('Tên mục').waitFor();
  assert(await settings.isVisible());
}
