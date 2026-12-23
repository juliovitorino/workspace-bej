import {regionAt,removeKeyframe,setKeyframe} from "./bej-region-keyframes.mjs";

// Keep imported sub-millisecond anchors reachable despite floating point subtraction.
export function keyCursor(clip,time){
  const frames=clip.keyframes??[];
  const raw=time-clip.startSeconds;
  const inside=raw>=-1e-8&&raw<=clip.durationSeconds+1e-8;
  const exact=frames.find(k=>Math.abs(k.time-raw)<1e-8);
  const at=exact?.time??Math.max(0,Math.min(clip.durationSeconds,Math.round(raw*1000)/1000));
  const current=inside?frames.find(k=>k.time===at):undefined;
  const t=inside?at:raw;
  const next=frames.find(k=>k.time>t);
  let previous;
  for(const key of frames){
    if(key.time>=t)break;
    previous=key;
  }
  return {at,inside,previous,current,next};
}
export function editPose(clip,time){
  if(!clip.region||!clip.keyframes?.length)return clip;
  return {...clip,region:regionAt(clip.region,clip.keyframes,keyCursor(clip,time).at)};
}
export function putPose(clip,time,region){
  const {inside,at}=keyCursor(clip,time);
  if(!clip.region||clip.timelineLocked||!inside)return clip;
  const {x,y,w,h}=region;
  return {...clip,keyframes:setKeyframe(clip.keyframes??[],{time:at,x,y,w,h},clip.durationSeconds)};
}
export function dropPose(clip,time){
  const {current}=keyCursor(clip,time);
  if(!current||clip.timelineLocked||!clip.region)return clip;
  const keyframes=removeKeyframe(clip.keyframes,current.time);
  if(keyframes.length)return {...clip,keyframes};
  // The last visible pose becomes the static mask.
  const result=editPose(clip,time);
  delete result.keyframes;
  return result;
}
export function changePose(clip,time,values){
  if(!clip.region||clip.timelineLocked)return clip;
  if(!clip.keyframes?.length)return {...clip,region:{...clip.region,...values}};
  const {shape,block,feather,...geometry}=values;
  const style={shape:shape??clip.region.shape,block:block??clip.region.block,feather:feather??clip.region.feather};
  const styled={...clip,region:{...clip.region,...style}};
  if(!Object.keys(geometry).length)return styled;
  return putPose(styled,time,{...editPose(clip,time).region,...geometry});
}
