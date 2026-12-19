// The upper timeline layer owns the divider. Only the two most recent
// active split layers can share it. All times are half-open intervals.
function leading(item,horizontal){
  return horizontal ? item.splitPosition!=="right" : item.splitPosition==="top";
}
export function splitPair(items,horizontal,time){
  let back=-1,front=-1;
  items.forEach((item,i)=>{
    if(item.layout==="split" && item.timelineEnabled!==false &&
       item.startSeconds<=time && time<item.startSeconds+item.durationSeconds){
      back=front;
      front=i;
    }
  });
  if(back<0 || leading(items[back],horizontal)===leading(items[front],horizontal))return;
  const top=items[front],first=leading(top,horizontal);
  const size=2*Math.round(1920*top.splitPercent/200);
  const mix=top.featherPercent??10;
  // Centre the ramp on the divider, bounded by the smaller panel.
  const half=2*Math.round(Math.min(size,1920-size)*mix/200);
  const panel=(start,length)=>horizontal
    ? {left:start,top:0,width:length,height:1080}
    : {left:0,top:start,width:1080,height:length};
  const direction=horizontal?(first?"right":"left"):(first?"bottom":"top");
  return {back,front,half,first,
    rear:panel(first?size-half:0,1920-size+half),
    face:panel(first?0:1920-size-half,size+half),
    mask:half?"linear-gradient(to "+direction+", black "+(size-half)+"px, transparent "+(size+half)+"px)":undefined};
}

export function splitWindows(items,horizontal){
  const times=[...new Set(items.filter(v=>v.layout==="split"&&v.timelineEnabled!==false)
    .flatMap(v=>[v.startSeconds,v.startSeconds+v.durationSeconds]))].sort((a,b)=>a-b);
  const windows=[];
  for(let i=0;i<times.length-1;i++){
    const start=times[i],end=times[i+1],pair=splitPair(items,horizontal,start);
    if(!pair)continue;
    const last=windows.at(-1);
    if(last && last.end===start && last.front===pair.front && last.back===pair.back)last.end=end;
    else windows.push({...pair,start,end});
  }
  return windows;
}

export function splitFilter(panel,horizontal,fx,pair){
  const size=panel.width+":"+panel.height;
  const fit="increase,crop="+size;
  let result="scale="+size+":force_original_aspect_ratio="+fit+",setsar=1,format=yuva420p"+fx;
  if(pair?.half){
    const distance=horizontal?(pair.first?"W-1-X":"X"):(pair.first?"H-1-Y":"Y");
    result+=",geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='alpha(X,Y)*clip(("+distance+")/"+(2*pair.half-1)+",0,1)':interpolation=nearest";
  }
  return result;
}
