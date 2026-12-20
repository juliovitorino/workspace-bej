import {execFile,spawn} from "node:child_process";
import {promisify} from "node:util";
import {join} from "node:path";
import {readFileSync,writeFileSync} from "node:fs";

const execute=promisify(execFile);
const options={maxBuffer:64*1024*1024};
const encoder=["-v","error","-nostdin","-y"];

// The Studio's edited MP4 has one video sample per frame. Packet PTS sorted in
// display order avoid decoding the original a second time, including for VFR.
export async function frameTimes(file) {
  const {stdout}=await execute("ffprobe",["-v","error","-select_streams","v:0",
    "-show_entries","packet=pts_time,flags","-of","csv=p=0",file],options);
  // MP4 edit lists can retain packets marked for discard (D). Decoding the
  // preview omits them, so compare only the frames intended for display.
  const pts=stdout.trim().split(/\r?\n/).filter(line=>!line.split(",")[1]?.includes("D"))
    .map(line=>parseFloat(line)).filter(Number.isFinite).sort((a,b)=>a-b);
  if(!pts.length)throw Error("Não foi possível identificar os quadros do vídeo.");
  return pts;
}

// Stream mono samples and keep one peak per 10 ms, never a full PCM file.
export async function waveform(file) {
  const child=spawn("ffmpeg",[...encoder,"-i",file,"-vn","-ac","1","-ar","8000","-f","u8","pipe:1"]);
  const peaks=[];
  let peak=0,n=0,error="";
  child.stderr.on("data",buf=>{error=(error+buf).slice(-1024);});
  child.stdout.on("data",buf=>{
    for(const sample of buf){
      peak=Math.max(peak,Math.abs(sample-128));
      if(++n===80){peaks.push(peak);n=peak=0;}
    }
  });
  await new Promise((resolve,reject)=>{
    child.on("error",reject);
    child.on("close",code=>code===0?resolve():reject(Error(error||"Falha ao analisar áudio.")));
  });
  if(n)peaks.push(peak);
  if(!peaks.length)throw Error("O vídeo editado não possui áudio utilizável.");
  return peaks;
}

export async function prepareEditor(paths,cache,run,validate,durationOf,original=false){
  const input=original?paths.input:paths.output;
  const kind=original?"original":"final";
  const label=original?"Prévia da gravação original":"Prévia de cortes finais";
  const source=await cache.hash(input);
  const proxy=join(paths.work,`.pilula-${kind}-proxy.mp4`);
  const index=join(paths.work,`.pilula-${kind}-timeline.json`);
  const proxyHash=await cache.stage(original?"originalProxy":"editorProxy",label,{source,version:1},proxy,
    tmp=>run("ffmpeg",[...encoder,"-i",input,"-map","0:v:0","-map","0:a:0",
      "-vf","scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-fps_mode","passthrough","-enc_time_base:v","1:1000000","-c:v","libx264","-preset","veryfast",
      "-pix_fmt","yuv420p","-g","12","-bf","0","-crf","24","-c:a",original?"aac":"copy","-movflags","+faststart",tmp],
      label),validate);
  await cache.stage(original?"originalIndex":"editorIndex","Quadros, miniaturas e áudio",{source,proxyHash,version:2},index,async tmp=>{
    const duration=await durationOf(input);
    const frames=await frameTimes(input);
    const preview=await frameTimes(proxy);
    if(preview.length!==frames.length||preview.some((t,i)=>Math.abs(t-frames[i])>0.001))
      throw Error("Prévia fora de sincronia com os quadros originais.");
    const peaks=await waveform(input);
    const step=Math.max(0.5,Math.ceil(duration/400));
    const count=Math.max(1,Math.ceil(duration/step));
    const {stdout}=await execute("ffmpeg",[...encoder,"-i",proxy,"-an","-vf",
      "fps=1/"+step+":round=up,scale=112:64:force_original_aspect_ratio=decrease,pad=112:64:(ow-iw)/2:(oh-ih)/2",
      "-frames:v",String(count),"-q:v","5","-c:v","mjpeg","-f","image2pipe","pipe:1"],{...options,encoding:"buffer"});
    const thumbs=[];
    let start=0;
    for(let i=1;i<stdout.length;i++){
      if(stdout[i-1]===255&&stdout[i]===217){thumbs.push(stdout.subarray(start,i+1).toString("base64"));start=i+1;}
    }
    writeFileSync(tmp,JSON.stringify({duration,frames,peaks,thumbs,step}));
  },file=>{
    const data=JSON.parse(readFileSync(file,"utf8"));
    if(!data.thumbs.length||!(data.duration>0))throw Error("Falha ao montar a fita de vídeo.");
  });
  return {source,...JSON.parse(readFileSync(index,"utf8"))};
}
