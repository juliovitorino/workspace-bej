// Split only at dissolves. Audio and video lose exactly the same overlap even
// when sound is switched abruptly at the midpoint instead of crossfaded.
export function transitionArgs(input,output,effects,rate,window){
 const args=["-hide_banner","-loglevel","error","-y","-nostdin","-filter_complex_threads","2"];
 const graph=[],fades=[],sound=[],cross=[];
 for(const e of effects){
  if(e.kind==="cross"){cross.push(e);continue;}
  const d=e.edge?e.seconds:e.seconds/2;
  function add(type,start){
   const options="t="+type+":st="+Math.max(0,start)+":d="+d;
   const gate=e.edge?"":":enable='"+(type==="out"?"lt":"gte")+"(t,"+e.at+")'";
   fades.push("fade="+options+":c=0x"+e.color.slice(1)+gate);
   if(e.audio)sound.push("afade="+options+gate);
  }
  if(e.edge!=="opening")add("out",e.at-d);
  if(e.edge!=="closing")add("in",e.at);
 }
 if(window){
  for(const [start,length] of window)args.push("-ss",String(start),"-t",String(length),"-i",input);
  if(window.length===2)graph.push("[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[rawv][rawa]");
 }else args.push("-i",input);
 const pair=window?.length===2;
 const vsrc=pair?"[rawv]":"[0:v]",asrc=pair?"[rawa]":"[0:a]";
 const count=cross.length+1;
 const fan=(prefix,split)=>count===1?"null["+prefix+"0]":split+"="+count+Array.from({length:count},(_,i)=>"["+prefix+i+"]").join("");
 graph.push(vsrc+[...(cross.length?["fps="+rate,"settb=AVTB"]:[]),...fades,fan("v","split")].join(","));
 graph.push(asrc+[...sound,count===1?"anull[a0]":fan("a","asplit")].join(","));
 let v="v0",a="a0",overlap=0;
 for(let i=0;i<count&&cross.length;i++){
  const prev=cross[i-1],next=cross[i];
  const start=prev?.at??0;
  const end=next?":end="+next.at:"";
  graph.push("[v"+i+"]trim=start="+start+end+",setpts=PTS-STARTPTS,fps="+rate+",settb=AVTB[vt"+i+"]");
  const audioStart=start+(prev&&!prev.audio?prev.seconds/2:0);
  const audioEnd=next?":end="+(next.at-(next.audio?0:next.seconds/2)):"";
  graph.push("[a"+i+"]atrim=start="+audioStart+audioEnd+",asetpts=PTS-STARTPTS[at"+i+"]");
  if(!i){v="vt0";a="at0";continue;}
  overlap+=prev.seconds;
  graph.push("["+v+"][vt"+i+"]xfade=transition=fade:duration="+prev.seconds+":offset="+(start-overlap)+",fps="+rate+",settb=AVTB[mixv"+i+"]");
  graph.push("["+a+"][at"+i+"]"+(prev.audio?"acrossfade=d="+prev.seconds:"concat=n=2:v=0:a=1")+"[mixa"+i+"]");
  v="mixv"+i;a="mixa"+i;
 }
 return [...args,"-filter_complex",graph.join(";"),"-map","["+v+"]","-map","["+a+"]","-c:v","libx264","-pix_fmt","yuv420p",
  "-preset","veryfast","-crf","18","-c:a","aac","-b:a","160k","-movflags","+faststart",output];
}

import {clipColor} from "./bej-transitions.mjs";
// Apply after the last ASS layer, before the cut passes. Enable each half only
// on its own interval so a standalone fade never masks subsequent frames.
export function clipFilters(clips){
 const video=[],audio=[];
 for(const [i,clip] of clips.entries()){
  if(!clip.intensity)continue;
  const {startSeconds:start,durationSeconds:d,kind}=clip;
  const gain=clip.intensity/100;
  const color=clipColor(clip).slice(1);
  const effects=[];
  function half(type,t,len){
   const gate="gte(t,"+t+")*lt(t,"+(t+len)+")";
   effects.push("fade=t="+type+":st="+t+":d="+len+":c=0x"+color+":enable='"+gate+"'");
   if(clip.audio){
    const p="clip((t-"+t+")/"+len+",0,1)";
    audio.push("volume='1-"+gain+"*("+(type==="in"?"1-"+p:p)+")':eval=frame:enable='"+gate+"'");
   }
  }
  if(kind==="in"||kind==="out")half(kind,start,d);
  else{half("out",start,d/2);half("in",start+d/2,d/2);}
  if(clip.audioOnly)continue;
  const chain=effects.join(",");
  if(gain===1)video.push(chain);
  else video.push("split=2[clean"+i+"][wash"+i+"];[wash"+i+"]"+chain+"[tint"+i+"];[tint"+i+"][clean"+i+"]blend=all_mode=normal:all_opacity="+gain);
 }
 return {video:video.length?","+video.join(","):"",audio:audio.join(",")};
}
