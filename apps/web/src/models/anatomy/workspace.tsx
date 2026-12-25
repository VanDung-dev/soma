import type { Catalog } from "../../shared/catalog/types";
import { ModelWorkspace } from "../shared/workspace";
import { ModelViewer } from "./model-viewer";

export function ModelsWorkspace({ catalog }: { catalog: Catalog }) {
  return <ModelWorkspace className="anatomy-workspace">
    <ModelViewer catalog={catalog} />
  </ModelWorkspace>;
}
