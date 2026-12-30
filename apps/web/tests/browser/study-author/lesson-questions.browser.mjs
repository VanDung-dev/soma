import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addLessonSection, chooseLessonImage, lessonBody, lessonToolbarButton, createLesson, openStudyReader, openLessonOutline, selectLessonModel, saveLessonDraft, savedLesson } from './lesson-editor-tools.mjs';

export async function checkLessonQuestions(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/study');
  const id = await createLesson(page);
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const title = 'Bài học và câu hỏi';
  const writing = page.locator('#lesson-author-writing');
  const mode = name => button(name, writing.getByRole('group', { name: 'Kiểu mục', exact: true }));
  const next = button('Mục tiếp theo');
  const check = button('Kiểm tra');

  async function addQuestion(prompt) {
    await button('Thêm câu hỏi', writing).click();
    await writing.getByRole('textbox', { name: 'Đề bài', exact: true }).fill(prompt);
    await writing.getByRole('textbox', { name: 'Phương án 1', exact: true }).fill('Đúng');
    await writing.getByRole('textbox', { name: 'Phương án 2', exact: true }).fill('Sai');
    await writing.getByRole('radio', { name: 'Chọn phương án 1 làm đáp án đúng', exact: true }).check();
  }

  await page.getByLabel('Tên bài học', { exact: true }).fill(title);
  await addLessonSection(writing);
  await page.getByLabel('Tên mục', { exact: true }).fill('Đọc và kiểm tra');
  await lessonBody(page).fill('Phần đọc vẫn còn.');
  assert.equal(await writing.getByRole('group', { name: 'Kiểu mục', exact: true }).getByRole('button').count(), 2);
  await mode('Câu hỏi').click();
  await addQuestion('Câu hỏi sau khi đọc');
  await mode('Nội dung').click();
  assert.match(await lessonBody(page).textContent(), /Phần đọc vẫn còn/);
  await mode('Câu hỏi').click();
  await lessonBody(page).waitFor({ state: 'detached' });
  assert.equal(await writing.getByRole('textbox', { name: 'Đề bài', exact: true }).inputValue(), 'Câu hỏi sau khi đọc');

  await selectLessonModel(page, 'collection:baf3076d0495a617');
  await page.locator('.lesson-editor > .model-canvas[aria-busy=false]').waitFor({ timeout: 25000 });
  const singleQuestion = writing.getByRole('checkbox', { name: 'Hiển thị từng câu hỏi' });
  await singleQuestion.check();
  const tagScope = page.getByRole('combobox', { name: 'Gắn thẻ cho' });
  await tagScope.selectOption({ label: 'Câu hỏi 1' });
  assert.equal(await tagScope.locator('option:checked').textContent(), 'Câu hỏi 1');
  await singleQuestion.uncheck();
  await tagScope.waitFor({ state: 'detached' });

  await addLessonSection(await openLessonOutline(page));
  await page.getByLabel('Tên mục', { exact: true }).fill('Mục chỉ có câu hỏi');
  await mode('Câu hỏi').click();
  await addQuestion('Câu hỏi cuối bài');
  await saveLessonDraft(page);
  await openStudyReader(page);
  await button('Vào học', page.locator('.lesson-reader-details')).click();
  await page.getByText('Câu hỏi sau khi đọc', { exact: true }).waitFor();
  await page.locator('.lesson-player > .model-canvas[aria-busy=false]').waitFor({ timeout: 25000 });
  assert(await page.locator('.lesson-player .lesson-model').isVisible());
  assert(await next.isDisabled());

  assert(await check.isDisabled());
  await page.getByText('Trả lời tất cả câu hỏi để kiểm tra.', { exact: true }).waitFor();
  await page.getByRole('radio', { name: 'Sai', exact: true }).check();
  await check.click();
  await page.locator('[data-answer-result=incorrect]').waitFor();
  assert(await next.isDisabled());
  await button('Làm lại', page.locator('.quiz-question-actions')).click();
  await page.getByRole('radio', { name: 'Đúng', exact: true }).check();
  await check.click();
  await next.click();
  await page.getByRole('heading', { name: 'Mục chỉ có câu hỏi', exact: true }).waitFor();
  assert.equal(await page.locator('.lesson-instructions').count(), 0);
  const progressKey = `soma.lesson-progress-v1:${id}`;
  const savedAttempt = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), progressKey);
  assert.equal(savedAttempt.read.length, 1);
  assert.equal(Object.keys(savedAttempt.answers).length, 1);

  const downloadEvent = page.waitForEvent('download');
  await button('Xuất .somastudy', page.locator('.lesson-player .app-menu-bar')).click();
  const download = await downloadEvent;
  const bytes = await readFile(await download.path());
  await page.goto('/study');
  const card = page.locator('.study-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card.waitFor();
  assert.equal(await card.count(), 1);
  await button('Xóa', card).click();
  await page.getByRole('dialog').getByText(`Xóa bài học “${title}”?`, { exact: false }).waitFor();
  await button('Xóa', page.getByRole('dialog')).click();
  await card.waitFor({ state: 'detached' });
  await page.locator('.study-library-page input[type=file]').setInputFiles({
    name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes,
  });
  await card.waitFor();
  const saved = await savedLesson(page, id);
  assert.deepEqual(saved.steps.map(step => [step.mode, step.questions.length]), [['questions', 1], ['questions', 1]]);
  await button('Vào học', card).click();
  await page.locator('.lesson-reader-details').waitFor();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), progressKey), null, 'Deleting a lesson deletes its progress');
  await page.evaluate(([key, progress]) => localStorage.setItem(key, JSON.stringify(progress)), [progressKey, savedAttempt]);
  await page.reload();
  await page.getByRole('heading', { name: 'Mục chỉ có câu hỏi', exact: true }).waitFor();
  await page.getByRole('radio', { name: 'Đúng', exact: true }).check();
  await check.click();
  await button('Hoàn thành').click();
  await page.getByRole('heading', { name: 'Đã hoàn thành bài học', exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.locator('.lessons-screen').evaluate(node => node.scrollWidth <= node.clientWidth));
}

