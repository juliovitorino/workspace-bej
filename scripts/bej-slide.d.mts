export interface Slide {
  mode:"return"|"cross";
  from:"left"|"right"|"top"|"bottom";
  size:number;
  mediaScale?:number;
  enter:number;
  exit:number;
  pause:number;
  smooth:boolean;
  push:boolean;
  feather:number;
  opacity:number;
}
type Clip = {startSeconds:number;durationSeconds:number;slide?:Slide};
export function slideFields(item:Partial<Clip>):{slide?:Slide};
export function slideTiming(s:Slide,duration:number):{enter:number;exit:number;pause:number};
export function slideAt(item:Clip,w:number,h:number,time:number,ratio?:number):{
  width:number;height:number;left:number;top:number;mask?:string;dx:number;dy:number
};
export function slideFilters(item:Clip,w:number,h:number,media:string,fx:string,current:string,i:number,enabled:string):string[];
