// Thin-lens depth of field (two deterministic gather passes) with dynamic per-frame autofocus.
// Film grain is intentionally OFF in ComedyStage.tsx to protect YouTube/Instagram bitrate.
import * as THREE from "three";
import { Effect, EffectAttribute, BlendFunction } from "postprocessing";
import { Uniform } from "three";

const frag = /* glsl */ `
uniform float focus;
uniform float cInf;
uniform float nearScale;
uniform float maxCoC;
#define GOLDEN 2.39996323

float cocAt(float d, float s) {
  float c = cInf * s * (1.0 - focus / max(d, 1e-3));
  if (c < 0.0) c *= nearScale;
  return clamp(c, -maxCoC * s, maxCoC * s);
}
float distAt(vec2 uv) { return -getViewZ(readDepth(uv)); }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  if (cInf < 0.25) { outputColor = inputColor; return; }
  float s = resolution.y / 1920.0;
  float d0 = -getViewZ(depth);
  float r0 = abs(cocAt(d0, s));
  float R = r0 * SPREAD;
  vec3 acc = inputColor.rgb; float wsum = 1.0;
  if (R > 0.5) {
    for (int i = 0; i < TAPS; i++) {
      float rr = sqrt((float(i) + 0.5) / float(TAPS)) * R;
      float a = float(i) * GOLDEN + ROT;
      vec2 suv = uv + vec2(cos(a), sin(a)) * rr * texelSize;
      float ds = distAt(suv);
      float rs = abs(cocAt(ds, s)) * SPREAD;
      if (ds > d0) rs = min(rs, R);
      float w = clamp(rs - rr + 0.5, 0.0, 1.0);
      acc += texture2D(inputBuffer, suv).rgb * w; wsum += w;
    }
  }
  vec3 col = acc / wsum;
#if NEAR_TAPS > 0
  float M = maxCoC * s;
  vec3 fg = vec3(0.0); float fw = 0.0, cov = 0.0;
  for (int i = 0; i < NEAR_TAPS; i++) {
    float rr = sqrt((float(i) + 0.5) / float(NEAR_TAPS)) * M;
    if (rr <= R) continue;
    float a = float(i) * GOLDEN + 1.0;
    vec2 suv = uv + vec2(cos(a), sin(a)) * rr * texelSize;
    float ds = distAt(suv);
    if (ds >= d0 * 0.97) continue;
    float rs = abs(cocAt(ds, s));
    float w = clamp(rs - rr + 0.5, 0.0, 1.0);
    fg += texture2D(inputBuffer, suv).rgb * w; fw += w;
    cov += w * (M * M) / max(rs * rs, 1.0);
  }
  if (fw > 0.0) col = mix(col, fg / fw, clamp(cov / float(NEAR_TAPS), 0.0, 1.0));
#endif
  outputColor = vec4(col, inputColor.a);
}`;

type Stage = { taps: number; spread: number; nearTaps: number; rot: number };
const PRE: Stage = { taps: 16, spread: 0.287, nearTaps: 0, rot: 0.61 };
const MAIN: Stage = { taps: 64, spread: 0.958, nearTaps: 32, rot: 0 };

const _fwd = new THREE.Vector3();
const _delta = new THREE.Vector3();

export class LensBlurEffect extends Effect {
  constructor({ maxCoC = 22, nearScale = 1.2, stage = MAIN }: { maxCoC?: number; nearScale?: number; stage?: Stage } = {}) {
    super("LensBlurEffect", frag, {
      blendFunction: BlendFunction.NORMAL,
      attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      defines: new Map<string, string>([
        ["TAPS", String(stage.taps)],
        ["SPREAD", stage.spread.toFixed(4)],
        ["NEAR_TAPS", String(stage.nearTaps)],
        ["ROT", stage.rot.toFixed(4)],
      ]),
      uniforms: new Map<string, Uniform>([
        ["focus", new Uniform(5)],
        ["cInf", new Uniform(0)],
        ["nearScale", new Uniform(nearScale)],
        ["maxCoC", new Uniform(maxCoC)],
      ]),
    });
  }
  set focus(v: number) {
    this.uniforms.get("focus")!.value = v;
  }
  get focus() {
    return this.uniforms.get("focus")!.value as number;
  }
  set cInf(v: number) {
    this.uniforms.get("cInf")!.value = v;
  }
}

export class LensBlur {
  pre: LensBlurEffect;
  main: LensBlurEffect;
  constructor({ maxCoC = 22, nearScale = 1.2 } = {}) {
    this.pre = new LensBlurEffect({ maxCoC, nearScale, stage: PRE });
    this.main = new LensBlurEffect({ maxCoC, nearScale, stage: MAIN });
  }
  set focus(v: number) {
    this.pre.focus = this.main.focus = v;
  }
  set cInf(v: number) {
    this.pre.cInf = this.main.cInf = v;
  }
  /** Dynamically snaps uFocusDist to any world-space subject or foreground prop rig */
  autofocusOnWorldPos(cam: THREE.PerspectiveCamera, targetWorldPos: THREE.Vector3, cInf: number) {
    cam.getWorldDirection(_fwd);
    _delta.copy(targetWorldPos).sub(cam.position);
    const viewDist = Math.max(0.25, _delta.dot(_fwd));
    this.focus = viewDist;
    this.cInf = cInf;
  }
  dispose() {
    this.pre.dispose();
    this.main.dispose();
  }
}
