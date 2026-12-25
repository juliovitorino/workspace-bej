import {coveredMask,validateMaskOptions} from "./bej-mask-review.mjs";
import {movingMaskGraph} from "./bej-moving-mask.mjs";
import {validBounds,validateKeyframes} from "./bej-region-keyframes.mjs";
// Each entry defines both renderers. Project files store only the catalog key.
export const effectCatalog = {
  pixelate:{label:"Pixelização"},
  conceal:{label:"Cobertura opaca"},
  monochrome: {
    label:"Preto e branco",
    css:amount=>"grayscale("+amount+")",
    ffmpeg:amount=>"hue=s='1-("+amount+")'"
  }
};
export const effectScopes = {
  recording:"Somente gravação",media:"Gravação e B-rolls",frame:"Frame completo"
};

export function validateEffects(value=[],duration=Infinity){
  if(!Array.isArray(value)||value.length>100)throw Error("Máximo de 100 efeitos visuais.");
  return value.map((v,i)=>{
    const {kind,scope,startSeconds,durationSeconds,intensity,fadeInSeconds=0,fadeOutSeconds=0,
      timelineLocked=false,protectFromSilenceCuts=true}=v??{};
    const between=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max;
    if(typeof kind!=="string"||!Object.hasOwn(effectCatalog,kind)||
       typeof scope!=="string"||!Object.hasOwn(effectScopes,scope)||
       !between(startSeconds,duration)||!between(durationSeconds,600)||durationSeconds<.05||
       startSeconds+durationSeconds>duration+.001||!between(intensity,100)||
       !between(fadeInSeconds,600)||!between(fadeOutSeconds,600)||
       typeof timelineLocked!=="boolean"||typeof protectFromSilenceCuts!=="boolean")
      throw Error("Efeito visual inválido ou fora da gravação na posição "+(i+1)+".");
    const region=kind==="monochrome"?{}:{...validateRegion(v),...validateMaskOptions(v)};
    if(v.keyframes!==undefined){
      if(kind==="monochrome")throw Error("Keyframes de região exigem pixelização ou cobertura opaca.");
      region.keyframes=validateKeyframes(v.keyframes,durationSeconds);
    }
    return {...region,kind,scope,startSeconds,durationSeconds,intensity,fadeInSeconds,fadeOutSeconds,timelineLocked,protectFromSilenceCuts};
  });
}
export function effectProtection(clips=[]){
  return clips.filter(c=>c.protectFromSilenceCuts!==false)
    .map(c=>({start:c.startSeconds,end:c.startSeconds+c.durationSeconds}));
}
// Shortening a block scales both ramps proportionally without losing their settings.
export function ramps(c){
  const sum=c.fadeInSeconds+c.fadeOutSeconds;
  const scale=sum>c.durationSeconds?c.durationSeconds/sum:1;
  return [c.fadeInSeconds*scale,c.fadeOutSeconds*scale];
}
export function previewEffects(clips=[],scope,time){
  const filters=[];
  for(const c of clips){
    const t=time-c.startSeconds;
    if(c.kind!=="monochrome"||c.scope!==scope||!c.intensity||t<0||time>=c.startSeconds+c.durationSeconds)continue;
    const [a,b]=ramps(c);
    const amount=c.intensity/100*Math.min(1,a?t/a:1,b?(c.durationSeconds-t)/b:1);
    filters.push(effectCatalog[c.kind].css(amount));
  }
  return filters.join(" ")||undefined;
}
// Only validated numbers enter the graph. All scopes use the original clock.
export function renderEffects(clips,scope,horizontal=false){
  // Keep opaque masks last so another effect cannot soften a privacy boundary.
  const rank={monochrome:0,pixelate:1,conceal:2};
  const active=clips.filter(c=>c.scope===scope&&c.intensity).map(coveredMask);
  return active.sort((a,b)=>rank[a.kind]-rank[b.kind]).map((c,i)=>{
    const [a,b]=ramps(c),start=c.startSeconds,end=start+c.durationSeconds;
    const rise=a?"(t-"+start+")/"+a:"1",fall=b?"("+end+"-t)/"+b:"1";
    const amount=c.intensity/100+"*min(1,min("+rise+","+fall+"))";
    const enable=":enable='gte(t,"+start+")*lt(t,"+end+")'";
    if(c.kind==="monochrome")return effectCatalog[c.kind].ffmpeg(amount)+enable;
    if(c.keyframes?.length)return movingMaskGraph(c,i,horizontal,enable,amount);
    return regionGraph(c,i,horizontal,enable,amount);
  }).join(",");
}

export const defaultRegion={x:25,y:35,w:50,h:30,shape:"rect",block:32,feather:0};
function validateRegion(c){
  const r=c.region;
  if(!r||c.scope!=="frame"||!["rect","ellipse"].includes(r.shape)||
    !validBounds(r)||!Number.isFinite(r.feather)||
    !Number.isInteger(r.block)||r.block<2||r.block>100||r.feather<0||r.feather>100||
    (c.kind==="conceal"&&(r.feather||c.intensity!==100||c.fadeInSeconds||c.fadeOutSeconds)))
    throw Error("Região de ocultação inválida. Confira os limites e a opacidade.");
  const {x,y,w,h,shape,block,feather}=r;
  return {region:{x,y,w,h,shape,block,feather}};
}

// Round outwards to include every selected pixel on the YUV 4:2:0 grid.
export function regionPixels(r,horizontal){
  const [W,H]=horizontal?[1920,1080]:[1080,1920];
  const x=2*Math.floor(r.x*W/200),y=2*Math.floor(r.y*H/200);
  return [x,y,Math.min(W,2*Math.ceil((r.x+r.w)*W/200))-x,Math.min(H,2*Math.ceil((r.y+r.h)*H/200))-y];
}
function regionGraph(c,i,horizontal,enable,amount){
  const r=c.region,[x,y,w,h]=regionPixels(r,horizontal);
  const solid=c.kind==="conceal",ellipse=r.shape==="ellipse";
  if(solid&&!ellipse)return 'drawbox=x='+x+':y='+y+':w='+w+':h='+h+':color=black:t=fill'+enable;
  const id="bejMask"+i;
  const size=Math.min(r.block,w/2,h/2);
  const op=solid?"drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill":"pixelize=w="+size+":h="+size+enable;
  let graph="split["+id+"base]["+id+"src];["+id+"src]crop="+[w,h,x,y].join(":")+",";
  if(ellipse||r.feather||c.intensity!==100||c.fadeInSeconds||c.fadeOutSeconds){
    const dx="abs((2*X+1)/W-1)",dy="abs((2*Y+1)/H-1)";
    const d=ellipse?"sqrt("+dx+"^2+"+dy+"^2)":"max("+dx+","+dy+")";
    const edge=r.feather?"clip((1-"+d+")*100/"+r.feather+",0,1)":ellipse?"lte("+d+",1)":"1";
    const alpha=amount.replace(/\bt\b/g,"T");
    graph+="split["+id+"orig]["+id+"in];["+id+"in]"+op+"["+id+"out];["+id+"orig]["+id+"out]blend=all_expr='A+(B-A)*("+alpha+")*"+edge+"'"+enable;
  }else graph+=op;
  return graph+"["+id+"mask];["+id+"base]["+id+"mask]overlay=x="+x+":y="+y+":format=yuv420"+enable;
}
