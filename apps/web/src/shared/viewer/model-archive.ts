import type { ModelBundlePlan } from "../catalog/types";
import { openIndexedDatabase, transactionComplete } from "../indexed-db";

type Files = Record<string, Blob>;
type StoredArchive = { version: string; files: Files };
export type ModelArchive = Pick<ModelBundlePlan, "path" | "sha256">;

const opened = new Map<string, { version: string; files: Promise<Files> }>();

function archiveFiles(bytes: ArrayBuffer) {
  const worker = new Worker(new URL("./model-archive-worker.ts", import.meta.url), { type: "module" });
  return new Promise<Files>((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.files);
    worker.onerror = event => reject(new Error(event.message));
    worker.onmessageerror = () => reject(new Error("Cannot read model archive"));
    worker.postMessage(bytes, [bytes]);
  }).finally(() => worker.terminate());
}

async function openArchive(bundle: ModelArchive, download: () => Promise<Response>) {
  let cache: IDBDatabase | undefined;
  const cacheKey = bundle.path.replace(/\.tar\.br$/, ".glb.br");
  try {
    try {
      if (globalThis.indexedDB && bundle.sha256) {
        const db = await openIndexedDatabase("anatomy-models-v1", 1, db => db.createObjectStore("models"));
        cache = db;
        const saved = await new Promise<StoredArchive | undefined>((resolve, reject) => {
          const request = db.transaction("models").objectStore("models").get(cacheKey);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        if (saved?.version === bundle.sha256 && saved.files?.["z-anatomy.json"] instanceof Blob
          && Object.keys(saved.files).length === 10 && Object.values(saved.files).every(file => file instanceof Blob)) {
          return saved.files;
        }
      }
    } catch {}
    const response = await download();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const files = await archiveFiles(await response.arrayBuffer());
    if (cache) {
      try {
        const transaction = cache.transaction("models", "readwrite");
        transaction.objectStore("models").put({ version: bundle.sha256, files }, cacheKey);
        await transactionComplete(transaction);
      } catch {}
    }
    return files;
  } finally {
    cache?.close();
  }
}

export async function readModelArchiveMember(bundle: ModelArchive, name: string, download: () => Promise<Response>, signal: AbortSignal) {
  signal.throwIfAborted();
  let current = opened.get(bundle.path);
  if (!current || current.version !== bundle.sha256) {
    const files = openArchive(bundle, download);
    current = { version: bundle.sha256, files };
    opened.set(bundle.path, current);
    void files.catch(() => { if (opened.get(bundle.path)?.files === files) opened.delete(bundle.path); });
  }
  const pending = current.files;
  const files = await new Promise<Files>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
  const file = files[name];
  if (!(file instanceof Blob)) throw new Error(`Missing model archive member: ${name}`);
  return file;
}
