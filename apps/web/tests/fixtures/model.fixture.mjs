import { createReadStream, readFileSync } from 'node:fs';
import { brotliDecompressSync, createBrotliDecompress } from 'node:zlib';

const catalog = JSON.parse(readFileSync(new URL('../../../../content/catalog.json', import.meta.url)));
export const archivePath = catalog.targets.find(target => target.model).model.path;
const archiveUrl = new URL(`../../public/${archivePath}`, import.meta.url);
export const modelBytes = () => readFileSync(archiveUrl);
const memberSize = (bytes, offset) => Number.parseInt(bytes.toString('utf8', offset + 124, offset + 136), 8);

async function readMetadata() {
  const input = createReadStream(archiveUrl);
  const decoded = input.pipe(createBrotliDecompress());
  try {
    let size = 0, length;
    const chunks = [];
    for await (const chunk of decoded) {
      chunks.push(chunk);
      size += chunk.length;
      if (length === undefined && size >= 512) length = memberSize(Buffer.concat(chunks, size), 0);
      if (length !== undefined && size >= 512 + length) {
        return JSON.parse(Buffer.concat(chunks, size).subarray(512, 512 + length));
      }
    }
    throw new Error('Missing model archive metadata');
  } finally {
    input.destroy();
  }
}

let members;
function archiveFiles() {
  if (!members) {
    const archive = brotliDecompressSync(modelBytes());
    members = new Map();
    for (let offset = 0; archive[offset]; ) {
      const name = archive.toString('utf8', offset, offset + 100).split('\0')[0];
      const size = memberSize(archive, offset);
      const start = offset + 512;
      members.set(name, archive.subarray(start, start + size));
      offset = start + Math.ceil(size / 512) * 512;
    }
  }
  return members;
}
export const archiveMembers = () => [...archiveFiles().keys()];
export const archiveMember = name => archiveFiles().get(`z-anatomy/${name}`);
export const bundle = await readMetadata();
export const modelDocument = name => {
  const bytes = archiveMember(name);
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
};
export const modelMetadata = name => bundle.metadata[bundle.manifest.models.find(model => model.metadata_file === `${name}.json`).root_id];
export const metadataPackages = catalog => catalog.targets.filter(target => target.model).map(root => [root, JSON.stringify(bundle.metadata[root.id])]);
