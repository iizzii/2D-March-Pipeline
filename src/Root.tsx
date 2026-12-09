import React from "react";
import { Composition } from "remotion";
import { ComedyStage } from "./engine/post/ComedyStage";
import { EpisodeSchema, type Episode } from "./schema/episode.schema";
import rawEpisode from "./data/episode.json";

const activeEpisode: Episode = EpisodeSchema.parse(rawEpisode);

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ComedyShort"
      component={ComedyStage}
      durationInFrames={activeEpisode.duration_frames}
      fps={activeEpisode.fps}
      width={1080}
      height={1920}
      defaultProps={{ episode: activeEpisode }}
    />
  );
};
