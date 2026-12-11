// ComedyStage: Deterministic, Glitch-Free ThreeCanvas + Post-Processing Composer + Captions.
// Uses frameloop="demand" + preserveDrawingBuffer: true + guarded setSize + synchronous composer.render()
// + gl.finish() + 1-rAF delayRender/continueRender compositor commit barrier (0 glitch frames guaranteed).
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import {
  AbsoluteFill,
  Audio,
  continueRender,
  delayRender,
  getInputProps,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { ThreeCanvas } from "@remotion/three";
import { useThree } from "@react-three/fiber";
import { EffectComposer } from "@react-three/postprocessing";
import {
  BlendFunction,
  BloomEffect,
  EffectComposer as PostComposer,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing";
import { ComedyWorld } from "../world/world";
import { InkPass, noInkFallback } from "./ink";
import { LensBlur } from "./lensblur";
import { GRADES, GRADE_STRENGTH, GradeEffect, gradeFor } from "../world/grade";
import { CaptionsOverlay } from "../CaptionsOverlay";
import type { Episode } from "../../schema/episode.schema";

const makeBloom = () => {
  const b = new BloomEffect({
    blendFunction: BlendFunction.ADD,
    intensity: 0.52,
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

const fpt = new THREE.Vector3();

const Inner: React.FC<{ episode: Episode }> = ({ episode }) => {
  const f = useCurrentFrame();
  const { camera, scene, gl, size } = useThree();
  const composerRef = useRef<PostComposer | null>(null);
  const sizedRef = useRef<string>("");
  const world = useMemo(() => new ComedyWorld(episode), [episode]);

  const fx = useMemo(
    () => ({
      ink: new InkPass(scene, camera as THREE.PerspectiveCamera, {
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
      <EffectComposer ref={composerRef} enabled={false} multisampling={4}>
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

  useLayoutEffect(() => {
    const handle = delayRender(`webgl-frame-${f}`);
    let cancelled = false;

    const cam = camera as THREE.PerspectiveCamera;
    const { dof, activeLighting } = world.update(f, cam, scene);
    noInkFallback(world.root);

    fpt.set(...dof.focus);
    fx.lens.autofocusOnWorldPos(cam, fpt, dof.cInf);
    gradeFor(fx.grade, activeLighting);

    const composer = composerRef.current;
    if (composer) {
      const sizeKey = `${size.width}x${size.height}`;
      if (sizedRef.current !== sizeKey) {
        composer.setSize(size.width, size.height);
        sizedRef.current = sizeKey;
      }
      const prevAutoClear = gl.autoClear;
      gl.autoClear = true;
      gl.shadowMap.needsUpdate = true;
      composer.render(1 / episode.fps);
      gl.autoClear = prevAutoClear;
      gl.getContext().finish();
    }

    // Wait 1 rAF so Chromium's Blink compositor commits the finished WebGL frame before screenshot capture
    const rafId = requestAnimationFrame(() => {
      if (!cancelled) continueRender(handle);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      continueRender(handle);
    };
  }, [f, camera, scene, gl, size.width, size.height, world, fx, episode.fps]);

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
        frameloop="demand"
        {...(dpr ? { dpr } : {})}
        shadows
        gl={{
          antialias: false,
          stencil: false,
          preserveDrawingBuffer: true,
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
