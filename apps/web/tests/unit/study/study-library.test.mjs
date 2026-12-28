import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { initCatalogWasm } from '../../fixtures/catalog.fixture.mjs';

test('Study lists lessons once and shares creation and import across section modes', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const text = value => ({ vi: value, en: '' });
  const lesson = { id: 'heart-lesson', version: 1, title: text('Bài học tim'), summary: text(''), modelId: '', steps: [] };
  const practice = { ...lesson, id: 'heart-practice', title: text('Luyện tập về tim'), steps: [
    { id: 'practice', kind: 'text', title: text('Câu hỏi'), instruction: text(''), mode: 'questions', questions: [] },
  ] };
  const records = {
    'soma.lesson-v1:heart-lesson': JSON.stringify(lesson),
    'soma.lesson-v1:heart-practice': JSON.stringify(practice),
    'soma.lesson-v1:broken': '{',
  };
  const reads = [];
  const storage = { ...records };
  Object.defineProperty(storage, 'getItem', { value: key => { reads.push(key); return records[key] ?? null; } });
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    await initCatalogWasm(server);
    const { listStudyDocuments } = await server.ssrLoadModule('/src/study/shared/storage/source.ts');
    const { documents, invalidKeys } = await listStudyDocuments();
    assert.deepEqual(documents, [lesson, practice]);
    assert.deepEqual(invalidKeys, ['soma.lesson-v1:broken']);
    assert.deepEqual(reads, Object.keys(records));
    const { StudyLibrary } = await server.ssrLoadModule('/src/study/library/library.tsx');
    const markup = renderToStaticMarkup(createElement(StudyLibrary, {
      documents, loading: false, saving: false, importing: false, dragging: false,
    }));
    assert.match(markup, /Bài học tim/);
    assert.match(markup, /Luyện tập về tim/);
    assert.equal((markup.match(/class="study-card"/g) ?? []).length, 2);
    assert.equal((markup.match(/Tạo bài học/g) ?? []).length, 1);
    assert.match(markup, /accept="\.somastudy"/);
    assert.equal((markup.match(/type="search"/g) ?? []).length, 1);
    assert.equal((markup.match(/aria-label="Xuất \.somastudy"/g) ?? []).length, 2);
  } finally {
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
    else delete globalThis.localStorage;
    await server.close();
  }
});
