import * as THREE from "three";
import type { WorldConfig, WorldName } from "../../schema/episode.schema";
import type { BuiltWorld } from "./types";
import { buildUndergroundCutaway } from "./undergroundCutaway";
import { buildCanyonBridge } from "./canyonBridge";
import {
  buildBattlefieldOutpost,
  buildCityStation,
  buildFacilityInterior,
  buildOceanVessel,
} from "./otherWorlds";

export type { BuiltWorld, CutawayPanel, V3 } from "./types";

export function buildStoryWorld(name: WorldName, config: WorldConfig, root: THREE.Object3D): BuiltWorld {
  switch (name) {
    case "underground_cutaway":
      return buildUndergroundCutaway(root, config);
    case "canyon_bridge":
      return buildCanyonBridge(root, config);
    case "facility_interior":
      return buildFacilityInterior(root, config);
    case "battlefield_outpost":
      return buildBattlefieldOutpost(root, config);
    case "city_station":
      return buildCityStation(root, config);
    case "ocean_vessel":
      return buildOceanVessel(root, config);
  }
}
