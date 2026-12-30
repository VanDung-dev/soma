import assert from 'node:assert/strict';
import { lessonBody, savedLesson, saveLessonDraft } from './lesson-editor-tools.mjs';

const text = (vi, en = '') => ({ vi, en });
const section = (id, title, body) => ({ id, kind: 'text', showModel: false, title: text(title), instruction: text(body) });
const lesson = (id, title, steps) => ({ id, version: 1, title: text(title), summary: text(''), modelId: '', steps });
const seed = (page, lesson) => page.evaluate(lesson => localStorage.setItem(`soma.lesson-v1:${lesson.id}`, JSON.stringify(lesson)), lesson);
const outlineRows = (page, side) => page.locator(`.lesson-${side}-outline .lesson-outline-list button`);
const conflictDialog = page => page.locator('.lesson-confirm-dialog');

export async function checkLessonUnfinishedSection(page) {
  await page.goto('/study');
  await seed(page, lesson('unfinished', 'Bài soạn dở', [section('a', '', ''), section('b', 'Mục hai', 'Nội dung hai')]));
  await page.goto('/lessons/unfinished');
  await page.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true }).click();
  await page.getByText('Mục này chưa được soạn xong. Bạn vẫn có thể học tiếp.', { exact: true }).waitFor();
  assert.equal(await outlineRows(page, 'reader').nth(1).isDisabled(), true, 'Later sections open in order');
  await page.getByRole('button', { name: 'Mục tiếp theo', exact: true }).click();
  await page.getByText('Nội dung hai', { exact: true }).waitFor();
  assert.equal(await page.locator('.lesson-preview-issue').count(), 0);

  await page.getByRole('button', { name: 'Xuất .somastudy', exact: true }).click();
  await conflictDialog(page).getByText('Bài học chưa soạn xong.', { exact: false }).waitFor();
  const [download] = await Promise.all([page.waitForEvent('download'),
    conflictDialog(page).getByRole('button', { name: 'Xuất', exact: true }).click()]);
  assert.match(download.suggestedFilename(), /\.somastudy$/);
}

