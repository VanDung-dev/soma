export const lessonBody = page => page.locator('#lesson-write-body[contenteditable="true"]');

export const lessonToolbarButton = (page, tool) =>
  page.locator(`.lesson-primary-toolbar [data-ref="${tool}"] .jodit-toolbar-button__button`);

export async function chooseLessonImage(page, upload) {
  const image = lessonToolbarButton(page, 'lessonImage');
  if (await image.isVisible()) await image.click();
  else {
    await lessonToolbarButton(page, 'lessonMoreTools').click();
    await page.locator('.lesson-editor-tools [data-ref="lessonImage"] .jodit-toolbar-button__button').click();
  }
  const button = page.getByRole('button', { name: 'Từ máy', exact: true });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await chooser.setFiles(upload);
}

export async function createLesson(page) {
  await page.getByRole('button', { name: 'Tạo bài học', exact: true }).click();
  await page.waitForURL(/\/lessons\/[a-z0-9]+$/);
  await openStudyEditor(page);
  await page.waitForURL(/\/lessons\/[a-z0-9]+\/edit$/);
  return new URL(page.url()).pathname.split('/')[2];
}

export const studyEditSwitch = page => page.getByRole('switch', { name: 'Chỉnh sửa', exact: true });

export async function openStudyEditor(page) {
  await studyEditSwitch(page).and(page.locator('input:not(:checked)')).click();
  await studyEditSwitch(page).and(page.locator('input:checked')).waitFor();
}

export async function openStudyReader(page, { save = false } = {}) {
  await studyEditSwitch(page).and(page.locator('input:checked')).click();
  if (save) await page.getByRole('button', { name: 'Lưu và thoát', exact: true }).click();
  await studyEditSwitch(page).and(page.locator('input:not(:checked)')).waitFor();
}

export function setReadingProgress(page, lesson, position, read = lesson.steps.map(step => step.id)) {
  return page.evaluate(({ id, position, read }) => {
    localStorage.setItem(`soma.lesson-progress-v1:${id}`, JSON.stringify({ position, read, answers: {} }));
  }, { id: lesson.id, position, read });
}

export async function addLessonSection(scope) {
  await scope.getByRole('button', { name: 'Thêm mục', exact: true }).click();
}

export const lessonOutlineToggle = page => page.locator('.study-outline-toggle');

export async function openLessonOutline(page) {
  const toggle = lessonOutlineToggle(page);
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  const outline = page.locator('.lesson-outline-panel');
  await outline.locator('.catalog-tree').waitFor();
  await outline.evaluate(node => Promise.allSettled(node.getAnimations().map(animation => animation.finished)));
  return outline;
}

export async function selectLessonOutlineSection(page, title) {
  const outline = await openLessonOutline(page);
  await outline.locator('.lesson-outline-row').filter({ hasText: title }).click();
  await lessonOutlineToggle(page).and(page.locator('[aria-expanded="false"]')).waitFor();
}

export async function saveLessonDraft(page) {
  await page.getByRole('button', { name: 'Lưu bài học', exact: true }).click();
  await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
}

export const savedLesson = (page, id) => page.evaluate(async id => {
  const { listStudyDocuments } = await import('/src/study/shared/storage/source.ts');
  const { documents } = await listStudyDocuments();
  return documents.find(lesson => lesson.id === (id ?? location.pathname.split('/')[2]));
}, id ?? null);

export async function selectLessonModel(page, id) {
  await page.getByRole('button', { name: 'Thiết lập 3D', exact: true }).click();
  const settings = page.locator('.lesson-model-settings[data-open="true"]');
  for (const root of Array.isArray(id) ? id : [id]) {
    await lessonModelRoot(settings, root).check();
  }
  await settings.getByRole('button', { name: 'Áp dụng', exact: true }).click();
}

export const lessonModelRoot = (settings, id) => settings
  .locator(`.structure-tree > li[data-target-id="${id}"] > .folder-row input[type="checkbox"]`);
