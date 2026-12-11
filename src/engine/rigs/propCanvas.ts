// Canvas2D procedural artwork for viral storytelling prop rigs:
//   - NewspaperPropRig (front-page newspaper with custom masthead, headline, subhead, ink illustration)
//   - ScreenMonitorRig (CCTV monochrome scanline feed & glowing cobalt/orange X-Ray scanner)
//   - TimeGaugeRig (animated flipping calendar + rising mercury thermometer + optional caliper)
//   - SpeedLines canvas for BulletTimeRig

const INK = "#201628";

function wrapText(
  g: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (g.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  const shown = lines.slice(0, maxLines);
  shown.forEach((line, idx) => {
    g.fillText(line, cx, y + idx * lineHeight);
  });
  return y + shown.length * lineHeight;
}

function drawNewspaperIllustration(
  g: CanvasRenderingContext2D,
  kind: "prison" | "vault" | "bridge" | "tree" | "ship",
  x: number,
  y: number,
  w: number,
  h: number
) {
  g.save();
  g.fillStyle = "#d9d1be";
  g.fillRect(x, y, w, h);
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.strokeRect(x, y, w, h);

  // Subtle sky band
  g.fillStyle = "#b7c6d4";
  g.fillRect(x + 4, y + 4, w - 8, h * 0.56);

  const cx = x + w / 2;
  const base = y + h - 22;

  if (kind === "prison") {
    // Prison block with watchtower and iron bars
    g.fillStyle = "#8a919e";
    g.fillRect(x + 60, y + 85, w - 120, base - (y + 85));
    g.strokeRect(x + 60, y + 85, w - 120, base - (y + 85));
    g.fillRect(x + 85, y + 32, 74, 58);
    g.strokeRect(x + 85, y + 32, 74, 58);
    // Iron bars in center gate
    g.fillStyle = "#2b3040";
    g.fillRect(cx - 66, base - 120, 132, 120);
    g.strokeStyle = "#e8e3d5";
    g.lineWidth = 5;
    for (let bx = cx - 48; bx <= cx + 48; bx += 24) {
      g.beginPath();
      g.moveTo(bx, base - 118);
      g.lineTo(bx, base);
      g.stroke();
    }
    // Red stamp badge "100% SECURE"
    g.save();
    g.translate(x + w - 115, y + 72);
    g.rotate(-0.18);
    g.strokeStyle = "#b82e2e";
    g.fillStyle = "rgba(255,245,240,0.88)";
    g.lineWidth = 5;
    g.fillRect(-78, -28, 156, 56);
    g.strokeRect(-78, -28, 156, 56);
    g.fillStyle = "#b82e2e";
    g.font = "900 22px 'Arial Black', sans-serif";
    g.textAlign = "center";
    g.fillText("100% SAFE", 0, 8);
    g.restore();
  } else if (kind === "vault") {
    g.fillStyle = "#9aa4b2";
    g.fillRect(x + 40, y + 36, w - 80, h - 72);
    g.strokeRect(x + 40, y + 36, w - 80, h - 72);
    g.fillStyle = "#e0b34c";
    g.beginPath();
    g.arc(cx, y + h / 2, 92, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.arc(cx, y + h / 2, 34, 0, Math.PI * 2);
    g.stroke();
  } else if (kind === "bridge") {
    g.fillStyle = "#b85c38";
    g.fillRect(x + 4, y + h * 0.45, 95, h * 0.55 - 4);
    g.fillRect(x + w - 99, y + h * 0.45, 95, h * 0.55 - 4);
    g.strokeStyle = INK;
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(x + 20, y + h * 0.48);
    g.lineTo(x + w - 20, y + h * 0.48);
    g.stroke();
    for (let px = x + 130; px <= x + w - 130; px += 70) {
      g.beginPath();
      g.moveTo(px, y + h * 0.48);
      g.lineTo(px, base);
      g.stroke();
    }
  } else if (kind === "tree") {
    g.fillStyle = "#6e513a";
    g.fillRect(cx - 34, y + 54, 68, base - (y + 54));
    g.strokeRect(cx - 34, y + 54, 68, base - (y + 54));
    g.fillStyle = "#527848";
    g.beginPath();
    g.arc(cx, y + 72, 68, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  } else {
    g.fillStyle = "#487aa8";
    g.fillRect(x + 4, y + h * 0.62, w - 8, h * 0.38 - 4);
    g.fillStyle = "#3a4559";
    g.beginPath();
    g.moveTo(cx - 120, y + h * 0.62);
    g.lineTo(cx + 120, y + h * 0.62);
    g.lineTo(cx + 95, y + h * 0.78);
    g.lineTo(cx - 95, y + h * 0.78);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}

export function drawNewspaperCanvas(
  cv: HTMLCanvasElement,
  paperName: string,
  headline: string,
  subhead: string,
  illustration: "prison" | "vault" | "bridge" | "tree" | "ship"
) {
  const g = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;

  // Warm newsprint paper base
  g.fillStyle = "#f2ead7";
  g.fillRect(0, 0, W, H);

  // Subtle paper fibers
  g.fillStyle = "rgba(110, 88, 62, 0.06)";
  for (let i = 0; i < 48; i++) {
    g.fillRect((i * 97) % W, (i * 173) % H, 28 + (i % 5) * 14, 3);
  }

  // Thick cartoon ink outer border + inner rule
  g.strokeStyle = INK;
  g.lineWidth = 14;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.lineWidth = 4;
  g.strokeRect(28, 28, W - 56, H - 56);

  // Masthead banner
  g.fillStyle = INK;
  g.fillRect(42, 46, W - 84, 92);
  g.fillStyle = "#f7f0df";
  g.font = "900 44px 'Georgia', serif";
  g.textAlign = "center";
  g.fillText(paperName.toUpperCase().slice(0, 26), W / 2, 108);

  // Date & edition bar
  g.fillStyle = INK;
  g.font = "700 22px 'Helvetica Neue', sans-serif";
  g.fillText("SPECIAL EDITION  •  BREAKING NEWS  •  5¢", W / 2, 174);
  g.fillRect(42, 188, W - 84, 5);

  // Bold headline
  g.fillStyle = INK;
  g.font = "900 58px 'Arial Black', 'Impact', sans-serif";
  const nextY = wrapText(g, headline.toUpperCase(), W / 2, 262, W - 104, 66, 3);

  // Subhead strip
  g.fillStyle = "#b82e2e";
  g.font = "800 29px 'Helvetica Neue', sans-serif";
  g.fillText(subhead.toUpperCase().slice(0, 42), W / 2, nextY + 14);

  // Editorial illustration box
  const illY = nextY + 38;
  const illH = Math.min(340, H - illY - 190);
  drawNewspaperIllustration(g, illustration, 54, illY, W - 108, illH);

  // Fake column text lines underneath
  const colY = illY + illH + 28;
  g.fillStyle = "#5b514a";
  for (let col = 0; col < 3; col++) {
    const cx = 56 + col * ((W - 112) / 3);
    const cw = (W - 144) / 3;
    for (let row = 0; row < 5; row++) {
      const ry = colY + row * 22;
      if (ry > H - 54) break;
      g.fillRect(cx, ry, cw * (row === 4 ? 0.65 : 0.94), 9);
    }
  }
}

export function drawScreenMonitorCanvas(
  cv: HTMLCanvasElement,
  mode: "cctv" | "xray",
  camLabel: string,
  readoutLabel: string,
  silhouette: "inmate" | "cash_bag" | "guard" | "crate" | "empty",
  timeSec: number,
  shotProgress: number
) {
  const g = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;

  // Outer monitor bezel
  g.fillStyle = "#2b303c";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = INK;
  g.lineWidth = 14;
  g.strokeRect(8, 8, W - 16, H - 16);

  const sx = 34;
  const sy = 34;
  const sw = W - 68;
  const sh = H - 86;

  if (mode === "cctv") {
    // Monochrome green-tinted security feed
    g.fillStyle = "#182420";
    g.fillRect(sx, sy, sw, sh);

    // Subtle room perspective lines
    g.strokeStyle = "rgba(155, 220, 185, 0.25)";
    g.lineWidth = 3;
    g.strokeRect(sx + 60, sy + 60, sw - 120, sh - 150);
    g.beginPath();
    g.moveTo(sx, sy + sh - 70);
    g.lineTo(sx + sw, sy + sh - 70);
    g.stroke();

    // Animated subject silhouette inside CCTV frame
    const walkX = sx + sw * (0.28 + 0.42 * shotProgress);
    const bob = Math.sin(timeSec * 9) * 8;
    const baseY = sy + sh - 72;
    if (silhouette !== "empty") {
      g.fillStyle = "#9de0be";
      // Bean head + torso silhouette
      g.beginPath();
      g.arc(walkX, baseY - 175 + bob, 40, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(walkX, baseY - 90 + bob, 36, 56, 0, 0, Math.PI * 2);
      g.fill();
      // Legs
      g.strokeStyle = "#9de0be";
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(walkX - 12, baseY - 40);
      g.lineTo(walkX - 20 + Math.sin(timeSec * 8) * 14, baseY);
      g.moveTo(walkX + 12, baseY - 40);
      g.lineTo(walkX + 20 - Math.sin(timeSec * 8) * 14, baseY);
      g.stroke();

      if (silhouette === "cash_bag") {
        g.fillStyle = "#c9f7df";
        g.beginPath();
        g.arc(walkX + 52, baseY - 95 + bob, 32, 0, Math.PI * 2);
        g.fill();
      } else if (silhouette === "guard") {
        g.fillStyle = "#c9f7df";
        g.fillRect(walkX - 42, baseY - 216 + bob, 84, 16);
      }
    }

    // Scanlines
    g.fillStyle = "rgba(0, 0, 0, 0.24)";
    for (let y = sy; y < sy + sh; y += 8) {
      g.fillRect(sx, y, sw, 3);
    }

    // Corner reticles
    g.strokeStyle = "#d9fff0";
    g.lineWidth = 4;
    const cl = 34;
    for (const [cx, cy, dx, dy] of [
      [sx + 20, sy + 20, 1, 1],
      [sx + sw - 20, sy + 20, -1, 1],
      [sx + 20, sy + sh - 20, 1, -1],
      [sx + sw - 20, sy + sh - 20, -1, -1],
    ]) {
      g.beginPath();
      g.moveTo(cx + dx * cl, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + dy * cl);
      g.stroke();
    }

    // CAM label & blinking REC
    g.fillStyle = "#e8fff5";
    g.font = "900 34px 'Courier New', monospace";
    g.textAlign = "left";
    g.fillText(camLabel.toUpperCase(), sx + 34, sy + 64);

    const blink = Math.floor(timeSec * 2.5) % 2 === 0;
    if (blink) {
      g.fillStyle = "#ff3b3b";
      g.beginPath();
      g.arc(sx + sw - 132, sy + 52, 13, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#ff6b6b";
    g.textAlign = "right";
    g.fillText("REC", sx + sw - 34, sy + 64);

    // Live timestamp
    const mins = Math.floor(timeSec / 60).toString().padStart(2, "0");
    const secs = Math.floor(timeSec % 60).toString().padStart(2, "0");
    const frms = Math.floor((timeSec % 1) * 30).toString().padStart(2, "0");
    g.fillStyle = "#c8f2dc";
    g.font = "700 28px 'Courier New', monospace";
    g.textAlign = "left";
    g.fillText(`02:${mins}:${secs}:${frms}`, sx + 34, sy + sh - 28);
  } else {
    // X-RAY SCANNER MODE (glowing dark-blue & vivid orange highlight)
    g.fillStyle = "#08142b";
    g.fillRect(sx, sy, sw, sh);

    // Subtle scanner grid
    g.strokeStyle = "rgba(42, 138, 255, 0.2)";
    g.lineWidth = 2;
    for (let gx = sx; gx < sx + sw; gx += 48) {
      g.beginPath();
      g.moveTo(gx, sy);
      g.lineTo(gx, sy + sh);
      g.stroke();
    }
    for (let gy = sy; gy < sy + sh; gy += 48) {
      g.beginPath();
      g.moveTo(sx, gy);
      g.lineTo(sx + sw, gy);
      g.stroke();
    }

    // Moving outer shell / luggage / tunnel crate sliding across conveyor
    const itemX = sx + sw * (0.24 + 0.52 * shotProgress);
    const itemY = sy + sh * 0.54;
    g.fillStyle = "rgba(38, 138, 235, 0.35)";
    g.strokeStyle = "#48b6ff";
    g.lineWidth = 5;
    g.fillRect(itemX - 150, itemY - 95, 300, 190);
    g.strokeRect(itemX - 150, itemY - 95, 300, 190);

    // Glowing orange contraband / hidden figure inside
    g.fillStyle = "#ff8c1a";
    g.shadowColor = "#ff6a00";
    g.shadowBlur = 24;
    if (silhouette === "inmate") {
      // Curled / sneaking figure inside crate or tunnel!
      g.beginPath();
      g.arc(itemX - 42, itemY - 26, 36, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(itemX + 18, itemY + 12, 62, 36, 0.25, 0, Math.PI * 2);
      g.fill();
    } else if (silhouette === "cash_bag") {
      for (let i = -1; i <= 1; i++) {
        g.fillRect(itemX + i * 74 - 28, itemY - 40, 56, 82);
      }
    } else {
      g.fillRect(itemX - 64, itemY - 46, 128, 92);
    }
    g.shadowBlur = 0;

    // Animated vertical laser scan line
    const scanX = sx + ((timeSec * 280) % sw);
    g.fillStyle = "rgba(92, 240, 255, 0.55)";
    g.fillRect(scanX, sy, 6, sh);

    // Top-left scanner badge
    g.fillStyle = "#5ee7ff";
    g.font = "900 30px 'Courier New', monospace";
    g.textAlign = "left";
    g.fillText(`X-RAY // ${camLabel.toUpperCase()}`, sx + 28, sy + 52);

    // Flashing orange detection readout box
    g.fillStyle = "rgba(255, 118, 24, 0.92)";
    g.fillRect(sx + 28, sy + sh - 86, sw - 56, 58);
    g.fillStyle = "#120c08";
    g.font = "900 34px 'Arial Black', sans-serif";
    g.textAlign = "center";
    g.fillText(`▲ ALERT: ${readoutLabel.toUpperCase()}`, sx + sw / 2, sy + sh - 46);
  }

  // Bottom monitor LED indicator
  g.fillStyle = mode === "cctv" ? "#45d97c" : "#ff9b30";
  g.beginPath();
  g.arc(W - 56, H - 28, 10, 0, Math.PI * 2);
  g.fill();
}

export function drawTimeGaugeCanvas(
  cv: HTMLCanvasElement,
  startMonth: string,
  endMonth: string,
  tempStart: number,
  tempEnd: number,
  showCaliper: boolean,
  shotProgress: number
) {
  const g = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;

  // Wooden backing board
  g.fillStyle = "#a36c40";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = INK;
  g.lineWidth = 14;
  g.strokeRect(8, 8, W - 16, H - 16);
  // Subtle wood plank seams
  g.strokeStyle = "rgba(32, 22, 40, 0.25)";
  g.lineWidth = 4;
  for (let py = 120; py < H; py += 120) {
    g.beginPath();
    g.moveTo(14, py);
    g.lineTo(W - 14, py);
    g.stroke();
  }

  // ---- Left side: Flipping Calendar ----
  const calX = 56;
  const calY = 72;
  const calW = 430;
  const calH = 440;
  g.fillStyle = "#faf4e6";
  g.fillRect(calX, calY, calW, calH);
  g.strokeStyle = INK;
  g.lineWidth = 10;
  g.strokeRect(calX, calY, calW, calH);

  // Red calendar header bar
  g.fillStyle = "#d13f36";
  g.fillRect(calX + 4, calY + 4, calW - 8, 118);
  g.fillStyle = INK;
  g.fillRect(calX, calY + 122, calW, 8);
  // Binding rings
  for (const rx of [calX + 86, calX + calW / 2, calX + calW - 86]) {
    g.fillStyle = "#cfd6e0";
    g.fillRect(rx - 14, calY - 24, 28, 56);
    g.strokeRect(rx - 14, calY - 24, 28, 56);
  }

  const flipped = shotProgress > 0.48;
  const activeMonth = (flipped ? endMonth : startMonth).toUpperCase();
  const dayNum = Math.max(1, Math.min(31, Math.round(1 + shotProgress * 29)));

  g.fillStyle = "#ffffff";
  g.font = "900 58px 'Arial Black', sans-serif";
  g.textAlign = "center";
  g.fillText(activeMonth.slice(0, 9), calX + calW / 2, calY + 88);

  g.fillStyle = INK;
  g.font = "900 185px 'Arial Black', sans-serif";
  g.fillText(String(dayNum), calX + calW / 2, calY + 340);

  // Page peel corner curl during transition
  if (shotProgress > 0.32 && shotProgress < 0.68) {
    const curl = Math.sin(((shotProgress - 0.32) / 0.36) * Math.PI) * 110;
    g.fillStyle = "#e3d7be";
    g.beginPath();
    g.moveTo(calX + calW, calY + calH);
    g.lineTo(calX + calW - curl, calY + calH);
    g.lineTo(calX + calW, calY + calH - curl);
    g.closePath();
    g.fill();
    g.stroke();
  }

  // ---- Right side: Rising Mercury Thermometer ----
  const tx = 655;
  const ty = 78;
  const th = 355;
  const tw = 64;
  g.fillStyle = "#e9eff5";
  g.fillRect(tx - tw / 2, ty, tw, th);
  g.strokeStyle = INK;
  g.lineWidth = 9;
  g.strokeRect(tx - tw / 2, ty, tw, th);

  // Mercury fill
  const tVal = tempStart + (tempEnd - tempStart) * shotProgress;
  const fillH = Math.max(24, (th - 16) * Math.max(0.05, Math.min(1, tVal)));
  const hotCol = tVal > 0.72 ? "#ff3b24" : "#e8543e";
  g.fillStyle = hotCol;
  g.fillRect(tx - tw / 2 + 10, ty + th - fillH, tw - 20, fillH);

  // Thermometer bulb
  g.beginPath();
  g.arc(tx, ty + th + 34, 54, 0, Math.PI * 2);
  g.fillStyle = hotCol;
  g.fill();
  g.stroke();

  // Scale ticks
  g.strokeStyle = INK;
  g.lineWidth = 5;
  for (let i = 0; i <= 5; i++) {
    const gy = ty + 24 + (i / 5) * (th - 48);
    g.beginPath();
    g.moveTo(tx + tw / 2 + 6, gy);
    g.lineTo(tx + tw / 2 + 34, gy);
    g.stroke();
  }

  // Optional bottom precision caliper bar
  if (showCaliper) {
    const cy = H - 104;
    g.fillStyle = "#cfd7e2";
    g.fillRect(56, cy, W - 112, 48);
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.strokeRect(56, cy, W - 112, 48);
    const gapMm = Math.max(0.2, 14.0 * (1 - shotProgress)).toFixed(1);
    const jawX = 160 + (1 - shotProgress) * 420;
    g.fillStyle = "#5f6b7a";
    g.fillRect(jawX, cy - 16, 44, 80);
    g.strokeRect(jawX, cy - 16, 44, 80);
    g.fillStyle = INK;
    g.font = "900 32px 'Courier New', monospace";
    g.textAlign = "right";
    g.fillText(`GAP: ${gapMm} mm`, W - 78, cy + 35);
  }
}

export function drawSpeedLinesCanvas(cv: HTMLCanvasElement, timeSec: number) {
  const g = cv.getContext("2d")!;
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);
  const cx = W / 2;
  const cy = H / 2;
  const rays = 36;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + Math.sin(timeSec * 14 + i) * 0.03;
    const inner = 150 + ((i * 37 + Math.floor(timeSec * 30) * 19) % 70);
    const outer = 520;
    g.strokeStyle = i % 3 === 0 ? "rgba(255, 250, 210, 0.85)" : "rgba(255, 255, 255, 0.6)";
    g.lineWidth = 4 + (i % 4) * 2.5;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    g.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    g.stroke();
  }
}
