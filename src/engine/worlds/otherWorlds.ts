// Worlds 3, 4, 5, 6: facility_interior, battlefield_outpost, city_station, ocean_vessel.
import * as THREE from "three";
import { Batch, V, boxGeo, lam, quad } from "../sets/build";
import { facadeHD, plasterWallHD, sidewalkHD, woodFloorHD } from "../sets/paint";
import {
  brickWallHD,
  concreteBlockHD,
  mudFieldHD,
  oceanWavesHD,
  stationBannerTex,
  steelPlateHD,
  treeBarkHD,
} from "./textures";
import { NOINK } from "../post/ink";
import type { WorldConfig } from "../../schema/episode.schema";
import type { BuiltWorld, CutawayPanel, V3 } from "./types";

// ==================== 3. FACILITY INTERIOR ====================
export function buildFacilityInterior(root: THREE.Object3D, config: WorldConfig): BuiltWorld {
  const shell = new Batch();
  const props = new Batch();
  const thermalTargets: THREE.Mesh[] = [];

  const concreteM = lam("facConcrete", () => ({ map: concreteBlockHD() }));
  const floorM = lam("facFloor", () => ({ map: steelPlateHD() }));
  const ironM = lam("facIron", () => ({ color: "#3a404f" }));
  const goldM = lam("facGold", () => ({ color: "#e5b84b" }));
  const woodM = lam("facWood", () => ({ map: woodFloorHD() }));

  shell.add(quad(V(-6, 0, 9), V(6, 0, 9), V(6, 0, -4), V(-6, 0, -4), 6, 6.5), floorM);
  shell.add(quad(V(-6, 0, -4), V(6, 0, -4), V(6, 4.6, -4), V(-6, 4.6, -4), 6, 2.3), concreteM);
  shell.add(quad(V(-6, 0, 9), V(-6, 0, -4), V(-6, 4.6, -4), V(-6, 4.6, 9), 6.5, 2.3), concreteM);
  shell.add(quad(V(6, 0, -4), V(6, 0, 9), V(6, 4.6, 9), V(6, 4.6, -4), 6.5, 2.3), concreteM);

  const mode = config.facility_mode;
  let beltMesh: THREE.Mesh | null = null;

  if (mode === "bank_vault") {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.34, 28).rotateX(Math.PI / 2), goldM);
    disc.position.set(0, 1.65, -3.7);
    disc.castShadow = true;
    root.add(disc);
    thermalTargets.push(disc);
    props.add(new THREE.TorusGeometry(0.52, 0.06, 10, 20).translate(0, 1.65, -3.48), ironM);
    // Stacked gold bullion bars on side cart
    props.add(boxGeo(V(1.75, 0, -2.5), V(2.95, 0.72, -1.7)), ironM);
    for (let i = 0; i < 4; i++) {
      props.add(boxGeo(V(1.88 + i * 0.24, 0.72, -2.35), V(2.08 + i * 0.24, 0.92, -1.85)), goldM);
    }
  } else if (mode === "war_room") {
    props.add(boxGeo(V(-1.7, 0.72, -2.3), V(1.7, 0.84, -0.9)), woodM);
    for (const lx of [-1.5, 1.5]) {
      for (const lz of [-2.15, -1.05]) props.add(boxGeo(V(lx - 0.06, 0, lz - 0.06), V(lx + 0.06, 0.72, lz + 0.06)), woodM);
    }
    props.add(boxGeo(V(-1.35, 0.84, -2.05), V(1.35, 0.88, -1.15)), lam("mapPaper", () => ({ color: "#efe3c2" })));
  } else if (mode === "security_lane") {
    // Conveyor belt + glowing security scanner tunnel
    props.add(boxGeo(V(-4.5, 0, -1.8), V(4.5, 0.68, -0.9)), ironM);
    beltMesh = new THREE.Mesh(
      boxGeo(V(-4.5, 0.68, -1.78), V(4.5, 0.74, -0.92)),
      lam("beltMat", () => ({ color: "#2d323b" }))
    );
    root.add(beltMesh);
    // Scanner hood
    props.add(boxGeo(V(-0.9, 0.68, -1.9), V(0.9, 1.85, -0.8)), lam("scannerBody", () => ({ color: "#d6dce6" })));
  } else {
    // Default: barred cellblock corridor
    for (let bx = -4.2; bx <= 4.2; bx += 0.34) {
      props.add(boxGeo(V(bx - 0.035, 0, -2.65), V(bx + 0.035, 3.2, -2.55)), ironM);
    }
    props.add(boxGeo(V(-4.4, 3.1, -2.7), V(4.4, 3.3, -2.5)), ironM);
    props.add(boxGeo(V(-4.4, 1.5, -2.68), V(4.4, 1.62, -2.52)), ironM);
  }

  // Overhead industrial lamp strip
  const lamp = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.5),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.55, 1.35), side: THREE.DoubleSide })
  );
  lamp.rotation.x = Math.PI / 2;
  lamp.position.set(0, 4.1, -1.2);
  lamp.layers.set(NOINK);
  root.add(lamp);

  shell.build(root, false, true);
  props.build(root, true, true);

  return {
    name: "facility_interior",
    isIndoor: true,
    anchors: {
      surface_left: [-1.15, 0, 0.1],
      surface_mid: [0.0, 0, 0.1],
      surface_right: [1.15, 0, 0.1],
      vault_front: [0.0, 0, -1.1],
    },
    thermalTargets,
    cutawayPanels: [],
    update: () => {},
  };
}

