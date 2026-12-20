// Cuts have already been merged and clipped by reviewCuts.
export function keptSeconds(duration,cuts){
 return cuts.reduce((seconds,c)=>seconds-(c.endSeconds-c.startSeconds),duration);
}

export function renderProgress(cache,total,pass){
 let pending="",seconds=0,speed="";
 const valid=()=>Number.isFinite(total)&&total>0;
 function publish(done=false){
  if(!cache||!valid())return;
  cache.progress={pass,total,seconds:done?total:Math.min(seconds,total),speed,
   percent:done?100:Math.min(99.9,Math.round(seconds/total*1000)/10)};
 }
 if(cache)cache.progress=undefined;
 publish();
 return {
  read(chunk){
   // A pipe read may contain parts of lines or several FFmpeg reports.
   const lines=(pending+chunk).split(/\r?\n/);
   pending=lines.pop();
   for(const line of lines){
    const [key,value]=line.split("=");
    if(key==="bej_duration"&&!valid())total=Number(value);
    if(key==="out_time_us"&&Number.isFinite(Number(value)))
     seconds=Math.max(seconds,Number(value)/1e6);
    if(key==="speed"&&value?.trim()!=="N/A")speed=value?.trim()||"";
   }
   publish();
  },
  finish(){publish(true);}
 };
}
