export type Motion={startScale?:number;endScale?:number;x?:number;y?:number;endX?:number;endY?:number;
  fadeInSeconds?:number;fadeOutSeconds?:number;smooth?:boolean};
export type ZoomClip={timelineLocked?:boolean;startSeconds:number;durationSeconds:number;effects:Motion};
export function validateZooms(value?:unknown):ZoomClip[];
export function validateMotion(value:unknown):Motion;
export function motionAt(item:Omit<ZoomClip,"effects">&{effects?:Motion},time:number):{scale:number;x:number;y:number;alpha:number};