export async function checkLessonImageUploadLock(page) {
  await page.goto('/study');
  await seed(page, lesson('upload-lock', 'Bài ảnh', [section('a', 'Mục một', 'Một'), section('b', 'Mục hai', 'Hai')]));
  const bytes = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 2400 });
    const context = canvas.getContext('2d');
    for (let i = 0; i < 4000; i++) {
      context.fillStyle = `hsl(${i * 37 % 360} 70% 50%)`;
      context.fillRect(i * 7919 % 3000, i * 104729 % 2400, 90, 90);
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page.goto('/lessons/upload-lock/edit');
  const rows = outlineRows(page, 'author');
  await rows.nth(0).click();
  await lessonBody(page).waitFor();
  await page.locator('.lesson-rich-editor input[type=file]').setInputFiles({ name: 'anh.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(bytes) });
  await page.locator('.lesson-rich-editor progress').waitFor();
  const locked = await page.evaluate(() => ({
    uploading: !!document.querySelector('.lesson-rich-editor progress'),
    enabled: [...document.querySelectorAll('.lesson-author-outline .lesson-outline-list button, .lesson-languages button, .lesson-step-navigation button, .settings-option')]
      .filter(button => !button.disabled).map(button => button.textContent.trim() || button.title),
  }));
  assert.equal(locked.uploading, true);
  assert.deepEqual(locked.enabled, ['Mục một'], 'Only the open section stays available during an upload');
  await lessonBody(page).locator('img').waitFor();
  await rows.nth(1).click();
  await page.waitForFunction(() => document.querySelector('#lesson-write-body')?.textContent.includes('Hai'));
  await rows.nth(0).click();
  await lessonBody(page).locator('img').waitFor();

  await saveLessonDraft(page);
  await lessonBody(page).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await lessonBody(page).locator('img').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
  await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
  await page.locator('.lesson-rich-editor [data-ref="undo"] button').first().click();
  assert(await lessonBody(page).locator('img').evaluate(image => image.decode().then(() => image.naturalWidth > 0)), 'Undo restores an image deleted before a save');
  await saveLessonDraft(page);
  await page.reload();
  await rows.nth(0).click();
  assert(await lessonBody(page).locator('img').evaluate(image => image.decode().then(() => image.naturalWidth > 0)));
}

export async function checkLessonRetry(page) {
  const question = (id, prompt, answerId) => ({ id, prompt: text(prompt), explanation: text(''), answerId,
    choices: [['c0', `${prompt} A`], ['c1', `${prompt} B`]].map(([id, label]) => ({ id, text: text(label) })) });
  const quiz = { ...section('b', 'Trắc nghiệm', ''), mode: 'questions', questions: [question('q1', 'Một', 'c0'), question('q2', 'Hai', 'c1')] };
  await page.goto('/study');
  await seed(page, lesson('retry', 'Bài làm lại', [section('a', 'Đọc', 'Nội dung'), quiz, section('c', 'Cuối', 'Kết')]));
  await page.goto('/lessons/retry');
  const button = name => page.getByRole('button', { name, exact: true });
  const choice = name => page.getByRole('radio', { name, exact: true });
  await button('Vào học').click();
  await button('Mục tiếp theo').click();
  await choice('Một A').check();
  assert(await button('Kiểm tra').isDisabled(), 'Every question needs an answer before checking');
  await choice('Hai A').check();
  await button('Kiểm tra').click();
  assert(await button('Mục tiếp theo').isDisabled());
  assert(await page.getByText('Trả lời đúng mọi câu hỏi để đi tiếp.', { exact: true }).isVisible(), 'The reason for the locked button is readable without hovering');
  assert.equal(await page.locator('[data-answer-result=correct] > .line-md-icon').count(), 2, 'Results are marked by an icon as well as color');
  assert.equal(await page.locator('[data-answer-result=incorrect] > .line-md-icon').count(), 1);
  await button('Làm lại').click();
  assert.deepEqual(await page.locator('.quiz-question input').evaluateAll(inputs => inputs.map(input => input.checked)),
    [true, false, false, false], 'Trying again keeps the correct answer');
  await choice('Hai B').check();
  await button('Kiểm tra').click();
  await button('Mục tiếp theo').click();
  await button('Hoàn thành').click();
  const rows = outlineRows(page, 'reader');
  await rows.nth(1).click();
  await button('Làm lại').click();
  assert.equal(await page.locator('.quiz-question input:checked').count(), 0, 'A passed section starts over');
  await choice('Một B').check();
  await choice('Hai B').check();
  await button('Kiểm tra').click();
  assert.equal(await page.locator('[data-answer-result=incorrect]').count(), 1);
  assert.deepEqual(await rows.evaluateAll(buttons => buttons.map(button => button.disabled)), [false, false, false], 'Practising never locks a finished lesson');
}

export async function checkLessonOrder(page) {
  await page.goto('/study');
  await seed(page, { ...lesson('aa-old', 'Thứ tự cũ', []), updatedAt: 1000 });
  await seed(page, { ...lesson('zz-new', 'Thứ tự mới', []), updatedAt: 3000 });
  await seed(page, { ...lesson('mm-mid', 'Thứ tự giữa', []), updatedAt: 2000 });
  await page.reload();
  const cards = page.locator('.study-card h3').filter({ hasText: 'Thứ tự' });
  await cards.first().waitFor();
  assert.deepEqual(await cards.allTextContents(), ['Thứ tự mới', 'Thứ tự giữa', 'Thứ tự cũ']);
}

export async function checkLessonTabs(page) {
  const id = 'two-tabs';
  await page.goto('/study');
  await seed(page, lesson(id, 'Bản gốc', [section('a', 'Mục một', 'Một')]));
  await page.goto(`/lessons/${id}/edit`);
  const other = await page.context().newPage();
  try {
    await other.goto(`/lessons/${id}/edit`);
    const title = tab => tab.getByLabel('Tên bài học', { exact: true });
    const saved = tab => tab.getByRole('button', { name: 'Đã lưu', exact: true });
    const hasTitle = (tab, value) => tab.waitForFunction(value => [...document.querySelectorAll('input')].some(input => input.value === value), value);

    await title(other).fill('Sửa ở tab kia');
    await saved(other).waitFor();
    await page.bringToFront();
    await hasTitle(page, 'Sửa ở tab kia');

    await title(page).fill('Sửa tiếp');
    await saved(page).waitFor();
    assert.equal(await conflictDialog(page).count(), 0, 'A tab that followed the change saves normally');
    await other.bringToFront();
    await hasTitle(other, 'Sửa tiếp');

    // Both tabs start editing from the same copy.
    await title(page).fill('Bản của tab này');
    await title(other).fill('Bản của tab kia');
    const conflicted = await Promise.any([page, other].map(async tab => { await conflictDialog(tab).waitFor(); return tab; }));
    const winner = conflicted === page ? other : page;
    const [mine, theirs] = conflicted === page ? ['Bản của tab này', 'Bản của tab kia'] : ['Bản của tab kia', 'Bản của tab này'];
    await saved(winner).waitFor();
    await conflictDialog(conflicted).getByRole('button', { name: 'Lưu thành bản sao', exact: true }).click();
    await conflicted.waitForURL(url => /\/lessons\/[a-z0-9]+\/edit$/.test(url.pathname) && !url.pathname.includes(id));
    await hasTitle(conflicted, `${mine} (bản sao)`);
    assert.equal((await savedLesson(conflicted, id)).title.vi, theirs);
    assert.equal((await savedLesson(conflicted)).title.vi, `${mine} (bản sao)`);
    await title(conflicted).fill('Bản sao sửa tiếp');
    await saved(conflicted).waitFor();
    assert.equal((await savedLesson(conflicted)).title.vi, 'Bản sao sửa tiếp');
  } finally { await other.close(); }
}

export async function checkLessonPhoneLayout(page) {
  const structure = 'collection:cc46df69f8495544';
  const scene = { id: 'a', kind: 'observe', title: text('Quan sát'), instruction: text('Quan sát.'), modelIds: [structure], targetId: structure };
  const context = await page.context().browser().newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const phone = await context.newPage();
    await phone.goto('/study');
    await seed(phone, lesson('phone', 'Bài điện thoại', [scene, section('b', 'Hai', 'Hai')]));
    await phone.goto('/lessons/phone/edit');
    const logo = phone.locator('.lesson-cover-dropzone--logo');
    await logo.waitFor();
    const outlineToggle = phone.locator('.study-outline-toggle');
    for (const width of [320, 390]) {
      await phone.setViewportSize({ width, height: 844 });
      assert(await logo.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight), `The logo label fits at ${width}px`);
    }
    assert((await outlineToggle.boundingBox()).height >= 36);
    await outlineRows(phone, 'author').first().click();
    await phone.locator('.lesson-editor > .model-canvas[aria-busy="false"]').waitFor();
    for (const width of [320, 390]) {
      await phone.setViewportSize({ width, height: 844 });
      const layout = await phone.evaluate(() => {
        const box = node => node.getBoundingClientRect();
        const navigation = document.querySelector('.lesson-step-navigation');
        const buttons = [...navigation.querySelectorAll('button')];
        const credit = box(document.querySelector('.study-model-credit'));
        const count = box(document.querySelector('.lesson-model-hud .model-status'));
        return {
          contained: buttons.every(button => box(button).right <= box(navigation).right + 0.5 && button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight),
          touchable: buttons.every(button => box(button).height >= 36),
          overlaps: count.right > credit.left && count.left < credit.right && count.bottom > credit.top && count.top < credit.bottom,
        };
      });
      assert.deepEqual(layout, { contained: true, touchable: true, overlaps: false }, `Phone layout at ${width}px`);
    }
  } finally { await context.close(); }
}

