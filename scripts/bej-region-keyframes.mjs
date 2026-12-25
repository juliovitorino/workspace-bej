// Coordinates are percentages of the output frame. Time is in seconds
// relative to the start of the effect, including its end as a valid anchor.
export function validBounds(r){
  return !!r && [r.x,r.y,r.w,r.h].every(Number.isFinite) &&
    r.x>=0 && r.y>=0 && r.w>=.5 && r.h>=.5 &&
    r.x+r.w<=100.00001 && r.y+r.h<=100.00001;
}

export function validateKeyframes(frames,duration){
  if(!Array.isArray(frames)||!Number.isFinite(duration)||duration<=0)
    throw Error("Trajetória ou duração inválida.");
  let last=-1;
  return Array.from(frames,(point,i)=>{
    if(!validBounds(point)||!Number.isFinite(point.time)||point.time<0||
       point.time>duration||point.time<=last)
      throw Error("Keyframe "+(i+1)+" inválido. Confira os limites da área e use tempos crescentes dentro do efeito.");
    const {time,x,y,w,h}=point;
    last=time;
    return {time,x,y,w,h};
  });
}

// First point at or after time. Reused for editing and playback.
function lowerBound(frames,time){
  let low=0,high=frames.length;
  while(low<high){
    const mid=Math.floor((low+high)/2);
    if(frames[mid].time<time)low=mid+1;
    else high=mid;
  }
  return low;
}

export function setKeyframe(frames,point,duration){
  const [key]=validateKeyframes([point],duration);
  const next=validateKeyframes(frames,duration);
  const i=lowerBound(next,key.time);
  next.splice(i,next[i]?.time===key.time?1:0,key);
  return next;
}

export function removeKeyframe(frames,time){
  return frames.filter(point=>point.time!==time);
}

// Sample an already validated trajectory. Outside the anchors hold the
// nearest geometry. The caller controls visibility and effect duration.
export function regionAt(region,frames,time){
  if(!Number.isFinite(time))throw Error("Tempo de interpolação inválido.");
  if(!frames?.length)return {...region};
  const i=lowerBound(frames,time);
  const right=frames[Math.min(i,frames.length-1)];
  if(!i||i===frames.length||right.time===time){
    const {x,y,w,h}=right;
    return {...region,x,y,w,h};
  }
  const left=frames[i-1];
  const ratio=(time-left.time)/(right.time-left.time);
  const lerp=key=>left[key]+(right[key]-left[key])*ratio;
  return {...region,x:lerp("x"),y:lerp("y"),w:lerp("w"),h:lerp("h")};
}
