export type Bounds={x:number;y:number;w:number;h:number};
export type RegionKeyframe=Bounds & {time:number};
export function validBounds(value:unknown):value is Bounds;
export function validateKeyframes(frames:unknown,duration:number):RegionKeyframe[];
export function setKeyframe(frames:readonly RegionKeyframe[],point:RegionKeyframe,duration:number):RegionKeyframe[];
export function removeKeyframe(frames:readonly RegionKeyframe[],time:number):RegionKeyframe[];
export function regionAt<R extends Bounds>(region:R,frames:readonly RegionKeyframe[]|undefined,time:number):R;
