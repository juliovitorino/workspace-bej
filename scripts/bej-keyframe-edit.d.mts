import type {VisualEffect,Region} from "./bej-effects.mjs";
import type {RegionKeyframe} from "./bej-region-keyframes.mjs";
export function keyCursor(clip:VisualEffect,time:number):{
  at:number;inside:boolean;current?:RegionKeyframe;previous?:RegionKeyframe;next?:RegionKeyframe;
};
export function editPose(clip:VisualEffect,time:number):VisualEffect;
export function putPose(clip:VisualEffect,time:number,region:Region):VisualEffect;
export function dropPose(clip:VisualEffect,time:number):VisualEffect;
export function changePose(clip:VisualEffect,time:number,values:Partial<Region>):VisualEffect;
