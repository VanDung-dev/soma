import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../../../../scripts/desktop-update-manifest.mjs', import.meta.url));
const windows = 'Soma-windows-x64-setup.exe';
const macos = 'Soma-macos-arm64.app.tar.gz';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'soma-update-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const name of [windows, macos]) {
    writeFileSync(join(directory, name), 'fixture bundle');
    writeFileSync(join(directory, `${name}.sig`), `${name} signature\n`);
  }
  return directory;
}

function manifest(directory, tag = 'v0.2.0-dev.10') {
  return spawnSync(process.execPath, [script, tag, 'VanDung-dev/soma', directory], { encoding: 'utf8' });
}

test('links each supported platform to the signed asset for the exact release', t => {
  const result = manifest(fixture(t));
  assert.equal(result.status, 0, result.stderr);
  const base = 'https://github.com/VanDung-dev/soma/releases/download/v0.2.0-dev.10/';
  assert.deepEqual(JSON.parse(result.stdout), {
    version: '0.2.0-dev.10',
    platforms: {
      'windows-x86_64': { url: base + windows, signature: `${windows} signature` },
      'darwin-aarch64': { url: base + macos, signature: `${macos} signature` },
    },
  });
});

test('fails before publishing when a signature or platform bundle is missing', t => {
  const directory = fixture(t);
  rmSync(join(directory, `${macos}.sig`));
  assert.match(manifest(directory).stderr, /Soma-macos-arm64\.app\.tar\.gz\.sig/);
  writeFileSync(join(directory, `${macos}.sig`), 'signature');
  rmSync(join(directory, windows));
  const result = manifest(directory);
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Soma-windows-x64-setup\.exe/);
});
