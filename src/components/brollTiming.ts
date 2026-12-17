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
export function dragTiming(item:VideoImageOverlay,grip:Grip,delta:number,duration:number,targets:number[],radius:number){
  const start=item.startSeconds,length=item.durationSeconds,end=start+length;
  const minimum=Math.min(.1,length);
  const edges=grip==="move"?[start,end]:[grip==="start"?start:end];
  let best=radius,shift=delta;
  for(const target of targets)for(const edge of edges){
    const distance=Math.abs(target-edge-delta);
    if(distance<best){best=distance;shift=target-edge;}
  }
  const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(Math.floor(max*1000+1e-7)/1000,ms(value)));
  if(grip==="move")return {...item,startSeconds:clamp(start+shift,0,duration-length)};
  if(grip==="end")return {...item,durationSeconds:clamp(length+shift,minimum,Math.min(600,duration-start))};
  const next=clamp(start+shift,Math.max(0,end-600),end-minimum);
  return {...item,startSeconds:next,durationSeconds:Math.round((end-next)*1e9)/1e9};
}
