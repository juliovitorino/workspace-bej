import type {VideoImageOverlay} from "../services/videoProject";
export type Grip="move"|"start"|"end";
export const ms=(n:number)=>Math.round(n*1000)/1000;
export function parseBrollTime(value:string){
  const text=value.trim().replace(",",".");
  if(!/^(?:\d+:)?(?:[0-5]?\d:)?\d+(?:\.\d{1,3})?$/.test(text))return NaN;
  const parts=text.split(":").map(Number);
  if(parts.slice(1).some(n=>n>=60))return NaN;
  return ms(parts.reduce((t,n)=>60*t+n,0));
}
export function validTiming(item:VideoImageOverlay,duration:number){
  return item.startSeconds>=0&&item.durationSeconds>0&&item.durationSeconds<=600&&
    item.startSeconds+item.durationSeconds<=duration+1e-8;
}
export function patchBroll(item:VideoImageOverlay,patch:Partial<VideoImageOverlay>){
  if(item.timelineLocked&&patch.timelineEnabled===false)return item;
  const next={...item,...patch};
  if(next.timelineEnabled===false)next.timelineLocked=false;
  if(item.timelineLocked){
    next.startSeconds=item.startSeconds;
    next.durationSeconds=item.durationSeconds;
  }
  if(next.layout!=="split")delete next.scene;
  else if(next.scene&&next.scene.offset>next.durationSeconds)
    next.scene={...next.scene,offset:next.durationSeconds};
  return next;
}
export function dragTiming(item:VideoImageOverlay,grip:Grip,delta:number,duration:number,targets:number[],radius:number){
  if(item.timelineLocked||item.timelineEnabled===false)return item;
  const start=item.startSeconds,length=item.durationSeconds,end=start+length;
  const minimum=Math.min(.1,length);
  const shift=snappedShift(start,end,grip,delta,targets,radius);
  const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(Math.floor(max*1000+1e-7)/1000,ms(value)));
  if(grip==="move")return {...item,startSeconds:clamp(start+shift,0,duration-length)};
  if(grip==="end")return {...item,durationSeconds:clamp(length+shift,minimum,Math.min(600,duration-start))};
  const next=clamp(start+shift,Math.max(0,end-600),end-minimum);
  return {...item,startSeconds:next,durationSeconds:Math.round((end-next)*1e9)/1e9};
}

function snappedShift(start:number,end:number,grip:Grip,delta:number,targets:number[],radius:number){
  const edges=grip==="move"?[start,end]:[grip==="start"?start:end];
  let best=radius,shift=delta;
  for(const target of targets)for(const edge of edges){
    const distance=Math.abs(target-edge-delta);
    if(distance<best){best=distance;shift=target-edge;}
  }
  return shift;
}

export function dragCue<T extends {start:number;end:number}>(cue:T,grip:Grip,delta:number,duration:number,targets:number[],radius:number){
  const {start,end}=cue;
  const shift=snappedShift(start,end,grip,delta,targets,radius);
  const min=Math.min(.01,end-start);
  const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,ms(n)));
  if(grip==="start")return {...cue,start:clamp(start+shift,0,end-min)};
  if(grip==="end")return {...cue,end:clamp(end+shift,start+min,duration)};
  const length=end-start;
  const next=clamp(start+shift,0,duration-length);
  return {...cue,start:next,end:Math.min(duration,Math.round((next+length)*1e9)/1e9)};
}

type Phrase=import("../services/videoProject").VideoTextOverlay;

export function retimePhrase(item:Phrase,start:number,end:number){
  if(item.timelineLocked)return item;
  return {...item,startSeconds:start,endSeconds:end,
    linkedToCue:item.linkedToCue&&start===item.startSeconds};
}

export function copyPhrase(item:Phrase,start:number,duration:number,linkedToCue=false){
  const end=start+(item.endSeconds-item.startSeconds);
  if(start<0||end>duration+.000001||end<=start)return;
  return {...item,startSeconds:start,endSeconds:Math.min(end,duration),timelineLocked:false,linkedToCue,
    transitions:item.transitions?structuredClone(item.transitions):undefined};
}

// Duplicate only the timeline entry. Both occurrences point to the same media.
export function duplicateBroll(items:VideoImageOverlay[],index:number,start:number,duration=Infinity){
  const source=items[index];
  if(items.filter(v=>v.timelineEnabled!==false).length>=20)
    throw Error("Limite de 20 mídias na fita. Retire uma antes de duplicar.");
  const copy={...structuredClone(source),startSeconds:start,timelineEnabled:true,timelineLocked:false};
  if(!Number.isFinite(start)||!validTiming(copy,duration))
    throw Error("A cópia ultrapassaria o fim do vídeo. Escolha um ponto anterior ou reduza a duração.");
  const scene=copy.scene;
  if(scene&&items.some(v=>v.timelineEnabled!==false&&v.scene&&
    Math.abs(v.startSeconds+v.scene.offset-start-scene.offset)<.000001))
    throw Error("Já existe uma cena comentada nesse instante. Escolha outro ponto.");
  return [...items,copy];
}
