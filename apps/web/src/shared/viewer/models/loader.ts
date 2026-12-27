import type { Catalog, ModelBundlePlan } from "../../catalog/types";
import type { PreparedModelMetadata } from "../../../content/content";
import type { PreparedGeometry } from "../contracts";
import { indexedRequestResult, transactionComplete } from "../../indexed-db";
import { openModelCache } from "./model-archive";
import { fetchModelArchiveMember, fetchModelAsset, retryModelArchive, usesBundledModels } from "./model-assets";

type StoredModel = { version: string; bytes: ArrayBuffer | Blob; decoded?: boolean };
type ModelPreparation = { prepared: PreparedGeometry; decoded?: Blob };

function createModelWorker() {
  return new Worker(new URL("./model-worker.ts", import.meta.url), { type: "module" });
}

async function prepareInWorker(worker: Worker, data: object, buffers: ArrayBuffer[], signal: AbortSignal) {
  signal.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    return await new Promise<ModelPreparation>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort);
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.onerror = event => reject(new Error(event.message));
      worker.onmessageerror = () => reject(new Error("Cannot transfer prepared geometry"));
      worker.postMessage(data, buffers);
    });
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
  }
}

export async function preparePlasticSystem(bytes: ArrayBuffer, signal: AbortSignal) {
  const worker = createModelWorker();
  try {
    const result = await prepareInWorker(worker, { plasticSystem: new Uint8Array(bytes) }, [bytes], signal);
    return result.prepared;
  } finally {
    worker.terminate();
  }
}

async function storeModel(cache: IDBDatabase, bundle: ModelBundlePlan, bytes: Blob, decoded: boolean) {
  try {
    const transaction = cache.transaction("models", "readwrite");
    transaction.objectStore("models").put({ version: bundle.sha256, bytes, decoded }, bundle.path);
    await transactionComplete(transaction);
    return true;
  } catch { return false; }
}

export async function* loadModels(catalog: Catalog, bundle: ModelBundlePlan, signal: AbortSignal,
  onProgress: (loaded: number) => void, overview?: boolean) {
  signal.throwIfAborted();
  let worker = createModelWorker();
  const downloadAbort = new AbortController();
  let metadata: PreparedModelMetadata | undefined;
  let cache: IDBDatabase | undefined;
  const cancel = () => {
    downloadAbort.abort(signal.reason);
    worker.terminate();
  };
  signal.addEventListener("abort", cancel);
  try {
    const archived = bundle.path.endsWith(".tar.br");
    const archiveMember = (name: string) => fetchModelArchiveMember(bundle, name, downloadAbort.signal);
    async function prepareMetadata() {
      const source = archived ? await archiveMember("z-anatomy.json")
        : await fetchModelAsset(bundle.metadataPath, { signal: downloadAbort.signal, cache: "no-cache" });
      const json = await source.text();
      signal.throwIfAborted();
      return catalog.prepareModelMetadata(bundle.rootIds, json);
    }

    function prepare(data: { bytes: Uint8Array; ids: string[]; selected: string[]; cacheDecoded: boolean }
      | { packages: Uint8Array[]; ids: string[][] }, buffers: ArrayBuffer[]) {
      return prepareInWorker(worker, { ...data, overview }, buffers, signal);
    }

    let result: ModelPreparation | undefined;
    if (archived) {
      let retry = false;
      result = await retryModelArchive(bundle, signal, async () => {
        metadata?.free();
        metadata = undefined;
        if (retry) { worker.terminate(); worker = createModelWorker(); }
        retry = true;
        metadata = await prepareMetadata();
        const members: [string, string[]][] = metadata.archive_members();
        const buffers = await Promise.all(members.map(async ([name]) => (await archiveMember(name)).arrayBuffer()));
        signal.throwIfAborted();
        return prepare({ packages: buffers.map(bytes => new Uint8Array(bytes)), ids: members.map(([, ids]) => ids) }, buffers);
      });
    } else {
      try {
        if (!usesBundledModels && globalThis.indexedDB && bundle.sha256) {
          cache = await openModelCache();
        }
      } catch {}
      signal.throwIfAborted();
      let cachedBytes: ArrayBuffer | undefined;
      let cachedDecoded = false;
      if (cache) {
        try {
          const saved = await indexedRequestResult<StoredModel | undefined>(cache.transaction("models").objectStore("models").get(bundle.path));
          if (saved?.version === bundle.sha256) {
            cachedBytes = saved.bytes instanceof Blob ? await saved.bytes.arrayBuffer() : saved.bytes;
            cachedDecoded = saved.decoded === true;
          }
        } catch {}
      }
      signal.throwIfAborted();
      metadata = await prepareMetadata();
      const [ids, selected]: [string[], string[]] = metadata.geometry_ids();
      if (cachedBytes) {
        try { result = await prepare({ bytes: new Uint8Array(cachedBytes), ids, selected, cacheDecoded: !!cache && !cachedDecoded }, [cachedBytes]); }
        catch {
          signal.throwIfAborted();
          worker.terminate();
          worker = createModelWorker();
        }
      }
      let downloaded: Blob | undefined;
      if (!result) {
        const response = await fetchModelAsset(bundle.path, { signal: downloadAbort.signal, cache: "no-cache" });
        if (cache) downloaded = await response.blob();
        const bytes = await (downloaded ?? response).arrayBuffer();
        signal.throwIfAborted();
        result = await prepare({ bytes: new Uint8Array(bytes), ids, selected, cacheDecoded: !!cache }, [bytes]);
      }
      if (cache) {
        const saved = result.decoded && await storeModel(cache, bundle, result.decoded, true);
        if (!saved && downloaded) await storeModel(cache, bundle, downloaded, false);
      }
    }
    worker.terminate();
    signal.throwIfAborted();
    for (let index = 0; index < bundle.rootIds.length; index++) {
      signal.throwIfAborted();
      onProgress(index + 1);
      signal.throwIfAborted();
    }
    yield { geometry: result.prepared, metadata: metadata! };
  } finally {
    downloadAbort.abort();
    cache?.close();
    worker.terminate();
    signal.removeEventListener("abort", cancel);
    metadata?.free();
  }
}
