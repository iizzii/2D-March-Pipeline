// World 1: underground_cutaway (Flagship Split-Level Viral World)
// Upper Surface (y = 0): Prison / Bank facade, courtyard, lampposts, fence, sky
// Middle Earth Strata (y = 0 .. -4.2): Hand-painted ochre/clay/terracotta soil cross-section
// Lower Underground Cavity (y = -4.2): RAW DARK EARTH/ROCK tunnel walls, timber beams, dirt mounds, steel vault door
// (NEVER uses upper-floor bricks or barred windows underground!)
import * as THREE from "three";
import { Batch, V, boxGeo, lam, quad } from "../sets/build";
import { facadeHD, sidewalkHD, woodFloorHD } from "../sets/paint";
import { concreteBlockHD, darkEarthTunnelHD, earthStrataHD, steelPlateHD } from "./textures";
import { NOINK } from "../post/ink";
import type { WorldConfig } from "../../schema/episode.schema";
import type { BuiltWorld, CutawayPanel, V3 } from "./types";

export function buildUndergroundCutaway(root: THREE.Object3D, config: WorldConfig): BuiltWorld {
  const staticBatch = new Batch();
  const shellBatch = new Batch();
  const thermalTargets: THREE.Mesh[] = [];
  const cutawayPanels: CutawayPanel[] = [];

  const strataM = lam("earthStrata", () => ({ map: earthStrataHD() }));
  const tunnelEarthM = lam("tunnelRawEarth", () => ({ map: darkEarthTunnelHD() }));
  const concreteM = lam("prisonConcrete", () => ({ map: concreteBlockHD() }));
  const sidewalkM = lam("cutSidewalk", () => ({ map: sidewalkHD() }));
  const woodM = lam("tunnelTimber", () => ({ map: woodFloorHD("timberTex", ["#8a5933", "#7a4d2b", "#96633b"]) }));
  const dirtFloorM = lam("tunnelDirtFloor", () => ({ color: "#694430" }));
  const ironM = lam("cutIron", () => ({ color: "#3b4252" }));
  const goldM = lam("vaultGold", () => ({ color: "#e3b549" }));
  const steelM = lam("vaultSteel", () => ({ map: steelPlateHD() }));
  const dirtM = lam("dirtMound", () => ({ color: "#7d4f34" }));

  // ==================== UPPER SURFACE (y = 0) ====================
  shellBatch.add(quad(V(-14, 0, 3.2), V(14, 0, 3.2), V(14, 0, -5.5), V(-14, 0, -5.5), 7, 2.2), sidewalkM);

  // Back institutional building facade (prison / bank wing at z = -3.4)
  staticBatch.add(boxGeo(V(-8.5, 0, -5.4), V(8.5, 6.2, -3.4), 2.5), concreteM);
  staticBatch.add(boxGeo(V(-8.8, 6.1, -5.6), V(8.8, 6.65, -3.2), 2), lam("roofCap", () => ({ color: "#768092" })));
  staticBatch.add(boxGeo(V(-7.8, 6.5, -5.0), V(-5.2, 9.2, -3.5), 2), concreteM);
  staticBatch.add(boxGeo(V(-8.1, 9.1, -5.2), V(-4.9, 9.6, -3.3), 2), ironM);

  // Barred prison windows STRICTLY on upper surface (y = 2.1..3.55)
  for (const wx of [-5.2, -2.6, 0.0, 2.6, 5.2]) {
    staticBatch.add(boxGeo(V(wx - 0.65, 2.1, -3.44), V(wx + 0.65, 3.55, -3.32)), lam("winDark", () => ({ color: "#2d3b54" })));
    staticBatch.add(boxGeo(V(wx - 0.72, 2.0, -3.42), V(wx + 0.72, 2.12, -3.28)), lam("winSill", () => ({ color: "#cfd6e0" })));
    for (let b = -2; b <= 2; b++) {
      staticBatch.add(boxGeo(V(wx + b * 0.24 - 0.03, 2.1, -3.34), V(wx + b * 0.24 + 0.03, 3.55, -3.28)), ironM);
    }
  }
  // Heavy iron prison gate on right surface (x = 2.6)
  staticBatch.add(boxGeo(V(1.75, 0, -3.45), V(3.55, 2.8, -3.3)), lam("gateRecess", () => ({ color: "#2b3242" })));
  for (let gx = 1.9; gx <= 3.4; gx += 0.25) {
    staticBatch.add(boxGeo(V(gx - 0.035, 0, -3.32), V(gx + 0.035, 2.8, -3.24)), ironM);
  }

  for (const lx of [-4.2, 4.4]) {
    staticBatch.add(new THREE.CylinderGeometry(0.055, 0.085, 3.4, 10).translate(lx, 1.7, -2.4), ironM);
    const globe = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 12, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.85, 1.15) })
    );
    globe.position.set(lx, 3.52, -2.4);
    globe.layers.set(NOINK);
    root.add(globe);
  }
  const bgFac = lam("bgCityFac", () => ({ map: facadeHD("bgCity", 10, 9, "#d9b996", "#45688f") }));
  staticBatch.add(quad(V(-18, 0, -14), V(18, 0, -14), V(18, 11, -14), V(-18, 11, -14), 3, 1), bgFac);

  // Small surface dirt mound & entry hatch on left courtyard
  staticBatch.add(new THREE.ConeGeometry(0.52, 0.36, 12).translate(-2.05, 0.18, -0.35), dirtM);
  staticBatch.add(boxGeo(V(-1.75, 0.0, -0.35), V(-0.9, 0.07, 0.45)), woodM);

  // ==================== LAYERED EARTH STRATA CROSS-SECTION (y = 0 .. -5.8) ====================
  // Deep earth ceiling slab extending all the way back (z = -6.0 .. +0.95) so upper surface NEVER peeks into tunnel!
  staticBatch.add(boxGeo(V(-14, -1.75, -6.0), V(14, -0.02, 0.95), 3.0), strataM);
  staticBatch.add(boxGeo(V(-14, -5.8, -6.0), V(-4.35, -1.75, 0.95), 3.0), strataM);
  staticBatch.add(boxGeo(V(3.85, -5.8, -6.0), V(14, -1.75, 0.95), 3.0), strataM);
  staticBatch.add(boxGeo(V(-14, -5.8, -6.0), V(14, -4.18, 1.1), 3.0), strataM);

  // Sliding front soil cutaway slab for CutawayRevealRig
  const slicePanel = new THREE.Mesh(
    boxGeo(V(-4.35, -4.2, 0.88), V(3.85, -1.72, 1.08), 3.0),
    lam("earthSliceMat", () => ({ map: earthStrataHD() }))
  );
  slicePanel.castShadow = false;
  slicePanel.receiveShadow = true;
  root.add(slicePanel);
  cutawayPanels.push({
    mesh: slicePanel,
    closedPos: new THREE.Vector3(0, 0, 0),
    openOffset: new THREE.Vector3(0, -3.4, 0.25),
  });

  // ==================== LOWER UNDERGROUND CAVITY (RAW EARTH & STONE TUNNEL) ====================
  // Back wall: RAW DARK PAINTED EARTH & ROCK (ZERO bricks, ZERO windows!)
  staticBatch.add(quad(V(-4.4, -4.2, -2.1), V(3.9, -4.2, -2.1), V(3.9, -1.7, -2.1), V(-4.4, -1.7, -2.1), 3.5, 1.4), tunnelEarthM);
  // Side earth walls closing off cavity cleanly
  staticBatch.add(quad(V(-4.38, -4.2, 0.95), V(-4.38, -4.2, -2.1), V(-4.38, -1.7, -2.1), V(-4.38, -1.7, 0.95), 1.5, 1.2), tunnelEarthM);
  staticBatch.add(quad(V(3.88, -4.2, -2.1), V(3.88, -4.2, 0.95), V(3.88, -1.7, 0.95), V(3.88, -1.7, -2.1), 1.5, 1.2), tunnelEarthM);
  // Raw packed earth tunnel floor (castShadow=false shell)
  shellBatch.add(quad(V(-4.4, -4.17, 1.0), V(3.9, -4.17, 1.0), V(3.9, -4.17, -2.1), V(-4.4, -4.17, -2.1), 4, 1.6), dirtFloorM);

  // Heavy wooden shoring beams & posts along the raw earth tunnel
  for (const tx of [-3.5, -1.75, 0.0, 1.75]) {
    staticBatch.add(boxGeo(V(tx - 0.11, -4.18, -1.96), V(tx + 0.11, -1.75, -1.74)), woodM);
    staticBatch.add(boxGeo(V(tx - 0.11, -1.92, -1.98), V(tx + 0.11, -1.75, 0.8)), woodM);
    // Warm glowing caged tunnel bulb hanging from timber beam
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.8, 0.85) })
    );
    bulb.position.set(tx, -2.02, -0.5);
    bulb.layers.set(NOINK);
    root.add(bulb);
  }

  // Timber escape ladder shaft on far left connecting surface down to tunnel
  for (let ly = -3.9; ly <= -0.1; ly += 0.36) {
    staticBatch.add(boxGeo(V(-3.4, ly, -1.65), V(-2.75, ly + 0.06, -1.58)), woodM);
  }
  staticBatch.add(boxGeo(V(-3.44, -4.15, -1.66), V(-3.36, -0.05, -1.56)), woodM);
  staticBatch.add(boxGeo(V(-2.82, -4.15, -1.66), V(-2.74, -0.05, -1.56)), woodM);

  // Underground destination on right end: heavy circular steel & brass vault door (or bunker)
  if (config.underground_mode === "hidden_bunker") {
    staticBatch.add(boxGeo(V(1.6, -4.17, -1.8), V(3.5, -3.35, -0.7)), woodM);
    staticBatch.add(boxGeo(V(2.8, -4.17, -1.9), V(3.7, -2.7, -1.3)), ironM);
  } else {
    const vaultFrame = new THREE.Mesh(boxGeo(V(2.45, -4.17, -2.02), V(3.85, -1.8, -1.68)), steelM);
    vaultFrame.castShadow = true;
    vaultFrame.receiveShadow = true;
    root.add(vaultFrame);
    thermalTargets.push(vaultFrame);

    const doorDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.92, 0.92, 0.24, 24).rotateX(Math.PI / 2),
      goldM
    );
    doorDisc.position.set(3.15, -3.0, -1.58);
    doorDisc.castShadow = true;
    root.add(doorDisc);
    thermalTargets.push(doorDisc);

    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.048, 8, 18), ironM);
    wheel.position.set(3.15, -3.0, -1.42);
    root.add(wheel);

    // Excavated rock rubble & timber crates near tunnel wall
    staticBatch.add(boxGeo(V(1.25, -4.17, -1.82), V(1.98, -3.52, -1.12)), woodM);
    staticBatch.add(new THREE.DodecahedronGeometry(0.32, 0).translate(0.75, -3.96, -1.45), lam("tunnelRock", () => ({ color: "#6b615d" })));
  }

  // Excavated dirt mounds inside tunnel
  staticBatch.add(new THREE.ConeGeometry(0.58, 0.42, 12).translate(-1.2, -3.96, -1.45), dirtM);
  staticBatch.add(new THREE.ConeGeometry(0.42, 0.30, 10).translate(-2.45, -4.02, -1.5), dirtM);

  shellBatch.build(root, false, true);
  staticBatch.build(root, true, true);

  // Calibrated 9:16 portrait-friendly anchors (compact horizontal spread for clean two-shots)
  const anchors: Record<string, V3> = {
    surface_left: [-1.15, 0, 0.25],
    surface_mid: [0.0, 0, 0.25],
    surface_right: [1.15, 0, 0.25],
    surface_gate: [2.55, 0, 0.35],
    tunnel_left: [-2.2, -4.16, -0.35],
    tunnel_mid: [-0.35, -4.16, -0.35],
    tunnel_right: [1.45, -4.16, -0.35],
    vault_front: [2.15, -4.16, -0.35],
    cutaway_center: [0.0, -1.85, 0.0],
  };

  return {
    name: "underground_cutaway",
    isIndoor: false,
    anchors,
    thermalTargets,
    cutawayPanels,
    update: (_timeSec, shot, _shotProgress) => {
      if (!shot.rig || shot.rig.type !== "cutaway_reveal") {
        const open = shot.world_fx?.cutaway_alpha ?? 1;
        for (const p of cutawayPanels) {
          p.mesh.position.copy(p.closedPos).addScaledVector(p.openOffset, open);
          p.mesh.visible = open < 0.99;
        }
      }
    },
  };
}
