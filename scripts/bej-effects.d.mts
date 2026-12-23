import type {Bounds,RegionKeyframe} from "./bej-region-keyframes.mjs";
export const effectCatalog:{pixelate:{label:string};conceal:{label:string};monochrome:{label:string;css:(amount:number)=>string;ffmpeg:(amount:string)=>string}};
export const effectScopes:{recording:string;media:string;frame:string};
export type Region=Bounds & {block:number;shape:"rect"|"ellipse";feather:number};
export const defaultRegion:Region;
export function regionPixels(r:Region,horizontal:boolean):number[];
export type VisualEffect={
 marginPercent?:number;review?:import("./bej-mask-review.mjs").MaskReview;
 region?:Region;keyframes?:RegionKeyframe[];
 kind:keyof typeof effectCatalog;scope:keyof typeof effectScopes;startSeconds:number;durationSeconds:number;
 intensity:number;fadeInSeconds:number;fadeOutSeconds:number;timelineLocked:boolean;protectFromSilenceCuts:boolean;
};
export function validateEffects(value?:unknown,duration?:number):VisualEffect[];
export function effectProtection(clips?:VisualEffect[]):{start:number;end:number}[];
export function ramps(c:VisualEffect):number[];
export function previewEffects(clips:VisualEffect[]|undefined,scope:VisualEffect["scope"],time:number):string|undefined;
export function renderEffects(clips:VisualEffect[],scope:VisualEffect["scope"],horizontal?:boolean):string;