// ==================== 4. BATTLEFIELD OUTPOST ====================
export function buildBattlefieldOutpost(root: THREE.Object3D, config: WorldConfig): BuiltWorld {
  const ground = new Batch();
  const props = new Batch();
  const thermalTargets: THREE.Mesh[] = [];
  const cutawayPanels: CutawayPanel[] = [];

  const mudM = lam("mudField", () => ({ map: mudFieldHD() }));
  const bagM = lam("sandbag", () => ({ color: "#c9b38b" }));
  const woodM = lam("trenchWood", () => ({ color: "#6e4b32" }));
  const steelM = lam("armorSteel", () => ({ map: steelPlateHD() }));
  const barkM = lam("treeBark", () => ({ map: treeBarkHD() }));

  // Mud/field terrain + sunken foreground trench rim
  ground.add(quad(V(-45, 0, 20), V(45, 0, 20), V(45, 0, -50), V(-45, 0, -50), 16, 16), mudM);

  // Stacked sandbag trench wall
  for (let row = 0; row < 3; row++) {
    for (let x = -4.5; x <= 4.5; x += 0.72) {
      props.add(
        new THREE.BoxGeometry(0.66, 0.24, 0.36).translate(x + (row % 2) * 0.25, 0.12 + row * 0.22, -2.2),
        bagM
      );
    }
  }
  // Barbed wire X-posts in mid-ground
  for (const px of [-3.4, -1.9, 2.2, 3.8]) {
    props.add(boxGeo(V(px - 0.05, 0, -4.4), V(px + 0.05, 1.15, -4.3)), woodM);
  }

  // Swappable focal landmark at center-back (0, 0, -1.2)
  if (config.landmark === "armored_tree") {
    // Inner riveted steel sniper core (revealed when bark peels away!)
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 3.6, 16).translate(0, 1.8, -1.2), steelM);
    core.castShadow = true;
    root.add(core);
    thermalTargets.push(core);

    // Viewing slit inside core
    props.add(boxGeo(V(-0.24, 2.25, -0.62), V(0.24, 2.42, -0.52)), lam("slit", () => ({ color: "#141820" })));

    // 3 curved outer bark shell panels that peel away radially on CutawayRevealRig!
    for (let i = 0; i < 3; i++) {
      const a0 = -Math.PI * 0.35 + i * ((Math.PI * 2) / 3);
      const panelGeo = new THREE.CylinderGeometry(0.76, 0.88, 3.85, 10, 1, false, a0, (Math.PI * 2) / 3 - 0.06);
      const panel = new THREE.Mesh(panelGeo, barkM);
      panel.position.set(0, 1.9, -1.2);
      panel.castShadow = true;
      root.add(panel);
      const midA = a0 + Math.PI / 3;
      cutawayPanels.push({
        mesh: panel,
        closedPos: new THREE.Vector3(0, 1.9, -1.2),
        openOffset: new THREE.Vector3(Math.sin(midA) * 1.45, 0.35, Math.cos(midA) * 1.45),
        closedRot: new THREE.Euler(0, 0, 0),
        openRot: new THREE.Euler(0.15 * Math.cos(midA), 0, -0.15 * Math.sin(midA)),
      });
    }
  } else {
    // Watchtower / statue / supply crate fallback
    props.add(boxGeo(V(-0.85, 0, -2.0), V(0.85, 3.2, -0.6)), woodM);
  }

  ground.build(root, false, true);
  props.build(root, true, true);

  return {
    name: "battlefield_outpost",
    isIndoor: false,
    anchors: {
      surface_left: [-1.45, 0, 0.35],
      surface_mid: [0.0, 0, 0.35],
      surface_right: [1.45, 0, 0.35],
      landmark_center: [0.0, 1.8, -1.2],
    },
    thermalTargets,
    cutawayPanels,
    update: () => {},
  };
}

