import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { checkAnatomyOverviewResize, checkOrientationPointer } from '../tests/browser/viewer/orientation-pointer.mjs';
import { checkLessons } from '../tests/browser/study-reader/lessons.browser.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.BENCHMARK_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'atlas-browser-check-'));
const server = await createServer({ root, cacheDir, server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
let browser;
try {
  await server.listen();
  const baseURL = server.resolvedUrls.local[0];
  browser = await chromium.launch({ executablePath: process.env.BENCHMARK_BROWSER, headless: true, chromiumSandbox: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/home');
  console.log('checkDesktopUpdates', JSON.stringify(await page.evaluate(async () =>
    (await import('/tests/browser/interface/desktop-updates.browser.mjs')).checkDesktopUpdates())));
  console.log('checkAccountMenu', JSON.stringify(await page.evaluate(async () =>
    (await import('/tests/browser/interface/account-menu.browser.mjs')).checkAccountMenu())));
  await page.goto('/anatomy');
  await page.waitForSelector('.model-canvas[aria-busy="false"]', { timeout: 60000 });
  console.log('checkAnatomyOverviewResize', JSON.stringify(await checkAnatomyOverviewResize(page)));
  for (const [file, name] of [['browser/viewer/orientation-axes.browser.mjs', 'checkDefaultFrontView'], ['browser/viewer/inventory-switch.browser.mjs', 'checkInventorySwitch'], ['browser/viewer/visibility-camera.browser.mjs', 'checkExplosionEntry'], ['browser/viewer/visibility-camera.browser.mjs', 'checkVisibilityCamera'], ['browser/viewer/selection.browser.mjs', 'checkSelectionOutline'], ['browser/viewer/selection.browser.mjs', 'checkMarqueeInput'],
    ['browser/interface/language.browser.mjs', 'checkLanguage'], ['browser/interface/theme.browser.mjs', 'checkTheme'],
    ['browser/viewer/orientation-axes.browser.mjs', 'checkAxesVisibility'],
    ['browser/viewer/orientation-axes.browser.mjs', 'checkOrientationAxes'],
    ['browser/catalog/sidebar.browser.mjs', 'checkSidebar'],
    ['browser/catalog/sidebar.browser.mjs', 'checkSidebarMotion'],
    ['browser/catalog/structure-tree.browser.mjs', 'checkStructureTree'], ['browser/catalog/search.browser.mjs', 'checkStructureSearch'],
    ['browser/viewer/viewport.browser.mjs', 'checkViewportRoundTrip'], ['browser/viewer/viewer-runtime.browser.mjs', 'checkViewerRuntime'], ['browser/viewer/assembly.browser.mjs', 'checkRestoration'], ['browser/viewer/controls.browser.mjs', 'checkControls'],
    ['browser/camera/camera-devices.browser.mjs', 'checkCameraDevices'], ['browser/camera/hand-input.browser.mjs', 'checkHandInput']]) {
    const result = await page.evaluate(async ({ file, name }) => {
      let timeout;
      try {
        return await Promise.race([(await import('/tests/' + file))[name](),
          new Promise((_, reject) => { timeout = setTimeout(() => reject(Error(name + ' timed out')), 30000); })]);
      } finally { clearTimeout(timeout); }
    }, { file, name });
    console.log(name, JSON.stringify(result));
    if (name === 'checkOrientationAxes') console.log('checkOrientationPointer', JSON.stringify(await checkOrientationPointer(page)));
  }
  await page.goto('/study');
  console.log('checkLessonLibrary', JSON.stringify(await page.evaluate(async () =>
    (await import('/tests/browser/study-reader/lesson-library.browser.mjs')).checkLessonLibrary())));
  await checkLessons(page);
  console.log('checkLessons passed');
  assert.deepEqual(errors, [], 'Browser checks must not raise uncaught errors');
  await context.close();
  const blocked = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL });
  await blocked.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
    Storage.prototype.setItem = () => { throw new DOMException('Blocked', 'SecurityError'); };
  });
  const blockedPage = await blocked.newPage();
  blockedPage.on('pageerror', error => errors.push(error.message));
  await blockedPage.goto('/home');
  await blockedPage.waitForSelector('.home-page');
  for (const [file, name] of [['browser/interface/language.browser.mjs', 'checkLanguage'], ['browser/interface/theme.browser.mjs', 'checkTheme']]) {
    console.log(name + ':blocked-storage', JSON.stringify(await blockedPage.evaluate(async ({ file, name }) =>
      (await import('/tests/' + file))[name](), { file, name })));
  }
  assert.deepEqual(errors, [], 'Blocked storage must not break startup or preference controls');
  await blocked.close();
  console.log('Browser checks passed: 27');
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
