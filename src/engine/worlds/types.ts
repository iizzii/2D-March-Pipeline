import * as THREE from "three";
import type { Shot, WorldConfig, WorldName } from "../../schema/episode.schema";

export type V3 = [number, number, number];

export type CutawayPanel = {
  mesh: THREE.Object3D;
  closedPos: THREE.Vector3;
  openOffset: THREE.Vector3;
  closedRot?: THREE.Euler;
  openRot?: THREE.Euler;
};

export type BuiltWorld = {
  name: WorldName;
  isIndoor: boolean;
  anchors: Record<string, V3>;
  /** Metallic meshes that ThermalGlowShader can heat up */
  thermalTargets: THREE.Mesh[];
  /** Panels animated by CutawayRevealRig */
  cutawayPanels: CutawayPanel[];
  /** Per-frame world animation hook (train movement, rail buckle, waves, etc.) */
  update: (timeSec: number, shot: Shot, shotProgress: number) => void;
};
