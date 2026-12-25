import { copyFileSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { spawnSync } from "node:child_process";

const directory = mkdtempSync(join(tmpdir(), "soma-radiograph-"));
try {
  const catalog = JSON.parse(readFileSync("content/catalog.json", "utf8"));
  const archivePath = catalog.targets.find(target => target.model)?.model.path;
  if (!archivePath) throw new Error("Missing anatomy archive");
  const archive = brotliDecompressSync(readFileSync(join("apps/web/public", archivePath)));
  const member = "z-anatomy/cardiovascular-system.glb";
  let model;
  for (let offset = 0; archive[offset];) {
    const name = archive.toString("utf8", offset, offset + 100).split("\0")[0];
    const size = Number.parseInt(archive.toString("utf8", offset + 124, offset + 136), 8);
    const start = offset + 512;
    if (name === member) {
      model = archive.subarray(start, start + size);
      break;
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  if (!model) throw new Error(`Missing model ${member}`);
  const heart = catalog.targets
    .find(target => target.id === "collection:2cf0b96099745444");
  if (!heart) throw new Error("Missing heart collection");
  const glb = join(directory, "cardiovascular.glb");
  const ids = join(directory, "ids.json");
  const projection = join(directory, "angiography.pgm");
  writeFileSync(glb, model);
  writeFileSync(ids, JSON.stringify(heart.structure_ids));
  for (const [command, args] of [
    ["cargo", ["run", "--locked", "-p", "renderer", "--example", "home_angiography", "--", glb, ids, projection]],
    ["python3", ["scripts/models/export-home-angiography.py", projection, "apps/web/public/home/angiography.png"]],
  ]) {
    const result = spawnSync(command, args, { stdio: "inherit" });
    if (result.error || result.status !== 0) throw result.error ?? new Error(`${command} exited with ${result.status}`);
  }
  copyFileSync("scripts/models/home/quiz-heart.png", "apps/web/public/home/radiology.png");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
