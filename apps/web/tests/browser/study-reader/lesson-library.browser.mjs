import { waitFor } from '../wait.mjs';
export async function checkLessonLibrary() {
  const assert = (value, message) => { if (!value) throw Error(message); };
  const wait = (predicate, label) => waitFor(predicate, label);
  await wait(() => document.querySelector('.study-import-zone')?.disabled === false, 'Library did not load');
  const { default: init, LessonPackage } = await import('../../../src/content/content.js');
  await init();
  const id = `library-drop-${crypto.randomUUID()}`;
  const key = 'soma.lesson-v1:' + id;
  const lesson = { id, version: 1, author: 'Nguyễn An', title: { vi: 'Kiểm tra kéo thả', en: 'Drop import check' },
    summary: { vi: 'Bài kiểm tra thư viện', en: '' }, modelId: '', steps: [] };
  const { prepareImportedLesson } = await import('../../../src/study/shared/storage/images.ts');
  const from = `images/${'a'.repeat(64)}.png`, to = `images/${'b'.repeat(64)}.webp`;
  const image = await (await fetch('/home/anatomy.png')).blob();
  const { importedLesson: rewritten, additions } = await prepareImportedLesson({ ...lesson, cover: from, author: from,
    summary: { vi: `<p>${from}<img src="${from}" alt="${from}"><a href="${from}">Link</a></p>`, en: from, html: ['vi'] } },
  { ...lesson, cover: to }, new Map([[to, image]]), new Map([[from, image]]));
  assert(rewritten.cover === to && rewritten.author === from && rewritten.summary.en === from
    && rewritten.summary.vi === `<p>${from}<img src="${to}" alt="${from}"><a href="${from}">Link</a></p>` && additions.size === 0,
  'Image deduplication must rewrite only the cover and actual image sources');
  const { saveLesson, removeLesson } = await import('../../../src/study/shared/storage/source.ts');
  const { loadLessonImages } = await import('../../../src/study/shared/storage/images.ts');
  const draft = { ...lesson, id: `image-commit-${crypto.randomUUID()}`,
    summary: { vi: `<p>${'nội dung '.repeat(1000)}</p>`, en: '', html: ['vi'] }, cover: from };
  const draftKey = 'soma.lesson-v1:' + draft.id;
  const reject = async action => {
    try { await action(); } catch { return; }
    throw Error('Expected draft save to fail');
  };
  const next = { ...draft, version: 2, cover: to };
  try {
    await reject(() => saveLesson(draft));
    assert(!localStorage.getItem(draftKey), 'A missing referenced image must prevent the metadata commit');
    await saveLesson(draft, undefined, new Map([[from, image]]));
    const before = localStorage.getItem(draftKey);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === draftKey) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
    try { await reject(() => saveLesson(next, draft, new Map([[to, image]]))); }
    finally { Storage.prototype.setItem = setItem; }
    assert(localStorage.getItem(draftKey) === before, 'A failed save must preserve the exact metadata snapshot');
    assert((await loadLessonImages(draft.id)).size === 1 && (await loadLessonImages(draft.id)).has(from), 'A failed save must remove staged images only');
    await saveLesson(next, draft, new Map([[to, image]]));
    await reject(() => saveLesson({ ...draft, version: 3 }, draft, new Map([[from, image]])));
    assert((await loadLessonImages(draft.id)).size === 1 && (await loadLessonImages(draft.id)).has(to), 'A conflicting stale save must retain the winning image');
    assert((await loadLessonImages(draft.id, new Set([from]))).size === 0, 'Only requested images should be returned');
  } finally {
    if (localStorage.getItem(draftKey)) await removeLesson(JSON.parse(localStorage.getItem(draftKey)).version === 2 ? next : draft);
  }
  const file = value => {
    const pack = new LessonPackage(JSON.stringify(value));
    try { return new File([pack.export()], 'import.somastudy', { type: 'application/octet-stream' }); }
    finally { pack.free(); }
  };
  const drop = (...files) => {
    const transfer = new DataTransfer();
    files.forEach(file => transfer.items.add(file));
    const event = new DragEvent('drop', { dataTransfer: transfer, cancelable: true });
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, cancelable: true }));
    window.dispatchEvent(event);
    assert(event.defaultPrevented, 'Dropping a file must not navigate away from the library');
  };
  const initialCount = Object.keys(localStorage).filter(key => key.startsWith('soma.lesson-v1:')).length;
  try {
    const accept = document.querySelector('input[type="file"]').accept;
    assert(accept === '.somastudy', 'The library imports one Study format');
    const transfer = new DataTransfer();
    transfer.items.add(file(lesson));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: transfer, cancelable: true }));
    await wait(() => document.querySelector('.study-library-drop-overlay'), 'Drop overlay was not shown');
    const overlay = document.querySelector('.study-library-drop-overlay').getBoundingClientRect();
    const workspace = document.querySelector('.module-content').getBoundingClientRect();
    assert(overlay.top >= workspace.top && overlay.left >= workspace.left && overlay.right <= workspace.right && overlay.bottom <= workspace.bottom,
      'Drop overlay must stay inside the lesson workspace');
    window.dispatchEvent(new DragEvent('dragend'));
    await wait(() => !document.querySelector('.study-library-drop-overlay'), 'Drop overlay did not close');
    drop(new File(['{}'], 'unsupported.json'));
    await wait(() => !!document.querySelector('[role="alert"]'), 'JSON rejection was not announced');
    assert(Object.keys(localStorage).filter(key => key.startsWith('soma.lesson-v1:')).length === initialCount, 'JSON must not create a lesson');
    drop(file(lesson), file(lesson));
    await new Promise(requestAnimationFrame);
    assert(!localStorage.getItem(key), 'Multiple files must not cause a partial import');
    drop(file(lesson));
    await wait(() => !!localStorage.getItem(key) && document.querySelector('.study-library-status')?.textContent.includes(lesson.title.vi), 'Package drop failed');
    const stored = JSON.parse(localStorage.getItem(key));
    assert(stored.id === lesson.id && stored.version === lesson.version
      && stored.title.vi === lesson.title.vi && stored.title.en === lesson.title.en
      && stored.summary.vi === lesson.summary.vi && stored.summary.en === lesson.summary.en && stored.author === lesson.author
      && stored.steps.length === 0 && stored.modelId === '', 'Drop must preserve the packaged lesson');
    assert(!document.querySelector('.study-library-drop-overlay'), 'Drop overlay must close after import');
    const revised = { ...lesson, version: 2, title: { vi: 'Đã thay thế', en: '' } };
    drop(file(revised));
    await wait(() => document.querySelector('.lesson-confirm-dialog[open]'), 'Replacement confirmation was not shown');
    document.querySelector('.lesson-confirm-actions button').click();
    await wait(() => !document.querySelector('.lesson-confirm-dialog[open]') && !document.querySelector('.study-library-status progress'), 'Replacement cancellation did not finish');
    assert(JSON.parse(localStorage.getItem(key)).version === 1, 'Cancelling replacement must preserve the existing lesson');
    drop(file(revised));
    await wait(() => document.querySelector('.lesson-confirm-dialog[open]'), 'Replacement confirmation was not shown again');
    document.querySelector('.lesson-confirm-actions button:last-child').click();
    await wait(() => JSON.parse(localStorage.getItem(key)).version === 2 && !document.querySelector('.study-import-zone').disabled, 'Confirmed replacement failed');
    drop(new File(['not a package'], 'broken.somastudy'));
    await wait(() => !!document.querySelector('[role="alert"]'), 'Corrupt package was not rejected');
    assert(Object.keys(localStorage).filter(key => key.startsWith('soma.lesson-v1:')).length === initialCount + 1, 'Corrupt files must not create a lesson');
    return { jsonRejected: true, multipleFilesRejected: true, dropped: true, replacementConfirmed: true, corruptRejected: true };
  } finally {
    localStorage.removeItem(key);
  }
}
