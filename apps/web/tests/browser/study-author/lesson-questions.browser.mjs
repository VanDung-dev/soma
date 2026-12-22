import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { addLessonSection, chooseLessonImage, lessonBody, lessonToolbarButton, selectLessonOutlineSection, createLesson, openStudyReader, openStudyEditor } from './lesson-editor-tools.mjs';

export async function checkQuizQuestions(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
  const checkQuizOutline = async () => {
    const frame = page.locator('.quiz-workspace-main');
    const outline = page.locator('.quiz-outline-panel');
    const sections = outline.locator('.catalog-tree');
    const toggle = button('Hiện bảng Mục lục');
    await toggle.waitFor();
    const titleFontSize = await page.locator('.quiz-header h1').evaluate(node => parseFloat(getComputedStyle(node).fontSize));
    assert(titleFontSize >= 12 && titleFontSize <= 18, 'Use the compact workspace title size in Quiz');
    assert(await outline.isVisible());
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert(await sections.isVisible());
    assert(await sections.locator('.quiz-outline-row[aria-current="true"] .quiz-outline-status').isVisible());
    if (await page.locator('.quiz-editor').count()) {
      const sectionHeading = sections.locator('.quiz-outline-details + .quiz-outline-section-heading');
      assert(await button('Thêm mục', sectionHeading).isVisible());
    }
    const visibleLayout = frame.locator(':scope > .quiz-model, :scope > .quiz-content-panel');
    const bounds = () => visibleLayout.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    const before = await bounds();
    const credit = await frame.locator('.study-model-credit').evaluate(node => node.getBoundingClientRect().toJSON());
    assert.deepEqual([Math.round(before[0].right - credit.right), Math.round(before[0].bottom - credit.bottom)], [10, 10],
      'Quiz uses the shared bottom-right model attribution');
    const workspaceWidth = await page.locator('.quiz-workspace-shell').evaluate(node => node.getBoundingClientRect().width);
    assert.equal(before[1].width, Math.round(workspaceWidth * .3675), 'Quiz uses the shared study panel width');
    await toggle.click();
    await sections.waitFor();
    const currentRow = button('Câu hỏi của Quiz', outline);
    assert(await currentRow.isVisible());
    const borders = await currentRow.evaluate(row => [getComputedStyle(row.parentElement).borderTopWidth, getComputedStyle(row).borderTopWidth]);
    const editing = await page.locator('.quiz-editor').count() > 0;
    assert.deepEqual(borders, editing ? ['1px', '0px'] : ['0px', '1px'], 'The selected Quiz section has exactly one border');
    assert.deepEqual(await bounds(), before, 'The outline overlays the Quiz workspace without resizing it');
    await page.keyboard.press('Escape');
    await toggle.and(page.locator('[aria-expanded="false"]')).waitFor();
    assert(await sections.isVisible());
    assert(await toggle.evaluate(node => node === node.ownerDocument.activeElement));
  };
  await page.goto('/home');
  const legacy = await page.evaluate(() => {
    const text = vi => ({ vi, en: '' });
    const question = { id: 'old-question', prompt: text('Câu hỏi đã lưu'), explanation: text('Giải thích đã lưu'), answerId: 'a',
      choices: [{ id: 'a', text: text('Đúng') }, { id: 'b', text: text('Sai') }] };
    const lesson = { id: 'lesson-combined', title: text('Bài mẫu đã lưu'), summary: text('Mô tả mẫu'), version: 1, modelId: '',
      steps: [{ id: 'combined', title: text('Mục kết hợp'), kind: 'text', mode: 'content_questions',
        instruction: text('Phần đọc vẫn còn.'), questions: [question] },
      { id: 'question-only', title: text('Mục chỉ có câu hỏi'), kind: 'text', mode: 'questions', instruction: text(''), questions: [question] }] };
    const raw = JSON.stringify(lesson);
    localStorage.setItem('soma.lesson-v1:' + lesson.id, raw);
    localStorage.setItem('soma.quiz-v1:old-standalone', JSON.stringify({ id: 'old-standalone', title: text('Quiz riêng đã lưu'), questions: [question] }));
    return raw;
  });
  await page.goto('/lessons/lesson-combined');
  await button('Vào học').click();
  await page.getByText('Phần đọc vẫn còn.', { exact: true }).waitFor();
  assert.equal(await page.locator('.lesson-questions, .lesson-question-actions').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Mục chỉ có câu hỏi', exact: true }).count(), 0);
  await page.goto('/lessons/lesson-combined/edit');
  await selectLessonOutlineSection(page, 'Mục kết hợp');
  await page.locator('#lesson-write-body[contenteditable=true]').waitFor();
  assert.equal(await button('Thêm câu hỏi').count(), 0);
  await page.goto('/study');
  await page.getByRole('heading', { name: 'Thư viện học tập', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Quiz riêng đã lưu', exact: true }).waitFor();
  const sharedTitle = page.getByRole('heading', { name: 'Bài mẫu đã lưu', exact: true });
  assert.equal(await sharedTitle.count(), 2, 'All shows the original lesson and its migrated quiz');
  const filter = page.getByRole('group', { name: 'Loại', exact: true });
  const search = page.getByRole('searchbox', { name: 'Tìm kiếm' });
  await search.fill('bai mau da luu');
  assert.equal(await page.locator('.study-card').count(), 2, 'Search matches both types without Vietnamese accents');
  await filter.getByRole('button', { name: 'Lessons', exact: true }).click();
  assert.equal(await page.locator('.study-card[data-kind="lesson"]').count(), 1);
  assert.equal(await page.locator('.study-card[data-kind="quiz"]').count(), 0);
  await filter.getByRole('button', { name: 'Quiz', exact: true }).click();
  assert.equal(await page.locator('.study-card[data-kind="quiz"]').count(), 1);
  assert.equal(await page.locator('.study-card[data-kind="lesson"]').count(), 0);
  await search.fill('');
  await filter.getByRole('button', { name: 'Tất cả', exact: true }).click();
  assert.equal(await sharedTitle.count(), 2);
  await page.goto('/quiz');
  await page.reload();
  await page.getByRole('heading', { name: 'Bài mẫu đã lưu', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Bài mẫu đã lưu', exact: true }).count(), 1);
  await page.goto('/quiz/quiz-from-lesson-combined');
  await button('Làm bài').click();
  await page.getByRole('radio', { name: 'Đúng', exact: true }).check();
  assert.equal(await page.getByText('Phần đọc vẫn còn.', { exact: true }).count(), 0);
  assert.equal(await page.locator('[data-reading]').count(), 0);
  const next = button('Mục tiếp theo');
  assert(await next.isDisabled());
  await button('Kiểm tra').click();
  await page.getByText('Giải thích đã lưu', { exact: true }).waitFor();
  assert(await next.isEnabled());
  await next.click();
  await page.getByRole('heading', { name: 'Mục chỉ có câu hỏi', exact: true }).waitFor();
  await page.getByRole('radio', { name: 'Đúng', exact: true }).check();
  await button('Kiểm tra').click();
  await button('Hoàn thành').click();
  await page.getByRole('heading', { name: 'Đã hoàn thành bộ đề', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('soma.lesson-v1:lesson-combined')), legacy);
  await page.goto('/quiz');
  await button('Tạo Quiz').click();
  await page.waitForURL(/\/quiz\/[a-z0-9]+$/);
  await openStudyEditor(page);
  await page.waitForURL(/\/quiz\/[a-z0-9]+\/edit$/);
  await page.locator('#quiz-author-outline .catalog-tree').waitFor();
  assert(await page.locator('#quiz-author-outline .quiz-outline-add').isVisible());
  const editUrl = page.url();
  const id = new URL(editUrl).pathname.split('/')[2];
  const quiz = 'Quiz tạo mới';
  const writing = page.locator('#quiz-author-writing');
  await page.getByLabel('Tên bộ đề', { exact: true }).fill(quiz);
  await button('Thêm mục', writing).click();
  await page.getByLabel('Tên mục', { exact: true }).fill('Câu hỏi của Quiz');
  assert.equal(await page.locator('[contenteditable=true]').count(), 0);
  await button('Thêm câu hỏi', writing).click();
  await page.getByRole('textbox', { name: 'Đề bài', exact: true }).fill('Chọn đáp án thử nghiệm.');
  await page.getByRole('textbox', { name: 'Phương án 1', exact: true }).fill('Đáp án A');
  await page.getByRole('textbox', { name: 'Phương án 2', exact: true }).fill('Đáp án B');
  await page.getByRole('radio', { name: 'Chọn phương án 1 làm đáp án đúng', exact: true }).check();
  await button('Thiết lập 3D').click();
  const settings = page.locator('.quiz-model-settings[data-open=true]');
  await settings.locator('.structure-tree > li[data-target-id="collection:baf3076d0495a617"] > .folder-row input[type=checkbox]').check();
  await button('Áp dụng', settings).click();
  await page.locator('.quiz-editor > .model-canvas[aria-busy=false]').waitFor({ timeout: 25000 });
  const singleQuestion = writing.getByRole('checkbox', { name: 'Hiển thị từng câu hỏi' });
  await singleQuestion.check();
  const tagScope = page.getByRole('combobox', { name: 'Gắn thẻ cho' });
  await tagScope.selectOption({ label: 'Câu hỏi 1' });
  assert.equal(await tagScope.locator('option:checked').textContent(), 'Câu hỏi 1');
  await singleQuestion.uncheck();
  await tagScope.waitFor({ state: 'detached' });
  await button('Lưu bộ đề').click();
  await button('Đã lưu').waitFor();
  await checkQuizOutline();
  await openStudyReader(page);
  await button('Làm bài', page.locator('.quiz-reader-details')).click();
  await page.locator('.quiz-player > .model-canvas[aria-busy=false]').waitFor({ timeout: 25000 });
  assert(await page.locator('.quiz-player .quiz-model').isVisible());
  await checkQuizOutline();
  await page.getByRole('radio', { name: 'Đáp án B', exact: true }).check();
  await button('Kiểm tra').click();
  await page.locator('[data-answer-result=incorrect]').waitFor();
  const progressKey = `soma.quiz-progress-v1:${id}`;
  const savedAttempt = await page.evaluate(key => localStorage.getItem(key), progressKey);
  assert(savedAttempt);
  const downloadEvent = page.waitForEvent('download');
  await button('Xuất .somaquiz', page.locator('.quiz-player .app-menu-bar')).click();
  const download = await downloadEvent;
  assert(download.suggestedFilename().endsWith('.somaquiz'));
  const bytes = await readFile(await download.path());
  await page.goto('/quiz');
  const card = page.locator('.study-card[data-kind="quiz"]').filter({ has: page.getByRole('heading', { name: quiz, exact: true }) });
  await card.waitFor();
  assert.equal(await card.getByRole('button').count(), 3);
  assert(await button('Xuất .somaquiz', card).isVisible());
  await button('Xóa', card).click();
  await button('Xóa', page.getByRole('dialog')).click();
  await card.waitFor({ state: 'detached' });
  await page.locator('.study-library-page input[type=file]').setInputFiles({
    name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: bytes,
  });
  await page.getByRole('heading', { name: quiz, exact: true }).waitFor();
  await page.goto('/quiz/' + id);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), progressKey), savedAttempt);
  await page.locator('.quiz-player > .model-canvas[aria-busy=false]').waitFor({ timeout: 25000 });
  assert(await page.locator('.quiz-player .quiz-model').isVisible());
  await checkQuizOutline();
  await page.getByRole('radio', { name: 'Đáp án A', exact: true }).check();
  await button('Kiểm tra').click();
  await button('Hoàn thành').click();
  await page.getByRole('heading', { name: 'Đã hoàn thành bộ đề', exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.locator('.quiz-screen').evaluate(node => node.scrollWidth <= node.clientWidth));
  await page.goto('/lessons');
  await page.getByRole('heading', { name: 'Bài mẫu đã lưu', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: quiz, exact: true }).count(), 0);
  await page.goto('/quiz');
  const copied = page.locator('.study-card[data-kind="quiz"]').filter({ has: page.getByRole('heading', { name: 'Bài mẫu đã lưu', exact: true }) });
  await button('Xóa', copied).click();
  await button('Xóa', page.getByRole('dialog')).click();
  await copied.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('heading', { name: 'Quiz riêng đã lưu', exact: true }).waitFor();
  assert.equal(await copied.count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('soma.lesson-v1:lesson-combined')), legacy);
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
