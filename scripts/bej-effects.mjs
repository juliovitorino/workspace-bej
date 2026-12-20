// Each entry defines both renderers. Project files store only the catalog key.
export const effectCatalog = {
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
    return {kind,scope,startSeconds,durationSeconds,intensity,fadeInSeconds,fadeOutSeconds,timelineLocked,protectFromSilenceCuts};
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
    if(c.scope!==scope||!c.intensity||t<0||time>=c.startSeconds+c.durationSeconds)continue;
    const [a,b]=ramps(c);
    const amount=c.intensity/100*Math.min(1,a?t/a:1,b?(c.durationSeconds-t)/b:1);
    filters.push(effectCatalog[c.kind].css(amount));
  }
  return filters.join(" ")||undefined;
}
// Only validated numbers enter the graph. All scopes use the original clock.
export function renderEffects(clips,scope){
  return clips.filter(c=>c.scope===scope&&c.intensity).map(c=>{
    const [a,b]=ramps(c),start=c.startSeconds,end=start+c.durationSeconds;
    const rise=a?"(t-"+start+")/"+a:"1",fall=b?"("+end+"-t)/"+b:"1";
    const amount=c.intensity/100+"*min(1,min("+rise+","+fall+"))";
    return effectCatalog[c.kind].ffmpeg(amount)+":enable='gte(t,"+start+")*lt(t,"+end+")'";
  }).join(",");
}
