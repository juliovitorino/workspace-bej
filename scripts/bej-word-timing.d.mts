export type WordHighlight = "proportional";
export type WordTiming = {word:string; offset:number; start:number; end:number};
export function wordTimings(cue:{text:string; start:number; end:number; wordHighlight?:WordHighlight}):WordTiming[];
export function activeWordRange(cue:{text:string;uppercase?:boolean},timings:WordTiming[]|undefined,time:number):{from:number;to:number}|undefined;
export function captionWordPlan(cues:(Parameters<typeof wordTimings>[0] & {uppercase?:boolean;visible?:boolean})[]):({start:number;end:number;from:number;to:number}[]|null)[]|undefined;
