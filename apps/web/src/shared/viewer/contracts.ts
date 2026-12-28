import type { CameraCommand } from "../camera-command";
export type { CameraCommand } from "../camera-command";

export type Viewport = [number, number, number, number];
export type PreparedGeometry = [Float32Array, Uint32Array, string, Uint16Array?];
export type ViewerHold = { x: number; y: number; action: "hide" | "move" };

export type CameraPose = {
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
  pan: [number, number];
};

export type SceneView = { camera: CameraPose; explosion: number };

export type SlicePlane = "axial" | "axial-inferior" | "coronal" | "coronal-posterior" | "sagittal" | "sagittal-right";
export type ImagingTechnique = "ct" | "mri" | "angiography" | "radiograph" | "mammogram";
export type AxialTissueIds = { bone: string[]; vascular: string[]; bloodWall: string[]; lung: string[]; fluid: string[]; membrane: string[]; fat: string[]; skin: string[]; arachnoid: string[]; airway: string[]; dura: string[]; bronchus: string[]; brain: string[]; organ: string[] };
export type AxialRegionLimits = { min?: [number | null, number | null, number | null]; max?: [number | null, number | null, number | null]; clip?: [number, number, number, number] };
export type AxialSettings = { position: number; plane: SlicePlane; technique: ImagingTechnique; tissues: AxialTissueIds; region?: AxialRegionLimits; metersPerUnit: number; clipped?: boolean };
export type AxialSnapshot = { position: number; plane: SlicePlane; technique: ImagingTechnique; hasVessels: boolean; selected: string; clipped: boolean; focused: boolean; markers: [id: string, point: [x: number, y: number]][]; pins: string[] };
export type AxialCommand = { kind: "finish" } | { kind: "position"; position: number } | { kind: "select"; id: string }
  | { kind: "region"; limits: AxialRegionLimits; position: number }
  | { kind: "plane"; plane: SlicePlane }
  | { kind: "technique"; technique: ImagingTechnique }
  | { kind: "tools"; clipped: boolean; focused: boolean }
  | { kind: "pick"; x: number; y: number; width: number; height: number };
export type VisibilityUpdate = { change: "replace" | "show" | "hide"; ids: string[] };

export type ViewerStatus = "loading" | "preparing" | "finishing" | "loadError" | "processError" | "renderError" | "contextLost";

export interface ViewerState {
  building: boolean;
  loadedSystems: number;
  status: ViewerStatus;
  error: boolean;
  structureIds: string[];
  selected: string;
  movingId: string;
  separatedIds: ReadonlySet<string>;
}

export interface StudyViewer {
  captureView(): SceneView | undefined;
  applyScene(ids: string[], view?: SceneView): VisibilityUpdate | undefined;
  select(id: string): boolean;
  face(id: string): boolean;
  changeVisibility(ids: string[], shown: boolean, immediate?: boolean): VisibilityUpdate | undefined;
  focus(ids: string[], folder: boolean): VisibilityUpdate | undefined;
  setExplosion(value: number, ids: string[]): boolean;
  retargetExplosion(value: number, ids: string[]): void;
  overview(): VisibilityUpdate | undefined;
  control(commands: CameraCommand[]): boolean;
  setMoving(id: string, selectedOnly?: boolean): boolean;
  restoreStructure(id: string): boolean;
}
