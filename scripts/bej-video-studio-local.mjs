import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {existsSync,mkdirSync,renameSync,rmSync,statSync,writeFileSync,readFileSync,readdirSync,createReadStream,statfsSync,copyFileSync} from "node:fs";
import {resolve,join,relative} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const videos=join(root,"videos");
let pendingReview=null;
const port=4789;
const previewSeconds=Number(process.env.BEJ_STUDIO_PREVIEW_SECONDS)||0;
function originalVideoPath(id,folder){
 const legacy=join(folder,id+".mp4");
 if(existsSync(legacy))return legacy;
 // Shorts retain their original filename contract.
 if(!id.startsWith("video-")||!existsSync(folder))return legacy;
 const files=readdirSync(folder,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(?:mov|mp4)$/i.test(e.name));
 const exact=files.find(e=>e.name.toLowerCase()===(id+".mov").toLowerCase());
 if(exact)return join(folder,exact.name);
 const prefixed=files.filter(e=>e.name.toLowerCase().startsWith(id.slice(0,43).toLowerCase()));
 if(prefixed.length===1)return join(folder,prefixed[0].name);
 if(files.length===1)return join(folder,files[0].name);
 return legacy;
}
function productionPaths(intentionId){
 const folder=join(videos,intentionId),work=join(folder,"work"),published=join(folder,"output");
 return {folder,work,published,input:originalVideoPath(intentionId,folder),
 preview:join(work,".pilula-previa.mp4"),temporary:join(work,".pilula-editado.tmp.mp4"),
 subtitles:join(work,".pilula-legendas.ass"),scriptFile:join(work,".pilula-roteiro.txt"),
 cutsFile:join(work,".pilula-cortes.txt"),manuallyCut:join(work,".pilula-cortes-aplicados.mp4"),
 cutPlan:join(work,".pilula-plano-cortes.json"),approvedFile:join(work,".pilula-cortes-aprovados.json"),
 cuesFile:join(work,".pilula-legendas-revisao.json"),draftFile:join(work,".pilula-legendas-rascunho.json"),
 reviewState:join(work,".pilula-legendas-estado.json"),
 youtubeOutput:join(published,"pilula-liberada-youtube.mp4"),
 youtubeTemporary:join(work,".pilula-liberada-youtube.tmp.mp4"),
 correctionsFile:join(work,"pilula-legendas-corrigidas.json"),output:join(work,"pilula-editado.mp4"),
 importedPreview:join(work,".pilula-imported-review.mp4"),previewInput:join(work,".pilula-amostra.mp4"),
 timelineCut:join(work,".pilula-cortes-timeline.mp4")};
}
function ensureProductionDirectories(id){
 const paths=productionPaths(id);
 mkdirSync(paths.work,{recursive:true});
 mkdirSync(paths.published,{recursive:true});
 return paths;
}
// Old productions are not moved or deleted automatically. Only recover files
// that the current processing flow needs when resuming an older review.
function recoverLegacyReview(id){
 const paths=ensureProductionDirectories(id);
 const names=[".pilula-previa.mp4",".pilula-legendas-revisao.json",".pilula-legendas-rascunho.json",
 ".pilula-legendas-estado.json",".pilula-cortes-aprovados.json","pilula-legendas-corrigidas.json","pilula-editado.mp4"];
 for(const name of names){
  const source=join(paths.folder,name),target=join(paths.work,name);
  if(!existsSync(target)&&existsSync(source)&&statSync(source).isFile())copyFileSync(source,target);
 }
}

