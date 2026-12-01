import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';
import { readLessonMetadata, unpackLessonTar } from './lesson-package.fixture.mjs';
import { addLessonSection, createLesson, lessonBody, savedLesson, saveLessonDraft } from './lesson-editor-tools.mjs';

export async function checkLessonEditorExperience(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/lessons');
  const id = await createLesson(page);
  const saved = () => savedLesson(page, id);
  const writing = page.locator('#lesson-author-writing');
  const frame = page.locator('.lesson-scene-region');
  assert.equal(await page.locator('.lesson-model:visible, .lesson-rich-editor, .structure-search:visible').count(), 0, 'Lesson details are a simple card form');
  await page.locator('.lesson-author-bar .lesson-writing-language').getByText('Tiếng Việt', { exact: true }).waitFor();
  assert.deepEqual(await writing.locator('.lesson-details-form').evaluate(form =>
    [...form.querySelectorAll('.lesson-details-cover, .lesson-language-selector, #lesson-write-title, #lesson-author, #lesson-write-summary')]
      .map(element => element.id || element.className)),
  ['lesson-details-cover', 'lesson-language-select', 'lesson-write-title', 'lesson-author', 'lesson-write-summary']);
  await page.getByLabel('Tên bài học').fill('Thông tin và từng bước');
  await page.getByLabel('Mô tả ngắn').fill('Mô tả trên thẻ bài học.');
  const cover = await readFile(new URL('../public/home/anatomy.png', import.meta.url));
  await page.getByLabel('Ảnh bìa bài học', { exact: true }).setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: cover });
  await writing.locator('.lesson-cover').waitFor();
  await saveLessonDraft(page);
  const details = await saved();
  assert.equal(details.summary.vi, 'Mô tả trên thẻ bài học.');
  assert(!details.summary.html);
  assert.match(details.cover, /^images\/[a-f0-9]{64}\.(png|jpg|webp)$/);
  await page.getByRole('button', { name: 'Thoát', exact: true }).click();
  const card = page.locator('.lesson-card').filter({ hasText: 'Thông tin và từng bước' });
  await card.locator('img').waitFor();
  assert(await card.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
  assert.equal(await card.locator('h3 + .lesson-card-author + .lesson-card-summary').count(), 1);
  await page.reload();
  await card.locator('img').waitFor();
  await card.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
  assert.equal(await page.getByLabel('Mô tả ngắn').inputValue(), details.summary.vi);
  assert.equal(await page.locator('.lesson-rich-editor').count(), 0);
  const coverFrame = locator => locator.evaluate(node => {
    const cover = node.getBoundingClientRect();
    const panel = node.closest('.lesson-content-panel').getBoundingClientRect();
    return [cover.x - panel.x, cover.y - panel.y, cover.width, cover.height].map(Math.round);
  });
  const editorCoverFrame = await coverFrame(writing.locator('.lesson-cover'));
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const readerDetails = page.locator('.lesson-reader-details');
  const detailsCover = readerDetails.locator('.lesson-cover');
  await detailsCover.locator('img').waitFor();
  assert(await detailsCover.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
  assert.deepEqual(await coverFrame(detailsCover), editorCoverFrame);
  assert.equal(await readerDetails.locator('h2 + .lesson-reader-author + .lesson-reader-summary').count(), 1);
  await page.getByRole('button', { name: 'Quay lại soạn bài', exact: true }).click();
  await addLessonSection(writing);
  await page.getByLabel('Tên mục').fill('Hai dòng');
  assert.equal(await page.locator('#lesson-author-inspector, #lesson-toggle-inspector, #lesson-scene-structures').count(), 0);
  const settingsButton = page.getByRole('button', { name: 'Thiết lập 3D', exact: true });
  await settingsButton.click();
  const settings = page.locator('.lesson-model-settings[data-open="true"]');
  const search = settings.locator('.lesson-scene-tree').getByRole('searchbox');
  await search.and(settings.locator('input:enabled')).waitFor();
  assert.equal(await page.locator('.structure-search').count(), 1);
  assert.equal(await settings.locator('.structure-tree > li').count(), 9, 'Model and structure settings share one panel');
  const ids = [];
  for (const query of ['xương hàm dưới', 'masseter right']) {
    await search.fill(query);
    const option = settings.locator('.structure-tree [data-structure-id] > .tree-name[data-search-best]');
    await option.locator('mark').first().waitFor();
    const row = option.locator('..');
    const visible = row.getByRole('checkbox');
    await search.press('Enter');
    assert.equal(await visible.isChecked(), false, 'Searching does not add a structure to the model');
    ids.push(await row.getAttribute('data-structure-id'));
    await visible.check();
    await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
    await option.click();
  }
  const part = frame.getByRole('region', { name: 'Thông tin bộ phận' });
  await part.getByRole('heading').waitFor();
  assert.equal(await part.locator('.lesson-part-actions .lesson-button').count(), 1);
  const bounds = await part.boundingBox();
  const canvas = await frame.boundingBox();
  assert(Math.abs(bounds.x - canvas.x - 10) <= 1);
  assert(Math.abs(bounds.width - Math.min(canvas.width - 20, 280)) <= 1, 'Part details fit in the model interaction region');
  assert(Math.abs(bounds.y - canvas.y - 44) <= 1, 'Part details sit below the model attribution');
  await search.fill('');
  await settings.locator('.structure-tree > li > .tree-row .tree-name').first().click();
  await part.waitFor({ state: 'hidden' });
  assert.equal(await part.count(), 0, 'Browsing a group clears the previous part card');
  await settings.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await saveLessonDraft(page);
  assert.deepEqual((await saved()).steps[0].visibleIds, ids);
  const body = lessonBody(page);
  await body.fill('Dòng thứ nhất');
  await body.press('End');
  await body.press('Enter');
  assert.equal(await page.locator('.lesson-author-alerts').count(), 0, 'Enter must not report a storage conflict');
  await page.keyboard.type('Dòng thứ hai');
  await body.press('Shift+Enter');
  await page.keyboard.type('Dòng thứ ba');
  await body.press('ControlOrMeta+z');
  await body.press('ControlOrMeta+Shift+z');
  assert.equal(await page.locator('.lesson-author-alerts').count(), 0);
  await settingsButton.click();
  const slider = settings.getByRole('slider', { name: 'Mức độ tách', exact: true });
  await settings.getByRole('button', { name: 'Hủy', exact: true }).and(settings.locator(':focus')).waitFor();
  await slider.and(settings.locator('input:enabled')).waitFor();
  await slider.fill('100');
  await settings.locator('.explode-control output').filter({ hasText: '100%' }).waitFor();
  await settings.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await saveLessonDraft(page);
  assert.equal(await part.count(), 0, 'Saving must not reopen dismissed part information');
  const first = (await saved()).steps[0];
  assert.equal(first.view.explosion, 100);
  await addLessonSection(writing);
  await page.getByLabel('Tên mục').fill('Chỉ nội dung');
  await body.fill('Bước này không hiển thị mô hình.');
  assert(await frame.isHidden());
  await saveLessonDraft(page);
  const hidden = (await saved()).steps[1];
  assert.deepEqual(hidden.modelIds, []);
  assert.equal(hidden.showModel, undefined);
  await page.reload();
  await page.getByLabel('Tên bài học').waitFor();
  assert.equal(await page.locator('.lesson-model:visible, .lesson-rich-editor').count(), 0);
  await page.locator('#lesson-author-outline .lesson-outline-row').filter({ hasText: 'Chỉ nội dung' }).click();
  assert(await frame.isHidden());
  assert.equal(await body.innerText(), hidden.instruction.vi.replace(/<[^>]+>/g, ''));
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const player = page.locator('.lesson-player');
  await player.getByRole('heading', { name: 'Chỉ nội dung', exact: true }).waitFor();
  await player.locator('.model-canvas[aria-busy="false"]').waitFor();
  const headerBounds = await player.locator('.lesson-player-header').boundingBox();
  const headingBounds = await player.locator('.lesson-player-heading').boundingBox();
  assert(Math.abs(headingBounds.x + headingBounds.width / 2 - headerBounds.x - headerBounds.width / 2) <= 1, 'The preview heading is centered');
  assert(await player.locator('.lesson-reader-outline').isVisible());
  assert.equal(await player.locator('.explode-control, .structure-search, .lesson-part-card').count(), 0, 'Student preview has only camera controls');
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await checkLessonHeader(page, '.lesson-player-header', '.lesson-player-heading');
    assert(await player.evaluate(node => node.scrollWidth <= node.clientWidth));
  }
  const viewer = await player.locator('canvas').elementHandle();
  assert(await player.locator('.lesson-model').isHidden());
  assert.equal(await player.locator('.lesson-workspace').getAttribute('data-model'), 'false');
  await player.getByRole('button', { name: 'Mục trước', exact: true }).click();
  assert(await player.locator('.lesson-model').isVisible());
  await player.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
  assert(await player.locator('.lesson-model').isHidden());
  assert(await viewer.evaluate(canvas => canvas === document.querySelector('.lesson-player canvas')), 'Changing model visibility keeps the learner viewer');
  await page.getByRole('button', { name: 'Quay lại soạn bài', exact: true }).click();
  await settingsButton.click();
  await settings.getByRole('button', { name: 'Sao chép cảnh mục trước', exact: true }).click();
  await slider.and(settings.locator('input:enabled')).waitFor();
  assert.equal(await slider.inputValue(), '100');
  await settings.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert(await page.locator('.lessons-screen').evaluate(node => node.scrollWidth <= node.clientWidth));
    await checkLessonHeader(page, '.lesson-author-bar', '.lesson-author-heading');
    assert.equal(await page.locator('.structure-search').count(), 1);
    assert((await frame.locator('.lesson-scene-viewport').boundingBox()).height >= 140);
  }
  await saveLessonDraft(page);
  const expected = await saved();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất .lesson.br', exact: true }).click();
  const download = await downloadEvent;
  const bytes = await readFile(await download.path());
  const files = unpackLessonTar(brotliDecompressSync(bytes));
  assert(files.has(expected.cover), 'Export includes the lesson cover');
  const metadata = JSON.parse(new TextDecoder().decode(files.get('lesson.json')));
  assert.equal(metadata.steps[0].targetId, undefined);
  assert.match(metadata.steps[0].sceneRef, /^[a-f0-9]{64}$/);
  for (const id of expected.steps.flatMap(step => step.modelIds ?? [])) assert(metadata.preloadModelIds.includes(id));
  const exported = readLessonMetadata(files);
  expected.steps.forEach((step, index) => {
    if (!step.view) return;
    const camera = exported.steps[index].view.camera;
    assert(camera.pan.every((value, axis) => Math.abs(value - step.view.camera.pan[axis]) < 1e-14), 'Camera pan survives JSON round-trip precision');
    camera.pan = step.view.camera.pan;
  });
  assert.deepEqual(exported, expected);
  const fresh = await page.context().browser().newContext({ baseURL: new URL(page.url()).origin });
  try {
    const imported = await fresh.newPage();
    await imported.goto('/lessons');
    await imported.getByRole('status').filter({ hasText: 'Chưa có bài học' }).waitFor();
    await imported.locator('input[type=file]').setInputFiles({ name: 'cover.lesson.br', mimeType: 'application/octet-stream', buffer: bytes });
    await imported.locator('.lesson-card img').waitFor();
    assert(await imported.locator('.lesson-card img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
    await imported.evaluate(lesson => localStorage.setItem('soma.lesson-v1:hidden-only', JSON.stringify({
      ...lesson, id: 'hidden-only', cover: undefined, modelId: '', steps: [{ ...lesson.steps[1], showModel: false }],
    })), expected);
    await imported.goto('/lessons/hidden-only/edit');
    await imported.getByRole('button', { name: 'Xem trước', exact: true }).click();
    await imported.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true }).click();
    await imported.getByRole('heading', { name: 'Chỉ nội dung', exact: true }).waitFor();
    assert.equal(await imported.locator('.lesson-model:visible, .lesson-preview-issue').count(), 0, 'Hidden-only lessons need no 3D model');
    await imported.getByRole('button', { name: 'Quay lại soạn bài', exact: true }).click();
    await imported.getByLabel('Tên bài học').waitFor();
    await imported.getByRole('button', { name: 'Xem trước', exact: true }).click();
    await imported.getByRole('button', { name: 'Thoát', exact: true }).click();
    assert.equal(new URL(imported.url()).pathname, '/lessons', 'Preview exit goes to the library');
    await imported.locator('.lesson-card:has(img)').getByRole('button', { name: 'Chỉnh sửa', exact: true }).click();
    await imported.getByRole('button', { name: 'Thoát', exact: true }).click();
    assert.equal(new URL(imported.url()).pathname, '/lessons', 'Editor exit goes to the library');
  } finally { await fresh.close(); }
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith('soma.lesson-v1:')) throw new DOMException('Full', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await page.getByLabel('Tên mục').fill('Chưa ghi được');
  await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
  await page.locator('.lesson-author-alerts').waitFor();
  assert.deepEqual(await saved(), expected);
  assert.equal(await writing.getByRole('status').filter({ hasText: 'Đã lưu bài học trên thiết bị.' }).count(), 0);
  await page.reload();
  await page.getByLabel('Tên bài học').waitFor();
  await page.locator('#lesson-author-outline .lesson-outline-row').filter({ hasText: 'Chỉ nội dung' }).click();
  await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
  const external = await saved(); external.title.vi = 'Đã sửa ở tab khác';
  await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), external);
  await page.getByLabel('Tên mục').fill('Không ghi đè tab khác');
  await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
  await page.locator('.lesson-author-alerts').waitFor();
  assert.deepEqual(await saved(), external);
  assert(await page.locator('.lesson-author-alerts').isVisible());
}

