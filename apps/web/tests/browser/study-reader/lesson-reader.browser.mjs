import assert from 'node:assert/strict';
import { lessonOutlineToggle, openLessonOutline, selectLessonOutlineSection, openStudyEditor, openStudyReader, setReadingProgress } from '../study-author/lesson-editor-tools.mjs';

export async function checkLessonReader(page) {
  const text = vi => ({ vi, en: '' });
  const content = { title: text('Nội dung'), instruction: text('Quan sát mô hình cùng nội dung bên phải.') };
  const brainstem = 'collection:285c4b2bbe57a435';
  const pons = 'collection:94f4f0afe3598035';
  const lesson = {
    id: 'reader-browser-check', version: 1, title: text('Bài kiểm thử khung học'), summary: text('Mô tả bài học.'), author: 'Người soạn',
    modelId: 'collection:cc46df69f8495544', steps: [
      { ...content, id: 'intro', kind: 'text', title: text('Giới thiệu'), instruction: text('Nội dung kiểm thử cuộn đọc độc lập.\n\n'.repeat(100)) },
      { ...content, id: 'brainstem', kind: 'observe', title: text('Quan sát thân não'), targetId: brainstem },
      { ...content, id: 'reading', kind: 'text', title: text('Đọc về thân não') },
      { ...content, id: 'pons', kind: 'observe', title: text('Quan sát cầu não'), targetId: pons },
      { ...content, id: 'details', kind: 'text', title: text('Đọc về cầu não') },
      { ...content, id: 'quiz', kind: 'observe', title: text('Nhận diện'), instruction: text(''), targetId: brainstem, mode: 'questions',
        questions: [{ id: 'identify-pons', prompt: text('Hãy nhận diện cầu não'), answerId: 'pons',
          explanation: text('Đã chọn đúng cấu trúc.'), choices: [{ id: 'pons', text: text('Cầu não') }, { id: 'medulla', text: text('Hành não') }] }] },
      { ...content, id: 'summary', kind: 'text', title: text('Tổng kết') },
    ],
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), lesson);
  await setReadingProgress(page, lesson, 'intro');
  await page.goto('/lessons/' + lesson.id);
  const model = page.locator('.lesson-model');
  const reader = page.locator('.lesson-reader-body');
  const details = page.locator('.lesson-reader-details');
  const resume = details.getByRole('button', { name: 'Tiếp tục · Giới thiệu', exact: true });
  const outline = await openLessonOutline(page);
  const detailsRow = outline.getByRole('button', { name: 'Thông tin bài học', exact: true });
  await detailsRow.click();
  await details.getByRole('heading', { name: lesson.title.vi, exact: true }).waitFor();
  await openLessonOutline(page);
  assert.equal(await detailsRow.getAttribute('aria-current'), 'true');
  await lessonOutlineToggle(page).click();
  assert.equal(await details.locator('.lesson-details-read-field').filter({ has: page.locator('.lesson-reader-summary') }).innerText(), lesson.summary.vi);
  assert.equal(await details.locator('.lesson-reader-author').textContent(), `Tác giả: ${lesson.author}`);
  assert.equal(await details.locator('.lesson-language-selector').count(), 0);
  assert(await model.isHidden());
  await resume.click();
  await page.getByRole('button', { name: 'Mục trước', exact: true }).click();
  await details.waitFor();
  await resume.click();
  await page.locator('.lesson-player > .model-canvas[aria-busy="false"]').waitFor();
  assert.equal(await model.locator('.structure-search, .explode-control').count(), 0);
  await page.evaluate(() => { window.lessonReaderCanvas = document.querySelector('.lesson-player > .model-canvas canvas'); });
  const canvasUnchanged = () => page.evaluate(() => window.lessonReaderCanvas === document.querySelector('.lesson-player > .model-canvas canvas'));
  const original = await model.boundingBox();
  assert(await page.getByRole('button', { name: 'Thu gọn mô hình 3D', exact: true }).isHidden());
  const readingBounds = await page.locator('.lesson-step').boundingBox();
  assert(original.x + original.width <= readingBounds.x);
  assert(original.width > 0 && readingBounds.width > 0);
  await reader.evaluate(node => { node.scrollTop = node.scrollHeight; });
  assert(await reader.evaluate(node => node.scrollTop > 0));
  assert.deepEqual(await model.boundingBox(), original);
  assert(await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).isVisible());

  const jump = async title => {
    await selectLessonOutlineSection(page, title);
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
  };
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  await outline.getByRole('button', { name: 'Đọc về cầu não', exact: true }).click();
  await page.getByRole('heading', { name: 'Đọc về cầu não', exact: true }).waitFor();
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false', 'Jumping from a dot keeps the outline collapsed');
  await jump('Đọc về thân não');
  assert(await model.isVisible());
  assert(await canvasUnchanged());
  await openLessonOutline(page);
  assert(await outline.getByRole('button', { name: 'Tổng kết', exact: true }).isDisabled());
  await jump('Nhận diện');
  await page.getByRole('radio', { name: 'Cầu não', exact: true }).check();
  await page.getByRole('button', { name: 'Kiểm tra', exact: true }).click();
  await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
  await page.getByRole('heading', { name: 'Tổng kết', exact: true }).waitFor();
  assert(await canvasUnchanged());
  await page.setViewportSize({ width: 320, height: 700 });
  assert.equal(await lessonOutlineToggle(page).getAttribute('aria-expanded'), 'false');
  assert(await page.locator('.lessons-screen').evaluate(node => node.scrollWidth <= node.clientWidth));
  const expandedReader = await page.locator('.lesson-step').boundingBox();
  await page.getByRole('button', { name: 'Thu gọn mô hình 3D', exact: true }).click();
  assert(await model.isHidden());
  assert((await page.locator('.lesson-step').boundingBox()).height > expandedReader.height);
  assert(await canvasUnchanged());
  await page.setViewportSize({ width: 1280, height: 800 });
  await model.waitFor({ state: 'visible' });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole('button', { name: 'Hiện mô hình 3D', exact: true }).click();
  assert(await model.isVisible());
  await page.getByRole('button', { name: 'Hoàn thành', exact: true }).click();
  await page.getByRole('heading', { name: 'Đã hoàn thành bài học', exact: true }).waitFor();
  assert(await model.isVisible());
  assert(await canvasUnchanged());
  assert.deepEqual(await page.evaluate(id => JSON.parse(localStorage.getItem('soma.lesson-v1:' + id)), lesson.id), lesson);

  const unfinished = { ...lesson, id: 'unfinished-reader-check', steps: [{ ...lesson.steps[5], questions: [{ ...lesson.steps[5].questions[0], choices: [], answerId: '' }] }, lesson.steps[6]] };
  await page.evaluate(value => localStorage.setItem('soma.lesson-v1:' + value.id, JSON.stringify(value)), unfinished);
  await setReadingProgress(page, unfinished, unfinished.steps[0].id, []);
  await page.goto('/lessons/' + unfinished.id);
  await page.getByRole('heading', { name: 'Nhận diện', exact: true }).waitFor();
  assert(await page.getByRole('button', { name: 'Kiểm tra', exact: true }).isDisabled());
  assert(await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).isEnabled(), 'An unfinished section does not block the lesson');
  await openStudyEditor(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất .somastudy', exact: true }).click();
  await page.locator('.lesson-confirm-dialog').getByRole('button', { name: 'Xuất', exact: true }).click();
  assert((await download).suggestedFilename().endsWith('.somastudy'), 'Unfinished drafts can be exported as portable packages for testing');
  assert.deepEqual(await page.evaluate(id => JSON.parse(localStorage.getItem('soma.lesson-v1:' + id)), unfinished.id), unfinished);

  const studentContext = await page.context().browser().newContext({ baseURL: new URL(page.url()).origin });
  try {
    const student = await studentContext.newPage();
    await student.goto('/home');
    const study = { ...lesson, id: 'reader-progress-check', modelId: '', steps: [lesson.steps[0], lesson.steps[2], lesson.steps[6]] };
    await student.evaluate(value => localStorage.setItem('soma.lesson-v1:' + value.id, JSON.stringify(value)), study);
    await student.goto('/lessons');
    const start = student.locator('.study-card').getByRole('button', { name: 'Vào học', exact: true });
    await start.click();
    const studentDetails = student.locator('.lesson-reader-details');
    const savedProgress = () => student.evaluate(id => localStorage.getItem(`soma.lesson-progress-v1:${id}`), study.id);
    await studentDetails.getByRole('heading', { name: study.title.vi, exact: true }).waitFor();
    assert.equal(await savedProgress(), null);
    await studentDetails.getByRole('button', { name: 'Vào học', exact: true }).click();
    assert.deepEqual(JSON.parse(await savedProgress()), { position: 'intro', read: [], answers: {} });
    const next = student.getByRole('button', { name: 'Mục tiếp theo', exact: true });
    assert(await next.isEnabled(), 'The next section is available immediately');
    const studentOutline = await openLessonOutline(student);
    const introRow = studentOutline.getByRole('button', { name: 'Giới thiệu', exact: true });
    await introRow.locator('.lesson-outline-status:not([data-read])').waitFor();
    const readMarker = '.lesson-outline-status[data-read]';
    await next.click();
    await student.getByRole('heading', { name: 'Đọc về thân não', exact: true }).waitFor();
    await openLessonOutline(student);
    await introRow.locator(readMarker).waitFor();
    assert.equal(await introRow.getAttribute('aria-description'), 'Đã đọc');
    await student.reload();
    await student.getByRole('heading', { name: 'Đọc về thân não', exact: true }).waitFor();
    assert(await next.isEnabled());
    await next.click();
    await student.getByRole('heading', { name: 'Tổng kết', exact: true }).waitFor();
    await student.getByRole('button', { name: 'Thoát', exact: true }).click();
    const beforeEditing = await savedProgress();
    assert.equal(JSON.parse(beforeEditing).position, 'summary');
    await student.goto(`/lessons/${study.id}`);
    await openStudyEditor(student);
    await openStudyReader(student);
    await openLessonOutline(student);
    await introRow.locator(readMarker).waitFor();
    await studentOutline.getByRole('button', { name: 'Đọc về thân não', exact: true }).locator(readMarker).waitFor();
    const summaryRow = studentOutline.getByRole('button', { name: 'Tổng kết', exact: true });
    await summaryRow.click();
    await openLessonOutline(student);
    await summaryRow.locator('.lesson-outline-status:not([data-read])').waitFor();
    assert.equal(await studentOutline.locator('.lesson-block-icon').count(), 0);
    assert.equal(await savedProgress(), beforeEditing);
    await student.goto('/lessons');
    await start.click();
    await student.getByRole('heading', { name: 'Tổng kết', exact: true }).waitFor();
    const finish = student.getByRole('button', { name: 'Hoàn thành', exact: true });
    assert(await finish.isEnabled());
    await finish.click();
    await student.reload();
    await student.getByRole('heading', { name: 'Đã hoàn thành bài học', exact: true }).waitFor();
  } finally { await studentContext.close(); }
}

