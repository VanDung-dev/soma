import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [tag, repository, directory] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/.test(tag) || !/^[\w.-]+\/[\w.-]+$/.test(repository) || !directory) {
  throw Error('Expected a version tag, GitHub repository and release assets directory');
}

const files = {
  'windows-x86_64': 'Soma-windows-x64-setup.exe',
  'darwin-aarch64': 'Soma-macos-arm64.app.tar.gz',
};
const platforms = Object.fromEntries(Object.entries(files).map(([platform, file]) => {
  const bundle = statSync(join(directory, file));
  if (!bundle.isFile() || !bundle.size) throw Error(`Invalid updater bundle ${file}`);
  const signature = readFileSync(join(directory, `${file}.sig`), 'utf8').trim();
  if (!signature) throw Error(`Missing updater signature for ${file}`);
  const url = `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${file}`;
  return [platform, { url, signature }];
}));

console.log(JSON.stringify({ version: tag.slice(1), platforms }, null, 2));
