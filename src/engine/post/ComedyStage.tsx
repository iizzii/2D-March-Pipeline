// ComedyStage: ThreeCanvas + Post-Processing Composer + Safe-Zone Captions, ported from templates/bridge/Bridge.tsx.
// Composer order: InkPass -> LensBlur.pre -> LensBlur.main -> Bloom (emissives >= 1.0) -> NEUTRAL ToneMapping -> GradeEffect.
// MSAA 4, film grain OFF (prevents YouTube/Instagram bitrate mush).
import React, { useEffect, useMemo } from "react";
import * as THREE from "three";
import { AbsoluteFill, Audio, getInputProps, staticFile, useCurrentFrame } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import { BlendFunction, BloomEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { ComedyWorld } from "../world/world";
import { InkPass, noInkFallback } from "./ink";
import { LensBlur } from "./lensblur";
import { GRADES, GRADE_STRENGTH, GradeEffect, gradeFor } from "../world/grade";
import { CaptionsOverlay } from "../CaptionsOverlay";
import type { Episode } from "../../schema/episode.schema";

const makeBloom = () => {
  const b = new BloomEffect({
    blendFunction: BlendFunction.ADD,
    intensity: 0.5,
    luminanceThreshold: 1.0,
    luminanceSmoothing: 0.2,
    mipmapBlur: true,
    levels: 6,
    radius: 0.6,
  });
  const mip = b.mipmapBlurPass;
  const setSize = mip.setSize.bind(mip);
  mip.setSize = (w: number, h: number) => setSize(Math.round((1920 * w) / Math.max(h, 1)), 1920);
  return b;
};

const fwd = new THREE.Vector3();
const fpt = new THREE.Vector3();

const Inner: React.FC<{ episode: Episode }> = ({ episode }) => {
  const f = useCurrentFrame();
  const { camera, scene } = useThree();
  const world = useMemo(() => new ComedyWorld(episode), [episode]);

  const fx = useMemo(
    () => ({
      ink: new InkPass(scene, camera as THREE.PerspectiveCamera, {
        // Indoor sets keep concaveGain = 0 so wall/floor joins NEVER get inked
        concaveGain: world.isIndoor ? 0.0 : 0.55,
      }),
      lens: new LensBlur({ maxCoC: 22, nearScale: 1.2 }),
      bloom: makeBloom(),
      tone: new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
      grade: new GradeEffect(GRADES[episode.lighting], GRADE_STRENGTH[episode.lighting]),
    }),
    [camera, scene, world.isIndoor, episode.lighting]
  );

  useEffect(
    () => () => {
      fx.ink.dispose();
      fx.lens.dispose();
    },
    [fx]
  );

  const post = useMemo(
    () => (
      <EffectComposer multisampling={4}>
        <primitive object={fx.ink} dispose={null} />
        <primitive object={fx.lens.pre} dispose={null} />
        <primitive object={fx.lens.main} dispose={null} />
        <primitive object={fx.bloom} dispose={null} />
        <primitive object={fx.tone} dispose={null} />
        <primitive object={fx.grade} dispose={null} />
      </EffectComposer>
    ),
    [fx]
  );

  const cam = camera as THREE.PerspectiveCamera;
  const dof = world.update(f, cam, scene);
  noInkFallback(world.root);

  cam.getWorldDirection(fwd);
  fpt.set(...dof.focus);
  fx.lens.focus = Math.max(0.3, fpt.sub(cam.position).dot(fwd));
  fx.lens.cInf = dof.cInf;
  gradeFor(fx.grade, episode.lighting);

  return (
    <>
      <primitive object={world.root} dispose={null} />
      {post}
    </>
  );
};

const dprOverride = () => (getInputProps() as { post?: { dpr?: number } }).post?.dpr;

export const ComedyStage: React.FC<{ episode: Episode }> = ({ episode }) => {
  const dpr = dprOverride();
  const publicAudio =
    episode.audio_file && episode.audio_file.startsWith("assets/") ? staticFile(episode.audio_file) : null;

  return (
    <AbsoluteFill style={{ background: "#b8d0ec" }}>
      <ThreeCanvas
        width={1080}
        height={1920}
        {...(dpr ? { dpr } : {})}
        shadows
        gl={{
          antialias: false,
          stencil: false,
          powerPreference: "high-performance",
          toneMappingExposure: 1.0,
        }}
        camera={{ fov: 40, near: 0.15, far: 900 }}
      >
        <Inner episode={episode} />
      </ThreeCanvas>
      <CaptionsOverlay episode={episode} />
      {publicAudio ? <Audio src={publicAudio} /> : null}
    </AbsoluteFill>
  );
};