export async function checkLessonSceneRetry(page) {
  const text = vi => ({ vi, en: '' });
  const modelId = 'collection:cc46df69f8495544';
  const lesson = { id: 'scene-retry-check', version: 1, title: text('Kiểm tra cảnh 3D'), summary: text('Mô tả'), modelId,
    steps: ['Quan sát', 'So sánh'].map((title, index) => ({ id: `step-${index}`, kind: 'observe', title: text(title),
      instruction: text('Nội dung kiểm thử'), targetId: modelId })) };
  const key = 'soma.lesson-v1:' + lesson.id;
  await page.evaluate(({ lesson, key }) => localStorage.setItem(key, JSON.stringify(lesson)), { lesson, key });
  await page.goto('/lessons/' + lesson.id);
  const start = page.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true });
  await start.waitFor();
  await page.evaluate(async () => {
    const { AnatomyViewer } = await (await import('/src/shared/core.ts')).getWasm();
    const original = AnatomyViewer.prototype.apply_study_scene;
    window.rejectNextScene = true;
    AnatomyViewer.prototype.apply_study_scene = function (...args) {
      if (window.rejectNextScene) { window.rejectNextScene = false; return undefined; }
      return original.apply(this, args);
    };
    window.restoreSceneApply = () => { AnatomyViewer.prototype.apply_study_scene = original; };
  });
  try {
    await start.click();
    const alert = page.locator('.lesson-player-hud [role="alert"]');
    await alert.waitFor({ timeout: 60000 });
    const reset = page.locator('.lesson-player-reset');
    assert(await reset.isEnabled());
    await reset.click();
    await alert.waitFor({ state: 'hidden' });
    await page.evaluate(() => { window.rejectNextScene = true; });
    await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
    await alert.waitFor();
    await page.getByRole('button', { name: 'Mục trước', exact: true }).click();
    await alert.waitFor({ state: 'hidden' });
  } finally {
    await page.evaluate(key => { window.restoreSceneApply(); localStorage.removeItem(key); }, key);
  }
}
