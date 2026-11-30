import React from "react";
import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
type Highlight = {text:string;startSeconds:number;endSeconds:number};
export const DidacticVideo: React.FC<{highlights:Highlight[];durationSeconds:number}> = ({highlights}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const second = frame / fps;
  const active = highlights.find(h => second >= h.startSeconds && second < h.endSeconds);
  return <AbsoluteFill style={{backgroundColor:"#000"}}>
    <OffthreadVideo src={staticFile("source.mp4")} style={{width:"100%",height:"100%",objectFit:"contain"}} />
    {active && <AbsoluteFill style={{justifyContent:"flex-end",alignItems:"center",paddingBottom:280,pointerEvents:"none"}}>
      <div style={{maxWidth:960,textAlign:"center",fontSize:72,fontWeight:900,lineHeight:1.12,color:"#FACC15",textShadow:"0 4px 12px #000, 0 0 24px #000",fontFamily:"Arial, sans-serif",padding:"20px 32px",background:"rgba(0,0,0,0.65)",borderRadius:24}}>{active.text}</div>
    </AbsoluteFill>}
  </AbsoluteFill>;
};
