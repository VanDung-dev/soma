import { metadataPackages } from '../../fixtures/model.fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { createCatalogFixture } from '../../fixtures/catalog.fixture.mjs';

test('Rust owns full catalog data, group and word-prefix searches, names, membership and reveal paths', async () => {
  const source = JSON.parse(await readFile(new URL('../../../../../content/catalog.json', import.meta.url)));
  const terminology = JSON.parse(await readFile(new URL('../../../../../content/anatomy-terminology.json', import.meta.url)));
  const roots = source.targets.filter(target => target.model);
  const packages = metadataPackages(source);
  const names = name => Object.hasOwn(terminology.terms, name) ? terminology.terms[name] : { vi: name, en: name };
  const label = (part, language = 'vi') => names(part.source_name)[language] + (part.laterality === 'left' ? language === 'vi' ? ' · trái' : ' · left' : part.laterality === 'right' ? language === 'vi' ? ' · phải' : ' · right' : '');
  const parts = [...new Map(packages.flatMap(([, json]) => JSON.parse(json).structures).map(part => [part.source_id, part])).values()]
    .sort((a, b) => label(a).localeCompare(label(b), 'vi') || a.source_object.localeCompare(b.source_object));
  const normalize = value => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const entries = parts.map(part => [part.source_id, [label(part), label(part, 'en'), part.source_name, part.latin, part.source_object]]);
  const loadedIds = new Set(parts.map(part => part.source_id));
  for (const target of source.targets) {
    if (!(target.model?.structure_ids ?? target.structure_ids).some(id => loadedIds.has(id))) continue;
    const translated = names(target.source_name);
    entries.push([target.id, [target.source_name, target.title !== target.source_name ? target.title : translated.vi, translated.en]]);
  }
  const idsByPrefix = new Map();
  for (const [id, text] of entries) for (const word of normalize(text.join(' ')).split(' ')) for (let end = 1; end <= word.length; end++) {
    const prefix = word.slice(0, end);
    if (!idsByPrefix.has(prefix)) idsByPrefix.set(prefix, new Set());
    idsByPrefix.get(prefix).add(id);
  }
  const referenceMatches = (query, id) => normalize(query).split(' ').every(word => idsByPrefix.get(word)?.has(id));
  const matchesByName = new Map();
  for (const part of parts) for (const name of new Set([label(part), label(part, 'en'), part.latin].filter(normalize))) {
    matchesByName.set(name, [...matchesByName.get(name) ?? [], part.source_id]);
  }
  const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: 'custom' });
  let store;
  try {
    store = await createCatalogFixture(server, source, packages);
    assert.deepEqual(store.roots.map(root => root.id), roots.map(root => root.id));
    assert.deepEqual(store.metadata.finish(), parts.map(part => part.source_id));
    for (const part of parts) {
      const { names: translated, collection_names, ...original } = store.detail(part.source_id);
      assert.deepEqual(original, part);
      assert.deepEqual(translated, { vi: label(part), en: label(part, 'en') });
    }
    for (const query of ['', '---', '🦴']) assert.equal(store.searchTree(query, 'vi'), undefined, query);
    for (const [query, ids] of matchesByName) {
      const { bestId, structures, folders, highlights } = store.searchTree(query, 'vi');
      assert(referenceMatches(query, bestId), query);
      assert(Object.keys(structures).every(id => referenceMatches(query, id)), query);
      assert(ids.every(id => structures[id] === store.reveal(id)[0][0]), query);
      assert(folders.every(id => store.target(id).count), 'Exclude groups without linked models');
      const words = /[\p{L}\p{M}\p{N}](?:.*[\p{L}\p{M}\p{N}])?/u.exec(query);
      assert.deepEqual(highlights[query], [words.index, words.index + words[0].length], query);
    }
    assert.deepEqual(store.searchTree('不存在', 'vi').structures, {});
    const byId = new Map(source.targets.map(target => [target.id, target]));
    const skull = source.targets.find(target => target.source_name === 'Cranium');
    for (const query of ['sọ', 'SỌ', 'so', 'Cranium']) {
      for (const language of ['vi', 'en']) assert.equal(store.searchTree(query, language).bestId, skull.id, query);
    }
    assert.equal(store.target(skull.id).names.vi, 'Sọ');
    assert.equal(store.target(skull.id).count, 54);
    assert.deepEqual(store.roots.find(root => root.source_name === '1: Skeletal system').names, { vi: 'Hệ xương', en: 'Skeletal system' });
    const skullResults = store.searchTree('sọ', 'vi');
    assert(!Object.hasOwn(skullResults.structures, 'za:a250b6a53af7f133'), 'Do not match so inside extensors');
    assert(Object.hasOwn(skullResults.highlights, 'Cân trên sọ · trái'), 'Keep structure name matches');
    assert.deepEqual(store.reveal(skull.id).map(([id]) => id), [skull.id, skull.parent_id]);
    const children = new Map(source.targets.map(target => [target.id, source.targets.filter(child => child.parent_id === target.id)]));
    const members = target => target.model?.structure_ids ?? target.structure_ids;
    for (const target of source.targets) assert.deepEqual(store.members(target.id), members(target));
    for (const part of parts) {
      const path = [];
      let target = source.targets.find(target => members(target).includes(part.source_id) && !children.get(target.id).some(child => child.structure_ids.includes(part.source_id)));
      while (target) { path.push(target.id); target = byId.get(target.parent_id); }
      assert.deepEqual(store.reveal(part.source_id).map(([id]) => id), path, part.source_id);
    }
    assert.equal(store.target('unknown'), undefined);
    assert.deepEqual(store.reveal('unknown'), []);
    console.log(JSON.stringify({ queries: matchesByName.size, structures: parts.length, targets: source.targets.length }));
  } finally { store?.free(); await server.close(); }
});
