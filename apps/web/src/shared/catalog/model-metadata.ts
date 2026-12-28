import type { CatalogData, PreparedModelMetadata } from "../../content/content";
import type { ModelLoadPlan } from "./types";

export class ModelMetadata {
  private readonly data: CatalogData;
  constructor(data: CatalogData) { this.data = data; }
  clear() { this.data.clear_metadata(); }
  async load(read: (path: string) => Promise<string>, signal: AbortSignal) {
    signal.throwIfAborted();
    const files = await Promise.all(this.data.model_metadata_paths().map(async (path: string) => [path, await read(path)] as const));
    signal.throwIfAborted();
    this.data.ingest_model_metadata_files(Object.fromEntries(files));
  }
  plan(requested?: readonly string[], loaded: readonly string[] = []): ModelLoadPlan {
    return this.data.model_load_plan(requested, loaded);
  }
  prepare(rootIds: readonly string[], json: string): PreparedModelMetadata {
    return this.data.prepare_model_metadata(rootIds, json);
  }
  ingest(metadata: PreparedModelMetadata) { this.data.ingest_model_metadata(metadata); }
  finish(): string[] {
    this.data.finish();
    return this.data.identities();
  }
}
