import { invoke, isTauri } from "@tauri-apps/api/core";
import { getContent } from "../core";
import { Catalog } from "./index";

export async function getCatalog(): Promise<Catalog> {
  const content = await getContent();
  if (isTauri()) {
    return new Catalog(content.CatalogData.from_json(await invoke<string>("get_catalog")));
  }
  return new Catalog(new content.CatalogData());
}
