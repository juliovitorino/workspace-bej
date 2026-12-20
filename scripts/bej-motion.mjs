export function validateMotion(value){
  if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Movimento inválido.");
  const result={};
  for(const [key,min,max] of [["startScale",50,250],["endScale",50,250],["x",0,100],["y",0,100],
      ["endX",0,100],["endY",0,100],["fadeInSeconds",0,600],["fadeOutSeconds",0,600]]){
    if(value[key]===undefined)continue;
    if(!Number.isFinite(value[key])||value[key]<min||value[key]>max)throw Error("Valor de movimento inválido: "+key);
    result[key]=value[key];
  }
  if(value.smooth!==undefined){
    if(typeof value.smooth!=="boolean")throw Error("Suavização inválida.");
    result.smooth=value.smooth;
  }
  return result;
}
export function validateZooms(clips=[]){
  if(!Array.isArray(clips)||clips.length>100)throw Error("Máximo de 100 blocos de zoom.");
  return clips.map(({startSeconds,durationSeconds,effects,timelineLocked},i)=>{
    if(!Number.isFinite(startSeconds)||startSeconds<0||!Number.isFinite(durationSeconds)||durationSeconds<=0||durationSeconds>600)
      throw Error("Intervalo de zoom inválido.");
    if(clips.slice(0,i).some(c=>startSeconds<c.startSeconds+c.durationSeconds-1e-7&&c.startSeconds<startSeconds+durationSeconds-1e-7))
      throw Error("Os blocos de zoom não podem se sobrepor.");
    return {...(timelineLocked===true?{timelineLocked:true}:{}),startSeconds,durationSeconds,effects:validateMotion(effects)};
  });
}
export function fades({effects:e={},durationSeconds:d,transitions}){
  if(transitions?.in?.scope==="element")e={...e,fadeInSeconds:0};
  if(transitions?.out?.scope==="element")e={...e,fadeOutSeconds:0};
  const a=e.fadeInSeconds??0,b=e.fadeOutSeconds??0;
  const k=a+b>d?d/(a+b):1;
  return [a*k,b*k];
}
export function motionAt(item,time){
  const {effects:e={},startSeconds:start,durationSeconds:d}=item;
  const t=Math.max(0,Math.min(d,time-start)),p=t/d;
  const progress=e.smooth===false?p:p*p*(3-2*p);
  const mix=(a,b=a)=>a+(b-a)*progress;
  const [a,b]=fades(item);
  return {scale:mix(e.startScale??100,e.endScale)/100,x:mix(e.x??50,e.endX),y:mix(e.y??50,e.endY),
    alpha:Math.min(1,a?t/a:1,b?(d-t)/b:1)};
}
