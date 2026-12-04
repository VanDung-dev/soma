import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';
import { readLessonMetadata, unpackLessonTar } from './lesson-package.fixture.mjs';
import { addLessonSection, chooseLessonImage, lessonBody, lessonToolbarButton, savedLesson, saveLessonDraft } from './lesson-editor-tools.mjs';
import { checkLessonHeader } from './lesson-editor-experience.browser.mjs';

export async function checkLessonQuestions(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/lessons');
  await page.getByRole('button', { name: 'Tạo bài học', exact: true }).click();
  await page.getByLabel('Tên bài học').fill('Bài học nhiều câu hỏi');
  const url = page.url();
  const saved = () => savedLesson(page);
  const writing = page.locator('#lesson-author-writing');
  await addLessonSection(writing);
  await page.getByLabel('Tên mục').and(writing.locator(':focus')).waitFor();
  await page.getByLabel('Tên mục').fill('Hai câu hỏi');
  await lessonBody(page).fill('Nội dung phải còn sau khi chuyển tab.');
  const contentTab = writing.getByRole('tab', { name: 'Nội dung', exact: true });
  const questionTab = writing.getByRole('tab', { name: 'Câu hỏi', exact: true });
  await contentTab.focus();
  await contentTab.press('ArrowRight');
  assert.equal(await questionTab.getAttribute('aria-selected'), 'true');
  assert(await lessonBody(page).isHidden());
  const addQuestion = writing.getByRole('button', { name: 'Thêm câu hỏi', exact: true });
  await addQuestion.click();
  await addQuestion.click();
  const questions = page.locator('.lesson-question-editor > fieldset');
  for (let i = 0; i < 2; i++) {
    await questions.nth(i).getByLabel('Đề bài', { exact: true }).fill(`Đề bài ${i + 1}`);
    await questions.nth(i).getByLabel('Phương án 1', { exact: true }).fill(`Sai ${i + 1}`);
    await questions.nth(i).getByLabel('Phương án 2', { exact: true }).fill(`Đúng ${i + 1}`);
    await questions.nth(i).getByRole('radio', { name: 'Chọn phương án 2 làm đáp án đúng', exact: true }).check();
    await questions.nth(i).getByLabel('Giải thích đáp án', { exact: true }).fill(`Giải thích ${i + 1}`);
  }
  await questions.first().getByRole('button', { name: 'Thêm phương án trả lời', exact: true }).click();
  await questions.first().getByLabel('Phương án 3', { exact: true }).fill('   ');
  assert(await questions.first().getByRole('radio', { name: 'Chọn phương án 2 làm đáp án đúng', exact: true }).isChecked());
  assert(await questions.first().getByRole('radio', { name: 'Chọn phương án 3 làm đáp án đúng', exact: true }).isDisabled());
  await questions.nth(1).getByRole('button', { name: 'Thêm phương án trả lời', exact: true }).click();
  await questions.nth(1).getByLabel('Phương án 3', { exact: true }).fill('Đúng bổ sung');
  assert(await questions.nth(1).getByRole('checkbox', { name: 'Chọn phương án 2 làm đáp án đúng', exact: true }).isChecked());
  await questions.nth(1).getByRole('checkbox', { name: 'Chọn phương án 3 làm đáp án đúng', exact: true }).check();
  await questions.nth(1).getByLabel('Phương án 1', { exact: true }).fill('   ');
  assert(await questions.nth(1).getByRole('status').filter({ hasText: 'Chọn lại một đáp án đúng' }).isVisible());
  assert.equal(await questions.nth(1).locator('input[type=radio]:checked').count(), 0);
  await questions.nth(1).getByLabel('Phương án 1', { exact: true }).fill('Sai 2');
  await addQuestion.click();
  await questions.nth(2).getByLabel('Đề bài', { exact: true }).fill('   ');
  await saveLessonDraft(page);
  const both = (await saved()).steps[0];
  assert.equal(both.mode, 'content_questions');
  assert.equal(both.questions[0].choices[2].text.vi, '   ');
  assert.deepEqual(both.questions[1].answerIds, both.questions[1].choices.slice(1).map(choice => choice.id));
  assert.equal(both.questions[2].prompt.vi, '   ', 'Whitespace drafts remain saved');
  await contentTab.click();
  assert(await questions.first().isHidden());
  assert.equal(await lessonBody(page).innerText(), 'Nội dung phải còn sau khi chuyển tab.');
  assert(await page.getByRole('button', { name: 'Đã lưu', exact: true }).isDisabled());
  await page.reload();
  await page.locator('#lesson-author-outline .lesson-outline-row').filter({ hasText: 'Hai câu hỏi' }).click();
  await lessonBody(page).waitFor();
  assert.deepEqual((await saved()).steps[0], both);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await checkLessonHeader(page, '.lesson-author-bar', '.lesson-author-heading');
    assert(await writing.evaluate(node => node.scrollWidth <= node.clientWidth));
    if (process.env.SOMA_LESSON_VISUALS) await page.screenshot({ path: `/tmp/soma-question-editor-${width}.png` });
  }
  const original = await saved();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất .lesson.br', exact: true }).click();
  const bytes = await readFile(await (await downloadEvent).path());
  const files = unpackLessonTar(brotliDecompressSync(bytes));
  assert.deepEqual(readLessonMetadata(files), original);
  const exercise = async root => {
    const finish = root.getByRole('button', { name: 'Hoàn thành', exact: true });
    const check = root.getByRole('button', { name: 'Kiểm tra đáp án', exact: true });
    const redo = root.getByRole('button', { name: 'Làm lại', exact: true });
    const question = index => root.getByRole('region', { name: `Câu hỏi ${index}`, exact: true });
    const option = (index, text) => question(index).locator('.lesson-choice-grid label').filter({ hasText: text });
    const explanation = index => question(index).getByRole('region', { name: 'Giải thích đáp án', exact: true });
    assert(await finish.isDisabled());
    assert(await root.locator('.lesson-content-panel > :last-child').getByRole('button', { name: 'Kiểm tra đáp án', exact: true }).isEnabled());
    await check.click();
    assert.equal(await root.locator('.lesson-questions input:checked').count(), 0);
    for (const index of [1, 2]) {
      assert.equal(await option(index, `Đúng ${index}`).getAttribute('data-answer-result'), 'correct');
      const status = question(index).getByRole('status');
      assert.equal(await status.getAttribute('class'), 'sr-only');
      assert.equal(await status.textContent(), 'Chưa trả lời.');
      assert(await explanation(index).isVisible());
    }
    assert(await finish.isDisabled(), 'Revealing unanswered questions does not complete the lesson');
    await redo.click();
    assert.equal(await root.locator('[data-answer-result], .lesson-answer-explanation').count(), 0);
    await question(1).getByRole('radio', { name: 'Sai 1', exact: true }).check();
    await question(2).getByRole('checkbox', { name: 'Đúng 2', exact: true }).check();
    assert.equal(await option(1, 'Sai 1').evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
    await check.click();
    const wrongStatus = question(1).getByRole('status');
    assert.equal(await wrongStatus.getAttribute('class'), 'sr-only');
    assert.equal(await wrongStatus.textContent(), 'Đáp án chưa đúng.');
    assert.equal(await option(1, 'Sai 1').getAttribute('data-answer-result'), 'incorrect');
    assert.notEqual(await option(1, 'Sai 1').evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await option(1, 'Đúng 1').getAttribute('data-answer-result'), 'correct');
    assert.equal(await question(2).getByRole('status').textContent(), 'Đáp án chưa đúng.');
    assert.equal(await option(2, 'Đúng 2').getAttribute('data-answer-result'), 'correct');
    assert.equal(await option(2, 'Đúng bổ sung').getAttribute('data-answer-result'), 'correct');
    assert(await finish.isDisabled(), 'Selecting only one correct option does not finish a multiple-answer question');
    await redo.click();
    assert.equal(await root.locator('.lesson-questions input:checked').count(), 0);
    assert.equal(await root.locator('[data-answer-result], .lesson-answer-explanation').count(), 0);
    await question(1).getByRole('radio', { name: 'Đúng 1', exact: true }).check();
    await question(2).getByRole('checkbox', { name: 'Đúng 2', exact: true }).check();
    await question(2).getByRole('checkbox', { name: 'Đúng bổ sung', exact: true }).check();
    await check.click();
    assert(await finish.isEnabled());
    assert(await question(1).getByRole('radio', { name: 'Đúng 1', exact: true }).isDisabled());
    assert(await explanation(2).getByText('Giải thích 2', { exact: true }).isVisible());
    assert.equal(await explanation(2).evaluate(node => getComputedStyle(node).borderTopWidth), '1px');
    assert.notEqual(await explanation(2).evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await question(2).getByText('Chính xác.', { exact: true }).count(), 0);
    await finish.click();
    await root.getByRole('heading', { name: 'Đã hoàn thành bài học', exact: true }).waitFor();
    await root.getByRole('button', { name: 'Xem lại bài học', exact: true }).click();
    assert(await question(2).getByRole('checkbox', { name: 'Đúng 2', exact: true }).isChecked());
    assert(await question(2).getByRole('checkbox', { name: 'Đúng bổ sung', exact: true }).isChecked(), 'Review preserves every correct selection');
    assert.equal(await question(2).locator('[data-answer-result="correct"]').count(), 2);
  };
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  assert.equal(await page.locator('.lesson-player').getByRole('region', { name: /Câu hỏi \d/ }).count(), 2);
  const previewQuestion = page.getByRole('region', { name: 'Câu hỏi 1', exact: true });
  assert(await previewQuestion.getByRole('heading', { name: 'Câu hỏi 1', exact: true }).isVisible());
  assert.equal(await previewQuestion.getByRole('radio').count(), 2);
  assert.equal(await page.getByRole('region', { name: 'Câu hỏi 2', exact: true }).locator('.lesson-answer-control svg').count(), 3);
  assert.equal(await page.locator('.lesson-preview-issue').count(), 0);
  assert(await page.getByRole('button', { name: 'Hoàn thành', exact: true }).isEnabled());
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await checkLessonHeader(page, '.lesson-player-header', '.lesson-player-heading');
    if (width === 320 || width === 1440) {
      const columns = await previewQuestion.locator('.lesson-choice-grid').evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length);
      assert.equal(columns, width === 320 ? 1 : 2);
    }
    if (process.env.SOMA_LESSON_VISUALS) await page.screenshot({ path: `/tmp/soma-question-preview-${width}.png` });
  }
  await previewQuestion.getByRole('radio', { name: 'Đúng 1', exact: true }).check();
  assert.equal(await previewQuestion.locator('[data-answer-result]').count(), 0);
  await page.getByRole('button', { name: 'Kiểm tra đáp án', exact: true }).click();
  await previewQuestion.locator('[data-answer-result="correct"]').waitFor();
  assert(await previewQuestion.getByRole('region', { name: 'Giải thích đáp án', exact: true }).isVisible());
  assert.equal(await page.locator('.lesson-answer-explanation').count(), 2);
  await page.getByRole('button', { name: 'Làm lại', exact: true }).click();
  assert.equal(await page.locator('.lesson-questions input:checked, .lesson-answer-explanation').count(), 0);
  assert.deepEqual(await saved(), original);
  await page.getByRole('button', { name: 'Quay lại soạn bài', exact: true }).click();
  await addLessonSection(writing);
  await page.getByLabel('Tên mục').fill('Chỉ câu hỏi');
  assert.equal(await contentTab.getAttribute('aria-selected'), 'true');
  await lessonBody(page).press('Space');
  await lessonBody(page).press('Space');
  await questionTab.click();
  await addQuestion.click();
  await questions.first().getByLabel('Đề bài', { exact: true }).fill('Mục này dùng kiểu nào?');
  await questions.first().getByLabel('Phương án 1', { exact: true }).fill('Câu hỏi');
  await questions.first().getByLabel('Phương án 2', { exact: true }).fill('Nội dung');
  await questions.first().getByRole('radio', { name: 'Chọn phương án 1 làm đáp án đúng', exact: true }).check();
  await questions.first().getByRole('button', { name: 'Thêm phương án trả lời', exact: true }).click();
  await questions.first().getByLabel('Phương án 3', { exact: true }).fill('Kết hợp');
  await saveLessonDraft(page);
  assert.equal((await saved()).steps[1].mode, 'questions');
  await page.reload();
  await page.locator('#lesson-author-outline').getByRole('button', { name: 'Chỉ câu hỏi', exact: true }).click();
  assert.equal(await questionTab.getAttribute('aria-selected'), 'true');
  assert(await lessonBody(page).isHidden());
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  const heading = await page.getByRole('heading', { name: 'Chỉ câu hỏi', exact: true }).boundingBox();
  assert.equal(await page.locator('.lesson-instructions').count(), 0);
  assert.equal(await previewQuestion.getByRole('radio').count(), 3, 'A question with one correct answer uses radios even with three choices');
  const firstQuestion = await previewQuestion.boundingBox();
  assert(firstQuestion.y - heading.y - heading.height >= 12, 'The first question has breathing room below the section title');
  await page.getByRole('button', { name: 'Quay lại soạn bài', exact: true }).click();
  await addLessonSection(writing);
  await page.getByLabel('Tên mục').fill('Chỉ nội dung');
  await lessonBody(page).fill('Mục chỉ để đọc.');
  assert.equal(await contentTab.getAttribute('aria-selected'), 'true');
  assert(await questionTab.isVisible());
  assert.equal(await addQuestion.count(), 0);
  await saveLessonDraft(page);
  assert.deepEqual((await saved()).steps.map(step => step.mode), ['content_questions', 'questions', 'content']);
  await page.getByRole('button', { name: 'Xem trước', exact: true }).click();
  await page.getByRole('heading', { name: 'Chỉ nội dung', exact: true }).waitFor();
  assert.equal(await page.locator('.lesson-questions input').count(), 0);
  assert(await page.getByRole('button', { name: 'Hoàn thành', exact: true }).isEnabled());
  const studentContext = await page.context().browser().newContext({ baseURL: new URL(page.url()).origin });
  try {
    const student = await studentContext.newPage();
    await student.clock.install();
    await student.goto('/home');
    await student.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), original);
    await student.goto('/lessons/' + original.id);
    await student.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true }).click();
    await student.getByRole('heading', { name: 'Hai câu hỏi', exact: true }).waitFor();
    await student.locator('.lesson-player-stepbar button[data-reading]').waitFor();
    await student.clock.fastForward(16_000);
    await student.locator('.lesson-player-stepbar button[data-read][aria-description^="Trả lời đúng"]').waitFor();
    await exercise(student.locator('.lesson-player'));
  } finally { await studentContext.close(); }
  assert.equal(page.url(), url);
}

export async function checkLessonImageProgress(page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/lessons');
  await page.getByRole('button', { name: 'Tạo bài học', exact: true }).click();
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
  const image = await readFile(new URL('../public/home/anatomy.png', import.meta.url));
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
