import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, writeFile, rm, rename, stat } from 'node:fs/promises';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createBrotliCompress, createBrotliDecompress, constants } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import validator from 'gltf-validator';
import { formatCatalog } from './catalog-format.mjs';

assert.equal(constants.BROTLI_DECODER_ERROR_FORMAT_BLOCK_SWITCH, -17, 'A Node.js release with the Brotli security fix is required');

const root = fileURLToPath(new URL('../../', import.meta.url));
const venvPython = join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.PYTHON_BIN ?? (existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === '--pack-existing'), 'Expected --pack-existing or no arguments');
if (args.length === 0) {
  const preparation = spawnSync(python, [join(root, 'scripts/models/download-z-anatomy.py')], { cwd: root, stdio: 'inherit', timeout: 600000 });
  assert.ifError(preparation.error);
  assert.equal(preparation.status, 0, `Source preparation failed: ${preparation.signal ?? preparation.status}`);
  const blender = process.env.BLENDER_BIN ?? (process.platform === 'darwin' ? '/Applications/Blender.app/Contents/MacOS/Blender' : 'blender');
  const result = spawnSync(blender, ['--background', '--factory-startup', '--disable-autoexec', join(root, 'Z-Anatomy/Startup.blend'), '--python-exit-code', '1', '--python', join(root, 'scripts/models/export-z-anatomy.py')], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 600000 });
  console.log(result.status === 0 ? result.stdout.split('\n').filter(line => /EXPORTED|WARNING/.test(line)).join('\n') : result.stdout);
  if (result.stderr) console.error(result.stderr);
  assert.ifError(result.error);
  assert.equal(result.status, 0, `Blender export failed: ${result.signal ?? result.status}`);
}
const stage = join(root, '.cache/z-anatomy/export');
const output = join(root, 'apps/web/public/models/z-anatomy');
const manifest = JSON.parse(await readFile(join(stage, 'manifest.json')));
const catalogFile = join(root, 'content/catalog.json');
const previousCatalog = JSON.parse(await readFile(catalogFile, 'utf8'));
const catalog = args.length ? structuredClone(previousCatalog) : JSON.parse(await readFile(join(stage, 'catalog.json'), 'utf8'));
const modelRoot = model => catalog.targets.find(target => target.model && target.group_id === `group:${model.file.slice(0, -4)}`);
assert.equal(manifest.models.length, 9);
assert.equal(new Set(manifest.models.map(model => model.file)).size, 9);
const selectionBytes = await readFile(join(root, 'content/z-anatomy-selections.json'));
assert.equal(manifest.selections_sha256, createHash('sha256').update(selectionBytes).digest('hex'));
assert.deepEqual(manifest.models.map(model => model.file), Object.keys(JSON.parse(selectionBytes)).map(name => `${name}.glb`));
assert.equal(catalog.groups.length, 9);
assert.equal(catalog.schema_version, 1);
assert.equal(catalog.targets.filter(t => !t.parent_id).length, 9);
const availableIds = new Set(manifest.models.flatMap(model => model.source_ids));
const targets = new Map(catalog.targets.map(target => [target.id, {
  group: target.group_id,
  members: new Set(target.structure_ids),
}]));
assert.equal(targets.size, catalog.targets.length, 'Duplicate catalog target ID');
for (const target of catalog.targets) {
  assert(target.structure_ids.every(id => availableIds.has(id)), target.id);
  if (target.parent_id) {
    const parent = targets.get(target.parent_id);
    assert(parent && parent.group === target.group_id && target.structure_ids.every(id => parent.members.has(id)), target.id);
  }
}
const metadata = {};
for (const model of manifest.models) {
  assert.match(model.file, /^[a-z-]+\.glb$/);
  assert.equal(model.metadata_file, model.file.replace(/\.glb$/, '.json'));
  const target = modelRoot(model);
  assert(target, model.file);
  assert.deepEqual(target.model.structure_ids, model.source_ids);
  const bytes = await readFile(join(stage, model.file));
  const metadataBytes = await readFile(join(stage, model.metadata_file));
  const report = await validator.validateBytes(new Uint8Array(bytes), { uri: model.file });
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
  assert.equal(report.issues.numWarnings, 0, JSON.stringify(report.issues.messages));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  assert.deepEqual(gltf.nodes.filter(n => n.extras?.source_id).map(n => n.extras.source_id).sort(), model.source_ids);
  const pkg = JSON.parse(metadataBytes);
  assert.deepEqual(pkg.structures.map(s => s.source_id).sort(), model.source_ids);
  assert(!('definitions' in pkg) && !('collection_definitions' in pkg));
  assert(pkg.structures.every(s => !('definition_key' in s) && s.source_name));
  model.primitives = gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.length, 0);
  model.triangles = gltf.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce((n, p) => n + (gltf.accessors[p.indices ?? p.attributes.POSITION].count / 3), 0), 0);
  model.bytes = bytes.length;
  model.sha256 = createHash('sha256').update(bytes).digest('hex');
  model.metadata_bytes = metadataBytes.length;
  model.metadata_sha256 = createHash('sha256').update(metadataBytes).digest('hex');
  model.root_id = target.id;
  metadata[target.id] = pkg;
  console.log(`${model.file}: ${model.structures} structures; GLB validation passed`);
}
const original = await readFile(join(stage, 'z-anatomy.glb'));
const jsonLength = original.readUInt32LE(12);
const document = JSON.parse(original.subarray(20, 20 + jsonLength));
const bytes = original;
const ids = document.nodes.filter(node => node.extras?.source_id).map(node => node.extras.source_id).sort();
assert.deepEqual(ids, [...availableIds].sort());
const accessorData = (gltf, binary, index) => {
  const { bufferView, ...accessor } = gltf.accessors[index];
  const { byteOffset = 0, buffer, ...view } = gltf.bufferViews[bufferView];
  assert.equal(buffer, 0);
  return { accessor, view, bytes: binary.subarray(byteOffset, byteOffset + view.byteLength) };
};
const binary = bytes.subarray(28 + jsonLength);
const combinedNodes = new Map(document.nodes.filter(node => node.extras?.source_id).map(node => [node.extras.source_id, node]));
for (const model of manifest.models) {
  const source = await readFile(join(stage, model.file));
  const length = source.readUInt32LE(12);
  const gltf = JSON.parse(source.subarray(20, 20 + length));
  for (const node of gltf.nodes.filter(node => node.extras?.source_id)) {
    const combined = combinedNodes.get(node.extras.source_id);
    for (const key of ['extras', 'matrix', 'translation', 'rotation', 'scale']) assert.deepEqual(combined[key], node[key]);
    const primitives = document.meshes[combined.mesh].primitives;
    const originals = gltf.meshes[node.mesh].primitives;
    assert.equal(primitives.length, originals.length);
    for (const [index, primitive] of originals.entries()) {
      const merged = primitives[index];
      assert.deepEqual(document.materials[merged.material], gltf.materials[primitive.material]);
      assert.deepEqual(Object.keys(merged.attributes).sort(), Object.keys(primitive.attributes).sort());
      for (const key of Object.keys(primitive.attributes)) {
        assert.deepEqual(accessorData(document, binary, merged.attributes[key]), accessorData(gltf, source.subarray(28 + length), primitive.attributes[key]));
      }
      assert.deepEqual(accessorData(document, binary, merged.indices), accessorData(gltf, source.subarray(28 + length), primitive.indices));
    }
  }
}
assert(bytes.length <= 256 * 1024 * 1024, 'Combined model exceeds the renderer limit');
const report = await validator.validateBytes(new Uint8Array(bytes), { uri: 'z-anatomy.glb' });
assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
assert.equal(report.issues.numWarnings, 0, JSON.stringify(report.issues.messages));
async function digest(stream) {
  const hash = createHash('sha256');
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

await mkdir(output, { recursive: true });
const temporary = await mkdtemp(join(output, '.pack-'));
try {
  const metadataPath = join(temporary, 'z-anatomy.json');
  const tarPath = join(temporary, 'z-anatomy.tar');
  const archivePath = join(temporary, "z-anatomy.tar.br");
  const metadataJson = JSON.stringify({ manifest, metadata }) + '\n';
  await writeFile(metadataPath, metadataJson);
  const tar = spawnSync(python, [
    join(root, 'scripts/models/write-model-tar.py'),
    tarPath, metadataPath, stage, ...manifest.models.map(model => model.file),
  ], { stdio: 'inherit', timeout: 600000 });
  assert.ifError(tar.error);
  assert.equal(tar.status, 0, `Could not pack Z-Anatomy files: ${tar.signal ?? tar.status}`);
  const expandedSize = (await stat(tarPath)).size;
  assert(expandedSize <= 256 * 1024 * 1024, 'Expanded archive exceeds the loader limit');
  await pipeline(createReadStream(tarPath),
    createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }), createWriteStream(archivePath));
  const expandedHash = createHash('sha256');
  await pipeline(createReadStream(archivePath), createBrotliDecompress(), expandedHash);
  assert.equal(expandedHash.digest('hex'), await digest(createReadStream(tarPath)));
  const sha256 = await digest(createReadStream(archivePath));
  const archiveName = `z-anatomy-${sha256}.tar.br`;
  const catalogPath = `models/z-anatomy/${archiveName}`;
  for (const target of catalog.targets.filter(target => target.model)) {
    target.model.path = catalogPath;
    target.model.sha256 = sha256;
  }
  const published = join(output, archiveName);
  if (existsSync(published)) assert.equal(await digest(createReadStream(published)), sha256);
  else await rename(archivePath, published);
  const nextCatalog = join(temporary, 'catalog.json');
  await writeFile(nextCatalog, formatCatalog(catalog));
  await rename(nextCatalog, catalogFile);
  const obsolete = new Set(previousCatalog.targets.map(target => target.model?.path).filter(path =>
    path && path !== catalogPath && /^models\/z-anatomy\/z-anatomy(?:-[0-9a-f]{64})?\.tar\.br$/.test(path)));
  for (const path of obsolete) await rm(join(root, 'apps/web/public', path), { force: true });
  for (const file of ['z-anatomy.glb.br', 'z-anatomy.json']) await rm(join(output, file), { force: true });
  console.log(`${archiveName}: ${manifest.models.length} systems, ${ids.length} structures, ${expandedSize} TAR bytes, ${(await stat(join(output, archiveName))).size} compressed bytes`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
