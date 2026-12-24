import { archivePath, archiveMembers, bundle, modelBytes } from '../../fixtures/model.fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, constants } from 'node:zlib';
import { createServer as createViteServer } from 'vite';
import { createWebServer } from '../../../scripts/serve.mjs';

test('Brotli rejects an invalid block switch', () => {
  const input = Buffer.from('200010414141fcffff07002228f00b60f7f41f000000', 'hex');
  assert.equal(constants.BROTLI_DECODER_ERROR_FORMAT_BLOCK_SWITCH, -17);
  assert.throws(() => brotliDecompressSync(input), {
    code: 'ERR__ERROR_FORMAT_BLOCK_SWITCH',
    errno: -17,
  });
});

test('model storage serves a compressed TAR with nine GLBs and keeps attribution accessible', async () => {
  const directory = new URL('../../../public/models/z-anatomy/', import.meta.url);
  const storedBytes = modelBytes();
  const files = await readdir(directory);
  assert.deepEqual(files.filter(file => /\.(?:br|json|glb|md)$/.test(file)).sort(), ['ATTRIBUTION.md', archivePath.split('/').at(-1)]);
  assert.deepEqual(archiveMembers(), ['z-anatomy/z-anatomy.json', ...bundle.manifest.models.map(model => `z-anatomy/${model.file}`)]);
  const stored = storedBytes.length;
  const decoded = brotliDecompressSync(storedBytes).length;
  assert(stored < decoded * 0.52);
  const server = createWebServer(fileURLToPath(directory));
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const model = { file: archivePath.split('/').at(-1), bytes: storedBytes.length };
    const bytes = await readFile(new URL(model.file, directory));
    for (const encoding of ['br', 'identity']) {
      const response = await fetch(`${base}/${model.file}`, { headers: { 'Accept-Encoding': encoding } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-encoding'), null);
      assert.equal(response.headers.get('content-type'), 'application/octet-stream');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    }
    const head = await fetch(`${base}/${model.file}`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    assert.equal((await fetch(`${base}/ATTRIBUTION.md`)).status, 200);
    assert.equal((await fetch(`${base}/${model.file.replace(/\.br$/, '')}`)).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('Vite serves the model archive as raw Brotli bytes', async () => {
  const vite = await createViteServer({
    root: fileURLToPath(new URL('../../../', import.meta.url)),
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: 'custom',
  });
  const server = createServer(vite.middlewares);
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const url = `http://127.0.0.1:${server.address().port}/${archivePath}`;
    const options = { headers: { 'Accept-Encoding': 'br' } };
    const head = await fetch(url, { ...options, method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('content-encoding'), null);
    const response = await fetch(url, options);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-encoding'), null);
    assert.equal(response.headers.get('content-type'), 'application/octet-stream');
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    assert.equal(hash(Buffer.from(await response.arrayBuffer())), hash(modelBytes()));
  } finally {
    await new Promise(resolve => server.close(resolve));
    await vite.close();
  }
});
