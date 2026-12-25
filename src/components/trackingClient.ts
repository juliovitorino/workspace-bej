import type {VisualEffect} from "../../scripts/bej-effects.mjs";
import {validateKeyframes,type RegionKeyframe} from "../../scripts/bej-region-keyframes.mjs";
import {editPose} from "../../scripts/bej-keyframe-edit.mjs";

export type TrackingSource={studio:string;intentionId:string;source:string};
export type Direction="forward"|"backward";
export type Suggestion={keyframes:RegionKeyframe[];lostAt:number|null;trackedFrames:number;totalFrames:number};
export type Progress={done:number;total:number};

export async function requestTracking(
  {studio,intentionId,source}:TrackingSource,effect:VisualEffect,from:number,direction:Direction,
  algorithm:string,signal:AbortSignal,progress:(p:Progress)=>void
):Promise<Suggestion>{
  const response=await fetch(studio+"/track-object",{
    method:"POST",signal,headers:{"Content-Type":"application/json"},
    body:JSON.stringify({intentionId,source,effect,from,direction,algorithm,stream:true})
  });
  if(!response.body)throw Error("Sem resposta do Studio.");
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer="";
  try{
    for(;;){
      const {done,value}=await reader.read();
      buffer+=value??"";
      const lines=buffer.split("\n");
      buffer=done?"":lines.pop()!;
      for(const line of lines){
        if(!line.trim())continue;
        const item=JSON.parse(line);
        if(item.type==="progress"){progress(item);continue;}
        if(!response.ok||!item.ok)throw Error(item.error||"Falha no rastreamento.");
        const keys=validateKeyframes(item.keyframes,effect.durationSeconds);
        const seed=direction==="forward"?keys[0]:keys.at(-1);
        if(!seed||Math.abs(seed.time-from)>1e-8||
          (item.lostAt!==null&&(!Number.isFinite(item.lostAt)||item.lostAt<0||item.lostAt>effect.durationSeconds)))
          throw Error("Trajetória inválida. Reinicie o servidor do Studio.");
        return {...item,keyframes:keys};
      }
      if(done)throw Error("Rastreamento interrompido antes da conclusão.");
    }
  }finally{reader.releaseLock();}
}

export function mergeTracking(clip:VisualEffect,keys:RegionKeyframe[]):VisualEffect{
  if(!keys.length||clip.timelineLocked)return clip;
  const before=clip.keyframes??[];
  const left=before.filter(k=>k.time<keys[0].time-1e-8);
  const right=before.filter(k=>k.time>keys[keys.length-1].time+1e-8);
  return {...clip,keyframes:validateKeyframes([...left,...keys,...right],clip.durationSeconds)};
}

export function clearTracking(clip:VisualEffect,time:number):VisualEffect{
  if(clip.timelineLocked||!clip.keyframes?.length)return clip;
  const pose=editPose(clip,time);
  delete pose.keyframes;
  return pose;
}
