import type { MessageKey } from "../../shared/i18n";
import type { AxialRegionLimits } from "../../shared/viewer/contracts";

export interface RadiologyRegion {
  id: string;
  label: MessageKey;
  limits: AxialRegionLimits;
  plasticLimits: AxialRegionLimits;
}

export const plasticMetersPerUnit = 0.0254;

export const radiologyRegions: readonly RadiologyRegion[] = [
  { id: "head", label: "radiology.region.head",
    plasticLimits: { min: [-3.6, 13.2, -4.9], max: [3.6, 22, 4.4] },
    limits: { min: [-0.11, 1.46, -0.14], max: [0.11, 1.75, 0.125] } },
  { id: "neck", label: "radiology.region.neck",
    plasticLimits: { min: [-4.5, 9.8, -4.6], max: [4.5, 15.9, 3.5] },
    limits: { min: [-0.18, 1.365, -0.14], max: [0.18, 1.565, 0.135] } },
  { id: "thorax", label: "radiology.region.thorax",
    plasticLimits: { min: [-7.5, -2.5, -6.4], max: [7.5, 11.2, 5.2] },
    limits: { min: [-0.19, 1.05, -0.145], max: [0.19, 1.48, 0.14] } },
  { id: "abdomen", label: "radiology.region.abdomen",
    plasticLimits: { min: [-6.9, -8.5, -6.4], max: [6.9, 3.5, 4.5] },
    limits: { min: [-0.165, 0.94, -0.145], max: [0.165, 1.27, 0.135] } },
  { id: "pelvis", label: "radiology.region.pelvis",
    plasticLimits: { min: [-7.2, -14.8, -6.4], max: [7.2, -4.5, 4.5] },
    limits: { min: [-0.185, 0.72, -0.15], max: [0.185, 1.02, 0.15] } },
  { id: "right-upper-limb", label: "radiology.region.rightUpperLimb",
    plasticLimits: { min: [-15.5, -19, -5.6], max: [-4.5, 11.5, 3], clip: [1, -0.2, 0, -7.7] },
    limits: { min: [-0.345, 0.69, -0.15], max: [-0.125, 1.46, 0.15], clip: [1, -0.12, 0, -0.3052] } },
  { id: "left-upper-limb", label: "radiology.region.leftUpperLimb",
    plasticLimits: { min: [4.5, -19, -5.6], max: [15.5, 11.5, 3], clip: [-1, -0.2, 0, -7.7] },
    limits: { min: [0.125, 0.69, -0.15], max: [0.345, 1.46, 0.15], clip: [-1, -0.12, 0, -0.3052] } },
  { id: "right-lower-limb", label: "radiology.region.rightLowerLimb",
    plasticLimits: { min: [-7.2, -45.5, -6.4], max: [0, -6, 5.2] },
    limits: { min: [-0.185, -0.005, -0.15], max: [0, 1.02, 0.15] } },
  { id: "left-lower-limb", label: "radiology.region.leftLowerLimb",
    plasticLimits: { min: [0, -45.5, -6.4], max: [7.2, -6, 5.2] },
    limits: { min: [0, -0.005, -0.15], max: [0.185, 1.02, 0.15] } },
];

export const initialRadiologyRegion = radiologyRegions[0]!;
