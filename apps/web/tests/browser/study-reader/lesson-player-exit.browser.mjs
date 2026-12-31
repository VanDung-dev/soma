import assert from 'node:assert/strict';
import { createLesson, openStudyEditor, openStudyReader, studyEditSwitch } from '../study-author/lesson-editor-tools.mjs';

export async function checkLessonPlayerExit(page) {
  const text = vi => ({ vi, en: vi });
  const lesson = { id: 'player-exit', version: 1, title: text('Thoát bài học'), summary: text(''), modelId: '',
    steps: [{ id: 'reading', kind: 'text', showModel: false, title: text('Nội dung'), instruction: text('Bài đọc.') }] };
  const errors = [], dialogs = [];
  const onError = error => errors.push(error.message);
  const onDialog = dialog => { dialogs.push(dialog.message()); void dialog.dismiss(); };
  page.on('pageerror', onError); page.on('dialog', onDialog);
  try {
    await page.goto('/home');
    await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:' + lesson.id, JSON.stringify(lesson)), lesson);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/lessons/' + lesson.id);
      await page.locator('.lesson-player').getByRole('button', { name: 'Thoát', exact: true }).click();
      assert.deepEqual(errors, [], 'Leaving the player must not treat the click event as a lesson');
      await page.waitForURL(/\/study$/);
      await page.getByRole('searchbox', { name: 'Tìm kiếm' }).waitFor();
      assert.equal(await page.locator('.lesson-confirm-dialog[open]').count(), 0);
      assert.equal(dialogs.length, 0, 'The reader exits without a discard prompt');
    }
    const viewPath = '/lessons/' + lesson.id;
    await page.goto(viewPath);
    await studyEditSwitch(page).waitFor();
    await page.locator('.lessons-screen').evaluate(screen => {
      let loadingScreens = 0;
      const observer = new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.matches('p[role="status"]')
              && node.textContent === 'Đang mở danh mục giải phẫu…') loadingScreens++;
          }
        }
      });
      observer.observe(screen, { childList: true });
      window.stopCatalogLoadingCheck = () => {
        observer.disconnect();
        return loadingScreens;
      };
    });
    await openStudyEditor(page);
    await openStudyReader(page);
    assert.equal(await page.evaluate(() => window.stopCatalogLoadingCheck()), 0, 'Switching modes keeps the anatomy catalog loaded');
    await openStudyEditor(page);
    const external = { ...lesson, version: 7 };
    await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:player-exit', JSON.stringify(lesson)), external);
    await page.getByLabel('Tên bài học', { exact: true }).fill('Bản sửa không lưu được');
    await studyEditSwitch(page).click();
    await page.locator('.lesson-confirm-dialog').getByRole('button', { name: 'Để sau' }).click();
    assert(await studyEditSwitch(page).isChecked(), 'Cancelling keeps editing enabled');
    assert.equal(await page.getByLabel('Tên bài học', { exact: true }).inputValue(), 'Bản sửa không lưu được');
    await studyEditSwitch(page).click();
    await page.locator('.lesson-confirm-dialog').getByRole('button', { name: 'Dùng bản ở tab kia' }).click();
    await page.waitForURL(url => url.pathname === viewPath);
    await page.locator('.lesson-reader-details').getByRole('heading', { name: lesson.title.vi }).waitFor();
    assert.equal(dialogs.length, 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('soma.lesson-v1:player-exit'))), external, 'Discarding edits preserves the saved lesson');
    await page.reload();
    await openStudyEditor(page);
    await page.getByLabel('Tên bài học', { exact: true }).fill('Bản đã lưu');
    await openStudyReader(page);
    await page.locator('.lesson-reader-details').getByRole('heading', { name: 'Bản đã lưu' }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('soma.lesson-v1:player-exit')).title.vi), 'Bản đã lưu');
    await page.evaluate(lesson => localStorage.setItem('soma.lesson-v1:player-exit-empty', JSON.stringify({ ...lesson, id: 'player-exit-empty', steps: [] })), lesson);
    await page.goto('/lessons/player-exit-empty');
    await openStudyEditor(page);
    await page.getByLabel('Tên bài học', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    assert.equal(dialogs.length, 0);

    await page.goto('/study');
    const id = await createLesson(page);
    const editPath = new URL(page.url()).pathname;
    const titleField = page.getByRole('textbox', { name: 'Tên bài học', exact: true });
    await titleField.waitFor();
    const blocksUnload = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    assert.equal(await blocksUnload(), false);
    await titleField.fill('Bản tự lưu');
    assert.equal(await blocksUnload(), true);
    await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
    assert.equal(await blocksUnload(), false, 'The editor saves without pressing Save');

    const key = `soma.lesson-v1:${id}`;
    const stored = await page.evaluate(key => {
      const stored = localStorage.getItem(key);
      const changed = JSON.parse(stored);
      changed.title.vi = 'Bản đã lưu ở tab khác';
      localStorage.setItem(key, JSON.stringify(changed));
      return stored;
    }, key);
    assert.equal(JSON.parse(stored).title.vi, 'Bản tự lưu');
    await titleField.fill('Bản nháp khi chuyển trang');

    const confirm = page.locator('.lesson-confirm-dialog');
    const stay = confirm.getByRole('button', { name: 'Để sau', exact: true });
    const openSettings = async () => {
      await page.locator('.module-settings').click();
      await page.locator('.account-menu a[href="/settings"]').click();
    };
    await openSettings();
    await stay.click();
    assert.equal(new URL(page.url()).pathname, editPath);
    assert.equal(await titleField.inputValue(), 'Bản nháp khi chuyển trang');
    await page.evaluate(() => history.back());
    await stay.click();
    await page.waitForURL(url => url.pathname === editPath);
    assert.equal(await titleField.inputValue(), 'Bản nháp khi chuyển trang');

    const home = page.locator('.module-nav a[href="/home"]');
    await home.click();
    await stay.click();
    await page.getByRole('alert').filter({ hasText: 'Chưa lưu: bài học này đã được sửa ở tab khác.' }).waitFor();
    assert.equal(new URL(page.url()).pathname, editPath);
    assert.equal(await titleField.inputValue(), 'Bản nháp khi chuyển trang');
    await page.evaluate(([key, stored]) => localStorage.setItem(key, stored), [key, stored]);

    await openSettings();
    await page.waitForURL(/\/settings$/);
    await titleField.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(id => JSON.parse(localStorage.getItem(`soma.lesson-v1:${id}`)).title.vi, id), 'Bản nháp khi chuyển trang');
    assert.equal(await blocksUnload(), false);
    await page.locator('.settings-close').click();
    await page.waitForURL(url => url.pathname === editPath);
    await titleField.waitFor();
    assert.equal(await titleField.inputValue(), 'Bản nháp khi chuyển trang');
  } finally { page.off('pageerror', onError); page.off('dialog', onDialog); }
}