export async function checkLessonReaderFit(page) {
  const chambers = ['za:077a19a0d00ebe83', 'za:08395ee34200cd80', 'za:103f722cc14b6d08', 'za:e1c2f695621baf7b'];
  const vessels = ['za:0951512788380776', 'za:005d68f5710e71e9'];
  const cardiovascular = 'collection:6615dc5923dfcc27';
  const heart = { kind: 'observe', modelIds: [cardiovascular], targetId: 'collection:2cf0b96099745444' };
  const tags = ids => ids.map(structureId => ({ structureId, text: text('Ghi chú của thẻ đủ dài để chiếm nhiều dòng trên khung mô hình.') }));
  const question = id => ({ id, prompt: text(`Đề ${id}`), explanation: text(''), answerId: 'a', choices: ['a', 'b'].map(id => ({ id, text: text(id) })) });
  // Saved while the cardiovascular system was the only one in the lesson.
  const view = { camera: { target: [0.01235, 1.39375, 0.029], yaw: 0.4, pitch: 0.1, distance: 0.34, pan: [0, 0] }, explosion: 70 };
  await page.goto('/study');
  await seed(page, lesson('reader-fit', 'Bài vừa khung', [
    { ...section('a', 'Thẻ', ''), instruction: { ...text(`<pre>${'dài '.repeat(80)}</pre>`), html: ['vi'] }, ...heart, showModel: true, visibleIds: [...chambers, ...vessels], modelTags: tags([...chambers, ...vessels]) },
    { ...section('b', 'Tách rời', 'Tách rời'), ...heart, showModel: true, visibleIds: chambers, modelTags: tags(chambers), view },
    { ...section('c', 'Xương', 'Xương'), ...heart, showModel: true, modelIds: ['collection:baf3076d0495a617', cardiovascular], visibleIds: chambers },
    { ...section('d', 'Hỏi', ''), mode: 'questions', singleQuestion: true, questions: [question('q1'), question('q2')] },
  ]));
  for (const viewport of [{ width: 1280, height: 800 }, { width: 1920, height: 1200 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/lessons/reader-fit');
    await page.locator('.lesson-reader-details').getByRole('button', { name: 'Vào học', exact: true }).click();
    await page.locator('.lesson-player > .model-canvas[aria-busy="false"]').waitFor({ timeout: 60000 });
    const shownTags = page.locator('.model-tag-anchor:not([hidden]) .model-tag');
    await shownTags.nth(5).waitFor();
    const fit = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const rail = box('.lesson-outline-panel');
      const axes = box('.orientation-axes');
      const tags = [...document.querySelectorAll('.model-tag')].map(tag => tag.getBoundingClientRect());
      return {
        clearOfOutline: tags.every(tag => tag.left >= rail.right),
        clearOfAxes: tags.every(tag => tag.right <= axes.left || tag.top >= axes.bottom),
        apart: tags.every((tag, index) => tags.slice(index + 2).every(other => tag.left !== other.left || tag.bottom <= other.top || other.bottom <= tag.top)),
        scrollsSideways: [...document.querySelectorAll('.lesson-content-panel, .lesson-content-panel *')].some(node =>
          node.scrollWidth > node.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(node).overflowX)),
      };
    });
    assert.deepEqual(fit, { clearOfOutline: true, clearOfAxes: true, apart: true, scrollsSideways: false }, `Reader at ${viewport.width}px`);
    const next = page.locator('.lesson-step-navigation').getByRole('button', { name: 'Mục tiếp theo', exact: true });
    await next.click();
    await page.getByRole('heading', { name: 'Tách rời', exact: true }).waitFor();
    await page.waitForFunction(() => {
      const anchors = [...document.querySelectorAll('.model-tag-anchor')];
      return anchors.length === 4 && anchors.every(anchor => !anchor.hidden
        && ['--anchor-x', '--anchor-y'].every(name => { const value = +anchor.style.getPropertyValue(name); return value > 0 && value < 1; }));
    }, undefined, { timeout: 5000 });
    await next.click();
    await next.click();
    const navigation = page.getByRole('navigation', { name: 'Điều hướng câu hỏi', exact: true });
    await navigation.waitFor();
    assert.deepEqual(await navigation.getByRole('button').allTextContents(), ['Câu trước', 'Câu tiếp theo']);
    await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('progress')).forEach(key => localStorage.removeItem(key)));
  }
}
