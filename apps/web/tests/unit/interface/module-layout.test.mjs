import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { createServer } from 'vite';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWebServer } from '../../../scripts/serve.mjs';

function assertCurrentLink(markup, href) {
  const links = markup.match(/<a\s[^>]*>/g) ?? [];
  assert.ok(
    links.some(link => link.includes(' href="' + href + '"') && link.includes(' aria-current="page"')),
    'Expected the link to ' + href + ' to have aria-current="page"'
  );
}

test('Home and module routes share one workspace and navigation returns to Home', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const previousWindow = globalThis.window;
  try {
    globalThis.window = { location: new URL('http://localhost/'), history: { state: null }, localStorage: { getItem: () => null } };
    const { App } = await server.ssrLoadModule('/src/app.tsx');
    const render = path => {
      globalThis.window.location.pathname = path;
      return renderToStaticMarkup(createElement(App));
    };
    assert.equal(render('/'), render('/home'));
    assert.match(render('/unknown'), /<h1[^>]*>Không tìm thấy trang<\/h1>.*<a href="\/home">Về trang chủ<\/a>/);
    const settings = render('/settings');
    assert.match(settings, /<div class="module-content" data-page="settings"><main class="settings-page"/);
    assert(!settings.includes('class="model-space"'));
    assert.match(settings, /<button type="button" class="module-settings" popoverTarget="account-menu"[^>]* aria-current="page"/i);
    assert.match(settings, /<div id="account-menu"[^>]* data-tauri-drag-region="false">.*<a href="\/settings"[^>]*>Cài đặt/);
    for (const name of ['home', 'anatomy', 'radiology', 'study']) {
      const markup = render('/' + name);
      assert.equal((markup.match(/class="model-space"/g) ?? []).length, 1);
      assert(markup.includes(`data-page="${name}"`));
      assertCurrentLink(markup, '/' + name);
      if (name === 'radiology') assert(markup.includes('Không gian chẩn đoán hình ảnh') && markup.includes('class="workspace-shell radiology-workspace"') && !markup.includes('radiology-library'));
      assert(markup.includes('class="module-brand" href="/home"'));
      assert(!markup.includes('brand-mark'));
      const navigation = markup.match(/<nav class="module-nav"[\s\S]*?<\/nav>/)[0];
      assert.deepEqual([...navigation.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ['/home', '/anatomy', '/radiology', '/study']);
      assert.equal(render('/' + name + '/'), markup);
      if (name === 'home') {
        assert(markup.includes('Khám phá giải phẫu 3D, soạn bài học và tự kiểm tra kiến thức.'));
        const cards = [...markup.matchAll(/<a\b([^>]*\sclass="home-module [^"]*"[^>]*)>([\s\S]*?)<\/a>/g)];
        assert.deepEqual(cards.map(([, link]) => link.match(/\shref="([^"]+)"/)?.[1]), ['/anatomy', '/radiology', '/study']);
        assert.equal((markup.match(/class="home-module-art"/g) ?? []).length, 3);
        assert.equal((markup.match(/class="home-module-copy"/g) ?? []).length, 3);
        for (const [, link, content] of cards) {
          assert.match(link, /\sdraggable="false"(?:\s|$)/, 'The module link must not be draggable');
          const image = content.match(/<img\b[^>]*>/)?.[0];
          assert.ok(image, 'The module card must include its image');
          assert.match(image, /\sdraggable="false"(?=[\s/>])/, 'The module image must not be draggable');
        }
      }
    }
    for (const route of ['/study', '/lessons']) {
      const markup = render(route);
      assertCurrentLink(markup, '/study');
      assert.match(markup, /class="study-library-page"/);
      assert.match(markup, /accept="\.somastudy"/);
      assert(markup.includes('Tạo bài học'));
    }
    for (const route of ['/lessons/example-lesson', '/lessons/example-lesson/edit']) {
      assertCurrentLink(render(route), '/study');
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    await server.close();
  }
});

test('the production server serves module URLs and keeps missing assets as errors', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'atlas-pages-'));
  const server = createWebServer(directory);
  try {
    await writeFile(path.join(directory, 'index.html'), '<main>Soma</main>');
    await writeFile(path.join(directory, 'site.webmanifest'), JSON.stringify({ name: 'Soma' }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const route of ['/', '/home', '/home/', '/anatomy', '/study', '/study/', '/lessons', '/lessons/example-lesson', '/lessons/example-lesson/edit',
      '/radiology', '/anatomy/', '/settings']) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), '<main>Soma</main>');
    }
    assert.equal((await fetch(base + '/radiology', { method: 'HEAD' })).status, 200);
    const manifest = await fetch(base + '/site.webmanifest');
    assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
    assert.deepEqual(await manifest.json(), { name: 'Soma' });
    assert.equal((await fetch(base + '/assets/missing.js')).status, 404);
    assert.equal((await fetch(base + '/missing')).status, 404);
    for (const route of ['/missing', '/games', '/quiz', '/quiz/example-quiz/edit', '/lessons/invalid_id/edit', '/%68ome']) {
      const document404 = await fetch(base + route, { headers: { Accept: 'text/html' } });
      assert.equal(document404.status, 404);
      assert.equal(await document404.text(), '<main>Soma</main>');
    }
    const asset404 = await fetch(base + '/assets/missing.js', { headers: { Accept: 'text/html' } });
    assert.equal(asset404.status, 404);
    assert.equal(await asset404.text(), '');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test('desktop headers expose dragging and reserve platform window controls', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const previousWindow = globalThis.window;
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const tauriDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'isTauri');
  try {
    globalThis.window = { location: new URL('http://localhost/home'), history: { state: null }, localStorage: { getItem: () => null } };
    const { App } = await server.ssrLoadModule('/src/app.tsx');
    for (const [desktop, userAgent, macOS, windows] of [[false, 'Macintosh', false, false], [true, 'Windows NT', false, true],
      [true, 'Macintosh; Intel Mac OS X', true, false], [true, 'Linux', false, false]]) {
      Object.defineProperty(globalThis, 'isTauri', { value: desktop, configurable: true });
      Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true });
      const markup = renderToStaticMarkup(createElement(App));
      assert.equal(markup.includes('macos-window'), macOS);
      assert.equal(markup.includes('windows-window'), windows);
      assert.equal(markup.includes('class="window-controls"'), windows);
      assert.equal(markup.includes('data-tauri-drag-region="deep"'), macOS || windows);
      assert(markup.includes('class="module-brand" href="/home"'));
      assert(!/<(?:a|button)[^>]*data-tauri-drag-region/.test(markup));
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor); else delete globalThis.navigator;
    if (tauriDescriptor) Object.defineProperty(globalThis, 'isTauri', tauriDescriptor); else delete globalThis.isTauri;
    await server.close();
  }
});
