import type { Catalog, ModelBundlePlan } from "../catalog/types";
import type { PreparedModelMetadata } from "../../content/content";
import type { PreparedGeometry } from "./contracts";
import { openIndexedDatabase, transactionComplete } from "../indexed-db";
import { fetchModelArchiveMember, fetchModelAsset, usesBundledModels } from "./model-assets";

type StoredModel = { version: string; bytes: ArrayBuffer | Blob; decoded?: boolean };
type ModelPreparation = { prepared: PreparedGeometry; decoded?: Blob };
type ArchiveSystem = { root_id: string; file: string; source_ids: string[] };

function createModelWorker() {
  return new Worker(new URL("./model-worker.ts", import.meta.url), { type: "module" });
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
  let cancelPreparation: (() => void) | undefined;
  const cancel = () => {
    downloadAbort.abort(signal.reason);
    cancelPreparation?.();
    worker.terminate();
  };
  signal.addEventListener("abort", cancel);
  try {
    const archived = bundle.path.endsWith(".tar.br");
    try {
      if (!archived && !usesBundledModels && globalThis.indexedDB && bundle.sha256) {
        cache = await openIndexedDatabase("anatomy-models-v1", 1, db => db.createObjectStore("models"));
      }
    } catch {}
    signal.throwIfAborted();
    const archiveMember = (name: string) => fetchModelArchiveMember(bundle, name, downloadAbort.signal);
    const metadataSource = archived ? await archiveMember("z-anatomy.json")
      : await fetchModelAsset(bundle.metadataPath, { signal: downloadAbort.signal, cache: "no-cache" });
    if (metadataSource instanceof Response && !metadataSource.ok) throw new Error(`HTTP ${metadataSource.status}`);
    const json = await metadataSource.text();
    signal.throwIfAborted();
    metadata = catalog.prepareModelMetadata(bundle.rootIds, json);
    const [ids, selected]: [string[], string[]] = metadata.geometry_ids();
    signal.throwIfAborted();
    let cachedBytes: ArrayBuffer | undefined;
    let cachedDecoded = false;
    if (cache) {
      try {
        const saved = await new Promise<StoredModel | undefined>((resolve, reject) => {
          const request = cache!.transaction("models").objectStore("models").get(bundle.path);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        if (saved?.version === bundle.sha256) {
          cachedBytes = saved.bytes instanceof Blob ? await saved.bytes.arrayBuffer() : saved.bytes;
          cachedDecoded = saved.decoded === true;
        }
      } catch {}
    }
    signal.throwIfAborted();

    function prepare(data: { bytes: Uint8Array; ids: string[]; selected: string[]; cacheDecoded: boolean }
      | { packages: Uint8Array[]; ids: string[][] }, buffers: ArrayBuffer[]) {
      return new Promise<ModelPreparation>((resolve, reject) => {
        cancelPreparation = () => reject(new DOMException("Model loading cancelled", "AbortError"));
        worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
        worker.onerror = event => reject(new Error(event.message));
        worker.onmessageerror = () => reject(new Error("Cannot transfer prepared geometry"));
        worker.postMessage({ ...data, overview }, buffers);
      });
    }

    let result: ModelPreparation | undefined;
    if (archived) {
      const models: ArchiveSystem[] = JSON.parse(json).manifest.models;
      const systems = bundle.rootIds.map(id => {
        const system = models.find(model => model.root_id === id);
        if (!system || !/^[a-z-]+\.glb$/.test(system.file)) throw new Error("Missing model archive system");
        return system;
      });
      const modelIds = systems.map(system => system.source_ids);
      const available = new Set(modelIds.flat());
      if (available.size !== selected.length || selected.some(id => !available.has(id))) {
        throw new Error("Model archive geometry and metadata structure IDs do not match");
      }
      const buffers = await Promise.all(systems.map(async system => (await archiveMember(system.file)).arrayBuffer()));
      signal.throwIfAborted();
      result = await prepare({ packages: buffers.map(bytes => new Uint8Array(bytes)), ids: modelIds }, buffers);
    }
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
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (cache) downloaded = await response.blob();
      const bytes = await (downloaded ?? response).arrayBuffer();
      signal.throwIfAborted();
      result = await prepare({ bytes: new Uint8Array(bytes), ids, selected, cacheDecoded: !!cache }, [bytes]);
    }
    cancelPreparation = undefined;
    worker.terminate();
    signal.throwIfAborted();
    if (cache) {
      const saved = result.decoded && await storeModel(cache, bundle, result.decoded, true);
      if (!saved && downloaded) await storeModel(cache, bundle, downloaded, false);
    }
    for (let index = 0; index < bundle.rootIds.length; index++) {
      signal.throwIfAborted();
      onProgress(index + 1);
      signal.throwIfAborted();
    }
    yield { geometry: result.prepared, metadata };
  } finally {
    downloadAbort.abort();
    cache?.close();
    worker.terminate();
    signal.removeEventListener("abort", cancel);
    metadata?.free();
  }
}
