import type {Transition} from "./bej-transitions.mjs";
type Range={start:number;end:number};
export type SilenceDecision=Range & ({action:"keep";transition?:never}|{action:"auto";transition:Transition}|{action:"remove";from:number;to:number;transition?:Transition});
export type SilenceReview={source:string;decisions:SilenceDecision[]};
export function validateSilenceReview(value:unknown):SilenceReview|undefined;
export function union(ranges:Range[],duration:number):Range[];
export function silencePlan(analysis:{source:string;intervals:Range[]},duration:number,
  settings:{margin:number;minCut:number},manual:Range[],protectedRanges:Range[],review?:SilenceReview,disabled?:boolean):
  {rows:{pause:Range;decision?:SilenceDecision;parts:Range[]}[];pending:SilenceDecision[]};
export type FinalMarks={source:string;intervals:(Range&{transition?:Transition})[]};
export function validateFinalMarks(value:unknown,duration?:number):FinalMarks|undefined;
export function projectFinalMarks(marks:Range[],removed:Range[],duration:number):Range[];
