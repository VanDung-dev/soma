import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { createCatalogFixture } from '../../fixtures/catalog.fixture.mjs';

test('Tauri dev reads expanded model files through the native loader', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const original = { fetch: globalThis.fetch, isTauri: globalThis.isTauri, window: globalThis.window };
  const archive = { path: 'models/z-anatomy/z-anatomy.tar.br', sha256: 'version' };
  const member = 'skeletal-system.glb';
  const file = '/app-data/models/version/skeletal-system.glb';
  const asset = 'asset://localhost/model.glb';
  const controller = new AbortController();
  let nativeCalls = 0, reads = 0;
  try {
    const { fetchModelArchiveMember, usesBundledModels } = await server.ssrLoadModule('/src/shared/viewer/models/model-assets.ts');
    assert.equal(usesBundledModels, false);
    globalThis.isTauri = true;
    globalThis.window = { __TAURI_INTERNALS__: {
      async invoke(command, args) {
        assert.equal(command, 'expanded_model_member_path');
        assert.deepEqual(args, { path: archive.path, member });
        nativeCalls++;
        return file;
      },
      convertFileSrc(path) {
        assert.equal(path, file);
        return asset;
      },
    } };
    globalThis.fetch = async (url, options) => {
      assert.equal(url, asset);
      assert.equal(options.signal, controller.signal);
      reads++;
      return new Response('glTF');
    };
    const loaded = await fetchModelArchiveMember(archive, member, controller.signal);
    assert.equal(await loaded.text(), 'glTF');
    assert.equal(nativeCalls, 1);
    assert.equal(reads, 1);
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
    await server.close();
  }
});

test('lesson structure setup loads combined and legacy metadata through the Rust catalog', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  const original = { fetch: globalThis.fetch, Worker: globalThis.Worker, indexedDB: globalThis.indexedDB };
  const catalogs = [];
  try {
    const { loadModelMetadata } = await server.ssrLoadModule('/src/shared/viewer/models/model-assets.ts');
    const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
    const source = await readJson('../../../../../content/catalog.json');
    const { bundle } = await import('../../fixtures/model.fixture.mjs');
    const archivePath = 'models/z-anatomy/z-anatomy.tar.br';
    const requests = [], files = new Map();
    const controller = new AbortController();
    globalThis.fetch = async (url, { signal }) => {
      const path = new URL(url, 'http://soma.test').pathname.slice(1);
      requests.push(path);
      if (path === archivePath) return new Response(new Uint8Array([7]));
      assert.equal(signal, controller.signal);
      assert(files.has(path), `Request a planned metadata file: ${path}`);
      return Response.json(files.get(path));
    };
    globalThis.indexedDB = undefined;
    globalThis.Worker = class {
      postMessage() {
        queueMicrotask(() => this.onmessage({ data: { files: { 'z-anatomy.json': new Blob([JSON.stringify(bundle)]) } } }));
      }
      terminate() {}
    };

    const combined = await createCatalogFixture(server, source);
    catalogs.push(combined);
    await loadModelMetadata(combined, controller.signal);
    assert.deepEqual(requests, [archivePath]);
    const root = source.targets.find(target => target.model);
    const part = bundle.metadata[root.id].structures[0].source_id;
    const { names } = combined.detail(part);
    assert(Object.hasOwn(combined.searchTree(names.en, 'en').structures, part), 'Index the loaded metadata before publishing readiness');

    const legacyPath = 'models/z-anatomy/skeletal-system.json';
    root.model.path = 'models/z-anatomy/skeletal-system.glb';
    files.set(legacyPath, bundle.metadata[root.id]);
    const mixed = await createCatalogFixture(server, source);
    catalogs.push(mixed);
    requests.length = 0;
    await loadModelMetadata(mixed, controller.signal);
    assert.deepEqual(requests, [legacyPath]);
    assert.deepEqual(mixed.metadata.finish(), combined.metadata.finish());

    const cancelled = await createCatalogFixture(server, source);
    catalogs.push(cancelled);
    globalThis.fetch = async () => {
      controller.abort();
      return Response.json(bundle);
    };
    await assert.rejects(loadModelMetadata(cancelled, controller.signal), { name: 'AbortError' });
    assert.deepEqual(cancelled.metadata.finish(), []);
  } finally {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
    for (const catalog of catalogs) catalog.free();
    await server.close();
  }
});