// ==================== 5. CITY STATION ====================
export function buildCityStation(root: THREE.Object3D, config: WorldConfig): BuiltWorld {
  const ground = new Batch();
  const props = new Batch();

  const floorM = lam("stationFloor", () => ({ map: sidewalkHD() }));
  const brickM = lam("stationBrick", () => ({ map: brickWallHD() }));
  const ironM = lam("stationIron", () => ({ color: "#343b4a" }));

  ground.add(quad(V(-24, 0, 14), V(24, 0, 14), V(24, 0, -16), V(-24, 0, -16), 12, 8), floorM);

  // Arched brick station facade behind platform
  props.add(boxGeo(V(-14, 0, -7.2), V(14, 7.2, -5.8), 3), brickM);
  for (const ax of [-8, -2.7, 2.7, 8]) {
    props.add(boxGeo(V(ax - 1.5, 0.2, -5.9), V(ax + 1.5, 4.6, -5.7)), lam("archGlass", () => ({ color: "#6c8cc4" })));
  }

  // Custom Canvas2D hanging banner overhead
  const bannerMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 1.3),
    new THREE.MeshBasicMaterial({ map: stationBannerTex(config.banner_text), side: THREE.DoubleSide })
  );
  bannerMesh.position.set(0, 3.85, -2.8);
  bannerMesh.layers.set(NOINK);
  root.add(bannerMesh);
  for (const bx of [-2.4, 2.4]) {
    props.add(boxGeo(V(bx - 0.04, 3.85, -2.84), V(bx + 0.04, 6.2, -2.76)), ironM);
  }

  // Classic station lampposts
  for (const lx of [-3.6, 3.6]) {
    props.add(new THREE.CylinderGeometry(0.055, 0.08, 3.6, 10).translate(lx, 1.8, -2.4), ironM);
  }

  // Background passing painted trolley prop
  const trolley = new THREE.Mesh(
    boxGeo(V(-2.4, 0.2, -0.9), V(2.4, 2.2, 0.9)),
    lam("trolleyCol", () => ({ color: "#d45a46" }))
  );
  trolley.position.set(-10, 0, -4.2);
  trolley.castShadow = true;
  root.add(trolley);

  ground.build(root, false, true);
  props.build(root, true, true);

  return {
    name: "city_station",
    isIndoor: false,
    anchors: {
      surface_left: [-1.15, 0, 0.2],
      surface_mid: [0.0, 0, 0.2],
      surface_right: [1.15, 0, 0.2],
    },
    thermalTargets: [],
    cutawayPanels: [],
    update: (timeSec) => {
      trolley.position.x = ((timeSec * 2.2 + 12) % 28) - 14;
    },
  };
}

// ==================== 6. OCEAN VESSEL ====================
export function buildOceanVessel(root: THREE.Object3D, config: WorldConfig): BuiltWorld {
  const props = new Batch();
  const thermalTargets: THREE.Mesh[] = [];
  const cutawayPanels: CutawayPanel[] = [];

  const oceanM = lam("oceanMat", () => ({ map: oceanWavesHD() }));
  const deckM = lam("shipDeck", () => ({ map: woodFloorHD() }));
  const hullM = lam("shipHull", () => ({ color: "#3d495e" }));
  const cabinM = lam("shipCabin", () => ({ color: "#f2eadc" }));
  const redM = lam("lighthouseRed", () => ({ color: "#cc453b" }));

  // Rolling stylized ocean surface
  const oceanMesh = new THREE.Mesh(quad(V(-60, -1.6, 40), V(60, -1.6, 40), V(60, -1.6, -60), V(-60, -1.6, -60), 12, 12), oceanM);
  oceanMesh.receiveShadow = true;
  root.add(oceanMesh);

  // Stylized ship deck (y = 0) & lower cutaway hull (y = -2.2 .. 0)
  props.add(boxGeo(V(-5.5, -0.25, -2.4), V(5.5, 0.0, 2.2), 2), deckM);
  props.add(boxGeo(V(-5.6, 0.0, -2.45), V(5.6, 0.85, -2.25)), hullM);
  props.add(boxGeo(V(-4.8, 0.0, -2.2), V(-2.0, 2.4, -0.4)), cabinM); // bridge cabin
  props.add(boxGeo(V(-5.4, -2.2, -2.3), V(5.4, -0.25, -1.9)), hullM); // rear hull wall

  // Removable front hull side panel for CutawayRevealRig
  if (config.hull_cutaway) {
    const hullFront = new THREE.Mesh(boxGeo(V(-5.2, -2.1, 1.85), V(5.2, -0.2, 2.15)), hullM);
    root.add(hullFront);
    cutawayPanels.push({
      mesh: hullFront,
      closedPos: new THREE.Vector3(0, 0, 0),
      openOffset: new THREE.Vector3(0, -2.6, 0.6),
    });
  }

  // Distant red-and-white cliff lighthouse
  props.add(new THREE.CylinderGeometry(0.9, 1.3, 8.5, 14).translate(11, 2.5, -18), cabinM);
  props.add(new THREE.CylinderGeometry(1.05, 1.15, 2.2, 14).translate(11, 4.2, -18), redM);

  props.build(root, true, true);

  return {
    name: "ocean_vessel",
    isIndoor: false,
    anchors: {
      surface_left: [-1.1, 0, 0.3],
      surface_mid: [0.3, 0, 0.3],
      surface_right: [1.8, 0, 0.3],
      hull_mid: [0.0, -2.0, 0.0],
    },
    thermalTargets,
    cutawayPanels,
    update: (timeSec) => {
      oceanMesh.position.y = Math.sin(timeSec * 1.8) * 0.14;
      if (oceanM.map) {
        oceanM.map.offset.x = (timeSec * 0.04) % 1;
      }
    },
  };
}
