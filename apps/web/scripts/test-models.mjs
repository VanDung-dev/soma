import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { checkAnatomyWalk, checkFocusFromWideReader, checkModelSettings, checkRadiologyViews } from '../tests/browser/models/sweep.browser.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.BENCHMARK_PLAYWRIGHT_MODULE || 'playwright');
const root = fileURLToPath(new URL('../', import.meta.url));
const walks = Number(process.env.WALKS ?? 6);
const firstSeed = Number(process.env.SEED ?? 1);
const sizes = [{ width: 1280, height: 800 }, { width: 1920, height: 1200 }];

const jobs = ['head', 'neck', 'thorax', 'abdomen', 'pelvis', 'right-upper-limb', 'left-upper-limb', 'right-lower-limb', 'left-lower-limb']
  .map((region, index) => ({ name: `radiology ${region}`, viewport: sizes[index % 2], run: page => checkRadiologyViews(page, { regions: [region] }) }));
for (const viewport of sizes) {
  jobs.push({ name: 'focus from the wide reader', viewport, run: checkFocusFromWideReader });
  for (let seed = firstSeed; seed < firstSeed + walks; seed++) {
    jobs.push({ name: `anatomy walk ${seed}`, viewport, run: page => checkAnatomyWalk(page, { seed }) });
  }
  for (const route of ['/anatomy', '/radiology']) {
    for (const [language, theme, fontSize] of [['vi', 'light', '10'], ['en', 'dark', '14'], ['en', 'light', '18']]) {
      jobs.push({ name: `${route} ${language} ${theme} ${fontSize}pt`, viewport, run: page => checkModelSettings(page, { path: route, language, theme, fontSize }) });
    }
  }
}

const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'soma-model-check-'));
const server = await createServer({ root, cacheDir, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
let browser;
let failures = 0;
try {
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.BENCHMARK_BROWSER, headless: true, chromiumSandbox: true });
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job; job = jobs.shift();) {
      const context = await browser.newContext({ viewport: job.viewport, baseURL: server.resolvedUrls.local[0], reducedMotion: 'reduce' });
      const page = await context.newPage();
      page.setDefaultTimeout(10000);
      const { problems } = await job.run(page).catch(error => ({ problems: [error.stack] }));
      failures += problems.length;
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${job.name} at ${job.viewport.width}×${job.viewport.height}`);
      for (const problem of new Set(problems)) console.log(`     ${problem}`);
      await context.close();
    }
  }));
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, { recursive: true, force: true });
}
console.log(failures ? `${failures} problems` : 'Model checks passed');
process.exitCode = failures ? 1 : 0;
