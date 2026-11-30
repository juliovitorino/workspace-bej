import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {existsSync,mkdirSync,renameSync,rmSync,statSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const videos=join(root,"videos");
const input=join(videos,"pilula-original.mp4");
const preview=join(videos,".pilula-previa.mp4");
const temporary=join(videos,".pilula-editado.tmp.mp4");
const subtitles=join(videos,".pilula-legendas.ass");
const scriptFile=join(videos,".pilula-roteiro.txt");
const cutsFile=join(videos,".pilula-cortes.txt");
const manuallyCut=join(videos,".pilula-cortes-aplicados.mp4");
const output=join(videos,"pilula-editado.mp4");
const port=4789;
const previewSeconds=Number(process.env.BEJ_STUDIO_PREVIEW_SECONDS)||0;
const previewInput=join(videos,".pilula-amostra.mp4");
const python=existsSync(join(root,".venv","bin","python"))?join(root,".venv","bin","python"):"python3";
let busy=false;
const startedAt=()=>new Date().toLocaleTimeString("pt-BR");
const elapsed=ms=>Math.max(0,Math.floor(ms/1000))+"s";
function log(message){console.log("["+startedAt()+"] "+message);}
function run(command,args,label){
 return new Promise((ok,fail)=>{
  const started=Date.now();
  log("▶ "+label+" — iniciando");
  const p=spawn(command,args,{cwd:root,stdio:["ignore","pipe","pipe"]});
  let err="";
  p.stderr.on("data",d=>{err=(err+d.toString()).slice(-4000);});
  const heartbeat=setInterval(()=>log("⏳ "+label+" — em andamento há "+elapsed(Date.now()-started)+" (PID "+p.pid+")"),15000);
  let settled=false;
  const finish=(error)=>{
    if(settled)return;
    settled=true;clearInterval(heartbeat);
    if(error){log("❌ "+label+" — falhou após "+elapsed(Date.now()-started));fail(error);}
    else{log("✅ "+label+" — concluído em "+elapsed(Date.now()-started));ok();}
  };
  p.on("error",error=>finish(error));
  p.on("close",code=>finish(code===0?null:new Error(label+" falhou (código "+code+"): "+err)));
 });
}
const allowed=new Set(["http://localhost:5173","http://127.0.0.1:5173","http://localhost:4173","http://127.0.0.1:4173"]);
const server=createServer(async(req,res)=>{
 const origin=req.headers.origin;
 if(origin&&allowed.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setHeader("Vary","Origin");}
 res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method==="OPTIONS"){res.writeHead(origin&&allowed.has(origin)?204:403);res.end();return;}
 if(req.method!=="POST"||req.url!=="/generate"||!origin||!allowed.has(origin)){res.writeHead(403);res.end(JSON.stringify({error:"Origem não autorizada."}));return;}
 if(busy){res.writeHead(409);res.end(JSON.stringify({error:"Já existe uma renderização em andamento."}));return;}
 let body="";for await(const chunk of req){body+=chunk;if(body.length>100000){res.writeHead(413);res.end();return;}}
 let data;try{data=JSON.parse(body);}catch{res.writeHead(400);res.end(JSON.stringify({error:"Roteiro inválido."}));return;}
 if(typeof data.script!=="string"||!data.script.trim()||data.script.length>50000){res.writeHead(400);res.end(JSON.stringify({error:"Cole o roteiro antes de gerar."}));return;}
 if(data.customCuts!==undefined&&(typeof data.customCuts!=="string"||data.customCuts.length>10000)){res.writeHead(400);res.end(JSON.stringify({error:"Lista de cortes inválida."}));return;}
 if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Coloque pilula-original.mp4 na pasta videos/."}));return;}
 busy=true;
 try{
  mkdirSync(videos,{recursive:true});
  const productionStarted=Date.now();
  log("🎬 Nova produção solicitada — "+input);
  log("📋 Roteiro recebido ("+data.script.length+" caracteres)");
  if(previewSeconds>0){
   log("🧪 Modo teste: apenas os primeiros "+previewSeconds+" segundos");
   await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-ss","0","-i",input,"-t",String(previewSeconds),"-c","copy","-avoid_negative_ts","make_zero",previewInput],"Amostra curta para teste");
  }
  let source=previewSeconds>0?previewInput:input;
  if(data.customCuts?.trim()){
   writeFileSync(cutsFile,data.customCuts,"utf-8");
   await run(python,["scripts/bej-video-custom-cuts.py",source,"--output",manuallyCut,"--cuts",cutsFile],"Etapa 0/3 · Cortes personalizados por fala");
   source=manuallyCut;
  }
  await run(python,["scripts/bej-video-silences.py",source,"--output",preview],"Etapa 1/3 · Corte de silêncios");
  writeFileSync(scriptFile,data.script,"utf-8");
  await run(python,["scripts/bej-video-captions.py",preview,"--output",subtitles,"--script",scriptFile],"Etapa 2/3 · Transcrição e legendas Whisper");
  await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-i",preview,"-vf","scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1,ass=videos/.pilula-legendas.ass","-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart",temporary],"Etapa 3/3 · Renderização vertical com legendas");
  if(statSync(temporary).size===0)throw Error("Arquivo renderizado está vazio.");
  renameSync(temporary,previewSeconds>0?join(videos,"pilula-teste.mp4"):output);
  const finalFile=previewSeconds>0?join(videos,"pilula-teste.mp4"):output;
  log("🎉 Vídeo pronto: "+finalFile+" ("+(statSync(finalFile).size/1048576).toFixed(1)+" MB, "+elapsed(Date.now()-productionStarted)+")");
  res.end(JSON.stringify({ok:true,file:previewSeconds>0?"videos/pilula-teste.mp4":"videos/pilula-editado.mp4",note:"MP4 vertical com cortes personalizados solicitados, cortes de silêncio e legendas sincronizadas. Confira o resultado antes de publicar."}));
 }catch(e){log("❌ Erro na produção: "+(e instanceof Error?e.message:String(e)));res.writeHead(500);res.end(JSON.stringify({error:e instanceof Error?e.message:String(e)}));}
 finally{busy=false;rmSync(temporary,{force:true});rmSync(preview,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});rmSync(previewInput,{force:true});rmSync(cutsFile,{force:true});rmSync(manuallyCut,{force:true});}
});
server.listen(port,"127.0.0.1",()=>console.log("BEJ Video Studio local: http://127.0.0.1:"+port+(previewSeconds>0?" — MODO TESTE "+previewSeconds+"s":"")+" — mantenha este terminal aberto."));
