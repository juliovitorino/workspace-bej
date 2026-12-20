import {createHash,randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {constants,lstatSync,readFileSync,createReadStream,createWriteStream,rmSync} from "node:fs";
import {copyFile,lstat,mkdir,mkdtemp,readdir,rm,stat,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,extname} from "node:path";
import {pipeline} from "node:stream/promises";
import {promisify} from "node:util";
import {frameTimes,waveform} from "./bej-final-editor.mjs";

const execute=promisify(execFile);
const sessions=new Map();
const maxBytes=2*1024**3;
const input=["-protocol_whitelist","file","-format_whitelist","mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"];
const encoder=["-v","error","-nostdin","-y",...input];
// Without a packet duration the MP4 edit list can discard the last frame.
// Disable reordered frames and keep original PTS deltas for VFR footage.
const output=tail=>["-fps_mode","passthrough","-enc_time_base:v","1:1000000","-bf","0",
  "-bsf:v","setts=duration="+Math.max(1,Math.round(tail*1000000)),"-c:v","libx264","-pix_fmt","yuv420p",
  "-preset","veryfast","-c:a","aac","-movflags","+faststart"];
const options={timeout:1800000,maxBuffer:4*1024*1024};
function discard(session){
  session.closed=true;
  if(session.busy)return;
  sessions.delete(session.id);
  void rm(session.dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
}
process.once("exit",()=>{
  for(const s of sessions.values()){
    try{rmSync(s.dir,{recursive:true,force:true});}catch{ /* A download may still own this file. */ }
  }
});
setInterval(()=>{
  for(const s of sessions.values())if(!s.busy&&Date.now()-s.used>3600000)discard(s);
},60000).unref();

async function probe(file){
  const {stdout}=await execute("ffprobe",["-v","error",...input,"-show_entries","stream=codec_type,start_time,duration,avg_frame_rate","-of","json",file],options);
  return JSON.parse(stdout).streams;
}

async function prepare(s){
  const streams=await probe(s.file);
  const video=streams.find(v=>v.codec_type==="video");
  if(!video)throw Error("Escolha um arquivo com uma faixa de vídeo.");
  const [n,d]=video.avg_frame_rate.split("/").map(Number);
  const tail=n&&d?d/n:1/30;
  s.audio=streams.some(v=>v.codec_type==="audio");
  const start=Math.min(...streams.map(v=>Number(v.start_time)).filter(Number.isFinite));
  s.offset=Number.isFinite(start)&&video.start_time?Number(video.start_time)-start:0;
  const audio=s.audio?["-map","0:a:0","-af","asetpts=PTS-"+s.offset+"/TB,aresample=async=1:first_pts=0"]:[];
  await execute("ffmpeg",[...encoder,"-i",s.file,"-map","0:v:0",...audio,
    "-vf","setpts=PTS-STARTPTS,scale=854:854:force_original_aspect_ratio=decrease:force_divisible_by=2",
    "-crf","23","-g","12",...output(tail),s.preview],options);
  const [frames,meta,peaks]=await Promise.all([frameTimes(s.preview),probe(s.preview),s.audio?waveform(s.preview):[]]);
  const duration=Number(video.duration)||Number(meta.find(v=>v.codec_type==="video")?.duration);
  if(!Number.isFinite(duration)||duration<=frames.at(-1)||frames.some((t,i)=>i&&t<=frames[i-1]))
    throw Error("Não foi possível determinar os limites dos quadros.");
  s.frames=[...frames,duration];
  return {id:s.id,frames:s.frames,peaks,audio:s.audio};
}

// The end boundary is exclusive. Decode the original to retain non-keyframe cuts.
async function extract(s,url){
  const value=name=>/^\d+$/.test(url.searchParams.get(name)??"")?Number(url.searchParams.get(name)):NaN;
  const first=value("first"),end=value("end");
  if(!(first>=0&&end>first&&end<s.frames.length))throw Error("Seleção de quadros inválida.");
  const start=s.frames[first],length=s.frames[end]-start;
  const audio=s.audio?["-map","0:a:0","-af","asetpts=PTS-"+s.offset+"/TB,aresample=async=1:first_pts=0,apad,atrim=start="+start+":duration="+length+",asetpts=PTS-STARTPTS"]:[];
  const target=join(s.dir,"clip.mp4");
  s.ready=false;
  await execute("ffmpeg",[...encoder,"-i",s.file,"-map","0:v:0",...audio,
    "-vf","trim=start_frame="+first+":end_frame="+end+",setpts=PTS-STARTPTS,pad=ceil(iw/2)*2:ceil(ih/2)*2",
    "-crf","17","-b:a","192k",...output(s.frames[end]-s.frames[end-1]),target],options);
  if((await frameTimes(target)).length!==end-first)throw Error("Quantidade de quadros divergente na exportação.");
  s.name=(url.searchParams.get("name")||"clipe").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .replace(/[^a-zA-Z0-9_-]+/g,"-").slice(0,90)||"clipe";
  s.ready=true;
  return {ok:true};
}

const production=/^[a-z0-9][a-z0-9-]{0,199}$/i;
async function destinations(root){
  const entries=await readdir(root,{withFileTypes:true}).catch(e=>{
    if(e.code==="ENOENT")return [];
    throw e;
  });
  return entries.filter(e=>e.isDirectory()&&production.test(e.name)).map(e=>e.name).sort();
}

const clipPattern=/^bej-clip-([\p{L}\p{Nd}_-][\p{L}\p{M}\p{Nd}._ ()-]{0,119})(\.(?:mp4|webm|mov|png|jpe?g))$/iu;
const archivePattern=/^[\p{L}\p{Nd}_-][\p{L}\p{M}\p{Nd}._ ()-]{0,129}\.(?:mp4|webm|mov|png|jpe?g)$/iu;

const prefix="bej-link-";
const marker=name=>"."+name+".json";
const info=file=>lstatSync(file,{throwIfNoEntry:false});

// A virtual media name keeps existing timeline, export and audio interfaces intact.
export function linkedName(entry){
  if(!entry.startsWith("."+prefix)||!entry.endsWith(".json"))return;
  const name=entry.slice(1,-5);
  if(archivePattern.test(name.slice(prefix.length)))return name;
}

function hasLink(folder,name){
  const path=join(folder,marker(name));
  const file=info(path);
  if(!file?.isFile()||file.size>1024)return false;
  try{return JSON.parse(readFileSync(path,"utf8")).clip===name.slice(prefix.length);}
  catch{return false;}
}

export function mediaPath(root,id,name){
  const folder=join(root,id);
  const local=join(folder,name);
  if(!name.startsWith(prefix)||!archivePattern.test(name.slice(prefix.length))||!hasLink(folder,name))return local;
  const library=join(root,"_clips");
  const source=join(library,name.slice(prefix.length));
  if(!info(library)?.isDirectory()||!info(source)?.isFile())return null;
  return source;
}

async function linkClip(root,id,filename){
  if(!id||!production.test(id))throw Error("Selecione uma produção válida.");
  const folder=join(root,id);
  try{await mkdir(folder);}catch(e){if(e.code!=="EEXIST")throw e;}
  if(!(await lstat(folder)).isDirectory())throw Error("Pasta da produção inválida.");
  const name=prefix+filename;
  if(info(join(folder,name)))throw Error("Já existe uma mídia local com esse nome.");
  try{
    await writeFile(join(folder,marker(name)),JSON.stringify({clip:filename}),{flag:"wx"});
  }catch(e){
    if(e.code!=="EEXIST"||!hasLink(folder,name))throw Error("Não foi possível criar o vínculo.");
  }
  return {ok:true,filename:name};
}

const hashes=new Map();
async function fingerprint(file){
  const info=await lstat(file);
  if(!info.isFile())throw Error("Arquivo de clipe inválido.");
  const key=[info.ino,info.size,info.mtimeMs,info.ctimeMs].join(":");
  if(hashes.get(file)?.key===key)return hashes.get(file).digest;
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(file))hash.update(chunk);
  const digest=hash.digest("hex");
  hashes.set(file,{key,digest});
  return digest;
}

// Serialize imports and saves so concurrent requests cannot duplicate a clip.
let pending=Promise.resolve();
function archive(root,task){
  const result=pending.then(async()=>{
    await mkdir(root,{recursive:true});
    const folder=join(root,"_clips");
    try{await mkdir(folder);}catch(e){if(e.code!=="EEXIST")throw e;}
    if(!(await lstat(folder)).isDirectory())throw Error("Pasta _clips inválida.");
    const files=new Map();
    // Keep every manually named file visible, even when contents match.
    const aliases=[];
    const entries=await readdir(folder,{withFileTypes:true});
    for(const entry of entries){
      if(entry.isFile()&&archivePattern.test(entry.name)){
        const digest=await fingerprint(join(folder,entry.name));
        const clip={filename:entry.name,projects:[]};
        if(files.has(digest))aliases.push(clip);
        else files.set(digest,clip);
      }
    }
    async function add(source,name,extension=".mp4"){
      const digest=await fingerprint(source);
      if(files.has(digest))return files.get(digest);
      for(let i=1;i<=1000;i++){
        const filename=name+(i===1?"":"-"+i)+extension;
        try{
          await copyFile(source,join(folder,filename),constants.COPYFILE_EXCL);
          const clip={filename,projects:[]};
          files.set(digest,clip);
          return clip;
        }catch(e){if(e.code!=="EEXIST")throw e;}
      }
      throw Error("Escolha outro nome para o clipe.");
    }
    return task(add,files,aliases);
  });
  pending=result.catch(()=>{});
  return result;
}

async function library(root,folders,importClips){
  return archive(root,async(add,files,aliases)=>{
    const linked=new Map();
    for(const project of folders){
      const entries=await readdir(join(root,project),{withFileTypes:true});
      for(const entry of entries){
        const name=linkedName(entry.name);
        if(name&&entry.isFile()&&hasLink(join(root,project),name)){
          const file=name.slice(prefix.length);
          if(!linked.has(file))linked.set(file,[]);
          linked.get(file).push(project);
          continue;
        }
        const match=clipPattern.exec(entry.name);
        if(!entry.isFile()||!match||entry.name.toLowerCase()===project.toLowerCase()+match[2].toLowerCase())continue;
        const source=join(root,project,entry.name);
        const clip=importClips?await add(source,match[1],match[2]):files.get(await fingerprint(source));
        if(!clip)continue;
        if(!clip.projects.includes(project))clip.projects.push(project);
      }
    }
    const clips=[...files.values(),...aliases];
    for(const clip of clips){
      if(linked.has(clip.filename))clip.links=linked.get(clip.filename);
    }
    return clips.sort((a,b)=>a.filename.localeCompare(b.filename));
  });
}

async function copyBroll(source,name,root,id,extension=".mp4"){
  if(!id||!production.test(id))throw Error("Selecione uma produção válida.");

  if((await stat(source)).size>500*1024**2)throw Error("O limite de uma B-roll é 500 MB. Reduza a seleção.");
  await mkdir(root,{recursive:true});
  const folder=join(root,id);
  try{await mkdir(folder);}catch(e){if(e.code!=="EEXIST")throw e;}
  if(!(await lstat(folder)).isDirectory())throw Error("Pasta da produção inválida.");
  for(let i=1;i<=1000;i++){
    const filename="bej-clip-"+name.slice(0,110)+(i===1?"":"-"+i)+extension;
    if(filename.toLowerCase()===id.toLowerCase()+extension.toLowerCase())continue;
    try{
      await copyFile(source,join(folder,filename),constants.COPYFILE_EXCL);
      return {ok:true,filename};
    }catch(e){if(e.code!=="EEXIST")throw e;}
  }
  throw Error("Escolha outro nome para o clipe.");
}

export async function webmDecoder(file){
  const {stdout}=await execute("ffprobe",["-v","error",...input,"-select_streams","v:0",
    "-show_entries","stream=codec_name","-of","csv=p=0",file],{timeout:15000});
  // Native FFmpeg VP8/9 decoders discard the auxiliary alpha stream.
  const codec=stdout.trim();
  return codec==="vp9"?["-c:v","libvpx-vp9"]:codec==="vp8"?["-c:v","libvpx"]:[];
}

// Limit simultaneous decoders when a large grid enters the viewport.
const thumbnailSlots=[Promise.resolve(),Promise.resolve()];
function thumbnail(file,res){
  const next=thumbnailSlots.shift().then(async()=>{
    if(res.destroyed)return;
    const decoder=/\.webm$/i.test(file)?await webmDecoder(file):[];
    const {stdout}=await execute("ffmpeg",["-v","error","-nostdin","-protocol_whitelist","file",
      "-format_whitelist",input[3]+",png_pipe,jpeg_pipe",...decoder,"-threads","2","-i",file,
      "-map","0:v:0","-frames:v","1","-vf","scale=360:240:force_original_aspect_ratio=decrease,format=rgba,thumbnail=12",
      "-threads","1","-c:v","png","-f","image2pipe","pipe:1"],{encoding:"buffer",timeout:15000});
    if(!stdout.length)throw Error("Miniatura indisponível.");
    res.setHeader("Content-Type","image/png");
    res.end(stdout);
  });
  thumbnailSlots.push(next.catch(()=>{}));
  return next;
}

export async function clipRoute(req,res,streamVideo,videos){
  const url=new URL(req.url,"http://localhost");
  let session,owned=false,upload=false;
  const fail=(code,error)=>{res.writeHead(code);res.end(JSON.stringify({error}));};
  try{
    if(url.pathname==="/clips/library"||url.pathname==="/clips/link"){
      res.setHeader("Cache-Control","no-store");
      const filename=url.searchParams.get("filename");
      if(req.method==="POST"&&!filename){
        const folders=await destinations(videos);
        res.end(JSON.stringify({folders,clips:await library(videos,folders,url.searchParams.get("import")==="1")}));
        return;
      }
      if(!filename||!archivePattern.test(filename))return fail(400,"Clipe inválido.");
      const folder=join(videos,"_clips");
      if(!(await lstat(folder).catch(()=>null))?.isDirectory())return fail(404,"Biblioteca indisponível.");
      const source=join(folder,filename);
      if(!(await lstat(source).catch(()=>null))?.isFile())return fail(404,"Clipe indisponível. Atualize a biblioteca.");
      if(req.method==="GET"&&url.searchParams.get("thumb")==="1")return await thumbnail(source,res);
      if(req.method==="GET")return streamVideo(req,res,source);
      if(req.method==="DELETE")return fail(403,"Acervo protegido. O Studio não exclui os originais da biblioteca.");
      if(req.method!=="POST")return fail(405,"Método inválido.");
      const id=url.searchParams.get("project");
      const mode=url.pathname==="/clips/link"?"link":"copy";
      const extension=extname(filename);
      const limit=/^\.(png|jpe?g)$/i.test(extension)?20:500;
      if((await stat(source)).size>limit*1024**2)return fail(413,"O limite para esta mídia é "+limit+" MB.");
      const result=mode==="link"?await linkClip(videos,id,filename):await copyBroll(source,filename.slice(0,-extension.length),videos,id,extension);
      res.end(JSON.stringify(result));
      return;
    }
    if(req.method==="GET"&&url.pathname==="/clips/productions"){
      res.setHeader("Cache-Control","no-store");
      res.end(JSON.stringify({folders:await destinations(videos)}));
      return;
    }
    if(req.method==="POST"&&url.pathname==="/clips/open"){
      const size=Number(req.headers["content-length"]);
      if(!Number.isSafeInteger(size)||size<=0||size>maxBytes)return fail(413,"Use um vídeo local de até 2 GB.");
      if(sessions.size>=5)return fail(409,"Feche outro recortador antes de abrir um novo vídeo.");
      const dir=await mkdtemp(join(tmpdir(),"bej-clip-"));
      session={id:randomUUID(),file:join(dir,"input"),preview:join(dir,"preview.mp4"),dir,busy:true};
      sessions.set(session.id,session);
      owned=upload=true;
      res.once("close",()=>{if(!res.writableFinished)discard(session);});
      await pipeline(req,createWriteStream(session.file));
      const result=await prepare(session);
      if(!session.closed)res.end(JSON.stringify(result));
      return;
    }
    const [, ,id,action]=url.pathname.split("/");
    session=sessions.get(id);
    if(!session||session.closed)return fail(404,"Sessão expirada. Abra o vídeo novamente.");
    session.used=Date.now();
    if(req.method==="POST"&&action==="close"){discard(session);res.end("{}");return;}
    if(req.method==="GET"&&action==="preview")return streamVideo(req,res,session.preview);
    if(session.busy)return fail(409,"Aguarde o processamento.");
    if(req.method==="POST"&&action==="extract"){
      owned=session.busy=true;
      res.end(JSON.stringify(await extract(session,url)));
      return;
    }
    if(req.method==="POST"&&action==="archive"&&session.ready){
      owned=session.busy=true;
      try{
        const clip=await archive(videos,add=>add(join(session.dir,"clip.mp4"),session.name));
        res.end(JSON.stringify({filename:clip.filename}));
      }catch{fail(400,"Falha ao salvar em videos/_clips/. Confira as permissões e o espaço em disco.");}
      return;
    }
    if(req.method==="POST"&&action==="broll"&&session.ready){
      owned=session.busy=true;
      try{res.end(JSON.stringify(await copyBroll(join(session.dir,"clip.mp4"),session.name,videos,url.searchParams.get("project"))));}
      catch(e){fail(400,e.code?"Não foi possível salvar a B-roll. Confira a pasta e o espaço em disco.":e.message);}
      return;
    }
    if(req.method==="GET"&&action==="download"&&session.ready){
      res.setHeader("Content-Disposition",'attachment; filename="'+session.name+'.mp4"');
      return streamVideo(req,res,join(session.dir,"clip.mp4"));
    }
    fail(404,"Clipe indisponível.");
  }catch(error){
    if(upload&&session)discard(session);
    if(!res.headersSent)fail(400,error.code?"Falha ao processar o vídeo. Confira o arquivo, o FFmpeg e o FFprobe.":error.message);
  }finally{
    if(owned){session.busy=false;session.used=Date.now();if(session.closed)discard(session);}
  }
}
