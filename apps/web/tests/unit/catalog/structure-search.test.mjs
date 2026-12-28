import { modelMetadata } from '../../fixtures/model.fixture.mjs';
import { initCatalogWasm, createCatalogFixture, ingestMetadata } from '../../fixtures/catalog.fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('structure search matches names, Latin and laterality, and reveals the selected tree path', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  try {
    const wasm = await initCatalogWasm(server);
    const { Catalog } = await server.ssrLoadModule('/src/shared/catalog/index.ts');
    const { StructureSearch, useStructureSearch } = await server.ssrLoadModule('/src/shared/catalog/structure-search.tsx');
    const fixture = parts => {
      const ids = parts.map((_, i) => 'za:' + i.toString(16).padStart(16, '0'));
      const targets = parts.length ? [{ id: 'fixture', title: 'Fixture', source_name: 'Fixture', group_id: 'g', structure_ids: ids,
        model: { path: 'models/z-anatomy/fixture.glb', scope: 'fixture', structure_ids: ids } }] : [];
      const raw = { schema_version: 1, groups: parts.length ? [{ id: 'g', title: 'Fixture' }] : [], targets };
      const store = new Catalog(wasm.CatalogData.from_json(JSON.stringify(raw)));
      if (parts.length) ingestMetadata(store, 'fixture', { structures: parts.map((part, i) => ({ ...part, source_id: ids[i] })) });
      store.metadata.finish();
      const name = id => parts[ids.indexOf(id)].source_id;
      return { store, search: query => {
        const result = store.searchTree(query, 'vi');
        return result && { best: result.bestId && name(result.bestId), found: Object.keys(result.structures).map(name).sort() };
      } };
    };
    const searchStructures = (parts, query) => { const f = fixture(parts); try { return f.search(query); } finally { f.store.free(); } };
    const { StructureTree } = await server.ssrLoadModule('/src/shared/catalog/structure-tree.tsx');
    const part = (id, name, latin, laterality = '') => ({ source_id: id, source_name: name,
      source_object: name, latin, laterality, collections: [] });
    const parts = [part('head', 'Head of femur', 'Caput femoris'),
      part('right', 'Femur', 'Os femoris', 'right'), part('left', 'Femur', 'Os femoris', 'left'),
      part('clavicle', 'Xương đòn', 'Clavicula')];
    for (const query of ['  FEMUR ', 'xương đùi']) {
      assert.deepEqual(searchStructures(parts, query), { best: 'right', found: ['head', 'left', 'right'] }, query);
    }
    for (const query of ['XUONG DUI TRAI', 'Femur left', 'Xương đùi · trái']) {
      assert.deepEqual(searchStructures(parts, query), { best: 'left', found: ['left'] }, query);
    }
    assert.deepEqual(searchStructures(parts, 'os femoris'), { best: 'right', found: ['left', 'right'] });
    for (const query of ['xuong don', 'Clavicula']) {
      assert.deepEqual(searchStructures(parts, query), { best: 'clavicle', found: ['clavicle'] }, query);
    }
    for (const query of ['   ', '---']) assert.equal(searchStructures(parts, query), undefined);
    assert.deepEqual(searchStructures(parts, 'does-not-exist'), { best: undefined, found: [] });
    assert.deepEqual(searchStructures([], 'femur'), { best: undefined, found: [] });
    const withLeftHead = [part('left-head', 'Head of femur', 'Caput femoris', 'left'), ...parts];
    for (const query of ['Femur left', 'xuong dui trai', 'Xương đùi · trái']) {
      assert.equal(searchStructures(withLeftHead, query).best, 'left', query);
    }
    const html = renderToStaticMarkup(createElement(StructureSearch, { query: '', disabled: true, empty: false, onChange() {} }));
    assert.match(html, /role="search"/);
    assert.match(html, /<input[^>]*type="search"[^>]*disabled=""/);
    assert.match(html, /aria-label="Tìm bộ phận"/);
    assert.doesNotMatch(html, /popover|role="(combobox|listbox|dialog)"/);
    const catalog = JSON.parse(await readFile(new URL('../../../../../content/catalog.json', import.meta.url)));
    const metadata = modelMetadata('skeletal-system');
    const femur = metadata.structures.find(p => p.source_name === 'Femur');
    assert(femur);
    const treeProps = {
      catalog: await createCatalogFixture(server, catalog, [[catalog.targets.find(target => target.source_name === '1: Skeletal system'), metadata]]),
      visibleIds: new Set([femur.source_id]), selected: femur.source_id,
      reveal: { id: femur.source_id }, disabled: false,
      onVisibility() {}, onSelect() {}, onTarget() {}, onFocus() {},
    };
    const tree = renderToStaticMarkup(createElement(StructureTree, treeProps));
    assert(tree.includes(`data-structure-id="${femur.source_id}"`), 'Search must open ancestors of the exact structure');
    assert.match(tree, /class="tree-row part-row is-selected"/);
    assert.match(tree, /aria-expanded="true"/);
    assert.match(tree, /Xương đùi · (trái|phải)/);
    assert.match(tree, /<small lang="en">Femur · (left|right)<\/small>/);
    assert.match(tree, /Bộ xương chi|Xương chi|Xương đùi/);
    assert.doesNotMatch(tree, /class="tree-focus"/);
    assert.match(tree, /<small class="tree-count"><span>277<\/span> <span>cấu trúc<\/span><\/small>/);
    assert.match(tree, /aria-keyshortcuts="Shift\+Enter"/);
    assert.doesNotMatch(tree, /<mark/);
    function FilteredTree() {
      const search = useStructureSearch(treeProps.catalog, 'xuong dui trai', true);
      return createElement(StructureTree, { ...treeProps, reveal: undefined, selected: '', search });
    }
    const filtered = renderToStaticMarkup(createElement(FilteredTree));
    assert.match(filtered, /<mark class="structure-tree-match">Xương đùi · trái<\/mark>/);
    assert.match(filtered, /data-search-best="true"/);
    assert.doesNotMatch(filtered, /aria-current="true"/);
  } finally { await server.close(); }
});
