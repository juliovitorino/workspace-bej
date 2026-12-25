import type {VisualEffect} from "./bej-effects.mjs";
import type {RegionKeyframe} from "./bej-region-keyframes.mjs";
export type MaskReview={confirmed:boolean;gaps:{start:number;end:number}[]};
export function reviewAfterRun(clip:VisualEffect,keys:RegionKeyframe[],direction:"forward"|"backward",lostAt:number|null):MaskReview;
export function pendingReview(c:VisualEffect):boolean;
export function coveredMask(clip:VisualEffect):VisualEffect;
export function reviewEdit(before:VisualEffect|undefined,after:VisualEffect):VisualEffect;
export function validateMaskOptions(clip:VisualEffect):Pick<VisualEffect,"marginPercent"|"review">;
export function effectWarning(clip:VisualEffect):string[];
