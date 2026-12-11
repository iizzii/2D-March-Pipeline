// Ricks-Clips-style viral storytelling captions:
//   - 1 to 3 short words per chunk (prefer 1-2 words, rapid 0.3s-0.55s cadence)
//   - Pure white bold sans-serif (Montserrat Black / Inter Black / Arial Black), clean mixed case with punctuation
//   - Thick solid black outline + crisp soft drop shadow
//   - Explicit whitespace (words.join(" ")) + wordSpacing: "0.22em" -> ZERO glued words ever
//   - Lower-middle Shorts/Reels safe zone (bottom: 19%, left: 12%, right: 16%)
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { shotIndexAt } from "./director";
import type { Episode, WordTiming } from "../schema/episode.schema";

function buildRapidChunks(words: WordTiming[]): WordTiming[][] {
  const chunks: WordTiming[][] = [];
  let i = 0;
  while (i < words.length) {
    const first = words[i];
    const cleanLen = first.word.replace(/[^a-zA-Z0-9]/g, "").length;
    if (cleanLen >= 9 || /[.!?]$/.test(first.word) || i === words.length - 1) {
      chunks.push([first]);
      i += 1;
      continue;
    }
    const second = words[i + 1];
    const twoLen = first.word.length + second.word.length;
    const canTakeThird =
      i + 2 < words.length &&
      !/[,.!?]$/.test(second.word) &&
      twoLen <= 8 &&
      words[i + 2].word.length <= 5;
    if (canTakeThird) {
      chunks.push([first, second, words[i + 2]]);
      i += 3;
    } else if (twoLen <= 14) {
      chunks.push([first, second]);
      i += 2;
    } else {
      chunks.push([first]);
      i += 1;
    }
  }
  return chunks;
}

export const CaptionsOverlay: React.FC<{ episode: Episode }> = ({ episode }) => {
  const f = useCurrentFrame();
  const idx = shotIndexAt(episode, f);
  const shot = episode.shots[idx];

  if (!shot || f < shot.start_frame || f > shot.end_frame) return null;

  const words: WordTiming[] =
    shot.words.length > 0
      ? shot.words
      : (() => {
          const toks = shot.text.trim().split(/\s+/).filter(Boolean);
          const span = Math.max(1, shot.end_frame - shot.start_frame);
          const step = span / Math.max(1, toks.length);
          return toks.map((word, wi) => ({
            word,
            start_frame: Math.round(shot.start_frame + wi * step),
            end_frame: Math.round(shot.start_frame + (wi + 1) * step) - 1,
          }));
        })();

  const chunks = buildRapidChunks(words);
  let activeChunk = chunks.find(
    (ch) => f >= ch[0].start_frame && f <= ch[ch.length - 1].end_frame
  );
  if (!activeChunk) {
    for (const ch of chunks) {
      if (f >= ch[0].start_frame) activeChunk = ch;
    }
    if (!activeChunk) activeChunk = chunks[0];
  }
  if (!activeChunk) return null;

  // Hide captions cleanly during post-climax visual hold after final word finishes + 0.25s
  const lastWordEnd = words[words.length - 1]?.end_frame ?? shot.end_frame;
  if (idx === episode.shots.length - 1 && f > lastWordEnd + 8) return null;

  const chunkAge = Math.max(0, f - activeChunk[0].start_frame);
  const popScale = chunkAge < 3 ? 0.94 + (chunkAge / 3) * 0.06 : 1.0;
  const chunkText = activeChunk.map((w) => w.word.trim()).join(" ");

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          bottom: "19%",
          left: "12%",
          right: "16%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transform: `scale(${popScale})`,
          textAlign: "center",
        }}
      >
        <span
          style={{
            display: "inline-block",
            fontFamily: "'Montserrat', 'Inter', 'Arial Black', 'Helvetica Neue', sans-serif",
            fontWeight: 900,
            fontSize: 68,
            lineHeight: 1.12,
            letterSpacing: "0.02em",
            wordSpacing: "0.24em",
            whiteSpace: "pre-wrap",
            color: "#ffffff",
            WebkitTextStroke: "12px #000000",
            paintOrder: "stroke fill",
            textShadow: "0 6px 0 #000000, 0 12px 26px rgba(0, 0, 0, 0.72)",
          }}
        >
          {chunkText}
        </span>
      </div>
    </AbsoluteFill>
  );
};
