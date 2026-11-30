import React from "react";
import { Composition } from "remotion";
import { DidacticVideo } from "./video";
export const VideoRoot: React.FC = () => (
  <Composition id="BEJShort" component={DidacticVideo}
    width={1080} height={1920} fps={30} durationInFrames={30}
    calculateMetadata={({props}) => ({durationInFrames: Math.max(1, Math.ceil(Number(props.durationSeconds || 1) * 30))})}
    defaultProps={{durationSeconds:1, highlights:[] as {text:string;startSeconds:number;endSeconds:number}[]}} />
);
