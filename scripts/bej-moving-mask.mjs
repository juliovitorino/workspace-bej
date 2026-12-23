// Keep the anchors immediately outside the window: a change to either one
// affects interpolation inside the segment, even with no keyframe in it.
export function windowEffects(clips,window){
  return clips.filter(c=>c.startSeconds<window.end&&c.startSeconds+c.durationSeconds>window.start).map(c=>{
    const keys=c.keyframes;
    if(!keys?.length)return c;
    let first=0,last=keys.length-1;
    while(first<last&&c.startSeconds+keys[first+1].time<=window.start)first++;
    while(last>first&&c.startSeconds+keys[last-1].time>=window.end)last--;
    return {...c,keyframes:keys.slice(first,last+1)};
  });
}

// Balanced interval lookup keeps FFmpeg's expression parser stack shallow.
// Clip timestamps are relative; filter timestamps are absolute, including
// when the source was sought to a 30-second boundary.
function curve(c,field,clock){
  const keys=c.keyframes;
  function branch(lo,hi){
    const a=keys[lo],b=keys[hi];
    if(hi-lo<=1){
      if(a[field]===b[field])return String(a[field]);
      const progress="clip(("+clock+"-"+(c.startSeconds+a.time)+")/"+(b.time-a.time)+",0,1)";
      return "("+a[field]+"+("+b[field]+"-"+a[field]+")*"+progress+")";
    }
    const mid=Math.floor((lo+hi)/2);
    return "if(lt("+clock+","+(c.startSeconds+keys[mid].time)+"),"+branch(lo,mid)+","+branch(mid,hi)+")";
  }
  return branch(0,keys.length-1);
}

// Crop and overlay follow the same even-pixel origin. Keep the crop size
// fixed for FFmpeg; reveal only its current animated extent in the blend.
function axis(c,position,length,dimension,plane,coordinate){
  const origin=clock=>"2*floor("+curve(c,position,clock)+"*"+dimension+"/200)";
  const far="2*ceil(("+curve(c,position,"T")+"+"+curve(c,length,"T")+")*"+dimension+"/200)";
  const extent="("+far+"-"+origin("T")+")";
  const max=Math.max(...c.keyframes.map(k=>k[length]));
  const size=Math.min(dimension,2*Math.ceil(max*dimension/200)+2);
  const pad=Math.max(0,2*Math.floor(Math.max(...c.keyframes.map(k=>k[position]))*dimension/200)+size-dimension);
  // Coordinates are sample centers; the chroma planes have half the resolution.
  const normalized="abs((2*"+coordinate+"+1)*"+size+"/"+plane+"/"+extent+"-1)";
  return {size,pad,offset:origin("t"),normalized};
}

export function movingMaskGraph(c,i,horizontal,enable,amount){
  const [width,height]=horizontal?[1920,1080]:[1080,1920];
  const x=axis(c,"x","w",width,"W","X"),y=axis(c,"y","h",height,"H","Y");
  const id="trajectory"+i,r=c.region;
  const pad=x.pad||y.pad?"pad="+(width+x.pad)+":"+(height+y.pad)+":0:0,":"";
  const coords="x='"+x.offset+"':y='"+y.offset+"'";
  const distance=r.shape==="ellipse"?"sqrt("+x.normalized+"^2+"+y.normalized+"^2)":
    "max("+x.normalized+","+y.normalized+")";
  const edge=r.feather?"clip((1-"+distance+")*100/"+r.feather+",0,1)":"lte("+distance+",1)";
  const alpha=amount.replace(/\bt\b/g,"T");
  const op=c.kind==="conceal"?"drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill":
    "pixelize=w="+r.block+":h="+r.block;
  return "split["+id+"base]["+id+"src];["+id+"src]"+pad+
    "crop=w="+x.size+":h="+y.size+":"+coords+",split["+id+"orig]["+id+"in];"+
    "["+id+"in]"+op+enable+"["+id+"out];["+id+"orig]["+id+"out]"+
    "blend=all_expr='A+(B-A)*("+alpha+")*"+edge+"'"+enable+"["+id+"mask];"+
    "["+id+"base]["+id+"mask]overlay="+coords+":format=yuv420"+enable;
}
