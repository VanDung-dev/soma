import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const windows = ['Soma-windows-x64-setup.exe', 'Soma-windows-x64-setup.exe.sig'];
const macos = ['Soma-macos-arm64.dmg', 'Soma-macos-arm64.app.tar.gz', 'Soma-macos-arm64.app.tar.gz.sig'];
const tag = 'v1.2.3-dev4';

const commands = {
  gh: `
[[ -n "$GH_FAILURE" ]] && { echo "$GH_FAILURE" >&2; exit 1; }
action=$2; shift 3; files=()
while (($#)); do
  case $1 in
    --dir) out=$2; shift 2 ;;
    --prerelease) touch "$STATE/prerelease"; shift ;;
    --verify-tag|--generate-notes) shift ;;
    --*) shift 2 ;;
    *) files+=("$1"); shift ;;
  esac
done
case $action in
  view)
    [[ -d "$STATE/release" ]] || { echo 'release not found' >&2; exit 1; }
    for file in "$STATE"/release/*; do
      [[ -e "$file" ]] || continue
      digest=$(sha256sum "$file"); echo "\${file##*/} uploaded sha256:\${digest%% *}"
    done ;;
  create) mkdir "$STATE/release"; cp "\${files[@]}" "$STATE/release" ;;
  upload) cp "\${files[@]}" "$STATE/release" ;;
  download) cp "$STATE"/release/* "$out" ;;
esac`,
  git: '[[ -n "$TAG_EXISTS" ]] && echo "abc refs/tags/x"; exit 0',
  cargo: `echo '{"packages":[{"name":"soma","version":"${tag.slice(1)}"}]}'`,
};

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'soma-release-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const bin = join(directory, 'bin');
  mkdirSync(bin);
  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const run = (args, env = {}) => spawnSync('bash', ['scripts/desktop-release.sh', ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STATE: directory, GITHUB_REPOSITORY: 'VanDung-dev/soma', TAG_EXISTS: '1', ...env },
  });
  const publish = (names, content = 'built', env) => {
    const assets = mkdtempSync(join(directory, 'assets-'));
    for (const name of names) writeFileSync(join(assets, name), `${content} ${name}`);
    return run(['publish', tag, assets], env);
  };
  return { release: join(directory, 'release'), directory, run, publish };
}

for (const [first, second] of [[windows, macos], [macos, windows]]) {
  test(`publishes ${first[0]} alone and adds the updater manifest with the other platform`, t => {
    const { release, directory, publish } = fixture(t);
    const alone = publish(first);
    assert.equal(alone.status, 0, alone.stderr);
    assert.deepEqual(readdirSync(release).sort(), [...first].sort());
    assert.ok(existsSync(join(directory, 'prerelease')));

    const both = publish(second);
    assert.equal(both.status, 0, both.stderr);
    assert.deepEqual(readdirSync(release).sort(), [...first, ...second, 'soma-update.json'].sort());
    const manifest = JSON.parse(readFileSync(join(release, 'soma-update.json'), 'utf8'));
    assert.deepEqual(Object.keys(manifest.platforms).sort(), ['darwin-aarch64', 'windows-x86_64']);
  });
}

test('never replaces a published asset and stops on GitHub errors', t => {
  const { release, publish } = fixture(t);
  assert.equal(publish(windows, 'built', { GH_FAILURE: 'HTTP 502' }).status, 1);
  assert.ok(!existsSync(release));
  assert.equal(publish(windows).status, 0);
  assert.equal(publish(windows).status, 0);
  const rebuilt = publish(windows, 'rebuilt');
  assert.equal(rebuilt.status, 1);
  assert.match(rebuilt.stderr, /different or incomplete asset/);
  assert.equal(readFileSync(join(release, windows[0]), 'utf8'), `built ${windows[0]}`);
});

test('finds the version tag only while this platform is unpublished', t => {
  const { release, run, publish } = fixture(t);
  assert.equal(run(['find', ...windows], { TAG_EXISTS: '' }).stdout, '');
  assert.equal(run(['find', ...windows]).stdout.trim(), tag);
  assert.equal(run(['find', ...windows], { GH_FAILURE: 'HTTP 502' }).status, 1);
  publish(windows);
  const published = run(['find', ...windows]);
  assert.equal(published.status, 0, published.stderr);
  assert.equal(published.stdout, '');
  assert.equal(run(['find', ...macos]).stdout.trim(), tag);
  rmSync(join(release, windows[1]));
  assert.equal(run(['find', ...windows]).status, 1);
});
