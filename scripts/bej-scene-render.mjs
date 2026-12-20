import {sceneTime} from "./bej-scenes.mjs";

// Splice after silence removal. The speaker track is split, never ducked or discarded.
export function sceneArgs(input,original,output,items,scenes,removed,horizontal,rate){
 const args=["-hide_banner","-loglevel","error","-y","-i",input];
 const graph=[],parts=[];
 const [numerator,denominator=1]=String(rate).split("/").map(Number);
 const frameDuration=denominator/numerator;
 const video="setsar=1,format=yuv420p,settb=AVTB";
 const audio="aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo";
 let previous=0;
 function segment(end){
  if(end!==undefined&&end-previous<.00001)return;
  const range="start="+previous+(end===undefined?"":":end="+end);
  const id="main"+parts.length;
  graph.push("[0:v]trim="+range+",setpts=PTS-STARTPTS,"+video+"["+id+"v]",
    "[0:a]atrim="+range+",asetpts=PTS-STARTPTS,"+audio+"["+id+"a]");
  parts.push("["+id+"v]["+id+"a]");
  previous=end;
 }
 // Each pass decodes independently so long clips need no in-memory frame buffer.
 const passes=scenes.flatMap(point=>Array(items[point.index].scene.plays??1).fill(point));
 passes.forEach(({at,index},i)=>{
  segment(sceneTime(at,removed,[]));
  const item=items[index],id="scene"+i;
  const {seconds:source,speed=1}=item.scene;
  const seconds=source/speed;
  const anchor=1+2*i,media=anchor+1;
  args.push("-ss",String(Math.max(0,at-frameDuration)),"-i",original,"-i",item.file);
  const size=2*Math.round(1920*item.splitPercent/200);
  const dims=n=>horizontal?n+":1080":"1080:"+n;
  const camera=dims(1920-size),panel=dims(size);
  const first=horizontal?item.splitPosition!=="right":item.splitPosition==="top";
  const fit=horizontal?"decrease,pad="+panel+":(ow-iw)/2:(oh-ih)/2":"increase,crop="+panel;
  const clock=",fps="+rate+",tpad=stop_mode=clone:stop_duration="+seconds+",trim=duration="+seconds+","+video;
  graph.push("["+anchor+":v]trim=end_frame=1,setpts=PTS-STARTPTS,scale="+camera+
    ":force_original_aspect_ratio=increase,crop="+camera+",tpad=stop_mode=clone:stop_duration="+seconds+clock+"[p"+i+"]",
    "["+media+":v]trim=duration="+source+",settb=AVTB,setpts=(PTS-STARTPTS)/"+speed+",scale="+panel+
    ":force_original_aspect_ratio="+fit+clock+"[b"+i+"]",
    (first?"[b"+i+"][p"+i+"]":"[p"+i+"][b"+i+"]")+(horizontal?"hstack":"vstack")+"=shortest=1,"+video+"["+id+"v]");
  const sound=item.sceneAudio&&item.audioMuted===false
    ?"["+media+":a]asetpts=PTS-STARTPTS,"+audio+",atrim=duration="+source+",apad=pad_dur=0.1,atempo="+speed+",volume="+((item.audioVolume??100)/100)+",apad"
    :"anullsrc=r=48000:cl=stereo,"+audio;
  graph.push(sound+",atrim=duration="+seconds+"["+id+"a]");
  parts.push("["+id+"v]["+id+"a]");
 });
 segment();
 graph.push(parts.join("")+"concat=n="+parts.length+":v=1:a=1[outv][outa]");
 return [...args,"-filter_complex",graph.join(";"),"-map","[outv]","-map","[outa]","-r",String(rate),
   "-c:v","libx264","-preset","veryfast","-crf","18","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart",output];
}
