// Procedural HD Canvas2D textures for all 6 Ricks-Clips-style diorama worlds.
// Zero external image files -> keeps public/ tiny (<10 MB) and Remotion bundling instantaneous.
import * as THREE from "three";
import { ctex, jit } from "../sets/paint";

const TAU = Math.PI * 2;
type R = () => number;
const U = (r: R, a: number, b: number) => a + (b - a) * r();
const pick = <T,>(r: R, a: T[]) => a[Math.floor(r() * a.length) % a.length];

/** Layered earth strata cross-section (warm ochre, clay, terracotta, pebbles & roots) */
export const earthStrataHD = () =>
  ctex("earthStrataHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const bands = [
      { y0: 0, y1: 110, col: "#73a845" }, // topsoil turf edge
      { y0: 95, y1: 270, col: "#b57a49" }, // warm topsoil ochre
      { y0: 255, y1: 490, col: "#9e5c3b" }, // terracotta clay
      { y0: 475, y1: 740, col: "#7f4832" }, // deep sienna earth
      { y0: 725, y1: 1024, col: "#5d3a34" }, // bedrock clay
    ];
    g.fillStyle = "#5d3a34";
    g.fillRect(0, 0, S, S);
    for (const b of bands) {
      g.fillStyle = b.col;
      g.beginPath();
      g.moveTo(0, b.y1);
      for (let x = 0; x <= S; x += 64) {
        const wave = Math.sin((x / S) * TAU * 2 + b.y0 * 0.03) * 18 + Math.cos((x / S) * TAU * 4) * 7;
        g.lineTo(x, b.y0 + wave);
      }
      g.lineTo(S, b.y1 + 24);
      g.lineTo(0, b.y1 + 24);
      g.closePath();
      g.fill();
      // Subtle dark painted strata seam
      g.strokeStyle = "rgba(42, 22, 16, 0.35)";
      g.lineWidth = 5;
      g.stroke();
    }
    // Embedded stylized river stones & pebbles
    const rockCols = ["#c9b8a3", "#b49f8b", "#8d7c6e", "#d4bfa4"];
    for (let i = 0; i < 65; i++) {
      const x = U(r, 20, S - 20);
      const y = U(r, 120, S - 24);
      const rx = U(r, 10, 34);
      const ry = rx * U(r, 0.55, 0.85);
      const ang = U(r, -0.5, 0.5);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = jit(r, pick(r, rockCols), 0.1, 4, 0.1);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "rgba(38, 22, 18, 0.55)";
      g.lineWidth = 3;
      g.stroke();
      g.fillStyle = "rgba(255,245,230,0.22)";
      g.beginPath();
      g.ellipse(-rx * 0.2, -ry * 0.25, rx * 0.45, ry * 0.25, 0, 0, TAU);
      g.fill();
      g.restore();
    }
  });

/** Stratified red/orange canyon rock face */
export const canyonRockHD = () =>
  ctex("canyonRockHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const strata = ["#d97848", "#c86239", "#e59258", "#b35032", "#dc814b", "#9e442c", "#e8a066"];
    let y = 0;
    let idx = 0;
    while (y < S) {
      const h = U(r, 70, 145);
      g.fillStyle = jit(r, strata[idx % strata.length], 0.06, 3, 0.08);
      g.fillRect(0, y, S, h + 4);
      g.fillStyle = "rgba(255,235,200,0.22)";
      g.fillRect(0, y + 3, S, 5);
      g.fillStyle = "rgba(70,22,16,0.34)";
      g.fillRect(0, y + h - 5, S, 6);
      y += h;
      idx++;
    }
    // Vertical erosion fissures
    g.strokeStyle = "rgba(68,24,18,0.28)";
    for (let i = 0; i < 24; i++) {
      let x = U(r, 0, S);
      let cy = U(r, 0, S * 0.6);
      g.lineWidth = U(r, 2, 4.5);
      g.beginPath();
      g.moveTo(x, cy);
      for (let k = 0; k < 6; k++) {
        x += U(r, -16, 16);
        cy += U(r, 35, 75);
        g.lineTo(x, cy);
      }
      g.stroke();
    }
  });