export async function checkLessonHeader(page, selector, headingSelector) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const geometry = await page.locator(selector).evaluate((header, headingSelector) => {
    const box = header.getBoundingClientRect();
    const title = header.querySelector(headingSelector).getBoundingClientRect();
    const style = getComputedStyle(header);
    return { height: box.height, radius: style.borderRadius, editor: header.classList.contains('lesson-author-bar'),
      inset: Math.min(parseFloat(style.paddingLeft), parseFloat(style.paddingRight)),
      titleContained: title.left >= box.left && title.right <= box.right,
      center: title.x + title.width / 2 - box.x - box.width / 2,
      buttons: [...header.querySelectorAll('.lesson-button, .controls-info')].filter(button => button.getBoundingClientRect().width).map(button => {
        const child = button.getBoundingClientRect();
        return { height: child.height, radius: getComputedStyle(button).borderRadius, inset: Math.min(child.x - box.x, box.right - child.right),
          overlapsTitle: child.left < title.right && child.right > title.left && child.top < title.bottom && child.bottom > title.top,
          contained: child.top >= box.top && child.bottom <= box.bottom };
      }) };
  }, headingSelector);
  assert(geometry.height >= 48);
  assert.equal(geometry.radius, '24px');
  assert(geometry.titleContained, 'Keep the title within the header');
  if (geometry.editor || page.viewportSize().width >= 601) assert(Math.abs(geometry.center) <= 1, 'Center the lesson title');
  for (const button of geometry.buttons) {
    assert.equal(button.height, 28);
    assert.equal(button.radius, '14px');
    assert(button.contained, 'Wrapped toolbar controls stay inside the header');
    assert(button.inset >= geometry.inset - 0.5, 'Toolbar controls respect the header padding');
    assert(!button.overlapsTitle, 'Toolbar controls must not overlap the title');
  }
}
