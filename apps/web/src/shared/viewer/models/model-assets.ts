import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { resolveResource } from "@tauri-apps/api/path";
import type { Catalog } from "../../catalog/types";
import { invalidateModelArchive, readModelArchiveMember, type ModelArchive } from "./model-archive";

export const usesBundledModels = import.meta.env.MODE === "desktop";

async function fetchModelResponse(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export async function fetchModelAsset(path: string, init: RequestInit): Promise<Response> {
  const url = usesBundledModels
    ? convertFileSrc(await resolveResource(path))
    : `${import.meta.env.BASE_URL}${path}`;
  return fetchModelResponse(url, init);
}

export async function fetchModelArchiveMember(bundle: ModelArchive, member: string, signal: AbortSignal) {
  if (isTauri()) {
    signal.throwIfAborted();
    const file = await invoke<string>("expanded_model_member_path", { path: bundle.path, member });
    signal.throwIfAborted();
    const response = await fetchModelResponse(convertFileSrc(file), { signal, cache: "no-store" });
    return response.blob();
  }
  return readModelArchiveMember(bundle, member, () => fetchModelAsset(bundle.path, { cache: "no-cache" }), signal);
}

export async function retryModelArchive<T>(bundle: ModelArchive, signal: AbortSignal, load: () => Promise<T>) {
  try { return await load(); }
  catch (error) {
    signal.throwIfAborted();
    if (isTauri()) throw error;
    await invalidateModelArchive(bundle);
    signal.throwIfAborted();
    try { return await load(); }
    catch (retryError) {
      if (!signal.aborted) await invalidateModelArchive(bundle);
      throw retryError;
    }
  }
}

export async function loadModelMetadata(catalog: Catalog, signal: AbortSignal) {
  signal.throwIfAborted();
  const archive = catalog.roots.find(root => root.model?.path.endsWith(".tar.br"))?.model;
  const load = () => catalog.metadata.load(async path => {
    if (archive && path === archive.path.replace(/\.tar\.br$/, ".json")) {
      return (await fetchModelArchiveMember(archive, "z-anatomy.json", signal)).text();
    }
    const response = await fetchModelAsset(path, { signal });
    return response.text();
  }, signal);
  if (archive) await retryModelArchive(archive, signal, load);
  else await load();
}
