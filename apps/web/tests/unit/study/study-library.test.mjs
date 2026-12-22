import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { initCatalogWasm } from '../../fixtures/catalog.fixture.mjs';

test('Study loads both document kinds once and shares their library and filters', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const text = value => ({ vi: value, en: '' });
  const lesson = { id: 'heart-lesson', version: 1, title: text('Bài học tim'), summary: text(''), modelId: '', steps: [] };
  const quiz = { ...lesson, id: 'heart-quiz', kind: 'quiz', title: text('Bộ đề tim') };
  const records = {
    'soma.lesson-v1:heart-lesson': JSON.stringify(lesson),
    'soma.lesson-v1:heart-quiz': JSON.stringify(quiz),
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
    assert.deepEqual(documents, [lesson, quiz]);
    assert.deepEqual(invalidKeys, ['soma.lesson-v1:broken']);
    assert.deepEqual(reads, Object.keys(records));
    const { StudyLibrary } = await server.ssrLoadModule('/src/study/library/library.tsx');
    for (const [initialFilter, expected] of [['all', ['lesson', 'quiz']], ['lesson', ['lesson']], ['quiz', ['quiz']]]) {
      const markup = renderToStaticMarkup(createElement(StudyLibrary, {
        initialFilter, documents, loading: false, saving: false, importing: false, dragging: false,
      }));
      assert.deepEqual([...markup.matchAll(/class="study-card" data-kind="([^"]+)"/g)].map(match => match[1]), expected);
      assert.match(markup, /accept="\.somalesson,\.somaquiz"/);
      assert.equal((markup.match(/type="search"/g) ?? []).length, 1);
      assert(!markup.includes('id="study-filter-label"'));
      assert.match(markup, /role="group" aria-label="Loại"/);
      assert.equal((markup.match(/class="study-card-type"/g) ?? []).length, expected.length);
      assert.equal((markup.match(/class="study-card-language"><span class="sr-only">Ngôn ngữ: <\/span>VI<\/span>/g) ?? []).length, expected.length);
      assert.equal(markup.includes('Xuất .somalesson'), expected.includes('lesson'));
      assert.equal(markup.includes('Xuất .somaquiz'), expected.includes('quiz'));
    }
  } finally {
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
    else delete globalThis.localStorage;
    await server.close();
  }
});