const python=process.env.BEJ_STUDIO_PYTHON || [join(root,".venv-whisper",process.platform==="win32"?"Scripts":"bin",process.platform==="win32"?"python.exe":"python"),join(root,".venv",process.platform==="win32"?"Scripts":"bin",process.platform==="win32"?"python.exe":"python"),join(root,".venv","bin","python"),join(root,".venv","Scripts","python.exe")].find(existsSync) || (process.platform==="win32"?"python":"python3");
let busy=false;
function assTime(seconds){
 const cs=Math.round(seconds*100),h=Math.floor(cs/360000),m=Math.floor(cs%360000/6000),sec=Math.floor(cs%6000/100),cent=cs%100;
 return h+":"+String(m).padStart(2,"0")+":"+String(sec).padStart(2,"0")+"."+String(cent).padStart(2,"0");
}
function addUsagePatternOverlay(file,pattern,start,duration){
 const raw=readFileSync(file,"utf-8");
 const safe=pattern.replace(/[{}\\]/g,"").replace(/\r/g,"").split("\n").slice(0,3).map(line=>line.trim()).join("\\N");
 const style="Style: UsagePattern,Arial,48,&H00FFFFFF,&H00FFFFFF,&H001B1B1B,&H900B1730,-1,0,0,0,100,100,0,0,3,3,0,8,80,80,160,1";
 const event="Dialogue: 1,"+assTime(start)+","+assTime(start+duration)+",UsagePattern,,0,0,0,,"+safe+"\n";
 if(!raw.includes("[Events]")||!raw.includes("[V4+ Styles]"))throw Error("Formato de legendas ASS inválido.");
 writeFileSync(file,raw.replace("\n[Events]","\n"+style+"\n\n[Events]")+event,"utf-8");
}
function validateTextOverlays(data){
 const items=data.textOverlays===undefined?[]:data.textOverlays;
 if(!Array.isArray(items)||items.length>50)throw Error("Máximo de 50 frases sobrepostas.");
 return items.map((item,index)=>{
  if(!item||typeof item.text!=="string"||!item.text.trim()||item.text.length>180||/\r/.test(item.text)||
   !Number.isFinite(item.startSeconds)||item.startSeconds<0||!Number.isFinite(item.endSeconds)||item.endSeconds<=item.startSeconds||
   !Number.isFinite(item.xPercent)||item.xPercent<0||item.xPercent>100||!Number.isFinite(item.yPercent)||item.yPercent<0||item.yPercent>100||
   !/^#[0-9a-fA-F]{6}$/.test(item.backgroundColor||"")||!/^#[0-9a-fA-F]{6}$/.test(item.textColor||"")||
   !Number.isFinite(item.fontSize)||item.fontSize<20||item.fontSize>100||
   (item.fadeMs!==undefined&&(!Number.isFinite(item.fadeMs)||item.fadeMs<0||item.fadeMs>1500)))
    throw Error("Frase sobreposta inválida na posição "+(index+1));
  return {...item,text:item.text.trim()};
 });
}
function assColor(hex){return "&H00"+hex.slice(5,7)+hex.slice(3,5)+hex.slice(1,3)+"&";}
function assFilterArgument(file){
 // FFmpeg parses ':' as a filter option separator (Windows drive letters).
 // Use a relative POSIX-style path when studio and video are on the same drive.
 const relativeFile=relative(process.cwd(),file).replace(/\\/g,"/");
 if(/^[A-Za-z]:/.test(relativeFile))throw Error("Arquivo ASS em unidade diferente da pasta do BEJ Studio: "+file);
 // Quote for FFmpeg's filtergraph parser and escape characters within the path.
 const escaped=relativeFile.replace(/'/g,"'\\\\\\''").replace(/:/g,"\\\\:");
 return "ass=filename='"+escaped+"'";
}
function overlayTextWidth(line,size){
 return [...line].reduce((sum,ch)=>sum+size*(ch===" "?0.35:/[ilI.,'!]/.test(ch)?0.32:/[MW@]/.test(ch)?0.9:0.62),0);
}
function writeTextOverlaysAss(id,items,area){
 const horizontal=id.startsWith("video-"),w=horizontal?1920:1080,h=horizontal?1080:1920;
 const bottom=horizontal?10:(area?.bottomPercent??28);
 const xMin=w*.10,xMax=w*.88,yMin=h*.12,yMax=h*(1-bottom/100);
 const head="[Script Info]\nScriptType: v4.00+\nPlayResX: "+w+"\nPlayResY: "+h+"\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n";
 const style=items.map((v,i)=>"Style: Banner"+i+",Arial,"+v.fontSize+","+assColor(v.textColor)+",&H00000000&,"+assColor(v.backgroundColor)+","+assColor(v.backgroundColor)+",-1,0,0,0,100,100,0,0,3,12,0,5,0,0,0,1").join("\n");
 const events="\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"+items.map((v,i)=>{
  const lines=v.text.split("\n"),maxWidth=xMax-xMin-32,maxHeight=yMax-yMin-32;
  const measured=Math.max(1,...lines.map(line=>overlayTextWidth(line,1)));
  const size=Math.max(10,Math.min(v.fontSize,Math.floor(maxWidth/measured),Math.floor(maxHeight/(lines.length*1.35))));
  const boxWidth=Math.min(maxWidth,measured*size+24),boxHeight=lines.length*size*1.35+24;
  const desiredX=xMin+(xMax-xMin)*v.xPercent/100,desiredY=yMin+(yMax-yMin)*v.yPercent/100;
  const x=Math.round(Math.max(xMin+boxWidth/2,Math.min(xMax-boxWidth/2,desiredX)));
  const y=Math.round(Math.max(yMin+boxHeight/2,Math.min(yMax-boxHeight/2,desiredY)));
  const fade=Math.min(v.fadeMs??0,Math.floor((v.endSeconds-v.startSeconds)*500));
  const tags="{\\pos("+x+","+y+")\\q2\\fs"+size+(fade?"\\fad("+fade+","+fade+")":"")+"}";
  const safe=lines.map(line=>line.replace(/[{}\\\\]/g,"")).join("\\N");
  return "Dialogue: 0,"+assTime(v.startSeconds)+","+assTime(v.endSeconds)+",Banner"+i+",,0,0,0,,"+tags+safe;
 }).join("\n")+"\n";
 const file=join(productionPaths(id).work,".pilula-frases.ass");
 writeFileSync(file,head+style+events,"utf-8");
 return file;
}
function validateImageOverlays(data){
 const items=data.imageOverlays===undefined?[]:data.imageOverlays;
 if(!Array.isArray(items)||items.length>20)throw Error("Máximo de 20 mídias por vídeo.");
 if(items.length&&!intentionFolder.test(data.intentionId||""))throw Error("ID da intenção inválido para renderizar imagens.");
 return items.map((item,index)=>{
  if(!item||typeof item.filename!=="string"||!imageFilename.test(item.filename)||
     !Number.isFinite(item.startSeconds)||item.startSeconds<0||
     !Number.isFinite(item.durationSeconds)||item.durationSeconds<=0||item.durationSeconds>600||
     !["top","center","bottom"].includes(item.position)||
     !Number.isFinite(item.widthPercent)||item.widthPercent<10||item.widthPercent>100||
     (item.layout!==undefined&&!["overlay","split","element"].includes(item.layout))||
      (item.layout==="element"&&(!/\.png$/i.test(item.filename)||!Number.isFinite(item.elementX)||item.elementX<0||item.elementX>100||!Number.isFinite(item.elementY)||item.elementY<0||item.elementY>100||!Number.isFinite(item.elementScale)||item.elementScale<5||item.elementScale>200||!Number.isFinite(item.elementOpacity)||item.elementOpacity<0||item.elementOpacity>100))||
     (item.blurBackground!==undefined&&typeof item.blurBackground!=="boolean")||
      (item.blurIntensity!==undefined&&(!Number.isInteger(item.blurIntensity)||item.blurIntensity<0||item.blurIntensity>100))||
      (item.protectFromSilenceCuts!==undefined&&typeof item.protectFromSilenceCuts!=="boolean")||
     (item.layout==="split"&&(!Number.isFinite(item.splitPercent)||item.splitPercent<20||item.splitPercent>80||!["top","bottom","left","right"].includes(item.splitPosition))))
   throw Error("Configuração inválida para imagem "+(index+1)+".");
  const file=join(videos,data.intentionId,item.filename);
  if(!existsSync(file)||!statSync(file).isFile())throw Error("Imagem não encontrada: "+data.intentionId+"/"+item.filename);
  if(statSync(file).size>(/\.(mp4|mov)$/i.test(item.filename)?500:20)*1024*1024)throw Error("Mídia excede o tamanho permitido: "+item.filename);
  return {...item,file};
 });
}
function validateTimelineCuts(value){
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>30)throw Error("Máximo de 30 cortes na linha do tempo.");
 const cuts=value.map((cut,i)=>{
  if(!cut||!Number.isFinite(cut.startSeconds)||!Number.isFinite(cut.endSeconds)||cut.startSeconds<0||cut.endSeconds<=cut.startSeconds)
   throw Error("Intervalo inválido no corte "+(i+1)+".");
  return {startSeconds:cut.startSeconds,endSeconds:cut.endSeconds};
 }).sort((a,b)=>a.startSeconds-b.startSeconds);
 if(cuts.some((cut,i)=>i>0&&cut.startSeconds<cuts[i-1].endSeconds))throw Error("Cortes sobrepostos não são permitidos.");
 return cuts;
}
function validateFinalManualCuts(value){
 if(!Array.isArray(value)||value.length===0||value.length>100)throw Error("Informe entre 1 e 100 cortes manuais finais.");
 const ordered=value.map((cut,i)=>{
  if(!cut||!Number.isFinite(cut.startSeconds)||!Number.isFinite(cut.endSeconds)||cut.startSeconds<0||cut.endSeconds<=cut.startSeconds)
   throw Error("Intervalo inválido no corte final "+(i+1)+".");
  return {startSeconds:cut.startSeconds,endSeconds:cut.endSeconds};
 }).sort((a,b)=>a.startSeconds-b.startSeconds);
 const merged=[];
 for(const cut of ordered){
  const last=merged.at(-1);
  if(last&&cut.startSeconds<=last.endSeconds)last.endSeconds=Math.max(last.endSeconds,cut.endSeconds);
  else merged.push({...cut});
 }
 return merged;
}
async function publishYoutubeVideo(intentionId,finalManualCuts){
 if(previewSeconds>0)return null;
 const paths=ensureProductionDirectories(intentionId);
 const cuts=finalManualCuts?.length?validateFinalManualCuts(finalManualCuts):[];
 if(!existsSync(paths.output))throw Error("pilula-editado.mp4 não encontrado para liberar ao YouTube.");
 const started=Date.now();
 rmSync(paths.youtubeTemporary,{force:true});
 try{
  if(cuts.length){
   const duration=await videoDuration(paths.output);
   if(cuts.some(c=>c.endSeconds>duration+0.001))throw Error("Corte final fora da duração de pilula-editado.mp4 ("+duration.toFixed(3)+"s).");
   await applyTimelineCuts(paths.output,paths.youtubeTemporary,cuts,duration);
  }else copyFileSync(paths.output,paths.youtubeTemporary);
  await assertVideoStream(paths.youtubeTemporary,"Vídeo liberado para YouTube");
  rmSync(paths.youtubeOutput,{force:true});
  renameSync(paths.youtubeTemporary,paths.youtubeOutput);
  log("🎉 Vídeo liberado para YouTube: "+paths.youtubeOutput+" ("+cuts.length+" cortes, "+elapsed(Date.now()-started)+")");
  return {file:"videos/"+intentionId+"/output/pilula-liberada-youtube.mp4",duration:elapsed(Date.now()-started),cutCount:cuts.length};
 }finally{rmSync(paths.youtubeTemporary,{force:true});}
}
function mapTime(t,cuts){
 let removed=0;
 for(const cut of cuts){
  if(t>=cut.endSeconds)removed+=cut.endSeconds-cut.startSeconds;
  else if(t>cut.startSeconds)return cut.startSeconds-removed;
  else break;
 }
 return t-removed;
}
function remapSubtitleCues(cues,cuts){
 if(!cuts.length)return cues;
 return cues.flatMap(cue=>{
  let intervals=[{start:cue.start,end:cue.end}];
  for(const cut of cuts)intervals=intervals.flatMap(p=>p.end<=cut.startSeconds||p.start>=cut.endSeconds?[p]:[
   ...(p.start<cut.startSeconds?[{start:p.start,end:cut.startSeconds}]:[]),
   ...(p.end>cut.endSeconds?[{start:cut.endSeconds,end:p.end}]:[])
  ]);
  return intervals.filter(p=>p.end-p.start>=0.05).map(p=>({start:mapTime(p.start,cuts),end:mapTime(p.end,cuts),text:cue.text,...(cue.simultaneousText?{simultaneousText:cue.simultaneousText}:{}),...(cue.position?{position:cue.position}:{}),...(cue.reverseStyle!==undefined?{reverseStyle:cue.reverseStyle}:{}),...(cue.reverseBackgroundColor?{reverseBackgroundColor:cue.reverseBackgroundColor}:{}),...(cue.uppercase!==undefined?{uppercase:cue.uppercase}:{}),...(cue.fontSize!==undefined?{fontSize:cue.fontSize}:{})}));
 });
}
function remapImages(images,cuts){
 return images.flatMap(image=>{
  let intervals=[{start:image.startSeconds,end:image.startSeconds+image.durationSeconds}];
  for(const cut of cuts)intervals=intervals.flatMap(p=>p.end<=cut.startSeconds||p.start>=cut.endSeconds?[p]:[
   ...(p.start<cut.startSeconds?[{start:p.start,end:cut.startSeconds}]:[]),
   ...(p.end>cut.endSeconds?[{start:cut.endSeconds,end:p.end}]:[])
  ]);
  return intervals.filter(p=>p.end-p.start>0.01).map(p=>({...image,startSeconds:mapTime(p.start,cuts),durationSeconds:p.end-p.start}));
 });
}
async function applyTimelineCuts(source,destination,cuts,duration){
 const keep=[];let cursor=0;
 for(const cut of cuts){if(cut.startSeconds>cursor+0.01)keep.push([cursor,cut.startSeconds]);cursor=cut.endSeconds;}
 if(duration>cursor+0.01)keep.push([cursor,duration]);
 if(!keep.length)throw Error("Os cortes removeriam todo o vídeo.");
 // Trim both tracks using the same intervals so audio and video stay synchronized.
 const filters=[];
 keep.forEach(([start,end],i)=>{
  filters.push("[0:v]trim=start="+start+":end="+end+",setpts=PTS-STARTPTS[v"+i+"]");
  filters.push("[0:a]atrim=start="+start+":end="+end+",asetpts=PTS-STARTPTS[a"+i+"]");
 });
 filters.push(keep.map((_,i)=>"[v"+i+"][a"+i+"]").join("")+"concat=n="+keep.length+":v=1:a=1[v][a]");
 await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin","-i",source,"-filter_complex",filters.join(";"),"-map","[v]","-map","[a]","-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k",destination],"Cortes manuais na linha do tempo editada");
}
async function finalSilence(source,destination,settings,id,skipSilenceCuts=false,protectedOverlays=[]){
 if(id.startsWith("video-")&&skipSilenceCuts){copyFileSync(source,destination);log("⏭️ Corte automático de silêncios desativado nesta produção 16:9");return []; }
 const folder=productionPaths(id).work,report=join(folder,".pilula-final-silence.cuts.json"),temp=join(folder,".pilula-final-silence.tmp.mp4");
 rmSync(temp,{force:true});rmSync(report,{force:true});
 try{
  const rangesFile=join(folder,".pilula-protected-broll.json");
  const protectedRanges=protectedOverlays.filter(item=>item.protectFromSilenceCuts!==false).map(item=>({start:item.startSeconds,end:item.startSeconds+item.durationSeconds}));
  try{
   const args=["scripts/bej-video-silences.py",source,"--output",temp,"--report",report,"--min-silence",String(settings.minSilence),"--min-cut",String(settings.minCut),"--margin",String(settings.margin)];
   if(protectedRanges.length){writeFileSync(rangesFile,JSON.stringify(protectedRanges),"utf-8");args.push("--protected-ranges",rangesFile);log("🛡️ Protegendo "+protectedRanges.length+" intervalo(s) de B-roll");}
   await run(python,args,"Corte final de silêncios");
  }finally{rmSync(rangesFile,{force:true});}
  const cuts=JSON.parse(readFileSync(report,"utf-8")).proposed_cuts.map(c=>({startSeconds:c.start,endSeconds:c.end}));
  if(existsSync(temp))renameSync(temp,destination);else copyFileSync(source,destination);
  await assertVideoStream(destination,"Cortes finais de silêncio");
  return cuts;
 }finally{rmSync(temp,{force:true});}
}
function remapUsage(start,duration,cuts){
 const end=start+duration,remaining=duration-cuts.reduce((n,c)=>n+Math.max(0,Math.min(end,c.endSeconds)-Math.max(start,c.startSeconds)),0);
 if(remaining<=0.01)throw Error("O padrão de uso seria removido pelos silêncios.");
 return {start:mapTime(start,cuts),duration:remaining};
}
function traditionalBrollCaptionArgs(overlays=[]){
 const ranges=overlays.filter(item=>item.layout!=="split"&&item.layout!=="element").map(item=>[item.startSeconds,item.startSeconds+item.durationSeconds]);
 return ranges.length?["--hide-captions-ranges",JSON.stringify(ranges)]:[];
}
function safeCaptionArgs(id,area){
 if(id.startsWith("video-")||area===undefined||area===null||area.preset==="legacy")return [];
 if(!area||typeof area!=="object"||!["universal","youtube","tiktok","instagram","custom"].includes(area.preset)||!Number.isFinite(area.bottomPercent)||area.bottomPercent<10||area.bottomPercent>40)throw Error("Área segura das legendas inválida.");
 return ["--safe-bottom-percent",String(area.bottomPercent)];
}
async function renderIntermediates(x){
 const {id,preview,subtitles,scriptFile,cues,overlays,textOverlays=[],pattern,patternStart,patternDuration,customCuts,timelineCuts,silence,skipSilenceCuts,approvedFile,cutsFile,manuallyCut,timelineCut,temporary,subtitleSafeArea}=x;
 const folder=productionPaths(id).work,first=join(folder,"pilula-intermediario-01.mp4"),second=join(folder,"pilula-intermediario-02.mp4"),silenced=join(folder,".pilula-final-base.mp4");
 const corrections=productionPaths(id).correctionsFile;
 writeFileSync(corrections,JSON.stringify(cues,null,2)+"\n","utf-8");
 await run(python,["scripts/bej-video-captions.py",preview,"--output",subtitles,"--script",scriptFile,"--cues-input",corrections,...safeCaptionArgs(id,subtitleSafeArea),...traditionalBrollCaptionArgs(overlays)],"Legendas revisadas");
 if(pattern?.trim())addUsagePatternOverlay(subtitles,pattern.trim(),patternStart,patternDuration);
 await run("ffmpeg",[...imageRenderArgs(preview,overlays,id),...(id.startsWith("video-")?["-t",String(await videoDuration(preview))]:[]),temporary],"Intermediário 1 · B-roll e legendas");
 await assertVideoStream(temporary,"Intermediário 1");
 rmSync(first,{force:true});renameSync(temporary,first);
 let source=first;
 if(customCuts?.trim()){
  if(!existsSync(approvedFile))throw Error("Cortes personalizados precisam de aprovação antes de renderizar.");
  writeFileSync(cutsFile,customCuts,"utf-8");
  await run(python,["scripts/bej-video-custom-cuts.py",source,"--output",manuallyCut,"--cuts",cutsFile,"--approved",approvedFile],"Cortes personalizados do intermediário");
  source=manuallyCut;
 }
 if(timelineCuts.length){
  const duration=await videoDuration(source);
  if(timelineCuts.some(c=>c.endSeconds>duration+0.01))throw Error("Tesoura fora da duração do intermediário.");
  await applyTimelineCuts(source,timelineCut,timelineCuts,duration);source=timelineCut;
 }
 rmSync(second,{force:true});copyFileSync(source,second);
 await assertVideoStream(second,"Intermediário 2");
 await finalSilence(second,silenced,silence,id,skipSilenceCuts,remapImages(overlays,timelineCuts));
 if(textOverlays.length){
  const finalDuration=await videoDuration(silenced);
  for(const item of textOverlays){
   if(item.startSeconds>=finalDuration||item.endSeconds>finalDuration+0.1)throw Error("Frase sobreposta fora da duração final ("+finalDuration.toFixed(2)+"s). Ajuste início e fim após os cortes de silêncio.");
  }
 }
 const overlayAss=textOverlays.length?writeTextOverlaysAss(id,textOverlays,subtitleSafeArea):null;
 if(overlayAss){
  log("📝 Frases sobrepostas: "+textOverlays.length+" | arquivo ASS: "+overlayAss);
  for(const item of textOverlays)log("📝 "+assTime(item.startSeconds)+" → "+assTime(item.endSeconds)+" | "+item.text.replace(/\\n/g," / "));
 }
 await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin","-i",silenced,...(overlayAss?["-vf",assFilterArgument(overlayAss)]:[]),"-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart",temporary],"Renderização final");
 await assertVideoStream(temporary,"MP4 final");
}
async function applyFinalTextOverlays(id,source,destination,items,area,label){
 const overlays=validateTextOverlays({textOverlays:items});
 if(!overlays.length){copyFileSync(source,destination);return;}
 const duration=await videoDuration(source);
 for(const item of overlays){
  if(item.startSeconds>=duration||item.endSeconds>duration+0.1)
   throw Error("Frase sobreposta fora da duração final ("+duration.toFixed(2)+"s). Ajuste início e fim após os cortes.");
 }
 const assFile=writeTextOverlaysAss(id,overlays,area);
 log("📝 Aplicando "+overlays.length+" frase(s) sobreposta(s) ao vídeo final: "+assFile);
 await run("ffmpeg",["-hide_banner","-loglevel","error","-y","-nostdin","-i",source,"-vf",assFilterArgument(assFile),"-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart",destination],label);
 await assertVideoStream(destination,label);
}
async function videoDuration(file){
 return Number((await new Promise((ok,fail)=>{
  const p=spawn("ffprobe",["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",file]);
  let out="";p.stdout.on("data",d=>out+=d);p.on("error",fail);
  p.on("close",code=>code===0?ok(out):fail(Error("ffprobe falhou")));
 })).trim());
}
async function assertVideoStream(file,label){
 const streams=await new Promise((ok,fail)=>{
  const p=spawn("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_type","-of","csv=p=0",file]);
  let out="";let err="";
  p.stdout.on("data",d=>out+=d);
  p.stderr.on("data",d=>err+=d);
  p.on("error",fail);
  p.on("close",code=>code===0?ok(out):fail(Error("FFprobe falhou ao validar "+label+": "+err.trim())));
 });
 if(!streams.split(/\r?\n/).some(line=>line.trim()==="video")){
  throw Error(label+" não contém faixa de vídeo. Processamento interrompido para evitar gerar MP4 somente com áudio.");
 }
}
function imageRenderArgs(source,overlays,intentionId){
 const args=["-hide_banner","-loglevel","error","-y","-nostdin","-i",source];
 const horizontal=intentionId.startsWith("video-");
 const canvasW=horizontal?1920:1080,canvasH=horizontal?1080:1920;
 const base="scale="+canvasW+":"+canvasH+":force_original_aspect_ratio=decrease,pad="+canvasW+":"+canvasH+":(ow-iw)/2:(oh-ih)/2,setsar=1";
 const captions="ass=videos/"+intentionId+"/work/.pilula-legendas.ass";
 if(overlays.length===0){
  args.push("-vf",base+","+captions,"-map","0:v:0");
 }else{
  // Composite first, then burn subtitles so split-screen panels cannot hide them.
  const filters=["[0:v]"+base+",format=yuv420p[v0]"];
  let current="v0";
  for(let i=0;i<overlays.length;i++){
   const item=overlays[i],video=/\.(mp4|mov)$/i.test(item.filename);
   if(video)args.push("-stream_loop","-1");
   args.push("-i",item.file);
   const end=item.startSeconds+item.durationSeconds;
   const enabled="between(t,"+item.startSeconds+","+end+")";
   if(item.layout==="element"){
    // 100% scale means 20% of output width, independent of PNG source resolution.
    const width=Math.max(2,Math.round(canvasW*0.2*item.elementScale/100/2)*2);
    const opacity=(item.elementOpacity/100).toFixed(3);
    filters.push("["+(i+1)+":v]format=rgba,scale="+width+":-2:flags=lanczos,format=rgba,colorchannelmixer=aa="+opacity+",setsar=1[el"+i+"]");
    const x="max(0,min(W-w,W*"+(item.elementX/100).toFixed(4)+"-w/2))";
    const y="max(0,min(H-h,H*"+(item.elementY/100).toFixed(4)+"-h/2))";
    filters.push("["+current+"][el"+i+"]overlay=x='"+x+"':y='"+y+"':enable='"+enabled+"':eof_action=repeat:shortest=0[oe"+i+"]");
    current="oe"+i;
    continue;
   }
   if(item.layout==="split"){
    if(horizontal){
     const mediaWidth=Math.round(canvasW*item.splitPercent/100/2)*2;
     const presenterWidth=canvasW-mediaWidth;
     const mediaX=item.splitPosition==="right"?presenterWidth:0;
     const presenterX=item.splitPosition==="right"?0:mediaWidth;
     // Preserve all details of a vertical screen recording by fitting inside its panel.
     filters.push("[0:v]scale="+presenterWidth+":"+canvasH+":force_original_aspect_ratio=increase,crop="+presenterWidth+":"+canvasH+",setsar=1,format=yuva420p[p"+i+"]");
     filters.push("["+current+"][p"+i+"]overlay=x="+presenterX+":y=0:enable='"+enabled+"':eof_action=pass:shortest=0[sp"+i+"]");
     filters.push("["+(i+1)+":v]scale="+mediaWidth+":"+canvasH+":force_original_aspect_ratio=decrease,pad="+mediaWidth+":"+canvasH+":(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuva420p[m"+i+"]");
     filters.push("[sp"+i+"][m"+i+"]overlay=x="+mediaX+":y=0:enable='"+enabled+"':eof_action=repeat:shortest=0[sm"+i+"]");
     current="sm"+i;
     continue;
    }
    const mediaHeight=Math.round(1920*item.splitPercent/100/2)*2;
    const presenterHeight=1920-mediaHeight;
    const mediaY=item.splitPosition==="top"?0:presenterHeight;
    const presenterY=item.splitPosition==="top"?mediaHeight:0;
    // Reframe the speaker in their panel, instead of squeezing the full original frame.
    filters.push("[0:v]scale=1080:"+presenterHeight+":force_original_aspect_ratio=increase,crop=1080:"+presenterHeight+",setsar=1,format=yuva420p[p"+i+"]");
    filters.push("["+current+"][p"+i+"]overlay=x=0:y="+presenterY+":enable='"+enabled+"':eof_action=pass:shortest=0[sp"+i+"]");
    filters.push("["+(i+1)+":v]scale=1080:"+mediaHeight+":force_original_aspect_ratio=increase,crop=1080:"+mediaHeight+",setsar=1,format=yuva420p[m"+i+"]");
    filters.push("[sp"+i+"][m"+i+"]overlay=x=0:y="+mediaY+":enable='"+enabled+"':eof_action=repeat:shortest=0[sm"+i+"]");
    current="sm"+i;
   }else{
    const width=Math.round(canvasW*item.widthPercent/100/2)*2;
    if(item.widthPercent<100&&item.blurBackground!==false&&(item.blurIntensity??65)>0){
     // Blur the presenter only while this B-roll is visible. Keep the
     // foreground media sharp and restore the original frame afterward.
     filters.push("["+current+"]split=2[clear"+i+"][blurSource"+i+"]");
     const intensity=item.blurIntensity??65;
      const lumaRadius=Math.max(1,Math.round(intensity*14/65));
      const chromaRadius=Math.max(1,Math.round(intensity*7/65));
      filters.push("[blurSource"+i+"]boxblur=luma_radius="+lumaRadius+":luma_power=2:chroma_radius="+chromaRadius+":chroma_power=1[blur"+i+"]");
     filters.push("[clear"+i+"][blur"+i+"]overlay=x=0:y=0:enable='"+enabled+"':eof_action=pass[bg"+i+"]");
     current="bg"+i;
    }
    filters.push("["+(i+1)+":v]"+(horizontal?"scale="+width+":"+canvasH+":force_original_aspect_ratio=decrease:flags=fast_bilinear":"scale="+width+":-2:flags=fast_bilinear")+",format=yuva420p,setsar=1[img"+i+"]");
    const y=item.position==="top"?"80":item.position==="bottom"?"H-h-100":"(H-h)/2";
    filters.push("["+current+"][img"+i+"]overlay=x=(W-w)/2:y="+y+":enable='"+enabled+"':eof_action=repeat:shortest=0[ov"+i+"]");
    current="ov"+i;
   }
  }
  filters.push("["+current+"]"+captions+",format=yuv420p[final]");
  args.push("-filter_complex",filters.join(";"),"-map","[final]");
 }
 args.push("-map","0:a?","-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart");
 return args;
}
const startedAt=()=>new Date().toLocaleTimeString("pt-BR");
const elapsed=ms=>{const n=Math.max(0,Math.floor(ms/1000));return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(x=>String(x).padStart(2,"0")).join(":");};
function printTimingReport(stages,totalMs){
 console.log("\n========== BEJ VIDEO STUDIO — TEMPOS ==========");
 console.log("Etapa".padEnd(53)+"Tempo");
 console.log("-".repeat(61));
 for(const stage of stages)console.log(stage.label.padEnd(53)+elapsed(stage.ms));
 console.log("-".repeat(61));
 console.log("TEMPO TOTAL DO FLUXO".padEnd(53)+elapsed(totalMs));
 console.log("===============================================\n");
}
function log(message){console.log("["+startedAt()+"] "+message);}

// Timing history stays local to this computer and is never committed to Git.
const timingHistoryFile=join(videos,".bej-studio-timings.json");
function loadTimingHistory(){
 try{
  const data=JSON.parse(readFileSync(timingHistoryFile,"utf-8"));
  return data&&typeof data==="object"&&!Array.isArray(data)?data:{};
 }catch{return {};}
}
const timingHistory=loadTimingHistory();
const lastExecutionFile=join(videos,".last-execution.json");
function saveLastExecution(intentionId,stages,status="running"){
 try{
  mkdirSync(videos,{recursive:true});
  const snapshot={schemaVersion:1,updatedAt:new Date().toISOString(),intentionId,status,stages:stages.map(({label,ms,videoSeconds})=>({label,ms,...(Number.isFinite(videoSeconds)?{videoSeconds}:{})})),totalMs:stages.reduce((sum,stage)=>sum+stage.ms,0)};
  const temporaryFile=lastExecutionFile+".tmp";
  writeFileSync(temporaryFile,JSON.stringify(snapshot,null,2)+"\n","utf-8");
  renameSync(temporaryFile,lastExecutionFile);
 }catch(error){log("⚠ Não foi possível salvar última execução: "+error.message);}
}
function lastExecutionEstimate(label,videoSeconds){
 try{
  const data=JSON.parse(readFileSync(lastExecutionFile,"utf-8"));
  const key=stageKey(label);
  const stages=Array.isArray(data.stages)?data.stages:[];
  const last=[...stages].reverse().find(stage=>stageKey(stage.label)===key&&key&&Number.isFinite(stage.ms)&&stage.ms>0);
  if(!last)return null;
  const ms=Number.isFinite(last.videoSeconds)&&last.videoSeconds>0&&Number.isFinite(videoSeconds)&&videoSeconds>0
    ?Math.round(last.ms*videoSeconds/last.videoSeconds):last.ms;
  return {ms:Math.max(1000,ms),samples:1,source:"última execução"};
 }catch{return null;}
}

function stageKey(label){
 if(label.includes("1/3"))return "silences";
 if(label.includes("2/3"))return "whisper";
 if(label.includes("3/3")||label.includes("Renderização com legendas revisadas"))return "render";
 if(label.includes("0/3"))return "customCuts";
 if(label.includes("Análise de cortes"))return "cutReview";
 if(label.includes("linha do tempo"))return "timelineCuts";
 return null;
}
function stageEstimate(label,videoSeconds){
 const key=stageKey(label),samples=key?timingHistory[key]:null;
 if(!key||!Array.isArray(samples)||!samples.length)return null;
 const valid=samples.filter(x=>Number.isFinite(x.durationSeconds)&&x.durationSeconds>0&&Number.isFinite(x.ms)&&x.ms>0).slice(-20);
 if(!valid.length)return null;
 const rates=valid.map(x=>x.ms/x.durationSeconds).sort((a,b)=>a-b);
 const median=rates[Math.floor(rates.length/2)];
 const ms=Math.max(1000,Math.round(median*Math.max(1,videoSeconds)));
 return {ms,samples:valid.length};
}
function recordStage(label,ms,videoSeconds){
 const key=stageKey(label);
 if(!key||!Number.isFinite(videoSeconds)||videoSeconds<=0||!Number.isFinite(ms)||ms<=0)return;
 const samples=Array.isArray(timingHistory[key])?timingHistory[key]:[];
 timingHistory[key]=[...samples,{durationSeconds:videoSeconds,ms}].slice(-20);
 try{mkdirSync(videos,{recursive:true});writeFileSync(timingHistoryFile,JSON.stringify(timingHistory,null,2)+"\\n","utf-8");}
 catch(error){log("⚠ Não foi possível salvar histórico de tempos: "+error.message);}
}
function describeEstimate(label,videoSeconds){
 const estimate=stageEstimate(label,videoSeconds)||lastExecutionEstimate(label,videoSeconds);
 if(estimate)log("🔮 "+label+" — previsão ~"+elapsed(estimate.ms)+" (base: "+(estimate.source||estimate.samples+" execução(ões) anteriores")+")");
 else log("🔮 "+label+" — sem histórico suficiente; medindo esta execução para estimativas futuras");
 return estimate;
}

function run(command,args,label,estimate=null){
 return new Promise((ok,fail)=>{
  const started=Date.now();
  log("▶ "+label+" — iniciando");
  const p=spawn(command,args,{cwd:root,stdio:["ignore","pipe","pipe"]});
  let err="";
  let lastProgress="";
  p.stderr.on("data",d=>{
   const chunk=d.toString();
   err=(err+chunk).slice(-4000);
   // FFmpeg progress is emitted as key/value lines when -progress is enabled.
   const time=[...chunk.matchAll(/out_time=(\d\d:\d\d:\d\d\.\d+)/g)].at(-1);
   const speed=[...chunk.matchAll(/speed=([^\s]+)/g)].at(-1);
   if(time)lastProgress=" | vídeo "+time[1]+(speed?" | velocidade "+speed[1]:"");
  });
  const heartbeat=setInterval(()=>{
   const spent=Date.now()-started;
   const remaining=estimate?" | restante estimado "+(spent>=estimate.ms?"acima da previsão":elapsed(estimate.ms-spent)):" | calculando estimativa (sem histórico desta etapa)";
   log("⏳ "+label+" — em andamento há "+elapsed(spent)+remaining+lastProgress+" (PID "+p.pid+")");
  },15000);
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
const imageFilename=/^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._ -]{0,199}\.(?:png|jpe?g|mp4|mov)$/iu;
const intentionFolder=/^[a-z0-9][a-z0-9-]{0,199}$/i;
function listImages(intentionId){
 const folder=join(videos,intentionId);
 if(!existsSync(folder)||!statSync(folder).isDirectory())return [];
 return readdirSync(folder,{withFileTypes:true}).filter(entry=>entry.isFile()&&imageFilename.test(entry.name)&&join(folder,entry.name)!==originalVideoPath(intentionId,folder)&&!/^pilula-(?:intermediario|editado|teste|liberada-youtube)/i.test(entry.name)&&!/^\.pilula-/i.test(entry.name)).map(entry=>({name:entry.name})).sort((a,b)=>a.name.localeCompare(b.name));
}
const DISK_MULTIPLIER=5;
async function commandAvailable(command,args=["-version"]){
 return new Promise(ok=>{
  const p=spawn(command,args,{stdio:"ignore"});
  p.on("error",()=>ok(false));p.on("close",code=>ok(code===0));
 });
}
async function environmentCheck(id){
 const checks=[];
 const add=(key,status,message)=>checks.push({key,status,message});
 const paths=productionPaths(id);
 const folderOk=existsSync(paths.folder)&&statSync(paths.folder).isDirectory();
 add("folder",folderOk?"ok":"error",folderOk?"Pasta encontrada: videos/"+id:"Pasta ausente: videos/"+id+"/");
 const fileOk=folderOk&&existsSync(paths.input)&&statSync(paths.input).isFile()&&statSync(paths.input).size>0;
 add("video",fileOk?"ok":"error",fileOk?"Vídeo original encontrado: "+paths.input.split(/[\\/]/).pop():"Vídeo original ausente ou vazio na pasta videos/"+id+"/");
 const [ffmpegOk,ffprobeOk,pythonOk]=await Promise.all([commandAvailable("ffmpeg"),commandAvailable("ffprobe"),commandAvailable(python,["--version"])]);
 add("ffmpeg",ffmpegOk?"ok":"error",ffmpegOk?"FFmpeg disponível":"FFmpeg não encontrado no PATH");
 add("ffprobe",ffprobeOk?"ok":"error",ffprobeOk?"FFprobe disponível":"FFprobe não encontrado no PATH");
 add("python",pythonOk?"ok":"error",pythonOk?"Python disponível":"Python não encontrado: "+python);
 if(fileOk&&ffprobeOk){
  const probe=async args=>new Promise(ok=>{
   const p=spawn("ffprobe",["-v","error",...args,paths.input]);let out="";
   p.stdout.on("data",v=>out+=v);p.on("error",()=>ok(false));p.on("close",code=>ok(code===0&&out.trim().length>0));
  });
  const [videoOk,audioOk]=await Promise.all([
   probe(["-select_streams","v:0","-show_entries","stream=codec_type","-of","csv=p=0"]),
   probe(["-select_streams","a:0","-show_entries","stream=codec_type","-of","csv=p=0"])
  ]);
  add("videoStream",videoOk?"ok":"error",videoOk?"Faixa de vídeo válida":"Vídeo sem faixa de vídeo válida");
  add("audioStream",audioOk?"ok":"error",audioOk?"Faixa de áudio encontrada":"Vídeo sem faixa de áudio");
 }
 if(folderOk){
  const test=join(paths.folder,".bej-environment-check-"+process.pid+"-"+Date.now());
  try{writeFileSync(test,"ok",{flag:"wx"});add("write","ok","Permissão de escrita confirmada");}
  catch{add("write","error","Sem permissão de escrita na pasta da intenção");}
  finally{rmSync(test,{force:true});}
 }
 let disk=null;
 if(fileOk){
  try{
   const fs=statfsSync(paths.folder,{bigint:true});
   const available=Number(fs.bavail*fs.bsize),required=statSync(paths.input).size*DISK_MULTIPLIER;
   disk={available,required,multiplier:DISK_MULTIPLIER};
   const fmt=n=>(n/1073741824).toFixed(2)+" GB";
   const status=available<required*0.5?"error":available<required?"warning":"ok";
   add("disk",status,"Disco: "+fmt(available)+" livres; reserva recomendada "+fmt(required)+" (5x vídeo original)."+(status==="error"?" Espaço insuficiente para processar.":status==="warning"?" Atenção: abaixo da reserva recomendada.":""));
  }catch{add("disk","warning","Não foi possível consultar o espaço livre. Confira manualmente antes de renderizar.");}
 }
 add("busy",busy?"warning":"ok",busy?"Já existe processamento em andamento":"Nenhum processamento em andamento");
 return {ok:!checks.some(c=>c.status==="error"),checks,disk};
}
const server=createServer(async(req,res)=>{
 const origin=req.headers.origin;
 if(origin&&allowed.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setHeader("Vary","Origin");}
 res.setHeader("Content-Type","application/json; charset=utf-8");
 if(req.method==="OPTIONS"){res.writeHead(origin&&allowed.has(origin)?204:403);res.end();return;}
 if(req.method==="GET"&&(!origin||allowed.has(origin))){
  const url=new URL(req.url||"/","http://127.0.0.1:"+port);
  if(url.pathname==="/environment-check"){
   const id=url.searchParams.get("intentionId")||"";
   if(!intentionFolder.test(id)){res.writeHead(400);res.end(JSON.stringify({error:"ID da intenção inválido."}));return;}
   try{res.end(JSON.stringify(await environmentCheck(id)));}
   catch(e){res.writeHead(500);res.end(JSON.stringify({error:"Falha no diagnóstico: "+e.message}));}
   return;
  }
  if(url.pathname==="/subtitle-corrections"){
   const id=url.searchParams.get("intentionId")||"";
   if(!intentionFolder.test(id)){res.writeHead(400);res.end(JSON.stringify({error:"Intenção inválida."}));return;}
   recoverLegacyReview(id);
   const paths=productionPaths(id);
   const file=existsSync(paths.draftFile)?paths.draftFile:paths.correctionsFile;
   if(!existsSync(file)){res.writeHead(404);res.end(JSON.stringify({error:"Nenhuma legenda corrigida encontrada."}));return;}
   res.end(JSON.stringify({ok:true,cues:JSON.parse(readFileSync(file,"utf-8"))}));
   return;
  }
  if(url.pathname==="/intermediate-videos"){
   const id=url.searchParams.get("intentionId")||"";
   if(!intentionFolder.test(id)){res.writeHead(400);res.end(JSON.stringify({error:"Intenção inválida."}));return;}
   const folder=productionPaths(id).work;
   res.end(JSON.stringify({ok:true,videos:[1,2].map(n=>({stage:n,file:"videos/"+id+"/work/pilula-intermediario-0"+n+".mp4",exists:existsSync(join(folder,"pilula-intermediario-0"+n+".mp4"))}))}));
   return;
  }
  if(url.pathname==="/subtitle-review"){
   const id=url.searchParams.get("intentionId")||"";
   if(!intentionFolder.test(id)){res.writeHead(400);res.end(JSON.stringify({error:"Intenção inválida."}));return;}
   recoverLegacyReview(id);
   const paths=productionPaths(id);
   if(!existsSync(paths.reviewState)||!existsSync(paths.preview)||!existsSync(paths.cuesFile)){
    res.writeHead(404);res.end(JSON.stringify({error:"Nenhuma revisão pendente para esta intenção."}));return;
   }
   const original=JSON.parse(readFileSync(paths.cuesFile,"utf-8"));
   const savedFile=existsSync(paths.draftFile)?paths.draftFile:existsSync(paths.correctionsFile)?paths.correctionsFile:null;
   let cues=original,recovered=false,incompatible=false;
   if(savedFile){
    try{
     const saved=JSON.parse(readFileSync(savedFile,"utf-8"));
     const compatible=Array.isArray(saved)&&saved.length===original.length&&saved.every((cue,i)=>Number.isFinite(cue.start)&&Number.isFinite(cue.end)&&typeof cue.text==="string"&&Math.abs(cue.start-original[i].start)<0.15&&Math.abs(cue.end-original[i].end)<0.15);
     if(compatible){cues=saved;recovered=true;}else incompatible=true;
    }catch{incompatible=true;}
   }
   res.end(JSON.stringify({ok:true,cues,recovered,incompatible,previewUrl:"/subtitle-preview/"+id}));
   return;
  }
  if(url.pathname.startsWith("/subtitle-preview/")||url.pathname.startsWith("/imported-preview/")){
   const imported=url.pathname.startsWith("/imported-preview/");
   const id=url.pathname.slice(imported?"/imported-preview/".length:"/subtitle-preview/".length);
   if(!intentionFolder.test(id)){res.writeHead(400);res.end();return;}
   const file=productionPaths(id)[imported?"importedPreview":"preview"];
   if(!existsSync(file)){res.writeHead(404);res.end();return;}
   const size=statSync(file).size,range=req.headers.range;
   res.setHeader("Content-Type","video/mp4");
   res.setHeader("Accept-Ranges","bytes");
   res.setHeader("Cache-Control","no-store");
   if(range){
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!match){res.writeHead(416);res.end();return;}
    const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]||0));
    const end=match[1]?(match[2]?Math.min(size-1,Number(match[2])):size-1):size-1;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start){res.writeHead(416);res.end();return;}
    res.writeHead(206,{"Content-Range":"bytes "+start+"-"+end+"/"+size,"Content-Length":end-start+1});
    createReadStream(file,{start,end}).pipe(res);
   }else{
    res.writeHead(200,{"Content-Length":size});
    createReadStream(file).pipe(res);
   }
   return;
  }
  if(url.pathname==="/images"){
   const intentionId=url.searchParams.get("intentionId")||"";
   if(!intentionFolder.test(intentionId)){res.writeHead(400);res.end(JSON.stringify({error:"ID da intenção inválido."}));return;}
   res.end(JSON.stringify({ok:true,images:listImages(intentionId)}));return;
  }
  if(url.pathname.startsWith("/images/")){
   const segments=url.pathname.slice("/images/".length).split("/");
   let intentionId,name;
   try{intentionId=decodeURIComponent(segments[0]);name=decodeURIComponent(segments[1]);}catch{res.writeHead(400);res.end(JSON.stringify({error:"Caminho inválido."}));return;}
   if(segments.length!==2||!intentionFolder.test(intentionId)||!name||!imageFilename.test(name)){
    res.writeHead(400);res.end(JSON.stringify({error:"Imagem ou intenção inválida."}));return;
   }
   const file=join(videos,intentionId,name);
   if(!existsSync(file)||!statSync(file).isFile()){res.writeHead(404);res.end(JSON.stringify({error:"Imagem não encontrada."}));return;}
   const isVideo=/\.(mp4|mov)$/i.test(name);
   if(statSync(file).size>(isVideo?500:20)*1024*1024){res.writeHead(413);res.end(JSON.stringify({error:"Mídia muito grande."}));return;}
   res.setHeader("Content-Type",/\.png$/i.test(name)?"image/png":isVideo?"video/mp4":"image/jpeg");
   res.setHeader("Cache-Control","no-store");
   if(isVideo)createReadStream(file).pipe(res);else res.end(readFileSync(file));
   return;
  }
 }
 if(req.method!=="POST"||!["/transcribe-original","/generate","/review-cuts","/render-subtitles","/save-subtitles","/render-imported-subtitles","/prepare-imported-preview","/render-final-cuts"].includes(req.url)||!origin||!allowed.has(origin)){res.writeHead(403);res.end(JSON.stringify({error:"Origem não autorizada."}));return;}
 if(busy){res.writeHead(409);res.end(JSON.stringify({error:"Já existe uma renderização em andamento."}));return;}
 let body="";for await(const chunk of req){body+=chunk;if(body.length>100000){res.writeHead(413);res.end();return;}}
 let data;try{data=JSON.parse(body);}catch{res.writeHead(400);res.end(JSON.stringify({error:"Roteiro inválido."}));return;}
 if(!intentionFolder.test(data.intentionId||"")){res.writeHead(400);res.end(JSON.stringify({error:"ID da intenção obrigatório ou inválido."}));return;}
 recoverLegacyReview(data.intentionId);
 const {folder,input,preview,temporary,subtitles,scriptFile,cutsFile,manuallyCut,cutPlan,approvedFile,output,previewInput,timelineCut,cuesFile,draftFile,reviewState,correctionsFile}=productionPaths(data.intentionId);
 if(req.url==="/transcribe-original"){
  if(!data.intentionId.startsWith("video-")){res.writeHead(403);res.end(JSON.stringify({error:"Transcrição avulsa exclusiva de vídeos independentes 16:9."}));return;}
  if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Vídeo original MOV/MP4 não encontrado."}));return;}
  busy=true;
  try{
   const transcriptFile=join(folder,"work",".bej-transcricao-original.json");
   const assFile=join(folder,"work",".bej-transcricao-original.ass");
   await run(python,["scripts/bej-video-captions.py",input,"--output",assFile,"--cues-output",transcriptFile],"Whisper · Transcrição do vídeo original");
   const cues=JSON.parse(readFileSync(transcriptFile,"utf-8"));
   if(!Array.isArray(cues)||!cues.length)throw Error("Whisper não encontrou falas.");
   res.end(JSON.stringify({ok:true,script:cues.map(c=>c.text).join("\n"),cues}));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message||"Falha na transcrição."}));}
  finally{busy=false;}
  return;
 }
 if(["/generate","/review-cuts","/render-subtitles","/render-imported-subtitles","/prepare-imported-preview"].includes(req.url)){
  try{
   const diagnostic=await environmentCheck(data.intentionId);
   if(!diagnostic.ok){res.writeHead(400);res.end(JSON.stringify({error:"Ambiente não preparado: "+diagnostic.checks.filter(c=>c.status==="error").map(c=>c.message).join("; "),diagnostic}));return;}
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:"Falha na validação do ambiente: "+e.message}));return;}
 }

 if(req.url==="/render-final-cuts"){
  const paths=ensureProductionDirectories(data.intentionId);
  if(previewSeconds>0){res.writeHead(400);res.end(JSON.stringify({error:"Desative o modo teste para gerar o vídeo liberado para YouTube."}));return;}
  if(!existsSync(paths.output)||!statSync(paths.output).isFile()){res.writeHead(404);res.end(JSON.stringify({error:"Gere pilula-editado.mp4 antes de aplicar os cortes finais."}));return;}
  let cuts;
  try{cuts=validateFinalManualCuts(data.finalManualCuts);}catch(e){res.writeHead(400);res.end(JSON.stringify({error:e.message}));return;}
  busy=true;const started=Date.now();
  try{
   await assertVideoStream(paths.output,"Vídeo editado");
   const duration=await videoDuration(paths.output);
   if(!Number.isFinite(duration)||duration<=0)throw Error("Duração inválida de pilula-editado.mp4.");
   if(cuts.some(c=>c.endSeconds>duration+0.001))throw Error("Há cortes fora da duração do vídeo editado ("+duration.toFixed(3)+"s).");
   rmSync(paths.youtubeTemporary,{force:true});
   await applyTimelineCuts(paths.output,paths.youtubeTemporary,cuts,duration);
   await assertVideoStream(paths.youtubeTemporary,"Vídeo liberado para YouTube");
   if(statSync(paths.youtubeTemporary).size===0)throw Error("O vídeo final está vazio.");
   rmSync(paths.youtubeOutput,{force:true});
   renameSync(paths.youtubeTemporary,paths.youtubeOutput);
   const ms=Date.now()-started;
   log("🎉 Vídeo liberado para YouTube: "+paths.youtubeOutput+" em "+elapsed(ms));
   res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/output/pilula-liberada-youtube.mp4",duration:await videoDuration(paths.youtubeOutput),timings:{stages:[{label:"Cortes manuais finais",duration:elapsed(ms)}],total:elapsed(ms)}}));
  }catch(e){log("❌ Cortes finais: "+e.message);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(paths.youtubeTemporary,{force:true});}
  return;
 }

 if(req.url==="/prepare-imported-preview"){
  if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Vídeo original não encontrado."}));return;}
  if(!Array.isArray(data.cues)||!data.cues.length||data.cues.some(c=>!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end<=c.start)){res.writeHead(400);res.end(JSON.stringify({error:"Legendas inválidas."}));return;}
  busy=true;
  const importedPreview=productionPaths(data.intentionId).importedPreview;
  const importedPreviewMeta=importedPreview+".meta.json";
  try{
   const state=existsSync(reviewState)&&existsSync(preview)&&existsSync(cuesFile)?JSON.parse(readFileSync(reviewState,"utf-8")):null;
   const original=state?JSON.parse(readFileSync(cuesFile,"utf-8")):null;
   const stat=statSync(input);
   const compatible=state&&stat.size===state.inputSize&&stat.mtimeMs===state.inputMtime&&state.script===data.script&&Array.isArray(original)&&original.length===data.cues.length&&original.every((c,i)=>Math.abs(c.start-data.cues[i].start)<0.15&&Math.abs(c.end-data.cues[i].end)<0.15);
   if(compatible){res.end(JSON.stringify({ok:true,previewUrl:"/subtitle-preview/"+data.intentionId}));return;}
   const silence=data.silenceSettings??{minSilence:0.55,minCut:2,margin:0.30};
   const ranges={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
   if(Object.entries(ranges).some(([k,[min,max]])=>!Number.isFinite(silence[k])||silence[k]<min||silence[k]>max))throw Error("Parâmetros de silêncio inválidos.");
   const signature=JSON.stringify({inputSize:stat.size,inputMtime:stat.mtimeMs,silence,customCuts:data.customCuts||"",approved:existsSync(approvedFile)?{size:statSync(approvedFile).size,mtime:statSync(approvedFile).mtimeMs}:null});
   if(existsSync(importedPreview)&&existsSync(importedPreviewMeta)){
    try{
     const saved=JSON.parse(readFileSync(importedPreviewMeta,"utf-8"));
     if(saved.signature===signature&&data.cues.every(c=>c.end<=saved.duration+0.15)){
      await assertVideoStream(importedPreview,"Prévia importada em cache");
      res.end(JSON.stringify({ok:true,previewUrl:"/imported-preview/"+data.intentionId,cached:true}));return;
     }
    }catch{}
   }
   let source=input;
   if(data.customCuts?.trim()){
    if(!existsSync(approvedFile))throw Error("Plano de cortes personalizados aprovados indisponível.");
    const approved=JSON.parse(readFileSync(approvedFile,"utf-8"));
    if(!Array.isArray(approved)||!approved.length||approved.some(c=>!c.approved||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.end<=c.start))throw Error("Plano de cortes personalizados inválido.");
    writeFileSync(cutsFile,data.customCuts,"utf-8");
    await run(python,["scripts/bej-video-custom-cuts.py",input,"--output",manuallyCut,"--cuts",cutsFile,"--approved",approvedFile],"Cortes personalizados da prévia importada");
    source=manuallyCut;
   }
   // Preserve subtitle timestamps: do not apply newly queued scissors cuts to the review player.
   rmSync(importedPreviewMeta,{force:true});
   await run(python,["scripts/bej-video-silences.py",source,"--output",importedPreview,"--min-silence",String(silence.minSilence),"--min-cut",String(silence.minCut),"--margin",String(silence.margin),"--fast-preview"],"Prévia rápida importada sem Whisper");
   await assertVideoStream(importedPreview,"Prévia importada");
   const duration=await videoDuration(importedPreview);
   if(data.cues.some(c=>c.end>duration+0.15))throw Error("Legendas ultrapassam a duração da prévia reconstruída. Verifique os cortes da revisão original.");
   writeFileSync(importedPreviewMeta,JSON.stringify({signature,duration}),"utf-8");
   res.end(JSON.stringify({ok:true,previewUrl:"/imported-preview/"+data.intentionId,cached:false}));
  }catch(e){rmSync(importedPreview,{force:true});rmSync(importedPreviewMeta,{force:true});res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(manuallyCut,{force:true});rmSync(cutsFile,{force:true});}
  return;
 }
 if(req.url==="/render-imported-subtitles"){
  if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Vídeo original não encontrado na pasta da intenção."}));return;}
  busy=true;
  const started=Date.now();
  const stages=[];
  try{
   const originalVideo=statSync(input);
   const hasPreviousReview=existsSync(reviewState)&&existsSync(preview)&&existsSync(cuesFile);
   const state=hasPreviousReview?JSON.parse(readFileSync(reviewState,"utf-8")):null;
   if(state&&(originalVideo.size!==state.inputSize||originalVideo.mtimeMs!==state.inputMtime||state.script!==data.script))throw Error("Vídeo ou roteiro alterado desde a revisão. As legendas importadas foram preservadas.");
   if(!Array.isArray(data.cues)||!data.cues.length||data.cues.length>10000)throw Error("O JSON não contém legendas corrigidas válidas.");
   const original=state?JSON.parse(readFileSync(cuesFile,"utf-8")):null;
   if(original&&data.cues.length!==original.length)throw Error("A quantidade de legendas importadas difere da revisão anterior.");
   const corrected=data.cues.map((value,i)=>{
    const cue=original?.[i];
    if(!value||!Number.isFinite(value.start)||!Number.isFinite(value.end)||value.start<0||value.end<=value.start||typeof value.text!=="string"||!value.text.trim()||value.text.length>500||/[\r\n]/.test(value.text))throw Error("Legenda importada inválida na linha "+(i+1)+".");
    if(cue&&(Math.abs(value.start-cue.start)>=0.15||Math.abs(value.end-cue.end)>=0.15))throw Error("Timestamp incompatível na legenda "+(i+1)+".");
    if(value.simultaneousText!==undefined&&(typeof value.simultaneousText!=="string"||value.simultaneousText.length>500||/[\r\n]/.test(value.simultaneousText)))throw Error("Texto simultâneo inválido na linha "+(i+1)+".");
     if(value.position!==undefined&&!["bottom","center","top"].includes(value.position))throw Error("Posição de legenda inválida.");
     if(value.reverseStyle!==undefined&&typeof value.reverseStyle!=="boolean")throw Error("Estilo reverso inválido.");
     if(value.reverseBackgroundColor!==undefined&&(typeof value.reverseBackgroundColor!=="string"||!/^#[0-9a-fA-F]{6}$/.test(value.reverseBackgroundColor)))throw Error("Cor reversa inválida.");
     if(value.uppercase!==undefined&&typeof value.uppercase!=="boolean")throw Error("Maiúsculas inválidas.");
     if(value.fontSize!==undefined&&(!Number.isInteger(value.fontSize)||value.fontSize<28||value.fontSize>88))throw Error("Tamanho de fonte inválido.");
     return {start:value.start,end:value.end,text:value.text.trim(),...(value.simultaneousText?.trim()?{simultaneousText:value.simultaneousText.trim()}:{}),...(value.position?{position:value.position}:{}),...(value.reverseStyle!==undefined?{reverseStyle:value.reverseStyle}:{}),...(value.reverseBackgroundColor?{reverseBackgroundColor:value.reverseBackgroundColor}:{}),...(value.uppercase!==undefined?{uppercase:value.uppercase}:{}),...(value.fontSize!==undefined?{fontSize:value.fontSize}:{})};
   });
   if(corrected.some((cue,i)=>i>0&&cue.start<corrected[i-1].start))throw Error("Legendas importadas fora de ordem.");
   let renderedCues=corrected;
   let overlays,textOverlays;
   let usagePattern,usagePatternStart,usagePatternDuration;
   if(state){
    overlays=validateImageOverlays({intentionId:data.intentionId,imageOverlays:data.imageOverlays??state.imageOverlays});
    textOverlays=validateTextOverlays({textOverlays:data.textOverlays??state.textOverlays});
    usagePattern=state.usagePattern;usagePatternStart=state.usagePatternStart;usagePatternDuration=state.usagePatternDuration;
   }else{
    const silence=data.silenceSettings??{minSilence:0.55,minCut:2,margin:0.30};
    const ranges={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
    if(!silence||Object.entries(ranges).some(([key,[min,max]])=>!Number.isFinite(silence[key])||silence[key]<min||silence[key]>max))throw Error("Parâmetros de silêncio inválidos no JSON.");
    const cuts=validateTimelineCuts(data.timelineCuts);
    overlays=validateImageOverlays(data);
    textOverlays=validateTextOverlays(data);
    usagePattern=data.usagePattern||"";usagePatternStart=data.usagePatternStart||0;usagePatternDuration=data.usagePatternDuration||0;
    let source=input;
    if(data.customCuts?.trim()){
     if(!existsSync(approvedFile))throw Error("Este projeto usa cortes personalizados aprovados, mas o plano de cortes não está disponível. Para reconstruir sem Whisper, é necessário preservar esse plano junto do JSON.");
     const approved=JSON.parse(readFileSync(approvedFile,"utf-8"));
     if(!Array.isArray(approved)||!approved.length||approved.some(item=>!item.approved||!Number.isFinite(item.start)||!Number.isFinite(item.end)||item.end<=item.start))throw Error("Plano de cortes personalizados inválido.");
     writeFileSync(cutsFile,data.customCuts,"utf-8");
     const t=Date.now();
     await run(python,["scripts/bej-video-custom-cuts.py",input,"--output",manuallyCut,"--cuts",cutsFile,"--approved",approvedFile],"Reconstrução de cortes aprovados (sem Whisper)");
     stages.push({label:"Reconstrução de cortes aprovados",ms:Date.now()-t});
     source=manuallyCut;
    }
    const sourceSeconds=await videoDuration(source);
    const t=Date.now();
    copyFileSync(source,preview); // Preserve pre-silence timeline.
     if(cuts.length){
     const before=await videoDuration(preview);
     if(cuts.some(cut=>cut.endSeconds>before+0.01))throw Error("Cortes do JSON ultrapassam a duração reconstruída.");
     const cutStarted=Date.now();
     await applyTimelineCuts(preview,timelineCut,cuts,before);
     rmSync(preview,{force:true});renameSync(timelineCut,preview);
     stages.push({label:"Reconstrução de cortes na linha do tempo",ms:Date.now()-cutStarted});
     renderedCues=remapSubtitleCues(corrected,cuts);
     if(!renderedCues.length)throw Error("Todos os trechos com legendas foram removidos pelos cortes. O JSON foi preservado.");
     overlays=remapImages(overlays,cuts);
     if(usagePattern.trim()){
      const end=usagePatternStart+usagePatternDuration;
      const remaining=usagePatternDuration-cuts.reduce((n,c)=>n+Math.max(0,Math.min(end,c.endSeconds)-Math.max(usagePatternStart,c.startSeconds)),0);
      if(remaining<=0.01)throw Error("O padrão de uso foi removido pelos cortes.");
      usagePatternStart=mapTime(usagePatternStart,cuts);usagePatternDuration=remaining;
     }
    }
    await assertVideoStream(preview,"Prévia reconstruída");
   }
   if(data.intentionId.startsWith("video-")){
    // 16:9: render media and captions first, then remove silence from the
    // composited timeline. The existing 9:16 path below remains untouched.
    const duration=await videoDuration(preview);
    if(!Number.isFinite(duration)||duration<=0||renderedCues.some(cue=>cue.end>duration+0.15))throw Error("Legendas fora da duração do vídeo reconstruído.");
    if(overlays.some(item=>item.startSeconds<0||item.startSeconds+item.durationSeconds>duration+0.1))throw Error("B-roll fora da duração do vídeo reconstruído.");
    writeFileSync(correctionsFile,JSON.stringify(renderedCues,null,2)+"\n","utf-8");
    writeFileSync(draftFile,JSON.stringify(corrected,null,2)+"\n","utf-8");
    writeFileSync(scriptFile,data.script,"utf-8");
    let stageStart=Date.now();
    await run(python,["scripts/bej-video-captions.py",preview,"--output",subtitles,"--script",scriptFile,"--cues-input",correctionsFile,...safeCaptionArgs(data.intentionId,data.subtitleSafeArea),...traditionalBrollCaptionArgs(overlays)],"Legendas importadas (sem Whisper)");
    stages.push({label:"Legendas importadas (sem Whisper)",ms:Date.now()-stageStart});
    if(usagePattern?.trim())addUsagePatternOverlay(subtitles,usagePattern.trim(),usagePatternStart,usagePatternDuration);
    const composed=join(productionPaths(data.intentionId).work,".pilula-16-9-composed.mp4");
    const silenced=join(productionPaths(data.intentionId).work,".pilula-16-9-silenced.mp4");
    rmSync(composed,{force:true});rmSync(silenced,{force:true});
    try{
     stageStart=Date.now();
     await run("ffmpeg",[...imageRenderArgs(preview,overlays,data.intentionId),"-t",String(duration),composed],"16:9 · B-roll e legendas");
     await assertVideoStream(composed,"16:9 com B-roll e legendas");
     stages.push({label:"16:9 · B-roll e legendas",ms:Date.now()-stageStart,videoSeconds:duration});
     stageStart=Date.now();
     const silence=state?.silenceSettings??data.silenceSettings;
     if(!silence)throw Error("Parâmetros de silêncio ausentes.");
     const skipSilenceCuts=typeof data.skipSilenceCuts==="boolean"?data.skipSilenceCuts:state?.skipSilenceCuts===true;
     await finalSilence(composed,silenced,silence,data.intentionId,skipSilenceCuts,overlays);
     stages.push({label:"16:9 · Cortes finais de silêncio",ms:Date.now()-stageStart});
     stageStart=Date.now();
     await applyFinalTextOverlays(data.intentionId,silenced,temporary,textOverlays,data.subtitleSafeArea??state?.subtitleSafeArea,"16:9 · Frases sobrepostas e codificação final");
     await assertVideoStream(temporary,"MP4 horizontal final");
     stages.push({label:"16:9 · Codificação final",ms:Date.now()-stageStart});
     const finalFile=previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output;
     renameSync(temporary,finalFile);
     const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts);
     saveLastExecution(data.intentionId,[...(state?.preparationStages||[]),...stages],"completed");
     res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/output/pilula-editado.mp4",youtube,note:"B-roll e legendas antes do corte final de silêncios.",timings:{stages:[...(state?.preparationStages||[]),...stages].map(stage=>({label:stage.label,duration:elapsed(stage.ms)})),total:elapsed((state?.preparationMs||0)+Date.now()-started),renderTotal:elapsed(Date.now()-started)}}));
    }finally{rmSync(composed,{force:true});rmSync(silenced,{force:true});}
    return;
   }
   const finalBase=join(productionPaths(data.intentionId).work,".pilula-final-base.mp4");
    const silence=state?.silenceSettings??data.silenceSettings;
    if(!silence)throw Error("Parâmetros de silêncio ausentes. Gere nova transcrição.");
    const silenceCuts=await finalSilence(preview,finalBase,silence,data.intentionId,false,overlays);
    renderedCues=remapSubtitleCues(renderedCues,silenceCuts);
    if(!renderedCues.length)throw Error("Os silêncios removeriam todas as legendas.");
    overlays=remapImages(overlays,silenceCuts);
    if(usagePattern?.trim()){const mapped=remapUsage(usagePatternStart,usagePatternDuration,silenceCuts);usagePatternStart=mapped.start;usagePatternDuration=mapped.duration;}
    const duration=await videoDuration(finalBase);
   if(!Number.isFinite(duration)||duration<=0||renderedCues.some(cue=>cue.end>duration+0.15))throw Error("As legendas corrigidas não cabem na duração do vídeo reconstruído. O JSON foi preservado.");
   if(usagePattern?.trim()&&(usagePatternStart<0||usagePatternDuration<=0||usagePatternStart+usagePatternDuration>duration+0.1))throw Error("Padrão de uso fora da duração reconstruída.");
   if(overlays.some(item=>item.startSeconds<0||item.startSeconds+item.durationSeconds>duration+0.1))throw Error("Uma imagem ultrapassa a duração do vídeo reconstruído.");
   writeFileSync(correctionsFile,JSON.stringify(renderedCues,null,2)+"\n","utf-8");
   writeFileSync(draftFile,JSON.stringify(corrected,null,2)+"\n","utf-8");
   writeFileSync(scriptFile,data.script,"utf-8");
   let start=Date.now();
   await run(python,["scripts/bej-video-captions.py",finalBase,"--output",subtitles,"--script",scriptFile,"--cues-input",correctionsFile,...safeCaptionArgs(data.intentionId,data.subtitleSafeArea),...traditionalBrollCaptionArgs(overlays)],"Legendas importadas (sem Whisper)");
   stages.push({label:"Legendas importadas (sem Whisper)",ms:Date.now()-start});
   if(usagePattern?.trim())addUsagePatternOverlay(subtitles,usagePattern.trim(),usagePatternStart,usagePatternDuration);
   const args=imageRenderArgs(finalBase,overlays,data.intentionId);
   args.splice(4,0,"-progress","pipe:2");
   start=Date.now();
   await run("ffmpeg",[...args,temporary],"Renderização direta com legendas importadas",describeEstimate("Renderização com legendas revisadas",duration));
   if(textOverlays.length){
    const textOutput=join(productionPaths(data.intentionId).work,".pilula-imported-text.mp4");
    rmSync(textOutput,{force:true});
    try{
     await applyFinalTextOverlays(data.intentionId,temporary,textOutput,textOverlays,data.subtitleSafeArea??state?.subtitleSafeArea,"Frases sobrepostas · legendas importadas");
     rmSync(temporary,{force:true});renameSync(textOutput,temporary);
    }finally{rmSync(textOutput,{force:true});}
   }
   stages.push({label:"Renderização direta com legendas importadas",ms:Date.now()-start,videoSeconds:duration});
   await assertVideoStream(temporary,"MP4 com legendas importadas");
   const finalFile=previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output;
   renameSync(temporary,finalFile);
   const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts);
   recordStage("Renderização com legendas revisadas",stages[stages.length-1].ms,duration);
   saveLastExecution(data.intentionId,[...(state?.preparationStages||[]),...stages],"completed");
   res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/work/"+(previewSeconds>0?"pilula-teste.mp4":"pilula-editado.mp4"),youtube,note:"Legendas revisadas importadas reutilizadas, sem Whisper.",timings:{stages:[...(state?.preparationStages||[]),...stages].map(stage=>({label:stage.label,duration:elapsed(stage.ms)})),total:elapsed((state?.preparationMs||0)+Date.now()-started),renderTotal:elapsed(Date.now()-started),analysisTotal:state?.preparationMs?elapsed(state.preparationMs):null}}));
  }catch(e){log("❌ Renderização importada: "+e.message);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(temporary,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});rmSync(manuallyCut,{force:true});rmSync(cutsFile,{force:true});rmSync(timelineCut,{force:true});}
  return;
 }
 if(req.url==="/render-subtitles"||req.url==="/save-subtitles"){
  if(!existsSync(reviewState)||!existsSync(preview)||!existsSync(cuesFile)){
   res.writeHead(409);res.end(JSON.stringify({error:"Prévia de legendas não encontrada. Transcreva e revise novamente."}));return;
  }
  busy=true;
  const reviewStarted=Date.now();
  const reviewStages=[];
  try{
   const state=JSON.parse(readFileSync(reviewState,"utf-8"));
   const original=JSON.parse(readFileSync(cuesFile,"utf-8"));
   const stat=statSync(input);
   if(stat.size!==state.inputSize||stat.mtimeMs!==state.inputMtime)throw Error("Vídeo original alterado. Gere nova transcrição.");
   if(!Array.isArray(data.cues)||data.cues.length!==original.length)throw Error("A quantidade de legendas não pode ser alterada.");
   const corrected=original.map((cue,i)=>{
    const value=data.cues[i];
    if(!value||typeof value.text!=="string"||!value.text.trim()||value.text.length>500||/[\r\n]/.test(value.text))throw Error("Texto inválido na legenda "+(i+1));
    if(value.simultaneousText!==undefined&&(typeof value.simultaneousText!=="string"||value.simultaneousText.length>500||/[\r\n]/.test(value.simultaneousText)))throw Error("Texto simultâneo inválido na legenda "+(i+1));
     if(value.position!==undefined&&!["bottom","center","top"].includes(value.position))throw Error("Posição de legenda inválida.");
     if(value.reverseStyle!==undefined&&typeof value.reverseStyle!=="boolean")throw Error("Estilo reverso inválido.");
     if(value.reverseBackgroundColor!==undefined&&(typeof value.reverseBackgroundColor!=="string"||!/^#[0-9a-fA-F]{6}$/.test(value.reverseBackgroundColor)))throw Error("Cor reversa inválida.");
     if(value.uppercase!==undefined&&typeof value.uppercase!=="boolean")throw Error("Maiúsculas inválidas.");
     if(value.fontSize!==undefined&&(!Number.isInteger(value.fontSize)||value.fontSize<28||value.fontSize>88))throw Error("Tamanho de fonte inválido.");
     return {...cue,text:value.text.trim(),...(value.simultaneousText?.trim()?{simultaneousText:value.simultaneousText.trim()}:{simultaneousText:undefined}),position:value.position,reverseStyle:value.reverseStyle,reverseBackgroundColor:value.reverseBackgroundColor,uppercase:value.uppercase,fontSize:value.fontSize};
   });
   writeFileSync(draftFile,JSON.stringify(corrected,null,2)+"\n","utf-8");
   if(req.url==="/save-subtitles"){res.end(JSON.stringify({ok:true,saved:true}));return;}
   if(!state.silenceSettings)throw Error("Revisão antiga: transcreva novamente.");
    writeFileSync(scriptFile,state.script,"utf-8");
    const started=Date.now(),renderStarted=Date.now();
    await renderIntermediates({id:data.intentionId,preview,subtitles,scriptFile,cues:corrected,overlays:validateImageOverlays({intentionId:data.intentionId,imageOverlays:data.imageOverlays!==undefined?data.imageOverlays:state.imageOverlays}),textOverlays:validateTextOverlays({textOverlays:data.textOverlays??state.textOverlays}),pattern:state.usagePattern,patternStart:state.usagePatternStart,patternDuration:state.usagePatternDuration,customCuts:state.customCuts,timelineCuts:validateTimelineCuts(data.timelineCuts??state.timelineCuts),silence:state.silenceSettings,skipSilenceCuts:data.intentionId.startsWith("video-")&&data.skipSilenceCuts===true,approvedFile,cutsFile,manuallyCut,timelineCut,temporary,subtitleSafeArea:data.subtitleSafeArea??state.subtitleSafeArea});
    const reviewDuration=await videoDuration(temporary);
    const reviewRenderMs=Date.now()-renderStarted;
   reviewStages.push({label:"Renderização com legendas revisadas",ms:reviewRenderMs,videoSeconds:reviewDuration});
   recordStage("Renderização com legendas revisadas",reviewRenderMs,reviewDuration);
   saveLastExecution(data.intentionId,[...(state.preparationStages||[]),...reviewStages],"completed");
   await assertVideoStream(temporary,"MP4 revisado");
   const finalFile=previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output;
   renameSync(temporary,finalFile);
    const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts);
   rmSync(reviewState,{force:true});rmSync(approvedFile,{force:true});
   res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/work/"+(previewSeconds>0?"pilula-teste.mp4":"pilula-editado.mp4"),youtube,renderSeconds:Math.round((Date.now()-started)/1000),corrections:"videos/"+data.intentionId+"/work/pilula-legendas-corrigidas.json",timings:{stages:[...(Array.isArray(state.preparationStages)?state.preparationStages:[]),...reviewStages].map(stage=>({label:stage.label,duration:elapsed(stage.ms)})),total:elapsed((Number.isFinite(state.preparationMs)?state.preparationMs:0)+Date.now()-reviewStarted),renderTotal:elapsed(Date.now()-reviewStarted),analysisTotal:Number.isFinite(state.preparationMs)?elapsed(state.preparationMs):null}}));
  }catch(e){log("❌ Renderização de legendas revisadas: "+e.message);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(temporary,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});}
  return;
 }
 if(typeof data.script!=="string"||!data.script.trim()||data.script.length>50000){res.writeHead(400);res.end(JSON.stringify({error:"Cole o roteiro antes de gerar."}));return;}
 if(data.customCuts!==undefined&&(typeof data.customCuts!=="string"||data.customCuts.length>10000)){res.writeHead(400);res.end(JSON.stringify({error:"Lista de cortes inválida."}));return;}
 if(data.usagePattern!==undefined&&(typeof data.usagePattern!=="string"||data.usagePattern.length>300)){res.writeHead(400);res.end(JSON.stringify({error:"Padrão de uso inválido."}));return;}
 if(data.usagePattern?.trim()&&(!Number.isFinite(data.usagePatternStart)||data.usagePatternStart<0||!Number.isFinite(data.usagePatternDuration)||data.usagePatternDuration<=0||data.usagePatternDuration>120)){res.writeHead(400);res.end(JSON.stringify({error:"Início ou duração inválidos para o padrão de uso."}));return;}
 let imageOverlays,timelineCuts,textOverlays;
 try{timelineCuts=validateTimelineCuts(data.timelineCuts);imageOverlays=validateImageOverlays(data);textOverlays=validateTextOverlays(data);}catch(e){res.writeHead(400);res.end(JSON.stringify({error:e.message}));return;}
 if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Coloque o vídeo original (.mp4 ou .MOV) na pasta videos/"+data.intentionId+"/."}));return;}
 busy=true;
 let preserveReview=false;
 try{
  ensureProductionDirectories(data.intentionId);
  if(req.url==="/generate"){rmSync(reviewState,{force:true});rmSync(cuesFile,{force:true});rmSync(draftFile,{force:true});}
  const productionStarted=Date.now();
  const stages=[];
  const timed=async(label,task,videoSeconds=null)=>{
   const estimate=Number.isFinite(videoSeconds)&&videoSeconds>0?describeEstimate(label,videoSeconds):null;
   const start=Date.now();
   await task(estimate);
   const ms=Date.now()-start;
   stages.push({label,ms,videoSeconds});
   saveLastExecution(data.intentionId,stages);
   if(Number.isFinite(videoSeconds)&&videoSeconds>0)recordStage(label,ms,videoSeconds);
  };
  log("🎬 Nova produção solicitada — "+input);
  log("📋 Roteiro recebido ("+data.script.length+" caracteres)");
  if(req.url==="/review-cuts"){
   pendingReview=null;
   if(!data.customCuts?.trim()){res.writeHead(400);res.end(JSON.stringify({error:"Informe as falas separadas por ponto e vírgula."}));return;}
   writeFileSync(cutsFile,data.customCuts,"utf-8");
   const videoStat=statSync(input);
   const analysisStarted=Date.now();
   await run(python,["scripts/bej-video-custom-cuts.py",input,"--output",manuallyCut,"--cuts",cutsFile,"--review","--plan",cutPlan],"Análise de cortes · Whisper");
   const analysisMs=Date.now()-analysisStarted;
   const proposals=JSON.parse(readFileSync(cutPlan,"utf-8"));
   pendingReview={intentionId:data.intentionId,script:data.script,customCuts:data.customCuts,videoSize:videoStat.size,videoMtime:videoStat.mtimeMs,proposals,analysisMs};
   res.end(JSON.stringify({ok:true,proposals}));
   return;
  }
  if(data.customCuts?.trim()){
   const videoStat=statSync(input);
   if(!pendingReview||pendingReview.intentionId!==data.intentionId||pendingReview.script!==data.script||pendingReview.customCuts!==data.customCuts||pendingReview.videoSize!==videoStat.size||pendingReview.videoMtime!==videoStat.mtimeMs){
    res.writeHead(409);res.end(JSON.stringify({error:"Analise os cortes novamente antes de gerar. O roteiro, os cortes ou o vídeo mudaram."}));return;
   }
   if(!Array.isArray(data.selections)||data.selections.length!==pendingReview.proposals.length){
    res.writeHead(400);res.end(JSON.stringify({error:"Selecione e aprove um candidato para cada corte."}));return;
   }
   const selected=[];
   for(const proposal of pendingReview.proposals){
    const matches=data.selections.filter(item=>item&&item.id===proposal.id&&item.approved===true);
    if(matches.length!==1){res.writeHead(400);res.end(JSON.stringify({error:"Aprovação ausente ou duplicada para o corte "+proposal.id}));return;}
    const candidate=proposal.candidates.find(item=>item.id===matches[0].candidateId);
    if(!candidate){res.writeHead(400);res.end(JSON.stringify({error:"Candidato inválido para o corte "+proposal.id}));return;}
    selected.push({phrase:proposal.phrase,start:candidate.start,end:candidate.end,approved:true});
   }
   const ordered=[...selected].sort((a,b)=>a.start-b.start);
   if(ordered.some((item,i)=>i>0&&item.start<ordered[i-1].end)){
    res.writeHead(400);res.end(JSON.stringify({error:"Os candidatos selecionados possuem intervalos sobrepostos. Escolha outros trechos."}));return;
   }
   if(previewSeconds>0&&selected.some(item=>item.end>previewSeconds)){
    res.writeHead(400);res.end(JSON.stringify({error:"Um corte está fora da prévia. Execute o serviço sem BEJ_STUDIO_PREVIEW_SECONDS."}));return;
   }
   stages.push({label:"Análise de cortes · Whisper (prévia)",ms:pendingReview.analysisMs});
   writeFileSync(approvedFile,JSON.stringify(selected),"utf-8");
  }
  if(previewSeconds>0){
   log("🧪 Modo teste: apenas os primeiros "+previewSeconds+" segundos");
  await timed("Prévia · Amostra curta",()=>run("ffmpeg",["-hide_banner","-loglevel","error","-y","-ss","0","-i",input,"-t",String(previewSeconds),"-c","copy","-avoid_negative_ts","make_zero",previewInput],"Amostra curta para teste"));
  }
  let source=previewSeconds>0?previewInput:input;
   const silence=data.silenceSettings??{minSilence:0.55,minCut:2.0,margin:0.30};
  const ranges={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
  if(!silence||typeof silence!=="object"||Object.entries(ranges).some(([key,[min,max]])=>typeof silence[key]!=="number"||!Number.isFinite(silence[key])||silence[key]<min||silence[key]>max)){
   throw Error("Configuração de cortes de silêncio inválida.");
  }
  const sourceSeconds=await videoDuration(source);
  if(!Number.isFinite(sourceSeconds)||sourceSeconds<=0)throw Error("Não foi possível medir a duração do vídeo original.");
  copyFileSync(source,preview); // Original timeline retained until after review.
   await assertVideoStream(preview,"Prévia após os cortes");
  writeFileSync(scriptFile,data.script,"utf-8");
  const duration=await videoDuration(preview);
  await timed("2/3 · Whisper e legendas",estimate=>run(python,["scripts/bej-video-captions.py",preview,"--output",subtitles,"--script",scriptFile,"--cues-output",cuesFile,...safeCaptionArgs(data.intentionId,data.subtitleSafeArea)],"Etapa 2/3 · Transcrição e legendas Whisper",estimate),duration);
  if(!Number.isFinite(duration)||duration<=0)throw Error("Não foi possível identificar a duração do vídeo editado.");
  if(data.usagePattern?.trim()){
   if(data.usagePatternStart>=duration||data.usagePatternStart+data.usagePatternDuration>duration+0.1)throw Error("O intervalo do padrão de uso ultrapassa a duração do vídeo editado ("+duration.toFixed(1)+"s).");
   /* Padrão aplicado após corte final de silêncios */ 
   log("🧩 Padrão de uso: "+data.usagePatternStart+"s por "+data.usagePatternDuration+"s");
  }
  for(const item of textOverlays){
   if(item.startSeconds>=duration||item.endSeconds>duration+0.1)throw Error("A frase sobreposta ultrapassa a duração do vídeo final ("+duration.toFixed(1)+"s).");
  }
  for(const item of imageOverlays){
   if(item.startSeconds>=duration||item.startSeconds+item.durationSeconds>duration+0.1)
    throw Error("A imagem "+item.filename+" ultrapassa a duração do vídeo editado ("+duration.toFixed(1)+"s).");
  }
  if(data.reviewSubtitles===true){
   const stat=statSync(input);
   writeFileSync(reviewState,JSON.stringify({script:data.script,imageOverlays:imageOverlays.map(({file,...item})=>item),textOverlays,usagePattern:data.usagePattern||"",usagePatternStart:data.usagePatternStart||0,usagePatternDuration:data.usagePatternDuration||0,silenceSettings:silence,skipSilenceCuts:data.intentionId.startsWith("video-")&&data.skipSilenceCuts===true,customCuts:data.customCuts||"",timelineCuts,subtitleSafeArea:data.subtitleSafeArea,inputSize:stat.size,inputMtime:stat.mtimeMs,preparationStages:stages,preparationMs:Date.now()-productionStarted},null,2),"utf-8");
   saveLastExecution(data.intentionId,stages,"awaiting-subtitle-review");
   preserveReview=true;
   res.end(JSON.stringify({ok:true,review:true,cues:JSON.parse(readFileSync(cuesFile,"utf-8")),previewUrl:"/subtitle-preview/"+data.intentionId,note:"Revise as legendas e confirme a renderização."}));
   return;
  }
  await timed("Intermediários, cortes, silêncios e renderização",()=>renderIntermediates({id:data.intentionId,preview,subtitles,scriptFile,cues:JSON.parse(readFileSync(cuesFile,"utf-8")),overlays:imageOverlays,textOverlays,pattern:data.usagePattern,patternStart:data.usagePatternStart,patternDuration:data.usagePatternDuration,customCuts:data.customCuts,timelineCuts,silence,skipSilenceCuts:data.intentionId.startsWith("video-")&&data.skipSilenceCuts===true,approvedFile,cutsFile,manuallyCut,timelineCut,temporary,subtitleSafeArea:data.subtitleSafeArea}));
   if(statSync(temporary).size===0)throw Error("Arquivo renderizado está vazio.");
  await assertVideoStream(temporary,"MP4 final renderizado");
  renameSync(temporary,previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output);
  const finalFile=previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output;
  const totalMs=Date.now()-productionStarted;
  saveLastExecution(data.intentionId,stages,"completed");
  log("🎉 Vídeo pronto: "+finalFile+" ("+(statSync(finalFile).size/1048576).toFixed(1)+" MB, "+elapsed(totalMs)+")");
  const analysisMs=stages.find(stage=>stage.label==="Análise de cortes · Whisper (prévia)")?.ms??0;
  const fullFlowMs=totalMs+analysisMs;
  printTimingReport(stages,fullFlowMs);
  res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/work/"+(previewSeconds>0?"pilula-teste.mp4":"pilula-editado.mp4"),youtube,note:"MP4 vertical com cortes, legendas sincronizadas e "+imageOverlays.length+" imagem(ns) sobreposta(s). Confira o resultado antes de publicar.",timings:{stages:stages.map(stage=>({label:stage.label,duration:elapsed(stage.ms)})),total:elapsed(fullFlowMs),renderTotal:elapsed(totalMs),analysisTotal:analysisMs?elapsed(analysisMs):null}}));
 }catch(e){log("❌ Erro na produção: "+(e instanceof Error?e.message:String(e)));res.writeHead(500);res.end(JSON.stringify({error:e instanceof Error?e.message:String(e)}));}
 finally{busy=false;rmSync(temporary,{force:true});if(!preserveReview)rmSync(preview,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});rmSync(previewInput,{force:true});rmSync(cutsFile,{force:true});rmSync(manuallyCut,{force:true});if(!preserveReview)rmSync(approvedFile,{force:true});rmSync(timelineCut,{force:true});}
});
server.listen(port,"127.0.0.1",()=>console.log("BEJ Video Studio local: http://127.0.0.1:"+port+(previewSeconds>0?" — MODO TESTE "+previewSeconds+"s":"")+" — mantenha este terminal aberto."));