/** Painted brick tunnel / prison wall texture with soft mortar */
export const brickWallHD = (key = "brickWallHD", cols = ["#b95f46", "#ad543e", "#c46c51", "#9e4b38"], mortar = "#dfd2bc") =>
  ctex(key, 1024, 1024, (g, r) => {
    const S = 1024;
    const rows = 16;
    const bh = S / rows;
    const bw = 128;
    g.fillStyle = mortar;
    g.fillRect(0, 0, S, S);
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col <= S / bw + 1; col++) {
        const x = col * bw + off;
        const y = row * bh;
        g.fillStyle = jit(r, pick(r, cols), 0.14, 5, 0.12);
        g.fillRect(x + 4, y + 4, bw - 8, bh - 8);
        g.fillStyle = "rgba(255,240,220,0.16)";
        g.fillRect(x + 4, y + 4, bw - 8, 5);
        g.fillStyle = "rgba(50,22,18,0.16)";
        g.fillRect(x + 4, y + bh - 8, bw - 8, 4);
      }
    }
  });

/** Institutional concrete block wall (prison / vault / bunker) */
export const concreteBlockHD = (key = "concreteBlockHD", base = "#bcc2cc") =>
  ctex(key, 1024, 1024, (g, r) => {
    const S = 1024;
    const rows = 8;
    const rh = S / rows;
    const bw = 256;
    g.fillStyle = "#878e99";
    g.fillRect(0, 0, S, S);
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (bw / 2);
      for (let c = -1; c <= S / bw + 1; c++) {
        const x = c * bw + off;
        const y = row * rh;
        g.fillStyle = jit(r, base, 0.06, 2, 0.08);
        g.fillRect(x + 4, y + 4, bw - 8, rh - 8);
        g.fillStyle = "rgba(255,255,255,0.18)";
        g.fillRect(x + 4, y + 4, bw - 8, 5);
        g.fillStyle = "rgba(40,44,58,0.14)";
        g.fillRect(x + 4, y + rh - 9, bw - 8, 5);
      }
    }
  });

/** Battlefield mud & grass terrain */
export const mudFieldHD = () =>
  ctex("mudFieldHD", 1024, 1024, (g, r) => {
    const S = 1024;
    g.fillStyle = "#8b7252";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 42; i++) {
      const x = U(r, 0, S);
      const y = U(r, 0, S);
      const rad = U(r, 50, 180);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const c = r() < 0.4 ? "106,132,68" : r() < 0.7 ? "112,84,56" : "162,135,96";
      gr.addColorStop(0, `rgba(${c},0.42)`);
      gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 180; i++) {
      g.fillStyle = r() < 0.5 ? "rgba(70,52,36,0.35)" : "rgba(195,172,136,0.28)";
      g.beginPath();
      g.ellipse(U(r, 0, S), U(r, 0, S), U(r, 3, 9), U(r, 2, 6), U(r, 0, 3), 0, TAU);
      g.fill();
    }
  });

/** Stylized painted tree bark (for hollow armored observation tree) */
export const treeBarkHD = () =>
  ctex("treeBarkHD", 512, 1024, (g, r) => {
    g.fillStyle = "#7c5236";
    g.fillRect(0, 0, 512, 1024);
    for (let i = 0; i < 48; i++) {
      const x = U(r, 0, 512);
      const w = U(r, 8, 26);
      g.fillStyle = r() > 0.5 ? "rgba(55,32,20,0.34)" : "rgba(160,115,78,0.24)";
      g.fillRect(x, 0, w, 1024);
    }
    g.strokeStyle = "rgba(42,22,14,0.45)";
    g.lineWidth = 4;
    for (let i = 0; i < 36; i++) {
      const x = U(r, 0, 512);
      const y = U(r, 0, 900);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + U(r, -16, 16), y + 70, x + U(r, -8, 8), y + 140);
      g.stroke();
    }
  });

