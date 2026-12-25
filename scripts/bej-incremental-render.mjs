import {windowEffects} from "./bej-moving-mask.mjs";
import {renderEffects} from "./bej-effects.mjs";
import {withReviewGraph} from "./bej-review-cuts.mjs";
import {readFileSync,writeFileSync,rmSync,statSync} from "node:fs";
import {join} from "node:path";
import {spawn} from "node:child_process";
import {compositionWindows,assWindowSignature,affectedItems} from "./bej-incremental-composition.mjs";

async function sourceFrameRate(file){
 return new Promise((resolve,reject)=>{
  const child=spawn("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=avg_frame_rate","-of","default=noprint_wrappers=1:nokey=1",file]);
  let output="";
  child.stdout.on("data",chunk=>output+=chunk);
  child.stderr.resume();
  child.on("error",reject);
  child.on("close",code=>{
   const value=output.trim(),parts=value.split("/").map(Number);
   const fps=parts.length===2?parts[0]/parts[1]:Number(value);
   if(code!==0||!Number.isFinite(fps)||fps<15||fps>120)reject(Error("FPS da gravação inválido."));
   else resolve(value);
  });
 });
}
export async function renderIncrementalComposition({
 cache,run,log,preview,subtitles,phraseFile,questionBoxes,textOverlays,
 duration,format,id,folder,tmp,assFilterArgument,overlays=[],zooms=[],transitions={video:"",audio:""},look={},imageRenderArgs,visualEffects=[],transitionClips=[],hasAudio
}){
 const sourceHash=await cache.hash(preview);
 const fps=await sourceFrameRate(preview);
 const captions=readFileSync(subtitles,"utf8");
 const phrases=phraseFile?readFileSync(phraseFile,"utf8"):"";
 const windows=compositionWindows(duration,30);
 const horizontal=id.startsWith("video-"),w=horizontal?1920:1080,h=horizontal?1080:1920;
 const base="scale="+w+":"+h+":force_original_aspect_ratio=decrease,pad="+w+":"+h+":(ow-iw)/2:(oh-ih)/2,setsar=1";
 const mediaHashes=await Promise.all(overlays.map(item=>cache.hash(item.file)));
 const audible=[];
 for(const item of overlays){
  if(/\.(mp4|mov|webm)$/i.test(item.filename)&&item.audioMuted===false&&item.startSeconds<duration&&await hasAudio(item.file))audible.push(item);
 }
 let rendered=0;
 const segments=[];
 log("🧩 Intermediário 1: "+windows.length+" segmentos (30 segundos).");
 for(const window of windows){
  const label="Intermediário 1 · segmento "+(window.index+1)+"/"+windows.length;
  const file=join(folder,".pilula-composition-segment-"+String(window.index).padStart(3,"0")+".mp4");
  const effects=windowEffects(visualEffects,window).map(({review,...visual})=>visual);
  const segmentLook=visualEffects.some(c=>c.keyframes?.length)
    ? {...look,frame:renderEffects(effects,"frame",horizontal)} : look;
  const inputs={
   version:1,sourceHash,format,start:window.start,end:window.end,
   captions:assWindowSignature(captions,window),
   phrases:phraseFile?assWindowSignature(phrases,window):null,
   questions:affectedItems(questionBoxes,window),
   texts:affectedItems(textOverlays,window),
   media:affectedItems(overlays,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds).map(item=>({item,sha256:mediaHashes[overlays.indexOf(item)]})),
   zooms:affectedItems(zooms,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds),
   effects,
   ...(effects.some(c=>c.keyframes?.length)?{trajectoryGraph:segmentLook.frame}:{}),
   transitionClips:affectedItems(transitionClips,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds),
   algorithm:"absolute-ass-timeline-v7",fps,w,h
  };
  await cache.stage("composition-segment-"+window.index,label,inputs,file,async target=>{
   rendered++;
   const args=await imageRenderArgs(preview,overlays,id,phraseFile,zooms,transitions,duration,segmentLook,window.start,true);
   // The graph is video-only; no dangling [mix] audio output is created.
   args.push("-an","-t",String(window.end-window.start),"-r",fps,"-fps_mode","cfr",target);
   await withReviewGraph(args,argv=>run("ffmpeg",argv,label,null,cache,window.end-window.start));
  },async target=>{
   if(!statSync(target).size)throw Error("Segmento vazio: "+label);
  });
  segments.push(file);
 }
 log("🧩 Reprocessados: "+rendered+"/"+windows.length+" · reutilizados: "+(windows.length-rendered)+"/"+windows.length);
 // Audio is mixed once on the full timeline, independently of visual segments.
 // Preserve the same ducking, volume, trim and limiter as the monolithic renderer.
 const audioFile=join(folder,".pilula-composition-audio.m4a");
 if(audible.length){
  const audioInputs={version:1,sourceHash,media:audible.map(item=>({item,hash:mediaHashes[overlays.indexOf(item)]})),transitions:transitions.audio};
  await cache.stage("composition-audio","Intermediário 1 · mixagem dos B-rolls",audioInputs,audioFile,async target=>{
   const args=["-hide_banner","-loglevel","error","-y","-nostdin","-i",preview];
   const filters=[],mix=["[voice]"];
   let level="1";
   for(let i=0;i<audible.length;i++){
    const item=audible[i],end=Math.min(duration,item.startSeconds+item.durationSeconds);
    args.push("-stream_loop","-1","-t",String(item.durationSeconds),"-i",item.file);
    const start=item.startSeconds,enabled="gte(t,"+start+")*lt(t,"+end+")";
    const volume=(item.originalVolume??100)/100;
    if(volume<1)level="min("+level+",1-"+(1-volume)+"*("+enabled+"))";
    filters.push("["+(i+1)+":a:0]atrim=duration="+(end-start)+
     ",asetpts=PTS-STARTPTS,volume="+(item.audioVolume??100)/100+
     ",adelay="+Math.round(start*1000)+":all=1[clip"+i+"]");
    mix.push("[clip"+i+"]");
   }
   filters.push("[0:a:0]volume='"+level+"':eval=frame[voice]");
   filters.push(mix.join("")+"amix=inputs="+mix.length+":duration=first:normalize=0"+
    (transitions.audio?","+transitions.audio:"")+",alimiter=limit=0.98:level=false:latency=true[mix]");
   args.push("-filter_complex",filters.join(";"),"-map","[mix]","-vn","-c:a","aac","-b:a","160k","-t",String(duration),target);
   await run("ffmpeg",args,"Intermediário 1 · mixagem dos B-rolls",null,cache,duration);
  },async file=>{if(!statSync(file).size)throw Error("Mixagem de áudio vazia.");});
 }
 const concatList=join(folder,".pilula-composition-segments.txt");
 const joined=join(folder,".pilula-composition-joined.mp4");
 try{
  writeFileSync(concatList,segments.map(file=>"file '"+file.replace(/'/g,"'\\''")+"'").join("\n")+"\n");
  await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin",
   "-f","concat","-safe","0","-i",concatList,"-map","0:v:0","-c","copy","-an",joined],
   "Intermediário 1 · montagem",null,cache,duration);
  await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin",
   "-i",joined,"-i",audible.length?audioFile:preview,"-map","0:v:0","-map","1:a:0?",
   "-c:v","copy","-c:a","aac","-b:a","160k","-t",String(duration),
   "-movflags","+faststart",tmp],
   "Intermediário 1 · áudio final",null,cache,duration);
 }finally{
  rmSync(concatList,{force:true});
  rmSync(joined,{force:true});
 }
}
