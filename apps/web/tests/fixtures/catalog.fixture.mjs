import { readFile } from 'node:fs/promises';

export async function initCatalogWasm(server) {
  const wasm = await server.ssrLoadModule('/src/content/content.js');
  wasm.initSync({ module: await readFile(new URL('../../src/content/content_bg.wasm', import.meta.url)) });
  return wasm;
}

export function ingestMetadata(store, rootId, metadata) {
  const models = [{ root_id: rootId, file: 'system.glb', source_ids: store.members(rootId) }];
  store.metadata.ingest(store.metadata.prepare([rootId],
    JSON.stringify({ manifest: { models }, metadata: { [rootId]: metadata } })));
}

export async function createCatalogFixture(server, source, packages = []) {
  const wasm = await initCatalogWasm(server);
  const { Catalog } = await server.ssrLoadModule('/src/shared/catalog/index.ts');
  const store = new Catalog(wasm.CatalogData.from_json(typeof source === 'string' ? source : JSON.stringify(source)));
  for (const [root, json] of packages) {
    const metadata = typeof json === 'string' ? JSON.parse(json) : json;
    ingestMetadata(store, root.id, metadata);
  }
  if (packages.length) store.metadata.finish();
  return store;
}
