export function transition(value,edge=false){
 if(value===undefined)return;
 const {kind,seconds,audio,color="#000000"}=value??{};
 if(!["fade","cross"].includes(kind)||(edge&&kind!=="fade")||typeof audio!=="boolean"||
   !Number.isFinite(seconds)||seconds<.05||seconds>5||typeof color!=="string"||!/^#[a-f0-9]{6}$/i.test(color))
   throw Error("Transição inválida. Use de 0,05 a 5 segundos.");
 return {kind,seconds,audio,color};
}
export function validateEdges(value){
 if(value===undefined)return;
 if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Fades inválidos.");
 const opening=transition(value.opening,true),closing=transition(value.closing,true);
 return opening||closing?{opening,closing}:undefined;
}
function elapsed(t,gaps){
 for(const g of gaps.slice().reverse())t-=Math.max(0,Math.min(t,g.end)-g.start);
 return t;
}
// Collapse the two cut clocks separately. A final mark takes priority at merged seams.
export function transitionPlan(duration,removed,legacy,anchors,edges){
 const length=elapsed(elapsed(duration,removed),legacy);
 const byTime=new Map();
 for(const a of anchors){
  const at=Math.round(elapsed(elapsed(a.start,removed),legacy)*1000)/1000;
  if(a.transition&&at>.05&&at<length-.05)byTime.set(at,{...transition(a.transition),at});
 }
 const joins=[...byTime.values()].sort((a,b)=>a.at-b.at);
 const limits=[0,...joins.map(j=>j.at),length];
 const effects=[];
 let overlap=0;
 for(let i=0;i<limits.length;i++){
  const effect=i===0?edges?.opening:i===limits.length-1?edges?.closing:joins[i-1];
  if(!effect)continue;
  const at=limits[i];
  // Reserve only the space needed by the adjacent effect. A dip spans both sides.
  const span=(value,edge)=>value?value.seconds*(edge||value.kind==="cross"?1:.5):0;
  const need=span(effect,i===0||i===limits.length-1);
  const left=span(i===1?edges?.opening:joins[i-2],i===1);
  const right=span(i===limits.length-2?edges?.closing:joins[i],i===limits.length-2);
  const factor=Math.min(1,i?(at-limits[i-1])*.98/(need+left):1,
    i<limits.length-1?(limits[i+1]-at)*.98/(need+right):1);
  const seconds=effect.seconds*factor;
  if(seconds<.05)continue;
  effects.push({...effect,at,seconds,edge:i===0?"opening":i===limits.length-1?"closing":undefined});
  if(effect.kind==="cross")overlap+=seconds;
 }
 return {effects,length:length-overlap};
}

// These clips use the original clock, independently of cuts and edge fades.
export const clipNames={in:"Fade-in",out:"Fade-out",dip:"Fade-out + Fade-in",flash:"Flash branco",color:"Fade por cor"};
export function validateTransitionClips(value=[],duration=Infinity){
 if(!Array.isArray(value)||value.length>100)throw Error("Máximo de 100 transições livres.");
 return value.map(item=>{
  const {startSeconds,durationSeconds,kind,color,intensity,audio}=item??{};
  if(!Number.isFinite(startSeconds)||startSeconds<0||!Number.isFinite(durationSeconds)||
     durationSeconds<.05||durationSeconds>600||startSeconds+durationSeconds>duration+.001||
     typeof kind!=="string"||!Object.hasOwn(clipNames,kind)||typeof color!=="string"||!/^#[a-f0-9]{6}$/i.test(color)||
     !Number.isFinite(intensity)||intensity<0||intensity>100||typeof audio!=="boolean")
    throw Error("Transição livre inválida ou fora da gravação.");
  return {startSeconds,durationSeconds,kind,color,intensity,audio};
 });
}
export function clipColor(clip){
 return clip.kind==="flash"?"#ffffff":clip.kind==="color"?clip.color:"#000000";
}
export function clipOpacity(clip,t){
 const p=(t-clip.startSeconds)/clip.durationSeconds;
 if(p<0||p>=1)return 0;
 return (clip.kind==="in"?1-p:clip.kind==="out"?p:1-Math.abs(2*p-1))*clip.intensity/100;
}
