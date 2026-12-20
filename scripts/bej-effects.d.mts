export const effectCatalog:{monochrome:{label:string;css:(amount:number)=>string;ffmpeg:(amount:string)=>string}};
export const effectScopes:{recording:string;media:string;frame:string};
export type VisualEffect={
 kind:keyof typeof effectCatalog;scope:keyof typeof effectScopes;startSeconds:number;durationSeconds:number;
 intensity:number;fadeInSeconds:number;fadeOutSeconds:number;timelineLocked:boolean;protectFromSilenceCuts:boolean;
};
export function validateEffects(value?:unknown,duration?:number):VisualEffect[];
export function effectProtection(clips?:VisualEffect[]):{start:number;end:number}[];
export function ramps(c:VisualEffect):number[];
export function previewEffects(clips:VisualEffect[]|undefined,scope:VisualEffect["scope"],time:number):string|undefined;
export function renderEffects(clips:VisualEffect[],scope:VisualEffect["scope"]):string;
