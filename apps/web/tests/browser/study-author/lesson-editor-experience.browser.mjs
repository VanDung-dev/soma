import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';
import { readLessonMetadata, unpackLessonTar } from '../../fixtures/lesson-package.fixture.mjs';
import { addLessonSection, createLesson, lessonBody, savedLesson, saveLessonDraft, selectLessonOutlineSection, openStudyReader, openStudyEditor, setReadingProgress } from './lesson-editor-tools.mjs';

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
    [...form.querySelectorAll('.lesson-details-cover, #lesson-write-title, #lesson-school-name, #lesson-author, #lesson-write-summary, #lesson-language-select')]
      .map(element => element.id || element.className)),
  ['lesson-details-cover', 'lesson-write-title', 'lesson-school-name', 'lesson-author', 'lesson-write-summary', 'lesson-language-select']);
  await page.getByLabel('Tên bài học').fill('Thông tin và từng bước');
  await page.getByLabel('Mô tả ngắn').fill('Mô tả trên thẻ bài học.');
  const emptyCover = await writing.getByRole('button', { name: 'Chọn ảnh bìa', exact: true }).boundingBox();
  const logoPicker = writing.getByRole('button', { name: 'Chọn logo trường', exact: true });
  const emptyLogo = await logoPicker.boundingBox();
  assert(emptyLogo.width > 0 && emptyLogo.width === emptyLogo.height);
  assert(Math.abs(emptyLogo.y + emptyLogo.height / 2 - emptyCover.y - emptyCover.height) < 1);
  assert(Math.abs(emptyLogo.x - emptyCover.x - emptyCover.width * 0.05) < 1);
  const cover = await readFile(new URL('../../../public/home/anatomy.png', import.meta.url));
  await page.getByLabel('Ảnh bìa bài học', { exact: true }).setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: cover });
  await writing.locator('.lesson-cover').waitFor();
  const uploadedCover = await writing.locator('.lesson-cover').boundingBox();
  assert.deepEqual([uploadedCover.width, uploadedCover.height], [emptyCover.width, emptyCover.height]);
  const coverActions = writing.locator('.lesson-cover-editor .lesson-cover-actions');
  assert.equal(await coverActions.getByRole('button').count(), 1);
  await coverActions.getByRole('button', { name: 'Sửa ảnh', exact: true }).press('Enter');
  const coverDialog = page.getByRole('dialog', { name: 'Chỉnh sửa ảnh bìa', exact: true });
  await coverDialog.getByRole('button', { name: 'Đổi ảnh bìa', exact: true }).waitFor();
  assert(await coverDialog.getByRole('button', { name: 'Gỡ ảnh bìa', exact: true }).isVisible());
  const coverCropFrame = await coverDialog.locator('.lesson-cover-modal-frame').boundingBox();
  assert(Math.abs(coverCropFrame.width - coverCropFrame.height * 21 / 9) < 1);
  await page.keyboard.press('Escape');
  await coverDialog.waitFor({ state: 'hidden' });
  await saveLessonDraft(page);
  const details = await saved();
  assert.equal(details.summary.vi, 'Mô tả trên thẻ bài học.');
  assert(!details.summary.html);
  assert.match(details.cover, /^images\/[a-f0-9]{64}\.(png|jpg|webp)$/);
  await page.getByRole('button', { name: 'Thoát', exact: true }).click();
  const card = page.locator('.study-card').filter({ hasText: 'Thông tin và từng bước' });
  await card.locator('img').waitFor();
  assert(await card.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
  assert.deepEqual(await card.locator('.study-card-content > :not(.study-card-actions)').allTextContents(), ['Thông tin và từng bước']);
  assert.equal(await card.locator('.lesson-cover > .study-card-type').count(), 0);
  assert.match(await card.locator('.lesson-cover > .study-card-language').textContent(), /VI(?:\/EN)?$/);
  assert.equal(await card.locator('.lesson-school').count(), 0);
  assert.equal(await card.locator('.lesson-school-logo').count(), 0);
  await page.reload();
  await card.locator('img').waitFor();
  await card.getByRole('button', { name: 'Vào học', exact: true }).click();
  await openStudyEditor(page);
  assert.equal(await page.getByLabel('Mô tả ngắn').inputValue(), details.summary.vi);
  assert.equal(await page.locator('.lesson-rich-editor').count(), 0);
  const coverFrame = locator => locator.evaluate(node => {
    const cover = node.getBoundingClientRect();
    const panel = node.closest('.lesson-content-panel').getBoundingClientRect();
    return [cover.x - panel.x, cover.y - panel.y, cover.width, cover.height].map(Math.round);
  });
  const readDetailsOrder = locator => locator.evaluate(node => [...node.querySelectorAll(
    '.lesson-details-cover, #lesson-details-title, .lesson-school-fields, .lesson-reader-author, .lesson-reader-summary, #lesson-language-select',
  )].map(field => field.id || field.classList[0]));
  const editorCoverFrame = await coverFrame(writing.locator('.lesson-cover'));
  await openStudyReader(page);
  const readerDetails = page.locator('.lesson-reader-details');
  const detailsCover = readerDetails.locator('.lesson-cover');
  await detailsCover.locator('img').waitFor();
  assert(await detailsCover.locator('img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
  assert.deepEqual(await coverFrame(detailsCover), editorCoverFrame);
  assert.deepEqual(await readDetailsOrder(readerDetails),
    ['lesson-details-cover', 'lesson-details-title', 'lesson-reader-author', 'lesson-reader-summary']);
  assert.equal(await readerDetails.locator('.lesson-school').count(), 0);
  await openStudyEditor(page);
  const schoolName = 'Trường Soma';
  const school = readerDetails.locator('.lesson-school');
  await page.getByRole('textbox', { name: 'Đơn vị biên soạn', exact: true }).fill(schoolName);
  await openStudyReader(page);
  await school.getByText(schoolName, { exact: true }).waitFor();
  assert.equal(await readerDetails.locator('.lesson-details-cover > .lesson-school-logo').count(), 0);
  await openStudyEditor(page);
  const logo = await readFile(new URL('../../../public/home/radiology.png', import.meta.url));
  await logoPicker.evaluate((node, bytes) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(bytes)], 'school.png', { type: 'image/png' }));
    node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, [...logo]);
  const logoPreview = writing.locator('.lesson-school-logo-controls .lesson-cover-preview-card');
  await logoPreview.locator('img').waitFor();
  const editorCoverBounds = await writing.locator('.lesson-cover').boundingBox();
  const editorLogoBounds = await logoPreview.boundingBox();
  assert(Math.abs(editorLogoBounds.width - editorCoverBounds.width * 0.25) < 1);
  assert.equal(await writing.locator('.lesson-school').count(), 0);
  const logoActions = logoPreview.locator('.lesson-cover-actions');
  const editLogo = logoActions.getByRole('button', { name: 'Sửa ảnh', exact: true });
  assert.equal(await logoActions.getByRole('button').count(), 1);
  await logoPreview.hover();
  assert.equal(await logoActions.evaluate(node => getComputedStyle(node).opacity), '1');
  await editLogo.press('Enter');
  const logoDialog = page.getByRole('dialog', { name: 'Sửa logo', exact: true });
  await logoDialog.getByRole('button', { name: 'Đổi logo trường', exact: true }).waitFor();
  assert(await logoDialog.getByRole('button', { name: 'Gỡ logo trường', exact: true }).isVisible());
  const logoCropFrame = await logoDialog.locator('.lesson-cover-modal-frame').boundingBox();
  assert(Math.abs(logoCropFrame.width - logoCropFrame.height) < 1);
  await logoDialog.getByRole('slider', { name: 'Thu phóng', exact: true }).fill('2');
  const centerX = logoCropFrame.x + logoCropFrame.width / 2;
  const centerY = logoCropFrame.y + logoCropFrame.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 24, centerY + 12);
  await page.mouse.up();
  await logoDialog.getByRole('button', { name: 'Áp dụng', exact: true }).click();
  await logoDialog.waitFor({ state: 'hidden' });
  await saveLessonDraft(page);
  const { schoolLogoCrop } = await saved();
  assert.equal(schoolLogoCrop.zoom, 2);
  assert(schoolLogoCrop.x > 0 && schoolLogoCrop.y > 0);
  await openStudyReader(page);
  assert(await readerDetails.locator('.lesson-details-cover > .lesson-school-logo').evaluate(async frame => {
    await frame.querySelector('img').decode();
    const { width, height } = frame.getBoundingClientRect();
    return width > 0 && width === height && frame.firstElementChild.style.transform.includes('scale(2)');
  }));
  const brandedFields = ['lesson-details-cover', 'lesson-details-title', 'lesson-school-fields', 'lesson-reader-author', 'lesson-reader-summary'];
  assert.deepEqual(await readDetailsOrder(readerDetails), brandedFields);
  assert.equal(await readerDetails.locator('.lesson-school-fields').textContent(), schoolName);
  assert.deepEqual(await coverFrame(detailsCover), editorCoverFrame);
  await openStudyEditor(page);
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
  const outline = await page.locator('.lesson-outline-panel').boundingBox();
  assert(Math.abs(bounds.width - Math.min(canvas.width - 20, 280)) <= 1, 'Part details fit in the model interaction region');
  assert(bounds.x >= outline.x + outline.width && bounds.y < outline.y + outline.height, 'Part details sit beside the collapsed outline');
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
  await selectLessonOutlineSection(page, 'Chỉ nội dung');
  assert(await frame.isHidden());
  assert.equal(await body.innerText(), hidden.instruction.vi.replace(/<[^>]+>/g, ''));
  await setReadingProgress(page, await saved(), hidden.id);
  await openStudyReader(page);
  const player = page.locator('.lesson-player');
  await player.getByRole('heading', { name: 'Chỉ nội dung', exact: true }).waitFor();
  await player.locator('.model-canvas[aria-busy="false"]').waitFor();
  const headerBounds = await player.locator('.lesson-player-header').boundingBox();
  const headingBounds = await player.locator('.lesson-player-heading').boundingBox();
  assert(Math.abs(headingBounds.x + headingBounds.width / 2 - headerBounds.x - headerBounds.width / 2) <= 1, 'The study heading is centered');
  assert.equal(await player.locator('.study-outline-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await player.locator('.explode-control, .structure-search, .lesson-part-card').count(), 0, 'The learner has only camera controls');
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
  await openStudyEditor(page);
  await settingsButton.click();
  await settings.getByRole('button', { name: 'Sao chép cảnh mục trước', exact: true }).click();
  await slider.and(settings.locator('input:enabled')).waitFor();
  await settings.locator('.explode-control output').filter({ hasText: '100%' }).waitFor();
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
  await page.getByRole('button', { name: 'Xuất .somastudy', exact: true }).click();
  const download = await downloadEvent;
  const bytes = await readFile(await download.path());
  const files = unpackLessonTar(brotliDecompressSync(bytes));
  assert(files.has(expected.cover), 'Export includes the lesson cover');
  assert(files.has(expected.schoolLogo), 'Export includes the school logo');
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
    await imported.getByRole('status').filter({ hasText: 'Chưa có học liệu' }).waitFor();
    await imported.locator('input[type=file]').setInputFiles({ name: 'cover.somastudy', mimeType: 'application/octet-stream', buffer: bytes });
    const importedCard = imported.locator('.study-card');
    assert(await importedCard.locator('.lesson-cover img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
    await importedCard.locator('.lesson-school').getByText(schoolName, { exact: true }).waitFor();
    assert.deepEqual(await importedCard.locator('.study-card-content > :not(.study-card-actions)').allTextContents(),
      ['Thông tin và từng bước', schoolName]);
    assert.equal(await importedCard.locator('.lesson-cover > .study-card-type').count(), 0);
    assert.match(await importedCard.locator('.lesson-cover > .study-card-language').textContent(), /VI(?:\/EN)?$/);
    assert(await importedCard.locator('.lesson-school-logo img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
    assert.match(await importedCard.locator('.lesson-school-logo .lesson-cover-viewport').evaluate(node => node.style.transform), /scale\(2\)/);
    const cardCover = await importedCard.locator('.lesson-card-media > .lesson-cover').boundingBox();
    const cardLogo = await importedCard.locator('.lesson-card-media > .lesson-school-logo').boundingBox();
    assert.equal(cardLogo.width, cardLogo.height);
    assert(Math.abs(cardLogo.width - cardCover.width * 0.25) < 1);
    assert(Math.abs(cardLogo.y + cardLogo.height / 2 - cardCover.y - cardCover.height) < 1);
    assert(Math.abs(cardLogo.x - cardCover.x - cardCover.width * 0.05) < 1);
    await importedCard.getByRole('button', { name: 'Vào học', exact: true }).click();
    const importedDetails = imported.locator('.lesson-reader-details');
    await importedDetails.locator('.lesson-school').getByText(schoolName, { exact: true }).waitFor();
    assert.deepEqual(await readDetailsOrder(importedDetails), brandedFields);
    assert.equal(await importedDetails.locator('.lesson-school-fields').textContent(), schoolName);
    await imported.locator('.lesson-player').getByRole('button', { name: 'Thoát', exact: true }).click();
    await imported.evaluate(lesson => localStorage.setItem('soma.lesson-v1:hidden-only', JSON.stringify({
      ...lesson, id: 'hidden-only', cover: undefined, schoolLogo: undefined, schoolLogoCrop: undefined,
      modelId: '', steps: [{ ...lesson.steps[1], showModel: false }],
    })), expected);
    await imported.goto('/lessons/hidden-only/edit');
    await openStudyReader(imported);
    await imported.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true }).click();
    await imported.getByRole('heading', { name: 'Chỉ nội dung', exact: true }).waitFor();
    assert.equal(await imported.locator('.lesson-model:visible, .lesson-preview-issue').count(), 0, 'Hidden-only lessons need no 3D model');
    await openStudyEditor(imported);
    await imported.getByLabel('Tên mục').waitFor();
    await openStudyReader(imported);
    await imported.getByRole('button', { name: 'Thoát', exact: true }).click();
    assert.equal(new URL(imported.url()).pathname, '/study', 'Reader exit goes to the library');
    await imported.locator('.study-card:has(img)').getByRole('button', { name: 'Vào học', exact: true }).click();
    await openStudyEditor(imported);
    await imported.getByRole('button', { name: 'Thoát', exact: true }).click();
    assert.equal(new URL(imported.url()).pathname, '/study', 'Editor exit goes to the library');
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
  await selectLessonOutlineSection(page, 'Chỉ nội dung');
  await page.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
  const external = await saved(); external.title.vi = 'Đã sửa ở tab khác';
  await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), external);
  await page.getByLabel('Tên mục').fill('Không ghi đè tab khác');
  await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
  await page.locator('.lesson-confirm-dialog').getByRole('button', { name: 'Để sau', exact: true }).click();
  await page.locator('.lesson-author-alerts').getByText('Chưa lưu: bài học này đã được sửa ở tab khác.').waitFor();
  assert.deepEqual(await saved(), external);
  assert(await page.locator('.lesson-author-alerts').isVisible());
}

export async function checkLessonHeader(page, selector, headingSelector) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const geometry = await page.locator(selector).evaluate((header, headingSelector) => {
    const box = header.getBoundingClientRect();
    const title = header.querySelector(headingSelector).getBoundingClientRect();
    const style = getComputedStyle(header);
    const titleStyle = getComputedStyle(header.querySelector("h1"));
    return { height: box.height, radius: style.borderRadius, editor: header.classList.contains('lesson-author-bar'),
      titleFontSize: parseFloat(titleStyle.fontSize), titleMargin: titleStyle.marginBlockEnd,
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
  assert(geometry.titleFontSize >= 12 && geometry.titleFontSize <= 18, 'Use the compact workspace title size');
  assert.equal(geometry.titleMargin, '0px');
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