/** Two-tone cartoon ocean waves texture */
export const oceanWavesHD = () =>
  ctex("oceanWavesHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, "#2490c4");
    gr.addColorStop(0.5, "#1975ad");
    gr.addColorStop(1, "#125c92");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    g.lineCap = "round";
    for (let i = 0; i < 85; i++) {
      const x = U(r, 0, S);
      const y = U(r, 0, S);
      const w = U(r, 34, 96);
      g.strokeStyle = "rgba(130, 224, 245, 0.55)";
      g.lineWidth = U(r, 4, 7);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + w / 2, y - 10, x + w, y);
      g.stroke();
      g.strokeStyle = "rgba(12, 54, 96, 0.45)";
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x + 4, y + 7);
      g.quadraticCurveTo(x + w / 2 + 4, y - 3, x + w + 4, y + 7);
      g.stroke();
    }
  });

/** Custom station / street hanging banner rendered via Canvas2D */
export const stationBannerTex = (text: string) =>
  ctex("banner_" + text, 1024, 256, (g) => {
    g.fillStyle = "#2b4a78";
    g.fillRect(0, 0, 1024, 256);
    g.strokeStyle = "#f2cf72";
    g.lineWidth = 14;
    g.strokeRect(18, 18, 988, 220);
    g.fillStyle = "#faf6ec";
    g.font = "900 76px 'Arial Black', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text.toUpperCase().slice(0, 22), 512, 134);
  });

/** Steel floor grating / industrial plate */
export const steelPlateHD = () =>
  ctex("steelPlateHD", 512, 512, (g, r) => {
    const S = 512;
    g.fillStyle = "#5c6473";
    g.fillRect(0, 0, S, S);
    g.strokeStyle = "#363c48";
    g.lineWidth = 5;
    g.strokeRect(4, 4, S - 8, S - 8);
    g.fillStyle = "rgba(255,255,255,0.16)";
    for (let y = 32; y < S; y += 64) {
      for (let x = 32; x < S; x += 64) {
        g.beginPath();
        g.arc(x, y, 6, 0, TAU);
        g.fill();
      }
    }
    for (let i = 0; i < 10; i++) {
      g.fillStyle = "rgba(35,40,52,0.12)";
      g.fillRect(U(r, 0, S), U(r, 0, S), U(r, 40, 110), U(r, 20, 60));
    }
  });

/** Raw excavated dark earth & rough rock tunnel cavity wall (ZERO bricks or windows underground) */
export const darkEarthTunnelHD = () =>
  ctex("darkEarthTunnelHD", 1024, 1024, (g, r) => {
    const S = 1024;
    g.fillStyle = "#56382b";
    g.fillRect(0, 0, S, S);
    // Rough hand-painted soil/rock strata bands inside the dug tunnel
    const cols = ["#4a2f25", "#613f30", "#52352a", "#3f2822", "#6b4736"];
    for (let i = 0; i < 14; i++) {
      const y = (i / 14) * S;
      g.fillStyle = cols[i % cols.length];
      g.beginPath();
      g.moveTo(0, y + 95);
      for (let x = 0; x <= S; x += 64) {
        g.lineTo(x, y + Math.sin(x * 0.014 + i * 1.9) * 20);
      }
      g.lineTo(S, y + 115);
      g.lineTo(0, y + 115);
      g.closePath();
      g.fill();
    }
    // Embedded rough boulders & pickaxe chisel scars
    const rockCols = ["#75655b", "#5c504b", "#8a786c", "#473b37"];
    for (let i = 0; i < 85; i++) {
      const x = U(r, 18, S - 18);
      const y = U(r, 18, S - 18);
      const rx = U(r, 14, 46);
      const ry = rx * U(r, 0.5, 0.85);
      g.save();
      g.translate(x, y);
      g.rotate(U(r, -0.6, 0.6));
      g.fillStyle = jit(r, pick(r, rockCols), 0.12, 4, 0.1);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, TAU);
      g.fill();
      g.strokeStyle = "rgba(26, 15, 18, 0.52)";
      g.lineWidth = 3.5;
      g.stroke();
      g.restore();
    }
    // Subtle dark hanging root tendrils near tunnel ceiling
    g.strokeStyle = "rgba(38, 22, 18, 0.65)";
    g.lineWidth = 5;
    for (let i = 0; i < 16; i++) {
      const rx = U(r, 30, S - 30);
      g.beginPath();
      g.moveTo(rx, 0);
      g.quadraticCurveTo(rx + U(r, -28, 28), U(r, 60, 140), rx + U(r, -40, 40), U(r, 120, 240));
      g.stroke();
    }
  });