export async function checkLessonImageProgress(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/lessons');
  await createLesson(page);
  await page.getByLabel('Tên bài học').fill('Tiến trình xử lý ảnh');
  await page.evaluate(() => {
    const OriginalWorker = window.Worker;
    window.releaseLessonImages = [];
    window.Worker = class extends OriginalWorker {
      set onmessage(callback) {
        super.onmessage = event => {
          if (event.data.result?.image) window.releaseLessonImages.push(() => callback(event));
          else callback(event);
        };
      }
    };
    window.restoreLessonWorker = () => { window.Worker = OriginalWorker; };
  });
  const image = await readFile(new URL('../../../public/home/anatomy.png', import.meta.url));
  const upload = { name: 'progress.png', mimeType: 'image/png', buffer: image };
  const release = async () => {
    await page.waitForFunction(() => window.releaseLessonImages.length > 0);
    await page.evaluate(() => window.releaseLessonImages.shift()());
  };
  try {
    const cover = page.getByLabel('Ảnh bìa bài học', { exact: true });
    await cover.setInputFiles(upload);
    await page.getByRole('status').filter({ hasText: 'Đang nén ảnh' }).waitFor();
    assert(await cover.isDisabled());
    assert.equal(await page.getByRole('progressbar').getAttribute('value'), null, 'Compression shows an indeterminate indicator');
    if (process.env.SOMA_LESSON_VISUALS) await page.screenshot({ path: '/tmp/soma-cover-compressing.png' });
    await release();
    await page.locator('.lesson-cover').waitFor();
    assert.equal(await page.locator('.lesson-image-progress').count(), 0);
    await addLessonSection(page.locator('#lesson-author-writing'));
    await lessonBody(page).fill('Ảnh trong nội dung');
    const imageButton = lessonToolbarButton(page, 'lessonImage');
    await chooseLessonImage(page, upload);
    await page.getByRole('status').filter({ hasText: 'Đang nén ảnh' }).waitFor();
    await page.waitForFunction(button => button.disabled, await imageButton.elementHandle());
    if (process.env.SOMA_LESSON_VISUALS) await page.screenshot({ path: '/tmp/soma-content-compressing.png' });
    await release();
    await lessonBody(page).locator('img').waitFor();
    await page.locator('.lesson-image-progress').waitFor({ state: 'hidden' });
    await chooseLessonImage(page, { name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
    await page.getByRole('alert').filter({ hasText: 'Không thể thêm ảnh' }).waitFor();
    assert.equal(await page.locator('.lesson-image-progress').count(), 0, 'Failed uploads clear progress');
    assert(await imageButton.isEnabled(), 'Failed uploads allow another attempt');
  } finally { await page.evaluate(() => window.restoreLessonWorker()); }
}
