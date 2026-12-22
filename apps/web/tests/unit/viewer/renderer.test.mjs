import { archiveMember, bundle, modelMetadata } from '../../fixtures/model.fixture.mjs';
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { test } from "node:test";
import assert from "node:assert/strict";
import { initSync, prepare_packages, prepare_model } from "../../../src/wasm/wasm.js";

initSync({ module: readFileSync(new URL("../../../src/wasm/wasm_bg.wasm", import.meta.url)) });

test("Rust prepares transferable geometry with matching identities and rejects invalid packages", () => {
  const glb = archiveMember('body-regions.glb');
  const bytes = brotliCompressSync(glb, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } });
  const metadata = modelMetadata('body-regions');
  const ids = metadata.structures.map(s => s.source_id);
  let decodedSize, decodedHeader;
  const [vertices, indices, descriptor] = prepare_model(bytes, ids, ids, undefined, decoded => {
    decodedSize = decoded.byteLength;
    decodedHeader = [...decoded.subarray(0, 4)];
  });
  assert.equal(decodedSize, glb.length);
  assert.deepEqual(decodedHeader, [103, 108, 84, 70]);
  assert(vertices instanceof Float32Array);
  assert(indices instanceof Uint32Array);
  const packed = JSON.parse(descriptor);
  assert.equal(vertices.length, packed.vertex_count * 6);
  assert.equal(indices.length, packed.index_count);
  assert.deepEqual([...new Set(packed.scene.parts.map(p => p.source_id))].sort(), ids.sort());
  assert(vertices.every(Number.isFinite));
  assert(indices.every(i => i < packed.vertex_count));
  assert(packed.scene.parts.every(p => !Object.hasOwn(p, "vertices") && !Object.hasOwn(p, "indices")));
  const copied = structuredClone([vertices, indices], { transfer: [vertices.buffer, indices.buffer] });
  assert.equal(vertices.byteLength, 0);
  assert.equal(copied[0].length, packed.vertex_count * 6);
  assert.throws(() => prepare_model(bytes, ids, ['unknown']));
  assert.throws(() => prepare_model(bytes, ids, [ids[0], ids[0]]));
  assert.throws(() => prepare_packages([bytes], "[]"));
  assert.throws(() => prepare_packages([bytes], JSON.stringify([ids.slice(1)])));
  assert.throws(() => prepare_packages([new Uint8Array([1, 2, 3])], JSON.stringify([ids])));
  const systems = bundle.manifest.models.filter(model => ['skeletal-system.glb', 'body-regions.glb'].includes(model.file));
  const [, , merged] = prepare_packages(systems.map(model => archiveMember(model.file)),
    JSON.stringify(systems.map(model => model.source_ids)), true);
  const mergedIds = [...new Set(JSON.parse(merged).scene.parts.map(part => part.source_id))].sort();
  assert.deepEqual(mergedIds, systems.flatMap(model => model.source_ids).sort());
});
