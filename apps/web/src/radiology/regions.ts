import type { MessageKey } from "../shared/preferences/i18n";
import type { AxialRegionLimits } from "../shared/viewer/contracts";

export interface RadiologyRegion {
  id: string;
  label: MessageKey;
  limits: AxialRegionLimits;
}

export const radiologyRegions: readonly RadiologyRegion[] = [
  { id: "head", label: "radiology.region.head",
    limits: { min: [-0.11, 1.46, -0.14], max: [0.11, 1.75, 0.125] } },
  { id: "neck", label: "radiology.region.neck",
    limits: { min: [-0.18, 1.365, -0.14], max: [0.18, 1.565, 0.135] } },
  { id: "thorax", label: "radiology.region.thorax",
    limits: { min: [-0.19, 1.05, -0.145], max: [0.19, 1.48, 0.14] } },
  { id: "abdomen", label: "radiology.region.abdomen",
    limits: { min: [-0.165, 0.94, -0.145], max: [0.165, 1.27, 0.135] } },
  { id: "pelvis", label: "radiology.region.pelvis",
    limits: { min: [-0.185, 0.72, -0.15], max: [0.185, 1.02, 0.15] } },
  { id: "right-upper-limb", label: "radiology.region.rightUpperLimb",
    limits: { min: [-0.345, 0.69, -0.15], max: [-0.125, 1.46, 0.15], clip: [1, -0.12, 0, -0.3052] } },
  { id: "left-upper-limb", label: "radiology.region.leftUpperLimb",
    limits: { min: [0.125, 0.69, -0.15], max: [0.345, 1.46, 0.15], clip: [-1, -0.12, 0, -0.3052] } },
  { id: "right-lower-limb", label: "radiology.region.rightLowerLimb",
    limits: { min: [-0.185, -0.005, -0.15], max: [0, 1.02, 0.15] } },
  { id: "left-lower-limb", label: "radiology.region.leftLowerLimb",
    limits: { min: [0, -0.005, -0.15], max: [0.185, 1.02, 0.15] } },
];

export const initialRadiologyRegion = radiologyRegions[0]!;
