export type Transition={kind:"fade"|"cross";seconds:number;audio:boolean;color:string};
export type Edges={opening?:Transition;closing?:Transition};
export function transition(value:unknown,edge?:boolean):Transition|undefined;
export function validateEdges(value:unknown):Edges|undefined;
type Range={start:number;end:number};
export function transitionPlan(duration:number,removed:Range[],legacy:Range[],anchors:{start:number;transition?:Transition}[],edges?:Edges):
 {effects:(Transition&{at:number;edge?:"opening"|"closing"})[];length:number};
export type TransitionClip={startSeconds:number;durationSeconds:number;kind:"in"|"out"|"dip"|"flash"|"color";audio:boolean;color:string;intensity:number};
export const clipNames:Record<TransitionClip["kind"],string>;
export function validateTransitionClips(value?:unknown,duration?:number):TransitionClip[];
export function clipColor(clip:TransitionClip):string;
export function clipOpacity(clip:TransitionClip,time:number):number;
