import { ModelWorkspace } from "../shared/workspace";
import { ModelViewer, type ModelViewerProps } from "./model-viewer";
import "./style.css";

export function ModelsWorkspace(props: ModelViewerProps) {
  return <ModelWorkspace className="anatomy-workspace">
    <ModelViewer {...props} />
  </ModelWorkspace>;
}
