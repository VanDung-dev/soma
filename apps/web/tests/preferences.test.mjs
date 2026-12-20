import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('language and theme initialization tolerate unavailable browser storage', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    const { getInitialLanguage } = await server.ssrLoadModule('/src/shared/preferences/i18n.tsx');
    const { getInitialTheme } = await server.ssrLoadModule('/src/shared/preferences/theme.tsx');
    for (const value of [null, 'invalid', 'en', 'vi', 'light', 'dark', 'auto']) {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: { getItem: () => value } } });
      assert.equal(getInitialLanguage(), value === 'en' ? 'en' : 'vi');
      assert.equal(getInitialTheme(), value === 'light' || value === 'dark' ? value : 'auto');
    }
    for (const storage of [{ getItem() { throw new DOMException('Blocked', 'SecurityError'); } }, undefined]) {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
      assert.equal(getInitialLanguage(), 'vi');
      assert.equal(getInitialTheme(), 'auto');
    }
    delete globalThis.window;
    assert.equal(getInitialLanguage(), 'vi');
    assert.equal(getInitialTheme(), 'auto');
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original); else delete globalThis.window;
    await server.close();
  }
});

test('desktop settings keep the live value and retry a failed save', async t => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalTauri = Object.getOwnPropertyDescriptor(globalThis, 'isTauri');
  const flush = () => new Promise(setImmediate);
  const saves = [];
  const stored = { theme: 'auto', fontSize: '10' };
  let failTheme = true;
  let completeCameraSave;
  t.mock.method(console, 'error', () => {});
  try {
    Object.defineProperty(globalThis, 'isTauri', { configurable: true, value: true });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      localStorage: { getItem: key => key === 'human-atlas-language' ? 'en' : null },
      __TAURI_INTERNALS__: { invoke: async (command, args) => {
        if (command === 'load_settings') return { ...args.legacy, ...stored };
        assert.equal(command, 'save_setting');
        saves.push([args.name, args.value]);
        if (args.name === 'theme' && failTheme) throw Error('write failed');
        if (args.name === 'camera') await new Promise(resolve => { completeCameraSave = resolve; });
        stored[args.name] = args.value;
      } },
    } });
    const storage = await server.ssrLoadModule('/src/shared/preferences/storage.ts');
    await storage.loadSettings();
    assert.equal(storage.readSetting('language'), 'en');
    storage.writeSetting('theme', 'dark');
    assert.equal(storage.readSetting('theme'), 'dark');
    await flush();
    assert.equal(stored.theme, 'auto');
    assert.equal(storage.settingsSaveStatus(), 'failed');

    failTheme = false;
    storage.retrySettingsWrites();
    assert.equal(storage.settingsSaveStatus(), 'retrying');
    await flush();
    assert.deepEqual(saves, [['theme', 'dark'], ['theme', 'dark']]);
    assert.equal(stored.theme, 'dark');
    assert.equal(storage.settingsSaveStatus(), 'idle');

    storage.writeSetting('camera', 'built-in');
    await flush();
    storage.writeSetting('fontSize', '11');
    storage.writeSetting('fontSize', '12');
    completeCameraSave();
    await flush();
    assert.deepEqual(saves.slice(2), [['camera', 'built-in'], ['fontSize', '12']]);
    assert.equal(stored.fontSize, '12');
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else delete globalThis.window;
    if (originalTauri) Object.defineProperty(globalThis, 'isTauri', originalTauri); else delete globalThis.isTauri;
    await server.close();
  }
});
