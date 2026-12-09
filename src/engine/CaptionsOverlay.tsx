// Safe-zone word-synced speaker-colored captions for YouTube Shorts & Instagram Reels.
// Positioned strictly inside top: 66%..76%, left >= 12%, right >= 18% so platform UI buttons never obscure text.
import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { CAST_STYLES, INK } from "./characters/toon";
import { beatIndexAt } from "./director";
import type { Episode, WordTiming } from "../schema/episode.schema";

const CHUNK_SIZE = 3;

function buildChunks(words: WordTiming[]): WordTiming[][] {
  const chunks: WordTiming[][] = [];
  let i = 0;
  while (i < words.length) {
    const remaining = words.length - i;
    // Avoid awkward 1-word orphan at the end: prefer 2+2 instead of 3+1
    const take = remaining === 4 ? 2 : Math.min(CHUNK_SIZE, remaining);
    chunks.push(words.slice(i, i + take));
    i += take;
  }
  return chunks;
}

export const CaptionsOverlay: React.FC<{ episode: Episode }> = ({ episode }) => {
  const f = useCurrentFrame();
  const idx = beatIndexAt(episode, f);
  const beat = episode.beats[idx];

  if (!beat || f < beat.start_frame || f > beat.end_frame) return null;

  const speakerMember = episode.cast.find((c) => c.slot === beat.speaker) ?? episode.cast[0];
  const accentColor = CAST_STYLES[speakerMember.character].captionColor;

  // Build fallback word timings from beat.text if words[] is empty
  const words: WordTiming[] =
    beat.words.length > 0
      ? beat.words
      : (() => {
          const toks = beat.text.trim().split(/\s+/).filter(Boolean);
          const span = Math.max(1, beat.end_frame - beat.start_frame);
          const step = span / Math.max(1, toks.length);
          return toks.map((word, wi) => ({
            word,
            start_frame: Math.round(beat.start_frame + wi * step),
            end_frame: Math.round(beat.start_frame + (wi + 1) * step) - 1,
          }));
        })();

  const chunks = buildChunks(words);
  let activeChunk = chunks.find(
    (ch) => f >= ch[0].start_frame && f <= ch[ch.length - 1].end_frame
  );
  if (!activeChunk) {
    // Between word gaps within the beat, hold the latest started chunk
    for (const ch of chunks) {
      if (f >= ch[0].start_frame) activeChunk = ch;
    }
    if (!activeChunk) activeChunk = chunks[0];
  }
  if (!activeChunk) return null;

  const punchClean = beat.punch_word?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          top: "66%",
          height: "10%",
          left: "12%",
          right: "18%",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          alignContent: "center",
          gap: "12px 16px",
          textAlign: "center",
        }}
      >
        {activeChunk.map((w, wi) => {
          const isActive = f >= w.start_frame && f <= w.end_frame;
          const isPunch =
            punchClean.length > 0 &&
            w.word.toLowerCase().replace(/[^a-z0-9]/g, "").includes(punchClean);
          const color = isActive ? (isPunch ? "#ffe45e" : accentColor) : "#ffffff";
          const scale = isActive ? (isPunch ? 1.12 : 1.07) : 1.0;

          return (
            <span
              key={`${beat.id}-${w.start_frame}-${wi}`}
              style={{
                display: "inline-block",
                fontFamily: "'Arial Black', 'Impact', 'Helvetica Neue', sans-serif",
                fontWeight: 900,
                fontSize: isPunch && isActive ? 64 : 58,
                lineHeight: 1.08,
                letterSpacing: "0.01em",
                textTransform: "uppercase",
                color,
                transform: `scale(${scale})`,
                WebkitTextStroke: `11px ${INK}`,
                paintOrder: "stroke fill",
                textShadow: `0 6px 0 ${INK}, 0 10px 22px rgba(20, 12, 24, 0.55)`,
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
