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
 duration,format,id,folder,tmp,assFilterArgument,overlays=[],zooms=[],transitions={video:"",audio:""},look={},imageRenderArgs,visualEffects=[],transitionClips=[]
}){
 const sourceHash=await cache.hash(preview);
 const fps=await sourceFrameRate(preview);
 const captions=readFileSync(subtitles,"utf8");
 const phrases=phraseFile?readFileSync(phraseFile,"utf8"):"";
 const windows=compositionWindows(duration,30);
 const horizontal=id.startsWith("video-"),w=horizontal?1920:1080,h=horizontal?1080:1920;
 const base="scale="+w+":"+h+":force_original_aspect_ratio=decrease,pad="+w+":"+h+":(ow-iw)/2:(oh-ih)/2,setsar=1";
 const mediaHashes=await Promise.all(overlays.map(item=>cache.hash(item.file)));
 let rendered=0;
 const segments=[];
 log("🧩 Intermediário 1: "+windows.length+" segmentos (30 segundos).");
 for(const window of windows){
  const label="Intermediário 1 · segmento "+(window.index+1)+"/"+windows.length;
  const file=join(folder,".pilula-composition-segment-"+String(window.index).padStart(3,"0")+".mp4");
  const inputs={
   version:1,sourceHash,format,start:window.start,end:window.end,
   captions:assWindowSignature(captions,window),
   phrases:phraseFile?assWindowSignature(phrases,window):null,
   questions:affectedItems(questionBoxes,window),
   texts:affectedItems(textOverlays,window),
   media:affectedItems(overlays,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds).map(item=>({item,sha256:mediaHashes[overlays.indexOf(item)]})),
   zooms:affectedItems(zooms,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds),
   effects:affectedItems(visualEffects,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds),
   transitionClips:affectedItems(transitionClips,window,item=>item.startSeconds,item=>item.startSeconds+item.durationSeconds),
   algorithm:"absolute-ass-timeline-v3",fps,w,h
  };
  await cache.stage("composition-segment-"+window.index,label,inputs,file,async target=>{
   rendered++;
   const args=await imageRenderArgs(preview,overlays,id,phraseFile,zooms,transitions,duration,look,window.start);
   // The input seeks to the segment start; overlay timestamps remain on the
   // original clock. Segment audio is replaced by the unmodified source track.
   const map= args.indexOf("-map");
   if(map<0)throw Error("Mapa de vídeo não encontrado.");
   const lastMap=args.lastIndexOf("-map");
   if(lastMap>map)args.splice(lastMap,2);
   const af=args.indexOf("-af");
   if(af>=0)args.splice(af,2);
   const ca=args.indexOf("-c:a");
   if(ca>=0)args.splice(ca,2);
   const ba=args.indexOf("-b:a");
   if(ba>=0)args.splice(ba,2);
   args.push("-an","-t",String(window.end-window.start),"-r",fps,"-fps_mode","cfr",target);
   await run("ffmpeg",args,label,null,cache,window.end-window.start);
  },async target=>{
   if(!statSync(target).size)throw Error("Segmento vazio: "+label);
  });
  segments.push(file);
 }
 log("🧩 Reprocessados: "+rendered+"/"+windows.length+" · reutilizados: "+(windows.length-rendered)+"/"+windows.length);
 const concatList=join(folder,".pilula-composition-segments.txt");
 const joined=join(folder,".pilula-composition-joined.mp4");
 try{
  writeFileSync(concatList,segments.map(file=>"file '"+file.replace(/'/g,"'\\''")+"'").join("\n")+"\n");
  await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin",
   "-f","concat","-safe","0","-i",concatList,"-map","0:v:0","-c","copy","-an",joined],
   "Intermediário 1 · montagem",null,cache,duration);
  await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin",
   "-i",joined,"-i",preview,"-map","0:v:0","-map","1:a:0?",
   "-c:v","copy","-c:a","aac","-b:a","160k","-t",String(duration),
   "-movflags","+faststart",tmp],
   "Intermediário 1 · áudio final",null,cache,duration);
 }finally{
  rmSync(concatList,{force:true});
  rmSync(joined,{force:true});
 }
}
