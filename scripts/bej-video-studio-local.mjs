import {trackObject,trackingPython} from "./bej-tracking.mjs";
import {slideFields,slideFilters} from "./bej-slide.mjs";
import {editorCaptions} from "./bej-editor-captions.mjs";
import {validateQuestionBoxes,questionBoxCanvasRect} from "./bej-question-boxes.mjs";
import {renderIncrementalComposition} from "./bej-incremental-render.mjs";
import {clipRoute,linkedName,mediaPath,webmDecoder} from "./bej-clips.mjs";
import {sceneFields,scenePlan,sceneMarks,sceneTime} from "./bej-scenes.mjs";
import {sceneArgs} from "./bej-scene-render.mjs";
import {splitWindows,splitFilter} from "./bej-split.mjs";
import {renderProgress,keptSeconds} from "./bej-render-progress.mjs";
import {validateEffects,effectProtection,renderEffects} from "./bej-effects.mjs";
import {transitionRanges,linkedClips,linkedSpans,linkedFields,transition,transitionPlan,validateEdges,validateTransitionClips} from "./bej-transitions.mjs";
import {transitionArgs,clipFilters} from "./bej-transition-render.mjs";
import {validateMotion,validateZooms} from "./bej-motion.mjs";
import {motionFilter} from "./bej-motion-filter.mjs";
import {captionWordPlan,highlightFields} from "./bej-word-timing.mjs";
import {captionRows} from "./bej-caption-layout.mjs";
import {validateFinalMarks,projectFinalMarks,validateSilenceReview,silencePlan,union} from "./bej-silence-plan.mjs";
import {prepareEditor} from "./bej-final-editor.mjs";
import {RenderCache,clearRenderCache} from "./bej-render-cache.mjs";
import {reviewCuts,reviewCutArgs,withReviewGraph,reviewFrameRate} from "./bej-review-cuts.mjs";
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {existsSync,mkdirSync,renameSync,rmSync,statSync,writeFileSync,readFileSync,readdirSync,createReadStream,statfsSync,copyFileSync} from "node:fs";
import {resolve,join,relative,basename} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const videos=join(root,"videos");
let pendingReview=null;
const port=process.env.BEJ_STUDIO_PORT==="0"?0:4789;
const previewSeconds=Number(process.env.BEJ_STUDIO_PREVIEW_SECONDS)||0;
function originalVideoPath(id,folder){
 const legacy=join(folder,id+".mp4");
 if(existsSync(legacy))return legacy;
 // Shorts retain their original filename contract.
 if(!id.startsWith("video-")||!existsSync(folder))return legacy;
 const files=readdirSync(folder,{withFileTypes:true}).filter(e=>e.isFile()&&!/^bej-clip-/i.test(e.name)&&/\.(?:mov|mp4)$/i.test(e.name));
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
let visualJob;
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
  return {...item,...linkedFields(item),text:item.text.trim()};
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
function elementSpans(item,duration){
 return linkedSpans(item,duration).filter(s=>s.effect.scope==="element");
}
function writeTextOverlaysAss(id,items,area,duration,questionBoxes=[]){
 const horizontal=id.startsWith("video-"),w=horizontal?1920:1080,h=horizontal?1080:1920;
 const bottom=horizontal?10:(area?.bottomPercent??28);
 const xMin=w*.10,xMax=w*.88,yMin=h*.12,yMax=h*(1-bottom/100);
 const head="[Script Info]\nScriptType: v4.00+\nPlayResX: "+w+"\nPlayResY: "+h+"\nWrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n";
 const style=items.map((v,i)=>"Style: Banner"+i+",Arial,"+v.fontSize+","+assColor(v.textColor)+",&H00000000&,"+assColor(v.backgroundColor)+","+assColor(v.backgroundColor)+",-1,0,0,0,100,100,0,0,3,12,0,5,0,0,0,1").join("\n");
 const questionStyles=questionBoxes.flatMap((v,i)=>[
  "Style: QuestionTitle"+i+",Arial,"+v.titleSize+","+assColor(v.titleColor)+",&H00000000&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1",
  "Style: QuestionBody"+i+",Arial,"+v.textSize+","+assColor(v.textColor)+",&H00000000&,&H00000000&,&H00000000&,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1"
 ]).join("\n");
 const events="\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"+items.map((v,i)=>{
  const lines=v.text.split("\n"),maxWidth=xMax-xMin-32,maxHeight=yMax-yMin-32;
  const measured=Math.max(1,...lines.map(line=>overlayTextWidth(line,1)));
  const size=Math.max(10,Math.min(v.fontSize,Math.floor(maxWidth/measured),Math.floor(maxHeight/(lines.length*1.35))));
  const boxWidth=Math.min(maxWidth,measured*size+24),boxHeight=lines.length*size*1.35+24;
  const desiredX=xMin+(xMax-xMin)*v.xPercent/100,desiredY=yMin+(yMax-yMin)*v.yPercent/100;
  const x=Math.round(Math.max(xMin+boxWidth/2,Math.min(xMax-boxWidth/2,desiredX)));
  const y=Math.round(Math.max(yMin+boxHeight/2,Math.min(yMax-boxHeight/2,desiredY)));
  const fade=Math.min(v.fadeMs??0,Math.floor((v.endSeconds-v.startSeconds)*500));
  const spans=elementSpans(v,duration);
  const entry=spans.find(s=>s.side==="in"),exit=spans.find(s=>s.side==="out");
  const a=entry?.start??v.startSeconds,b=exit?.end??v.endSeconds;
  const ms=t=>Math.round((t-a)*1000);
  const alpha=s=>Math.round((s?.effect.intensity??0)*2.55);
  const linked=spans.length?"\\fade("+[alpha(entry),0,alpha(exit),0,ms(v.startSeconds),ms(v.endSeconds),ms(b)].join(",")+")":"";
  const tags="{\\pos("+x+","+y+")\\q2\\fs"+size+(linked||(fade?"\\fad("+fade+","+fade+")":""))+"}";
  const safe=lines.map(line=>line.replace(/[{}\\\\]/g,"")).join("\\N");
  return "Dialogue: 0,"+assTime(a)+","+assTime(b)+",Banner"+i+",,0,0,0,,"+tags+safe;
 }).join("\n")+"\n";
 const file=join(productionPaths(id).work,".pilula-frases.ass");
 const qEvents=questionBoxes.flatMap((v,i)=>{
  const rect=questionBoxCanvasRect(v,w,h);
  const left=Math.round(rect.x),top=Math.round(rect.y),right=Math.round(rect.x+rect.width),bottom=Math.round(rect.y+rect.height);
  const bw=Math.max(0,v.borderWidth),radius=Math.max(0,Math.min(v.radius,rect.width/2,rect.height/2));
  const bandHeight=Math.round(rect.height*(v.titleBandHeightPercent??25)/100);
  const bandTop=v.titleVerticalAlign==="bottom"?bottom-bandHeight:v.titleVerticalAlign==="middle"?Math.round(top+(rect.height-bandHeight)/2):top;
  const bandBottom=bandTop+bandHeight;
  const fade=Math.min(v.fadeMs,Math.floor((v.endSeconds-v.startSeconds)*500));
  const alpha=Math.round((100-v.opacity)*2.55).toString(16).padStart(2,"0").toUpperCase();
  const roundPath=(x0,y0,x1,y1,r)=>{
   const k=.55228475,rr=Math.max(0,Math.min(r,(x1-x0)/2,(y1-y0)/2));
   const f=n=>Math.round(n*100)/100;
   if(rr<1)return "m "+x0+" "+y0+" l "+x1+" "+y0+" "+x1+" "+y1+" "+x0+" "+y1;
   return "m "+f(x0+rr)+" "+y0+" l "+f(x1-rr)+" "+y0+
    " b "+f(x1-rr+rr*k)+" "+y0+" "+x1+" "+f(y0+rr-rr*k)+" "+x1+" "+f(y0+rr)+
    " l "+x1+" "+f(y1-rr)+" b "+x1+" "+f(y1-rr+rr*k)+" "+f(x1-rr+rr*k)+" "+y1+" "+f(x1-rr)+" "+y1+
    " l "+f(x0+rr)+" "+y1+" b "+f(x0+rr-rr*k)+" "+y1+" "+x0+" "+f(y1-rr+rr*k)+" "+x0+" "+f(y1-rr)+
    " l "+x0+" "+f(y0+rr)+" b "+x0+" "+f(y0+rr-rr*k)+" "+f(x0+rr-rr*k)+" "+y0+" "+f(x0+rr)+" "+y0;
  };
  const shape=(color,path,layer=0)=>"Dialogue: "+layer+","+assTime(v.startSeconds)+","+assTime(v.endSeconds)+",QuestionBody"+i+",,0,0,0,,{\\an7\\pos(0,0)\\bord0\\shad0\\1c"+assColor(color)+"\\alpha&H"+alpha+"&\\fad("+fade+","+fade+")\\p1}"+path+"{\\p0}";
  const outer=roundPath(left,top,right,bottom,radius);
  const inner=roundPath(left+bw,top+bw,right-bw,bottom-bw,Math.max(0,radius-bw));
  const background=[...(bw?[shape(v.borderColor,outer)]:[]),shape(v.backgroundColor,bw?inner:outer)];
  // The title band follows the outer top/bottom corner radius; the body remains clipped by the card silhouette.
  // CSS clips the title band to the outer card: only the exposed outer corners are rounded.
  const bandPath=(()=>{
   const x0=left+bw,x1=right-bw,y0=bandTop,y1=bandBottom;
   const rr=Math.max(0,Math.min(radius-bw,(x1-x0)/2,y1-y0));
   const k=.55228475,f=n=>Math.round(n*100)/100;
   if(rr<1||v.titleVerticalAlign==="middle")return roundPath(x0,y0,x1,y1,0);
   if(v.titleVerticalAlign==="bottom")
    return "m "+x0+" "+y0+" l "+x1+" "+y0+" l "+x1+" "+f(y1-rr)+
     " b "+x1+" "+f(y1-rr+rr*k)+" "+f(x1-rr+rr*k)+" "+y1+" "+f(x1-rr)+" "+y1+
     " l "+f(x0+rr)+" "+y1+" b "+f(x0+rr-rr*k)+" "+y1+" "+x0+" "+f(y1-rr+rr*k)+" "+x0+" "+f(y1-rr);
   return "m "+f(x0+rr)+" "+y0+" l "+f(x1-rr)+" "+y0+
    " b "+f(x1-rr+rr*k)+" "+y0+" "+x1+" "+f(y0+rr-rr*k)+" "+x1+" "+f(y0+rr)+
    " l "+x1+" "+y1+" l "+x0+" "+y1+" l "+x0+" "+f(y0+rr)+
    " b "+x0+" "+f(y0+rr-rr*k)+" "+f(x0+rr-rr*k)+" "+y0+" "+f(x0+rr)+" "+y0;
  })();
  background.push(shape(v.titleBackgroundColor??v.backgroundColor,bandPath));
  const textWidth=Math.max(20,rect.width-2*(v.padding+bw));
  const wrap=(text,size)=>{
   const lines=[];
   for(const paragraph of text.split("\n")){
    let line="";
    for(const word of paragraph.split(/\s+/).filter(Boolean)){
     const trial=line?line+" "+word:word;
     if(line&&overlayTextWidth(trial,size)>textWidth){lines.push(line);line=word;}else line=trial;
    }
    lines.push(line);
   }
   return lines.join("\\N");
  };
  const x=v.align==="left"?left+v.padding+bw:v.align==="right"?right-v.padding-bw:Math.round((left+right)/2);
  const alignment=v.align==="left"?4:v.align==="right"?6:5;
  const textLine=(name,y,text,size,availableHeight)=>{
   const lines=wrap(text,size).split("\\N");
   const lineHeight=size*1.2;
   const fit=Math.min(1,availableHeight/Math.max(1,lines.length*lineHeight));
   const actualSize=Math.max(8,Math.floor(size*fit));
   const safe=wrap(text,actualSize).split("\\N").map(line=>line.replace(/[{}\\]/g,"")).join("\\N");
   return "Dialogue: 1,"+assTime(v.startSeconds)+","+assTime(v.endSeconds)+","+name+i+",,0,0,0,,{\\an"+alignment+"\\pos("+Math.round(x)+","+Math.round(y)+")\\fs"+actualSize+"\\bord0\\shad0\\alpha&H"+alpha+"&\\fad("+fade+","+fade+")}"+safe;
  };
  const titleCenter=bandTop+bandHeight/2;
  const bodyTop=v.titleVerticalAlign==="top"?bandBottom:top;
  const bodyBottom=v.titleVerticalAlign==="bottom"?bandTop:bottom;
  const bodyCenter=(bodyTop+bodyBottom)/2;
  return [...background,
   textLine("QuestionTitle",titleCenter,v.title,v.titleSize,Math.max(10,bandHeight-8)),
   textLine("QuestionBody",bodyCenter,v.text,v.textSize,Math.max(10,bodyBottom-bodyTop-2*v.padding))
  ];
 }).join("\n");
 writeFileSync(file,head+style+"\n"+questionStyles+events+qEvents+"\n","utf-8");
 return file;
}
function validateImageOverlays(data){
 const configured=data.imageOverlays===undefined?[]:data.imageOverlays;
 if(!Array.isArray(configured)||configured.some(i=>i?.timelineEnabled!==undefined&&typeof i.timelineEnabled!=="boolean"))
   throw Error("Configuração de B-roll inválida.");
 const items=configured.filter(i=>i?.timelineEnabled!==false);
 if(items.length>20)throw Error("Máximo de 20 mídias por vídeo.");
 if(items.length&&!intentionFolder.test(data.intentionId||""))throw Error("ID da intenção inválido para renderizar imagens.");
 return items.map((item,index)=>{
  if(!item||typeof item.filename!=="string"||!imageFilename.test(item.filename)||
     !Number.isFinite(item.startSeconds)||item.startSeconds<0||
     !Number.isFinite(item.durationSeconds)||item.durationSeconds<=0||item.durationSeconds>600||
     !["top","center","bottom"].includes(item.position)||
     !Number.isFinite(item.widthPercent)||item.widthPercent<10||item.widthPercent>100||
     (item.layout!==undefined&&!["overlay","split","element"].includes(item.layout))||
      (item.layout==="element"&&(!/\.(png|mp4|mov|webm)$/i.test(item.filename)||!Number.isFinite(item.elementX)||item.elementX<0||item.elementX>100||!Number.isFinite(item.elementY)||item.elementY<0||item.elementY>100||!Number.isFinite(item.elementScale)||item.elementScale<5||item.elementScale>500||!Number.isFinite(item.elementOpacity)||item.elementOpacity<0||item.elementOpacity>100))||
     (item.blurBackground!==undefined&&typeof item.blurBackground!=="boolean")||
      (item.chromaKey!==undefined&&(typeof item.chromaKey!=="boolean"||! /\.(mp4|mov|webm)$/i.test(item.filename)))||
      (item.audioMuted!==undefined&&typeof item.audioMuted!=="boolean")||
      [item.audioVolume,item.originalVolume,item.featherPercent].some(n=>n!==undefined&&(!Number.isInteger(n)||n<0||n>100))||
      (item.blurIntensity!==undefined&&(!Number.isInteger(item.blurIntensity)||item.blurIntensity<0||item.blurIntensity>100))||
      (item.protectFromSilenceCuts!==undefined&&typeof item.protectFromSilenceCuts!=="boolean")||
     (item.layout==="split"&&(!Number.isFinite(item.splitPercent)||item.splitPercent<20||item.splitPercent>80||!["top","bottom","left","right"].includes(item.splitPosition))))
   throw Error("Configuração inválida para imagem "+(index+1)+".");
  const file=mediaPath(videos,data.intentionId,item.filename);
  if(!file)throw Error("Clipe vinculado indisponível. Restaure o original em videos/_clips/ para "+item.filename);
  if(!existsSync(file)||!statSync(file).isFile())throw Error("Imagem não encontrada: "+data.intentionId+"/"+item.filename);
  if(statSync(file).size>(/\.(mp4|mov|webm)$/i.test(item.filename)?500:20)*1024*1024)throw Error("Mídia excede o tamanho permitido: "+item.filename);
  return {...item,...slideFields(item),...sceneFields(item),...linkedFields(item),file,...(item.effects!==undefined?{effects:validateMotion(item.effects)}:{})};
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
// The standalone finishing editor can run in a later request. Bind its time map
// to both files so a replaced recording or edited MP4 cannot reuse stale offsets.
function finalMapPath(paths){return join(paths.work,".pilula-final-time-map.json");}
async function publishYoutubeVideo(intentionId,finalManualCuts,cache,finalMarks,edgeFades){
 if(previewSeconds>0)return null;
 const paths=ensureProductionDirectories(intentionId);
 let cuts=finalManualCuts?.length?validateFinalManualCuts(finalManualCuts):[];
 if(!existsSync(paths.output))throw Error("pilula-editado.mp4 não encontrado para liberar ao YouTube.");
 const started=Date.now();
 const label="Vídeo liberado para YouTube";
 const edges=validateEdges(edgeFades);
 const legacy=union(cuts.map(c=>({start:c.startSeconds,end:c.endSeconds})),Infinity);
 const mapFile=finalMapPath(paths);
 const saved=existsSync(mapFile)?JSON.parse(readFileSync(mapFile,"utf8")):null;
 let effects=[];
 if(validateFinalMarks(finalMarks)||saved?.anchors?.length){
  const map=saved;
  if(!map||(finalMarks&&map.source!==finalMarks.source)||map.output!==await cache.hash(paths.output)||
     map.source!==await cache.hash(paths.input))
    throw Error("Gere novamente o vídeo completo para sincronizar as marcas de corte final.");
  const marks=validateFinalMarks(finalMarks,map.duration);
  const scenes=map.scenes??[];
  const projected=scenes.length?sceneMarks(marks?.intervals??[],map.removed,scenes):projectFinalMarks(marks?.intervals??[],map.removed,map.duration);
  const length=sceneTime(map.duration,map.removed,[])+scenes.reduce((n,s)=>n+s.seconds,0);
  const anchors=[...(map.anchors??[]),...(marks?.intervals??[])].map(a=>({...a,start:sceneTime(a.start,map.removed,scenes)}));
  effects=transitionPlan(length,[],union([...projected,...legacy],length),anchors,edges).effects;
  const duration=await videoDuration(paths.output);
  if(cuts.some(c=>c.endSeconds>duration+.001))throw Error("Corte final fora da duração de pilula-editado.mp4.");
  cuts=union([...projected,...cuts.map(c=>({start:c.startSeconds,end:c.endSeconds}))],duration)
    .map(r=>({startSeconds:r.start,endSeconds:r.end}));
 }
 else if(edges)effects=transitionPlan(await videoDuration(paths.output),[],legacy,[],edges).effects;
 if(effects.length>100)throw Error("Máximo de 100 transições por produção.");
 await cache.stage("youtube",label,{version:2,source:await cache.hash(paths.output),cuts,effects,renderer:String(transitionArgs),algorithm:String(applyTimelineCuts),tool:await cache.hash(join(root,"scripts/bej-review-cuts.mjs"))},paths.youtubeOutput,async tmp=>{
  if(!cuts.length&&!effects.length)return copyFileSync(paths.output,tmp);
  const duration=await videoDuration(paths.output);
  if(cuts.some(c=>c.endSeconds>duration+0.001))throw Error("Corte final fora da duração de pilula-editado.mp4 ("+duration.toFixed(3)+"s).");
  if(!effects.length)return applyTimelineCuts(paths.output,tmp,cuts,duration,label,cache);
  const intermediate=tmp+".cuts.mp4";
  const input=cuts.length?intermediate:paths.output;
  try{
   if(cuts.length)await applyTimelineCuts(paths.output,intermediate,cuts,duration,label,cache,"Cortes · 1/2");
   await run("ffmpeg",transitionArgs(input,tmp,effects,await reviewFrameRate(input)),label,null,cache,keptSeconds(duration,cuts),cuts.length?"Transições · 2/2":"Transições");
  }finally{rmSync(intermediate,{force:true});}
 },assertVideoStream);
 return {file:"videos/"+intentionId+"/output/pilula-liberada-youtube.mp4",duration:elapsed(Date.now()-started),cutCount:cuts.length};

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
async function applyTimelineCuts(source,destination,cuts,duration,label,cache,pass){
 const merged=reviewCuts([],cuts,duration);
 const args=reviewCutArgs(source,destination,merged,duration,null);
 await withReviewGraph(args, argv => run("ffmpeg",argv,label,null,cache,keptSeconds(duration,merged),pass));
}
async function finalSilence(source,destination,settings,id,skipSilenceCuts=false,protectedOverlays=[],timeline,cache){
 if(skipSilenceCuts){copyFileSync(source,destination);log("⏭️ Corte automático de silêncios desativado nesta produção");return []; }
 const folder=productionPaths(id).work,report=join(folder,".pilula-final-silence.cuts.json"),temp=join(folder,".pilula-final-silence.tmp.mp4");
 rmSync(temp,{force:true});rmSync(report,{force:true});
 try{
  const rangesFile=join(folder,".pilula-protected-broll.json");
  const protectedRanges=protectedOverlays.filter(item=>item.protectFromSilenceCuts!==false).map(item=>({start:item.startSeconds,end:item.startSeconds+item.durationSeconds}));
  try{
   const args=["scripts/bej-video-silences.py",source,"--output",temp,"--report",report,"--min-silence",String(settings.minSilence),"--min-cut",String(settings.minCut),"--margin",String(settings.margin)];
   if(protectedRanges.length){writeFileSync(rangesFile,JSON.stringify(protectedRanges),"utf-8");args.push("--protected-ranges",rangesFile);log("🛡️ Protegendo "+protectedRanges.length+" intervalo(s) de B-roll ou transição");}
   await run(python,[...args,"--progress"],"Corte final de silêncios",null,cache);
  }finally{rmSync(rangesFile,{force:true});}
  const analysis=JSON.parse(readFileSync(report,"utf-8"));
  // Keep the original clock alongside this analysis, never inside the project.
  if(timeline)writeFileSync(report,JSON.stringify({...analysis,timeline}));
  const cuts=analysis.proposed_cuts.map(c=>({startSeconds:c.start,endSeconds:c.end}));
  if(existsSync(temp))renameSync(temp,destination);else copyFileSync(source,destination);
  await assertVideoStream(destination,"Cortes finais de silêncio");
  return cuts;
 }finally{rmSync(temp,{force:true});}
}
function traditionalBrollCaptionArgs(overlays=[]){
 const ranges=overlays.filter(item=>!item.slide&&item.layout!=="split"&&item.layout!=="element").map(item=>[item.startSeconds,item.startSeconds+item.durationSeconds]);
 return ranges.length?["--hide-captions-ranges",JSON.stringify(ranges)]:[];
}
function safeCaptionArgs(id,area){
 if(id.startsWith("video-")||area===undefined||area===null||area.preset==="legacy")return [];
 if(!area||typeof area!=="object"||!["universal","youtube","tiktok","instagram","custom"].includes(area.preset)||!Number.isFinite(area.bottomPercent)||area.bottomPercent<10||area.bottomPercent>40)throw Error("Área segura das legendas inválida.");
 return ["--safe-bottom-percent",String(area.bottomPercent)];
}
function validateList(file,label){
 const items=JSON.parse(readFileSync(file,"utf8"));
 if(!Array.isArray(items)||!items.length)throw Error(label+" sem resultados.");
}

async function transcribe(cache,source,work){
 const file=join(work,".pilula-whisper.json"),ass=join(work,".pilula-whisper.tmp.ass");
 const tool="scripts/bej-video-captions.py";
 await cache.stage("whisper","Transcrição Whisper",{
  version:1,source:await cache.hash(source),tool:await cache.hash(join(root,tool)),python
 },file,async tmp=>{
  try{await run(python,[tool,source,"--output",ass,"--cues-output",tmp],"Transcrição Whisper");}
  finally{rmSync(ass,{force:true});}
 },validateList);
 return file;
}

function renderResult(cache,started){
 const total=elapsed(Date.now()-started);
 return {summary:cache.summary(),timings:{stages:cache.stages.map(s=>({label:s.label,duration:elapsed(s.ms)})),total,renderTotal:total}};
}

async function originalSilences(cache,paths,source,minimum){
    const analysisFile=join(paths.work,".pilula-original-silences.json");
    const tool=join(root,"scripts","bej-video-silences.py");
    await cache.stage("originalSilences","Análise de silêncios na gravação",
      {source,minimum,tool:await cache.hash(tool)},analysisFile,async tmp=>{
        await run(python,[tool,paths.input,"--analyze-only","--report",tmp,"--min-silence",String(minimum)],"Analisando silêncios");
        const {detected_silences}=JSON.parse(readFileSync(tmp,"utf8"));
        if(source!==await cache.hash(paths.input))throw Error("A gravação mudou durante a análise.");
        writeFileSync(tmp,JSON.stringify({source,minimum,intervals:detected_silences}));
      },file=>readSilenceAnalysis(file,source));
    return readSilenceAnalysis(analysisFile,source);
}

async function renderReviewedSilences(second,tmp,intervals,cache){
 const duration=await videoDuration(second);
 const cuts=union(intervals,duration).map(r=>({startSeconds:r.start,endSeconds:r.end}));
 if(!cuts.length)return copyFileSync(second,tmp);
 await applyTimelineCuts(second,tmp,cuts,duration,"Supressão dos silêncios revisados",cache);
}

async function renderIntermediates(x){
 const {id,preview,subtitles,scriptFile,cues,overlays:originalItems,textOverlays=[],questionBoxes=[],pattern,patternStart,patternDuration,customCuts,timelineCuts,silence,skipSilenceCuts,approvedFile,manuallyCut,subtitleSafeArea}=x;
 const format=id.startsWith("video-")?"16:9":"9:16";
 const duration=await videoDuration(preview);
 const scenes=scenePlan(originalItems);
 if(scenes.some((s,i)=>i>0&&s.at===scenes[i-1].at))throw Error("Escolha pontos diferentes para inserir as cenas comentadas.");
 const overlays=[];
 for(const [index,item] of originalItems.entries()){
  if(!item.scene){overlays.push(item);continue;}
  const {offset,seconds,hold}=item.scene;
  if(seconds>await videoDuration(item.file)+.04)throw Error("A cena excede a duração de "+item.filename+". Reduza a duração da cena.");
  item.sceneAudio=await hasAudio(item.file);
  const hash=await x.cache.hash(item.file);
  for(const last of [false,true]){
   const length=last?item.durationSeconds-offset:offset;
   if(length<.001||(last&&!hold))continue;
   const file=join(productionPaths(id).work,".scene-"+index+(last?"-end":"-start")+".png");
   const label="Quadro da cena "+(index+1)+(last?" · final":" · inicial");
   const stamp=last?Math.max(0,seconds-.5):0;
   await x.cache.stage("still"+index+last,label,{hash,seconds,last},file,tmp=>
    run("ffmpeg",["-loglevel","error","-y","-ss",String(stamp),"-i",item.file,"-an",
      ...(last?["-t",String(seconds-stamp)]:["-frames:v","1"]),"-update","1",tmp],label),
    async path=>{if(!statSync(path).size)throw Error("Quadro indisponível.");});
   overlays.push({...item,scene:undefined,file,filename:basename(file),audioMuted:true,chromaKey:false,
    effects:undefined,transitions:undefined,startSeconds:item.startSeconds+(last?offset:0),durationSeconds:length});
  }
 }
 const visualEffects=validateEffects(x.visualEffects,duration);
 const look={
  recording:renderEffects(visualEffects,"recording"),
  media:renderEffects(visualEffects,"media"),
  frame:renderEffects(visualEffects,"frame",format==="16:9")
 };
 const transitionClips=validateTransitionClips(x.transitionClips,duration);
 const project={correctedSubtitles:cues,imageOverlays:overlays,textOverlays,transitionClips};
 const transitions=clipFilters([...transitionClips,...linkedClips(project,duration)]);
 const zooms=validateZooms(x.zoomClips);
 if(zooms.some(z=>z.startSeconds+z.durationSeconds>duration+.1))throw Error("Zoom fora da gravação.");
 const {cache}=x;
 const review=validateSilenceReview(x.silenceReview);
 const marks=validateFinalMarks(x.finalMarks,duration);
 if(marks&&marks.source!==await cache.hash(preview))
   throw Error("As marcas de corte final pertencem a outra gravação. Confira o rolo original.");
 if(review&&!skipSilenceCuts&&review.source!==await cache.hash(preview))
   throw Error("As decisões de silêncio pertencem a outra gravação. Confira a análise no editor visual.");
 if(pattern?.trim()&&(!Number.isFinite(patternStart)||!Number.isFinite(patternDuration)||patternStart<0||patternDuration<=0||patternDuration>120||patternStart+patternDuration>duration+0.1))
  throw Error("Intervalo do padrão de uso inválido.");
 const limits={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
 if(!skipSilenceCuts&&(!silence||Object.entries(limits).some(([key,[min,max]])=>!Number.isFinite(silence[key])||silence[key]<min||silence[key]>max)))
  throw Error("Configuração de cortes de silêncio inválida.");

 let approved=[];
 if(x.visual){
  // Only include the approvals visible in this editor, never a previous session's plan.
  if(!Array.isArray(x.approved)||x.approved.length>100)throw Error("Lista de cortes aprovados inválida.");
  approved=x.approved.map(({start,end,phrase})=>({startSeconds:start,endSeconds:end,phrase}));
  reviewCuts(approved,timelineCuts,duration);
 }else if(customCuts?.trim()){
  if(!existsSync(approvedFile))throw Error("Plano de cortes personalizados ausente. Revise e aprove os cortes novamente.");
  const plan=JSON.parse(readFileSync(approvedFile,"utf-8"));
  const phrases=customCuts.split(";").map(p=>p.replaceAll("*","").trim()).filter(Boolean);
  if(!Array.isArray(plan)||!plan.length||plan.length!==phrases.length||plan.some((c,i)=>!c?.approved||c.phrase!==phrases[i]||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end<=c.start||c.end>duration+0.01))throw Error("Plano de cortes incompatível com a produção. Revise as aprovações.");
  approved=plan.map(c=>({startSeconds:c.start,endSeconds:c.end,phrase:c.phrase})).sort((a,b)=>a.startSeconds-b.startSeconds);
 }
 const captionLabel=x.visual?"Legendas do editor visual":x.imported?"Legendas importadas (sem Whisper)":"Legendas revisadas";
 const folder=productionPaths(id).work,first=join(folder,"pilula-intermediario-01.mp4"),second=join(folder,"pilula-intermediario-02.mp4");
 const corrections=x.visual?join(folder,".pilula-visual-cues.json"):x.transcript??productionPaths(id).correctionsFile;
 if(!x.transcript)writeFileSync(corrections,JSON.stringify(cues,null,2)+"\n","utf-8");
 const ass=join(folder,".pilula-cache.ass");
 const tool="scripts/bej-video-captions.py";
 const options=[...safeCaptionArgs(id,subtitleSafeArea),...traditionalBrollCaptionArgs(overlays)];
 if(x.visual&&!cues.length)options.push("--allow-empty-cues");
 const layout=options.includes("--safe-bottom-percent")?cues.map(c=>captionRows(c,subtitleSafeArea)):null;
 const wordPlan=captionWordPlan(cues);
 if(wordPlan&&id.startsWith("video-"))options.push("--wide-captions");
 const fades=cues.map(c=>elementSpans(c,duration));
 const captions=await cache.stage("captions",captionLabel,{
  version:1,tool:await cache.hash(join(root,tool)),script:await cache.hash(scriptFile),cues,options,layout,fades,wordPlan,
  pattern:pattern?.trim()?[pattern.trim(),patternStart,patternDuration]:null,algorithm:String(addUsagePatternOverlay)
 },ass,async tmp=>{
  const plan=tmp+".layout.json";
  try{
   writeFileSync(plan+".fades",JSON.stringify(fades));
   if(wordPlan)writeFileSync(plan+".words",JSON.stringify(wordPlan));
   if(layout)writeFileSync(plan,JSON.stringify(layout));
   await run(python,[tool,preview,"--output",tmp,"--script",scriptFile,"--cues-input",corrections,...options,"--caption-fades",plan+".fades",
    ...(wordPlan?["--caption-words",plan+".words"]:[]),
    ...(layout?["--caption-layout",plan]:[])],captionLabel);
  }finally{if(wordPlan)rmSync(plan+".words",{force:true});rmSync(plan+".fades",{force:true});if(layout)rmSync(plan,{force:true});}
  if(pattern?.trim())addUsagePatternOverlay(tmp,pattern.trim(),patternStart,patternDuration);
 },file=>{
  if(!readFileSync(file,"utf8").includes("[Events]"))throw Error("Arquivo de legendas ASS inválido.");
 });

 // All visual elements share the original recording timeline.
 if(textOverlays.some(item=>item.startSeconds>=duration||item.endSeconds>duration+0.1)){
  throw Error("Uma frase sobreposta ultrapassa a duração da gravação original ("+duration.toFixed(2)+"s).");
 }
 const media=[];
 for(const {file,protectFromSilenceCuts,timelineLocked,timelineEnabled,...visual} of overlays)media.push({...visual,content:await cache.hash(file)});
 log("❓ Caixinhas recebidas na composição: "+questionBoxes.length+(questionBoxes.length?" · "+questionBoxes.map(v=>v.startSeconds.toFixed(3)+"–"+v.endSeconds.toFixed(3)+"s").join(", "):" · NENHUMA"));
 const composition="Intermediário 1 · "+format+" · B-roll, textos e legendas";
 const composed=await cache.stage("composition",composition,{
  version:4,source:await cache.hash(preview),format,captions,media,textOverlays,questionBoxes,zooms,transitions,look,
  area:(textOverlays.length||questionBoxes.length)?subtitleSafeArea:null,algorithm:[String(imageRenderArgs),String(motionFilter),String(writeTextOverlaysAss)]
 },first,async tmp=>{
  copyFileSync(ass,subtitles);
  const phraseFile=(textOverlays.length||questionBoxes.length)?writeTextOverlaysAss(id,textOverlays,subtitleSafeArea,duration,questionBoxes):null;
  if(questionBoxes.length){
   if(!phraseFile||!existsSync(phraseFile))throw Error("Caixinhas recebidas, mas o arquivo ASS não foi criado.");
   const assText=readFileSync(phraseFile,"utf8");
   const expected=questionBoxes.length*2;
   const actual=(assText.match(/Dialogue: 1,[^\n]*,Question(?:Title|Body)\d+,/g)||[]).length;
   if(actual!==expected)throw Error("Caixinhas incompletas no ASS: esperado "+expected+" textos, encontrados "+actual+".");
   log("❓ Caixinhas incluídas no ASS: "+questionBoxes.length+" · "+phraseFile);
  }else log("⚠️ Composição sem caixinhas: nenhum arquivo .pilula-frases.ass será gerado.");
  // Incremental rendering is safe for independent ASS layers. Temporal media
  // effects, B-roll and zoom still use the original full-length composition.
  const audioMedia=overlays.filter(item=>/\.(mp4|mov|webm)$/i.test(item.filename)&&item.audioMuted===false);
  const blockers=[
   ...(duration<40?["vídeo curto ("+duration.toFixed(1)+"s)"]:[]),
   ...(transitions.audio?["transições de áudio"]:[])
  ];
  if(audioMedia.length)log("🔊 Áudio de B-roll: "+audioMedia.length+" mídia(s) serão mixadas separadamente.");
  const incremental=blockers.length===0;
  log("🧩 Diagnóstico incremental: "+(incremental?"habilitado":"bloqueado · "+blockers.join(" · "))+
   " · B-rolls: "+overlays.length+" · zooms: "+zooms.length+
   " · efeitos: "+visualEffects.length+" · caixinhas: "+questionBoxes.length);
  if(incremental){
   await renderIncrementalComposition({
    cache,run,log,preview,subtitles,phraseFile,questionBoxes,textOverlays,
    duration,format,id,folder,tmp,assFilterArgument,
    overlays,zooms,transitions,look,imageRenderArgs,visualEffects,transitionClips,hasAudio
   });
  }else{
   log("🧩 Composição integral de segurança: "+blockers.join(" · ")+".");
   const args=await imageRenderArgs(preview,overlays,id,phraseFile,zooms,transitions,duration,look);
   const estimate=x.imported&&format==="9:16";
   const start=Date.now();
   await withReviewGraph([...args,"-t",String(duration),tmp],argv=>run("ffmpeg",argv,composition,estimate?describeEstimate("Renderização com legendas revisadas",duration):undefined,cache,duration));
   if(estimate)recordStage("Renderização com legendas revisadas",Date.now()-start,duration);
  }
 },assertVideoStream);

 const cuts=reviewCuts(approved,timelineCuts,duration);
 const cutVideo=await cache.stage("cuts","Intermediário 2 · personalizados e tesoura",{
  version:1,composed,cuts,tool:await cache.hash(join(root,"scripts/bej-review-cuts.mjs"))
 },second,async tmp=>{
  if(!cuts.length)return copyFileSync(first,tmp);
  await withReviewGraph(reviewCutArgs(first,tmp,cuts,duration,await reviewFrameRate(first)), argv => run("ffmpeg",argv,"Cortes na linha do tempo original",null,cache,keptSeconds(duration,cuts)));
 },assertVideoStream);
 if(approved.length){
  const report=approved.map(c=>({start:c.startSeconds,end:c.endSeconds,phrase:c.phrase}));
  writeFileSync(manuallyCut.replace(/\.mp4$/, ".manual-cuts.json"),JSON.stringify(report,null,2),"utf-8");
 }
 const protectedRanges=union([
  ...originalItems.filter(v=>v.protectFromSilenceCuts!==false)
    .map(v=>({start:v.startSeconds,end:v.startSeconds+v.durationSeconds})),
  ...effectProtection(visualEffects),...transitionRanges(project,duration)
 ],duration);
 const ranges=remapImages(protectedRanges.map(({start,end})=>({startSeconds:start,durationSeconds:end-start})),cuts)
   .map(({startSeconds,durationSeconds})=>({startSeconds,durationSeconds}));
 const destination=previewSeconds>0?join(folder,"pilula-teste.mp4"):productionPaths(id).output;
 const output=scenes.length?join(folder,".pilula-before-scenes.mp4"):destination;
 const settings=skipSilenceCuts?null:{silence,ranges,tool:await cache.hash(join(root,"scripts/bej-video-silences.py"))};
 const timeline={source:await cache.hash(preview),cuts};
 const manual=cuts.map(c=>({start:c.startSeconds,end:c.endSeconds}));
 const removed=[...manual];
 const anchors=[];
 if((scenes.length||x.visual||review||marks)&&!skipSilenceCuts){
  const analysis=await originalSilences(cache,{input:preview,work:folder},timeline.source,silence.minSilence);
  const plan=silencePlan(analysis,duration,silence,manual,protectedRanges,review);
  if(plan.pending.length)throw Error("Há decisões de silêncio sem correspondência. Reanalise e confira as pausas no editor visual.");
  // Manual cuts are already burnt into intermediate 2. Project only surviving parts.
  const parts=plan.rows.flatMap(row=>row.parts);
  removed.push(...parts);
  for(const row of plan.rows)if(row.decision?.transition)
    for(const part of row.parts)anchors.push({start:part.start,transition:row.decision.transition});
  const intervals=parts.map(r=>({start:mapTime(r.start,cuts),end:mapTime(r.end,cuts)}));
  await cache.stage("silence","Silêncios revisados",{cutVideo,review,intervals,
    algorithm:String(renderReviewedSilences),tool:await cache.hash(join(root,"scripts","bej-review-cuts.mjs"))},
    output,tmp=>renderReviewedSilences(second,tmp,intervals,cache),assertVideoStream);
 }else await cache.stage("silence",skipSilenceCuts?"Silêncios preservados":"Corte final de silêncios",{
  version:1,cutVideo,settings,algorithm:String(finalSilence)
 },output,tmp=>finalSilence(second,tmp,silence,id,skipSilenceCuts,ranges,timeline,cache),assertVideoStream);
 if(scenes.length){
  const gaps=union(removed,duration);
  const signature=await Promise.all(scenes.map(async s=>{
   const {file,...item}=originalItems[s.index];
   return {...item,hash:await cache.hash(file)};
  }));
  const label="Inserir cenas comentadas";
  const rate=await reviewFrameRate(preview);
  await cache.stage("scenes",label,{signature,rate,gaps,source:timeline.source,base:await cache.hash(output),
   code:String(sceneArgs)+String(sceneTime)},destination,tmp=>
    run("ffmpeg",sceneArgs(output,preview,tmp,originalItems,scenes,gaps,format==="16:9",rate),label,null,cache,
      sceneTime(duration,gaps,[])+scenes.reduce((n,s)=>n+s.seconds,0)),assertVideoStream);
 }
 if(!previewSeconds){
  const file=finalMapPath(productionPaths(id));
  if(marks||anchors.length){
   const map={source:timeline.source,anchors,scenes,output:await cache.hash(destination),duration,removed:union(removed,duration)};
   writeFileSync(file+".tmp",JSON.stringify(map));
   renameSync(file+".tmp",file);
  }else rmSync(file,{force:true});
 }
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
  const p=spawn("ffprobe",["-v","error","-show_entries","stream=codec_type","-of","csv=p=0",file]);
  let out="";let err="";
  p.stdout.on("data",d=>out+=d);
  p.stderr.on("data",d=>err+=d);
  p.on("error",fail);
  p.on("close",code=>code===0?ok(out):fail(Error("FFprobe falhou ao validar "+label+": "+err.trim())));
 });
 if(!streams.split(/\r?\n/).some(line=>line.trim()==="audio"))throw Error(label+" não contém áudio.");
 if(!streams.split(/\r?\n/).some(line=>line.trim()==="video")){
  throw Error(label+" não contém faixa de vídeo. Processamento interrompido para evitar gerar MP4 somente com áudio.");
 }
}
function hasAudio(file){
 return new Promise((resolve,reject)=>{
  const probe=spawn("ffprobe",["-v","error","-select_streams","a:0","-show_entries","stream=index","-of","csv=p=0",file]);
  let out="";
  probe.stdout.on("data",chunk=>out+=chunk);
  probe.stderr.resume();
  probe.on("error",reject);
  probe.on("close",code=>code===0?resolve(Boolean(out.trim())):reject(Error("Falha ao verificar o áudio do B-roll.")));
 });
}

async function imageRenderArgs(source,overlays,intentionId,phraseFile,zooms,transitions,duration,look,segmentStart=0,videoOnly=false){
 const suffix=filter=>filter?","+filter:"";
 const camera=zooms.map(z=>motionFilter(z,true)).join("")+suffix(look.recording);
 const args=["-hide_banner","-loglevel","error","-y","-nostdin",...(segmentStart?["-ss",String(segmentStart)]:[]),"-i",source];
 const horizontal=intentionId.startsWith("video-");
 const canvasW=horizontal?1920:1080,canvasH=horizontal?1080:1920;
 const base="scale="+canvasW+":"+canvasH+":force_original_aspect_ratio=decrease,pad="+canvasW+":"+canvasH+":(ow-iw)/2:(oh-ih)/2,setsar=1"+(segmentStart?",setpts=PTS-STARTPTS+"+segmentStart+"/TB":"");
 const captions=(look.media?look.media+",":"")+"ass=videos/"+intentionId+"/work/.pilula-legendas.ass"+(phraseFile?","+assFilterArgument(phraseFile):"");
 if(overlays.length===0&&!transitions.video){
  args.push("-vf",base+",format=yuv420p"+camera+","+captions+suffix(look.frame)+(segmentStart?",setpts=PTS-STARTPTS":""),"-map","0:v:0");
 }else{
  // Composite first, then burn subtitles so split-screen panels cannot hide them.
  const filters=["[0:v]"+base+",format=yuv420p"+camera+"[v0]"];
  const pairs=splitWindows(overlays,horizontal);
  const sources=[];
  const sounds=[];
  let current="v0";
  for(let i=0;i<overlays.length;i++){
   const item=overlays[i],video=/\.(mp4|mov|webm)$/i.test(item.filename);
   if(video)args.push("-stream_loop","-1","-t",String(item.durationSeconds));
   if(/\.webm$/i.test(item.filename))args.push(...await webmDecoder(item.file));
   args.push("-i",item.file);
   const media="["+(i+1)+":v]"+(video?"setpts=PTS-STARTPTS+"+item.startSeconds+"/TB,":"")+
    (item.chromaKey?"format=rgba,colorkey=0x00ff00:0.22:0.10,":"");
   const end=item.startSeconds+item.durationSeconds;
   let enabled="gte(t,"+item.startSeconds+")*lt(t,"+end+")";
   if(!videoOnly&&video&&item.audioMuted===false&&item.startSeconds<duration&&await hasAudio(item.file)){
    sounds.push({item,input:i+1,end:Math.min(end,duration),enabled});
   }
   const spans=elementSpans(item,duration);
   const a=spans.find(s=>s.side==="in")?.start??item.startSeconds;
   const b=spans.find(s=>s.side==="out")?.end??end;
   let mediaEnabled="gte(t,"+a+")*lt(t,"+b+")";
   const alpha=spans.map(({side,start,end,effect})=>{
    const p="clip((T-"+start+")/"+(end-start)+",0,1)";
    const value="1-"+effect.intensity/100+"*("+(side==="in"?"1-"+p:p)+")";
    return ",geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='alpha(X,Y)*("+value+")':enable='gte(t,"+start+")*lt(t,"+end+")'";
   }).join("");
   const fx=item.effects||spans.length?(video?"":",loop=loop=-1:size=1:start=0")+",format=yuva420p"+motionFilter(item)+alpha:"";
   const panelCamera=camera?",format=yuv420p"+camera:"";
   if(item.slide){
    filters.push(...slideFilters(item,canvasW,canvasH,media,fx,current,i,enabled));
    current="ov"+i;
    continue;
   }
   if(item.layout==="element"){
    // 100% scale means 20% of output width, independent of media source resolution.
    const width=Math.max(2,Math.round(canvasW*0.2*item.elementScale/100/2)*2);
    const opacity=(item.elementOpacity/100).toFixed(3);
    filters.push(media+"format=rgba,scale="+width+":-2:flags=lanczos,format=rgba,colorchannelmixer=aa="+opacity+",setsar=1"+fx+"[el"+i+"]");
    const x="max(0,min(W-w,W*"+(item.elementX/100).toFixed(4)+"-w/2))";
    const y="max(0,min(H-h,H*"+(item.elementY/100).toFixed(4)+"-h/2))";
    filters.push("["+current+"][el"+i+"]overlay=x='"+x+"':y='"+y+"':enable='"+mediaEnabled+"':eof_action=repeat:shortest=0[oe"+i+"]");
    current="oe"+i;
    continue;
   }
   if(item.layout==="split"){
    sources[i]={media,fx};
    const windows=pairs.filter(p=>p.front===i);
    for(const pair of windows){
     const active="gte(t,"+pair.start+")*lt(t,"+pair.end+")";
     for(const [index,panel] of [[pair.back,pair.rear],[i,pair.face]]){
      const input=sources[index],label="pair"+filters.length;
      filters.push(input.media+splitFilter(panel,horizontal,input.fx,index===i?pair:undefined)+"["+label+"]");
      filters.push("["+current+"]["+label+"]overlay=x="+panel.left+":y="+panel.top+
       ":enable='"+active+"':eof_action=repeat:shortest=0["+label+"out]");
      current=label+"out";
     }
     enabled+="*not("+active+")";
     mediaEnabled+="*not("+active+")";
    }
    if(windows.some(p=>p.start<=a&&p.end>=b))continue;
    if(horizontal){
     const mediaWidth=Math.round(canvasW*item.splitPercent/100/2)*2;
     const presenterWidth=canvasW-mediaWidth;
     const mediaX=item.splitPosition==="right"?presenterWidth:0;
     const presenterX=item.splitPosition==="right"?0:mediaWidth;
     // Preserve all details of a vertical screen recording by fitting inside its panel.
     filters.push("[0:v]"+(segmentStart?"setpts=PTS-STARTPTS+"+segmentStart+"/TB,":"")+"scale="+presenterWidth+":"+canvasH+":force_original_aspect_ratio=increase,crop="+presenterWidth+":"+canvasH+",setsar=1"+panelCamera+",format=yuva420p[p"+i+"]");
     filters.push("["+current+"][p"+i+"]overlay=x="+presenterX+":y=0:enable='"+enabled+"':eof_action=pass:shortest=0[sp"+i+"]");
     filters.push(media+"scale="+mediaWidth+":"+canvasH+":force_original_aspect_ratio=decrease,pad="+mediaWidth+":"+canvasH+":(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuva420p"+fx+"[m"+i+"]");
     filters.push("[sp"+i+"][m"+i+"]overlay=x="+mediaX+":y=0:enable='"+mediaEnabled+"':eof_action=repeat:shortest=0[sm"+i+"]");
     current="sm"+i;
     continue;
    }
    const mediaHeight=Math.round(1920*item.splitPercent/100/2)*2;
    const presenterHeight=1920-mediaHeight;
    const mediaY=item.splitPosition==="top"?0:presenterHeight;
    const presenterY=item.splitPosition==="top"?mediaHeight:0;
    // Reframe the speaker in their panel, instead of squeezing the full original frame.
    filters.push("[0:v]"+(segmentStart?"setpts=PTS-STARTPTS+"+segmentStart+"/TB,":"")+"scale=1080:"+presenterHeight+":force_original_aspect_ratio=increase,crop=1080:"+presenterHeight+",setsar=1"+panelCamera+",format=yuva420p[p"+i+"]");
    filters.push("["+current+"][p"+i+"]overlay=x=0:y="+presenterY+":enable='"+enabled+"':eof_action=pass:shortest=0[sp"+i+"]");
    filters.push(media+"scale=1080:"+mediaHeight+":force_original_aspect_ratio=increase,crop=1080:"+mediaHeight+",setsar=1,format=yuva420p"+fx+"[m"+i+"]");
    filters.push("[sp"+i+"][m"+i+"]overlay=x=0:y="+mediaY+":enable='"+mediaEnabled+"':eof_action=repeat:shortest=0[sm"+i+"]");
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
    filters.push(media+(horizontal?"scale="+width+":"+canvasH+":force_original_aspect_ratio=decrease:flags=fast_bilinear":"scale="+width+":-2:flags=fast_bilinear")+",format=yuva420p,setsar=1"+fx+"[img"+i+"]");
    const y=item.position==="top"?"80":item.position==="bottom"?"H-h-100":"(H-h)/2";
    filters.push("["+current+"][img"+i+"]overlay=x=(W-w)/2:y="+y+":enable='"+mediaEnabled+"':eof_action=repeat:shortest=0[ov"+i+"]");
    current="ov"+i;
   }
  }
  filters.push("["+current+"]"+captions+",format=yuv420p"+transitions.video+suffix(look.frame)+(segmentStart?",setpts=PTS-STARTPTS":"")+"[final]");
  if(sounds.length){
   // Match the video loop clock. Keep narration at the lowest requested level during overlaps.
   let level="1";
   const inputs=["[voice]"];
   for(const {item,input,end,enabled} of sounds){
    const start=item.startSeconds,volume=(item.originalVolume??100)/100;
    if(volume<1)level="min("+level+",1-"+(1-volume)+"*("+enabled+"))";
    filters.push("["+input+":a:0]atrim=duration="+(end-start)+
     ",asetpts=PTS-STARTPTS,volume="+(item.audioVolume??100)/100+
     ",adelay="+Math.round(start*1000)+":all=1[clip"+input+"]");
    inputs.push("[clip"+input+"]");
   }
   filters.push("[0:a:0]volume='"+level+"':eval=frame[voice]");
   filters.push(inputs.join("")+"amix=inputs="+inputs.length+":duration=first:normalize=0"+
    suffix(transitions.audio)+",alimiter=limit=0.98:level=false:latency=true[mix]");
  }
  args.push("-filter_complex",filters.join(";"),"-map","[final]");
  if(sounds.length)args.push("-map","[mix]");
 }
 if(!videoOnly&&!args.includes("[mix]")){
  if(transitions.audio)args.push("-af",transitions.audio);
  args.push("-map","0:a?");
 }
 args.push("-c:v","libx264","-preset","veryfast","-crf","22","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-movflags","+faststart");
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
  const snapshot={schemaVersion:1,updatedAt:new Date().toISOString(),intentionId,status,stages:stages.map(({label,ms,videoSeconds,reused})=>({label,ms,reused,...(Number.isFinite(videoSeconds)?{videoSeconds}:{})})),totalMs:stages.reduce((sum,stage)=>sum+stage.ms,0)};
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
  const last=[...stages].reverse().find(stage=>!stage.reused&&stageKey(stage.label)===key&&key&&Number.isFinite(stage.ms)&&stage.ms>0);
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

function run(command,args,label,estimate=null,cache,total,pass){
 return new Promise((ok,fail)=>{
  const started=Date.now();
  log("▶ "+label+" — iniciando");
  const tracker=renderProgress(cache,total,pass);
  if(cache&&command==="ffmpeg")args=["-progress","pipe:1","-nostats",...args];
  const p=spawn(command,args,{cwd:root,stdio:["ignore","pipe","pipe"]});
  p.stdout.on("data",chunk=>{if(cache)tracker.read(chunk.toString());});
  let err="";
  p.stderr.on("data",d=>{err=(err+d.toString()).slice(-4000);});
  const heartbeat=setInterval(()=>{
   const spent=Date.now()-started;
   const remaining=estimate?" | restante estimado "+(spent>=estimate.ms?"acima da previsão":elapsed(estimate.ms-spent)):" | calculando estimativa (sem histórico desta etapa)";
   const report=cache?.progress;
   const lastProgress=report?" | vídeo "+elapsed(report.seconds*1000)+" ("+report.percent.toFixed(1).replace(".",",")+"%)"+(report.speed?" | velocidade "+report.speed:""):"";
   log("⏳ "+label+" — em andamento há "+elapsed(spent)+remaining+lastProgress+" (PID "+p.pid+")");
  },15000);
  let settled=false;
  const finish=(error)=>{
    if(settled)return;
    settled=true;clearInterval(heartbeat);
    if(error){log("❌ "+label+" — falhou após "+elapsed(Date.now()-started));fail(error);}
    else{tracker.finish();log("✅ "+label+" — concluído em "+elapsed(Date.now()-started));ok();}
  };
  p.on("error",error=>finish(error));
  p.on("close",code=>finish(code===0?null:new Error(label+" falhou (código "+code+"): "+err)));
 });
}
const allowed=new Set(["http://localhost:5173","http://127.0.0.1:5173","http://localhost:4173","http://127.0.0.1:4173"]);
function readSilenceAnalysis(file,source){
 const report=JSON.parse(readFileSync(file,"utf8"));
 if(report.source!==source||!Number.isFinite(report.minimum)||!Array.isArray(report.intervals)||
    !report.intervals.every(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.start>=0&&r.end>r.start))
   throw Error("Análise de silêncios inválida.");
 return report;
}
function streamVideo(req,res,file){
   const size=statSync(file).size,range=req.headers.range;
   const mime=/\.png$/i.test(file)?"image/png":/\.jpe?g$/i.test(file)?"image/jpeg":
     /\.mov$/i.test(file)?"video/quicktime":/\.webm$/i.test(file)?"video/webm":"video/mp4";
   res.setHeader("Content-Type",mime);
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
}
const imageFilename=/^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._ ()-]{0,199}\.(?:png|jpe?g|mp4|mov|webm)$/iu;
const intentionFolder=/^[a-z0-9][a-z0-9-]{0,199}$/i;
function listImages(intentionId){
 const folder=join(videos,intentionId);
 if(!existsSync(folder)||!statSync(folder).isDirectory())return [];
 const entries=readdirSync(folder,{withFileTypes:true});
 const links=entries.filter(e=>e.isFile()).map(e=>linkedName(e.name)).filter(name=>{
   if(!name)return false;
   const path=mediaPath(videos,intentionId,name);
   return path&&path!==join(folder,name);
 }).map(name=>({name,linked:true}));
 return entries.filter(entry=>entry.isFile()&&imageFilename.test(entry.name)&&join(folder,entry.name)!==originalVideoPath(intentionId,folder)&&!/^pilula-(?:intermediario|editado|teste|liberada-youtube)/i.test(entry.name)&&!/^\.pilula-/i.test(entry.name)).map(entry=>({name:entry.name})).concat(links).sort((a,b)=>a.name.localeCompare(b.name));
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
 if(req.url?.startsWith("/clips/")){
  if(!allowed.has(origin)&&!(req.method==="GET"&&!origin)){res.writeHead(403);res.end();return;}
  return clipRoute(req,res,streamVideo,videos);
 }
 if(req.method==="GET"&&(!origin||allowed.has(origin))){
  const url=new URL(req.url||"/","http://127.0.0.1:"+port);
  if(url.pathname==="/visual-progress"){
   res.setHeader("Cache-Control","no-store");
   const job=visualJob;
   if(!job||url.searchParams.get("job")!==job.id){res.end(JSON.stringify({active:false}));return;}
   res.end(JSON.stringify({active:true,current:job.cache.currentStage,media:job.cache.progress,stages:job.cache.stages.map(s=>s.label)}));
   return;
  }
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
  const original=url.pathname.startsWith("/original-proxy/");
  if(original||url.pathname.startsWith("/final-proxy/")||url.pathname.startsWith("/subtitle-preview/")||url.pathname.startsWith("/imported-preview/")){
   const imported=url.pathname.startsWith("/imported-preview/");
   const editor=original||url.pathname.startsWith("/final-proxy/");
   const id=url.pathname.slice(original?"/original-proxy/".length:editor?"/final-proxy/".length:imported?"/imported-preview/".length:"/subtitle-preview/".length);
   if(!intentionFolder.test(id)){res.writeHead(400);res.end();return;}
   const file=editor?join(productionPaths(id).work,original?".pilula-original-proxy.mp4":".pilula-final-proxy.mp4"):productionPaths(id)[imported?"importedPreview":"preview"];
   if(!existsSync(file)){res.writeHead(404);res.end();return;}
   streamVideo(req,res,file);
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
   const file=mediaPath(videos,intentionId,name);
   if(!file){res.writeHead(404);res.end(JSON.stringify({error:"Clipe vinculado indisponível."}));return;}
   if(!existsSync(file)||!statSync(file).isFile()){res.writeHead(404);res.end(JSON.stringify({error:"Imagem não encontrada."}));return;}
   const isVideo=/\.(mp4|mov|webm)$/i.test(name);
   if(statSync(file).size>(isVideo?500:20)*1024*1024){res.writeHead(413);res.end(JSON.stringify({error:"Mídia muito grande."}));return;}
   if(isVideo&&url.searchParams.get("audio")==="1"){
    res.setHeader("Cache-Control","no-store");
    res.end(JSON.stringify({audio:await hasAudio(file)}));return;
   }
   if(isVideo){streamVideo(req,res,file);return;}
   res.setHeader("Content-Type",/\.png$/i.test(name)?"image/png":"image/jpeg");
   res.setHeader("Cache-Control","no-store");
   res.end(readFileSync(file));
   return;
  }
 }
 if(req.method!=="POST"||!["/track-object","/clear-silences","/transition-preview","/analyze-silences","/prepare-original-editor","/prepare-final-editor","/clear-render-cache","/transcribe-original","/generate","/review-cuts","/render-subtitles","/save-subtitles","/render-imported-subtitles","/render-visual","/prepare-imported-preview","/render-final-cuts"].includes(req.url)||!origin||!allowed.has(origin)){res.writeHead(403);res.end(JSON.stringify({error:"Origem não autorizada."}));return;}
 if(busy){res.writeHead(409);res.end(JSON.stringify({error:"Já existe uma renderização em andamento."}));return;}
 let body="";for await(const chunk of req){body+=chunk;if(body.length>1024*1024){res.writeHead(413);res.end();return;}}
 let data;try{data=JSON.parse(body);}catch{res.writeHead(400);res.end(JSON.stringify({error:"Roteiro inválido."}));return;}
 if(!intentionFolder.test(data.intentionId||"")){res.writeHead(400);res.end(JSON.stringify({error:"ID da intenção obrigatório ou inválido."}));return;}
 if(busy){res.writeHead(409);res.end(JSON.stringify({error:"Já existe uma renderização em andamento."}));return;}
 if(req.url==="/track-object"){
  const controller=new AbortController();
  res.once("close",()=>{if(!res.writableEnded)controller.abort();});
  const stream=data.stream===true;
  if(stream)res.setHeader("Content-Type","application/x-ndjson; charset=utf-8");
  const onProgress=stream?(done,total)=>{
   if(!res.destroyed)res.write(JSON.stringify({type:"progress",done,total})+"\n");
  }:undefined;
  busy=true;
  try{
   const paths=productionPaths(data.intentionId);
   const result=await trackObject({paths,cache:new RenderCache(paths.work,false,log),data,
     python:trackingPython(root,python),signal:controller.signal,onProgress});
   if(!res.destroyed)res.end(JSON.stringify({ok:true,...result})+"\n");
  }catch(error){
   if(!res.destroyed){
    if(!res.headersSent)res.writeHead(422);
    res.end(JSON.stringify({ok:false,error:error.message})+"\n");
   }
  }finally{busy=false;}
  return;
 }
 if(req.url==="/transition-preview"){
  const paths=productionPaths(data.intentionId);
  const file=join(paths.work,".pilula-transition-preview.mp4");
  busy=true;
  try{
   const input=join(paths.work,".pilula-original-proxy.mp4");
   if(!existsSync(input)||await new RenderCache(paths.work,false,log).hash(paths.input)!==data.source)
     throw Error("Reabra a gravação original.");
   const duration=await videoDuration(input);
   const {start,end,edge}=data;
   const effect=transition(data.effect,!!edge);
   if(!effect||![undefined,"opening","closing"].includes(edge)||!Number.isFinite(start)||!Number.isFinite(end)||
      start<0||end<start||end>duration+.1)throw Error("Intervalo de prévia inválido.");
   const pad=effect.seconds+1;
   const left=Math.min(start,pad),right=Math.min(duration-end,pad);
   const window=edge==="opening"?[[start,Math.min(duration-start,pad)]]:edge==="closing"?[[Math.max(0,end-pad),Math.min(end,pad)]]:
      [[start-left,left],[end,right]];
   if(window.some(([,len])=>len<.05))throw Error("Faltam quadros para a emenda.");
   const seconds=Math.min(effect.seconds,...window.map(([,len])=>len*.95));
   const at=edge==="opening"?0:window[0][1];
   await run("ffmpeg",transitionArgs(input,file,[{...effect,seconds,at,edge}],"30",window),"Prévia de transição");
   res.writeHead(200,{"Content-Type":"video/mp4","Cache-Control":"no-store"});
   res.end(readFileSync(file));
  }catch(error){res.writeHead(400);res.end(JSON.stringify({error:error.message}));}
  finally{busy=false;rmSync(file,{force:true});}
  return;
 }
 // Navigation must never recover legacy revisions or start production jobs.
 if(req.url==="/prepare-original-editor"||req.url==="/analyze-silences"||req.url==="/clear-silences"){
  busy=true;
  try{
   const paths=productionPaths(data.intentionId);
   if(!existsSync(paths.input)||!statSync(paths.input).isFile()){
    const formats=data.intentionId.startsWith("video-")?"MP4 ou MOV":"MP4";
    res.writeHead(404);
    res.end(JSON.stringify({error:"Gravação original ("+formats+") não encontrada. Confira "+paths.input}));
    return;
   }
   await assertVideoStream(paths.input,"Gravação original");
   mkdirSync(paths.work,{recursive:true});
   const cache=new RenderCache(paths.work,req.url==="/analyze-silences"&&data.force===true,log);
   const analysisFile=join(paths.work,".pilula-original-silences.json");
   if(req.url==="/analyze-silences"||req.url==="/clear-silences"){
    const source=await cache.hash(paths.input);
    if(source!==data.source)throw Error("A gravação mudou. Reabra o editor visual.");
    if(req.url==="/clear-silences"){
     // Missing output invalidates only the analysis stage on the next request.
     rmSync(join(paths.work,".pilula-final-silence.cuts.json"),{force:true});
     rmSync(analysisFile,{force:true});
     res.end(JSON.stringify({ok:true}));
     return;
    }
    const minimum=data.minSilence;
    if(!Number.isFinite(minimum)||minimum<.2||minimum>1.5)throw Error("Duração mínima de silêncio inválida.");
    const analysis=await originalSilences(cache,paths,source,minimum);
    res.end(JSON.stringify({ok:true,analysis,reused:cache.stages[0].reused}));
    return;
   }
   const info=await prepareEditor(paths,cache,run,assertVideoStream,videoDuration,true);
   let analysis;
   try{analysis=readSilenceAnalysis(analysisFile,info.source);}catch{/* Ausente ou desatualizada. */}
   let silenceReport;
   try{
    const report=JSON.parse(readFileSync(join(paths.work,".pilula-final-silence.cuts.json"),"utf8"));
    const valid=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&a>=0&&a<b;
    if(Array.isArray(report.proposed_cuts)&&report.proposed_cuts.every(c=>valid(c.start,c.end))){
     const {proposed_cuts,min_silence_seconds,min_cut_seconds,margin_seconds,timeline}=report;
     silenceReport={proposed_cuts,min_silence_seconds,min_cut_seconds,margin_seconds};
     if(timeline?.source===info.source&&Array.isArray(timeline.cuts)&&timeline.cuts.every((c,i,list)=>
       valid(c.startSeconds,c.endSeconds)&&(!i||list[i-1].endSeconds<=c.startSeconds)))
       silenceReport.timeline=timeline;
    }
   }catch{/* Optional analysis may be missing or incomplete. */}
   res.end(JSON.stringify({ok:true,...info,analysis,silenceReport,captions:data.recoverCaptions===true?editorCaptions(paths,info):undefined,reused:cache.stages.every(stage=>stage.reused)}));
  }catch(error){res.writeHead(500);res.end(JSON.stringify({error:error.message}));}
  finally{busy=false;}
  return;
 }
 const work=ensureProductionDirectories(data.intentionId).work;
 if(req.url==="/clear-render-cache"){
  try{clearRenderCache(work);res.end(JSON.stringify({ok:true}));}
  catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  return;
 }
 recoverLegacyReview(data.intentionId);
 const {folder,input,preview,temporary,subtitles,scriptFile,cutsFile,manuallyCut,cutPlan,approvedFile,output,previewInput,timelineCut,cuesFile,draftFile,reviewState,correctionsFile}=productionPaths(data.intentionId);
 if(req.url==="/transcribe-original"){
  if(!data.intentionId.startsWith("video-")){res.writeHead(403);res.end(JSON.stringify({error:"Transcrição avulsa exclusiva de vídeos independentes 16:9."}));return;}
  if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Vídeo original MOV/MP4 não encontrado."}));return;}
  busy=true;
  try{
   const originalCache=new RenderCache(work,false,log);
   const transcriptFile=await transcribe(originalCache,input,work);

   const cues=JSON.parse(readFileSync(transcriptFile,"utf-8"));
   if(!Array.isArray(cues)||!cues.length)throw Error("Whisper não encontrou falas.");
   // Whisper's working file can be reused for a cut video later.
   const snapshot=join(work,".bej-original-cues.json");
   writeFileSync(snapshot+".tmp",JSON.stringify({sourceHash:await originalCache.hash(input),cues}));
   renameSync(snapshot+".tmp",snapshot);
   res.end(JSON.stringify({ok:true,script:cues.map(c=>c.text).join("\n"),cues}));
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:e.message||"Falha na transcrição."}));}
  finally{busy=false;}
  return;
 }
 if(["/generate","/review-cuts","/render-subtitles","/render-imported-subtitles","/render-visual","/prepare-imported-preview"].includes(req.url)){
  try{
   const diagnostic=await environmentCheck(data.intentionId);
   if(!diagnostic.ok){res.writeHead(400);res.end(JSON.stringify({error:"Ambiente não preparado: "+diagnostic.checks.filter(c=>c.status==="error").map(c=>c.message).join("; "),diagnostic}));return;}
  }catch(e){res.writeHead(500);res.end(JSON.stringify({error:"Falha na validação do ambiente: "+e.message}));return;}
 }
 if(busy){res.writeHead(409);res.end(JSON.stringify({error:"Já existe uma renderização em andamento."}));return;}
 const cache=new RenderCache(work,data.forceRender,log);
 if(req.url==="/render-final-cuts"||req.url==="/prepare-final-editor"){
  const paths=ensureProductionDirectories(data.intentionId);
  if(previewSeconds>0){res.writeHead(400);res.end(JSON.stringify({error:"Desative o modo teste para gerar o vídeo liberado para YouTube."}));return;}
  if(!existsSync(paths.output)||!statSync(paths.output).isFile()){res.writeHead(404);res.end(JSON.stringify({error:"Gere pilula-editado.mp4 antes de aplicar os cortes finais."}));return;}
  if(req.url==="/prepare-final-editor"){
   busy=true;
   try{
    const info=await prepareEditor(paths,cache,run,assertVideoStream,videoDuration);
    res.end(JSON.stringify({ok:true,...info}));
   }catch(error){res.writeHead(500);res.end(JSON.stringify({error:error.message}));}
   finally{busy=false;}
   return;
  }
  let cuts;
  try{cuts=Array.isArray(data.finalManualCuts)&&!data.finalManualCuts.length&&data.editorSource?[]:validateFinalManualCuts(data.finalManualCuts);}catch(e){res.writeHead(400);res.end(JSON.stringify({error:e.message}));return;}
  busy=true;const started=Date.now();
  try{
   if(data.editorSource && data.editorSource!==await cache.hash(paths.output)){
    res.writeHead(409);res.end(JSON.stringify({error:"O vídeo editado mudou. Reabra o editor para conferir os cortes."}));return;
   }
   await publishYoutubeVideo(data.intentionId,cuts,cache,data.finalMarks,data.edgeFades);
   res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/output/pilula-liberada-youtube.mp4",duration:await videoDuration(paths.youtubeOutput),...renderResult(cache,started)}));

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
   const signature=JSON.stringify({inputSize:stat.size,inputMtime:stat.mtimeMs,timeline:"original-before-cuts"});
   if(existsSync(importedPreview)&&existsSync(importedPreviewMeta)){
    try{
     const saved=JSON.parse(readFileSync(importedPreviewMeta,"utf-8"));
     if(saved.signature===signature&&data.cues.every(c=>c.end<=saved.duration+0.15)){
      await assertVideoStream(importedPreview,"Prévia importada em cache");
      res.end(JSON.stringify({ok:true,previewUrl:"/imported-preview/"+data.intentionId,cached:true}));return;
     }
    }catch{}
   }
   rmSync(importedPreviewMeta,{force:true});
   copyFileSync(input,importedPreview);
   await assertVideoStream(importedPreview,"Prévia importada");
   const duration=await videoDuration(importedPreview);
   if(data.cues.some(c=>c.end>duration+0.15))throw Error("Legendas ultrapassam a duração da prévia reconstruída. Verifique os cortes da revisão original.");
   writeFileSync(importedPreviewMeta,JSON.stringify({signature,duration}),"utf-8");
   res.end(JSON.stringify({ok:true,previewUrl:"/imported-preview/"+data.intentionId,cached:false}));
  }catch(e){rmSync(importedPreview,{force:true});rmSync(importedPreviewMeta,{force:true});res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(manuallyCut,{force:true});rmSync(cutsFile,{force:true});}
  return;
 }
 const visual=req.url==="/render-visual";
 if(visual||req.url==="/render-imported-subtitles"){
  if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Vídeo original não encontrado na pasta da intenção."}));return;}
  busy=true;
  const started=Date.now();
  try{
   if(visual){
    if(previewSeconds>0)throw Error("Desative o modo de amostra no servidor para gerar o vídeo final.");
    if(typeof data.job!=="string"||!data.job||data.job.length>80)throw Error("Identificador da geração inválido.");
    visualJob={id:data.job,cache};
    if(data.editorSource!==await cache.hash(input))throw Error("A gravação mudou. Reabra o editor visual antes de gerar.");
    if(typeof data.script!=="string")throw Error("Roteiro inválido.");
    if(data.finalManualCuts?.length)validateFinalManualCuts(data.finalManualCuts);
   }
   const originalVideo=statSync(input);
   const hasPreviousReview=!visual&&existsSync(reviewState)&&existsSync(preview)&&existsSync(cuesFile);
   const state=hasPreviousReview?JSON.parse(readFileSync(reviewState,"utf-8")):null;
   if(state?.sourceHash && (state.sourceHash!==await cache.hash(input)||state.previewHash!==await cache.hash(preview)))throw Error("Vídeo ou prévia alterados. Revise as legendas antes de renderizar.");
   if(state&&(originalVideo.size!==state.inputSize||originalVideo.mtimeMs!==state.inputMtime||state.script!==data.script))throw Error("Vídeo ou roteiro alterado desde a revisão. As legendas importadas foram preservadas.");
   if(!Array.isArray(data.cues)||(!visual&&!data.cues.length)||data.cues.length>10000)throw Error("O JSON não contém legendas corrigidas válidas.");
   const original=state?JSON.parse(readFileSync(cuesFile,"utf-8")):null;
   if(original&&data.confirmCueTiming!==true){
    const changed=data.cues.findIndex((v,i)=>v&&original[i]&&
      (Math.abs(v.start-original[i].start)>=.15||Math.abs(v.end-original[i].end)>=.15));
    if(data.cues.length!==original.length||changed>=0){
     const reason=data.cues.length!==original.length
      ?"A revisão anterior tinha "+original.length+" legendas e agora há "+data.cues.length+"."
      :"O intervalo da legenda "+(changed+1)+" mudou em relação à revisão anterior.";
     res.writeHead(409);res.end(JSON.stringify({confirmCueTiming:true,error:reason}));return;
    }
   }
   const corrected=data.cues.map((value,i)=>{
    if(!value||!Number.isFinite(value.start)||!Number.isFinite(value.end)||value.start<0||value.end<=value.start||typeof value.text!=="string"||!value.text.trim()||value.text.length>500||/[\r\n]/.test(value.text))throw Error("Legenda importada inválida na linha "+(i+1)+".");
    if(value.simultaneousText!==undefined&&(typeof value.simultaneousText!=="string"||value.simultaneousText.length>500||/[\r\n]/.test(value.simultaneousText)))throw Error("Texto simultâneo inválido na linha "+(i+1)+".");
     if(value.position!==undefined&&!["bottom","center","top"].includes(value.position))throw Error("Posição de legenda inválida.");
     if(value.visible!==undefined&&typeof value.visible!=="boolean")throw Error("Visibilidade de legenda inválida.");
     if(value.wordHighlight!==undefined&&value.wordHighlight!=="proportional")throw Error("Destaque sincronizado inválido.");
     if(value.reverseStyle!==undefined&&typeof value.reverseStyle!=="boolean")throw Error("Estilo reverso inválido.");
     if(value.reverseBackgroundColor!==undefined&&(typeof value.reverseBackgroundColor!=="string"||!/^#[0-9a-fA-F]{6}$/.test(value.reverseBackgroundColor)))throw Error("Cor reversa inválida.");
     if(value.uppercase!==undefined&&typeof value.uppercase!=="boolean")throw Error("Maiúsculas inválidas.");
     if(value.fontSize!==undefined&&(!Number.isInteger(value.fontSize)||value.fontSize<28||value.fontSize>88))throw Error("Tamanho de fonte inválido.");
     return {...linkedFields(value),...highlightFields(value),visible:value.visible,wordHighlight:value.wordHighlight,start:value.start,end:value.end,text:value.text.trim(),...(value.simultaneousText?.trim()?{simultaneousText:value.simultaneousText.trim()}:{}),...(value.position?{position:value.position}:{}),...(value.reverseStyle!==undefined?{reverseStyle:value.reverseStyle}:{}),...(value.reverseBackgroundColor?{reverseBackgroundColor:value.reverseBackgroundColor}:{}),...(value.uppercase!==undefined?{uppercase:value.uppercase}:{}),...(value.fontSize!==undefined?{fontSize:value.fontSize}:{})};
   });
   if(corrected.some((cue,i)=>i>0&&cue.start<corrected[i-1].start))throw Error("Legendas importadas fora de ordem.");
   const renderedCues=corrected;
   let overlays,textOverlays,questionBoxes;
   const reviewSource=state?preview:input;
   const cuts=validateTimelineCuts(data.timelineCuts??state?.timelineCuts);
   let usagePattern,usagePatternStart,usagePatternDuration;
   if(state){
    overlays=validateImageOverlays({intentionId:data.intentionId,imageOverlays:data.imageOverlays??state.imageOverlays});
    textOverlays=validateTextOverlays({textOverlays:data.textOverlays??state.textOverlays});questionBoxes=validateQuestionBoxes(data.questionBoxes??state.questionBoxes??[]);
    usagePattern=data.usagePattern??state.usagePattern;usagePatternStart=data.usagePatternStart??state.usagePatternStart;usagePatternDuration=data.usagePatternDuration??state.usagePatternDuration;
   }else{
    const silence=data.silenceSettings??{minSilence:0.55,minCut:2,margin:0.30};
    const ranges={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
    if(!silence||Object.entries(ranges).some(([key,[min,max]])=>!Number.isFinite(silence[key])||silence[key]<min||silence[key]>max))throw Error("Parâmetros de silêncio inválidos no JSON.");

    overlays=validateImageOverlays(data);
    textOverlays=validateTextOverlays(data);questionBoxes=validateQuestionBoxes(data.questionBoxes??[]);
    usagePattern=data.usagePattern||"";usagePatternStart=data.usagePatternStart||0;usagePatternDuration=data.usagePatternDuration||0;
   }
    await assertVideoStream(reviewSource,"Prévia reconstruída");

   const horizontal=data.intentionId.startsWith("video-");
    const duration=await videoDuration(reviewSource);
    if(!Number.isFinite(duration)||duration<=0||renderedCues.some(cue=>cue.end>duration+0.15))throw Error("Legendas fora da duração do vídeo reconstruído.");
    if(!horizontal&&usagePattern?.trim()&&(usagePatternStart<0||usagePatternDuration<=0||usagePatternStart+usagePatternDuration>duration+0.1))throw Error("Padrão de uso fora da duração reconstruída.");
    if(overlays.some(item=>item.startSeconds<0||item.startSeconds+item.durationSeconds>duration+0.1))throw Error("B-roll fora da duração do vídeo reconstruído.");
    if(!visual)writeFileSync(draftFile,JSON.stringify(corrected,null,2)+"\n","utf-8");
    writeFileSync(scriptFile,data.script,"utf-8");
    const silence=data.silenceSettings??state?.silenceSettings??{minSilence:0.55,minCut:2,margin:0.30};
    await renderIntermediates({cache,visualEffects:data.visualEffects??state?.visualEffects,transitionClips:data.transitionClips??state?.transitionClips,zoomClips:data.zoomClips??state?.zoomClips,finalMarks:data.finalMarks,silenceReview:data.silenceReview,
      id:data.intentionId,preview:reviewSource,subtitles,scriptFile,cues:corrected,overlays,textOverlays,questionBoxes,
      pattern:usagePattern,patternStart:usagePatternStart,patternDuration:usagePatternDuration,
      customCuts:data.customCuts??state?.customCuts,timelineCuts:cuts,silence,
      skipSilenceCuts:typeof data.skipSilenceCuts==="boolean"?data.skipSilenceCuts:state?.skipSilenceCuts===true,
      approvedFile,manuallyCut,subtitleSafeArea:data.subtitleSafeArea??state?.subtitleSafeArea,
      imported:true,visual,approved:data.approved
    });
     const finalFile=previewSeconds>0?join(productionPaths(data.intentionId).work,"pilula-teste.mp4"):output;
     const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts,cache,data.finalMarks,data.edgeFades);
     if(visual)youtube.seconds=await videoDuration(productionPaths(data.intentionId).youtubeOutput);
     saveLastExecution(data.intentionId,cache.stages,"completed");
     res.end(JSON.stringify({ok:true,file:relative(root,finalFile).replaceAll("\\","/"),youtube,...renderResult(cache,started)}));

    return;
  }catch(e){log("❌ Renderização importada: "+e.message);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{
   if(visual){visualJob=undefined;rmSync(join(work,".pilula-visual-cues.json"),{force:true});}
   busy=false;rmSync(temporary,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});rmSync(manuallyCut,{force:true});rmSync(cutsFile,{force:true});rmSync(timelineCut,{force:true});}
  return;
 }
 if(req.url==="/render-subtitles"||req.url==="/save-subtitles"){
  if(!existsSync(reviewState)||!existsSync(preview)||!existsSync(cuesFile)){
   res.writeHead(409);res.end(JSON.stringify({error:"Prévia de legendas não encontrada. Transcreva e revise novamente."}));return;
  }
  busy=true;
  const started=Date.now();
  try{
   const state=JSON.parse(readFileSync(reviewState,"utf-8"));
   const original=JSON.parse(readFileSync(cuesFile,"utf-8"));
   const stat=statSync(input);
   if(state.sourceHash && (state.sourceHash!==await cache.hash(input)||state.previewHash!==await cache.hash(preview)))throw Error("Vídeo ou prévia alterados. Revise as legendas antes de renderizar.");
   if(stat.size!==state.inputSize||stat.mtimeMs!==state.inputMtime)throw Error("Vídeo original alterado. Gere nova transcrição.");
   if(!Array.isArray(data.cues)||data.cues.length!==original.length)throw Error("A quantidade de legendas não pode ser alterada.");
   const corrected=original.map((cue,i)=>{
    const value=data.cues[i];
    if(!value||typeof value.text!=="string"||!value.text.trim()||value.text.length>500||/[\r\n]/.test(value.text))throw Error("Texto inválido na legenda "+(i+1));
    if(value.simultaneousText!==undefined&&(typeof value.simultaneousText!=="string"||value.simultaneousText.length>500||/[\r\n]/.test(value.simultaneousText)))throw Error("Texto simultâneo inválido na legenda "+(i+1));
     if(value.position!==undefined&&!["bottom","center","top"].includes(value.position))throw Error("Posição de legenda inválida.");
     if(value.visible!==undefined&&typeof value.visible!=="boolean")throw Error("Visibilidade de legenda inválida.");
     if(value.wordHighlight!==undefined&&value.wordHighlight!=="proportional")throw Error("Destaque sincronizado inválido.");
     if(value.reverseStyle!==undefined&&typeof value.reverseStyle!=="boolean")throw Error("Estilo reverso inválido.");
     if(value.reverseBackgroundColor!==undefined&&(typeof value.reverseBackgroundColor!=="string"||!/^#[0-9a-fA-F]{6}$/.test(value.reverseBackgroundColor)))throw Error("Cor reversa inválida.");
     if(value.uppercase!==undefined&&typeof value.uppercase!=="boolean")throw Error("Maiúsculas inválidas.");
     if(value.fontSize!==undefined&&(!Number.isInteger(value.fontSize)||value.fontSize<28||value.fontSize>88))throw Error("Tamanho de fonte inválido.");
     return {...cue,...linkedFields(value),...highlightFields(value),visible:value.visible,wordHighlight:value.wordHighlight,text:value.text.trim(),...(value.simultaneousText?.trim()?{simultaneousText:value.simultaneousText.trim()}:{simultaneousText:undefined}),position:value.position,reverseStyle:value.reverseStyle,reverseBackgroundColor:value.reverseBackgroundColor,uppercase:value.uppercase,fontSize:value.fontSize};
   });
   writeFileSync(draftFile,JSON.stringify(corrected,null,2)+"\n","utf-8");
   if(req.url==="/save-subtitles"){res.end(JSON.stringify({ok:true,saved:true}));return;}
   if(!state.silenceSettings)throw Error("Revisão antiga: transcreva novamente.");
    writeFileSync(scriptFile,state.script,"utf-8");
    await renderIntermediates({cache,visualEffects:data.visualEffects??state.visualEffects,transitionClips:data.transitionClips??state.transitionClips,zoomClips:data.zoomClips??state.zoomClips,finalMarks:data.finalMarks,silenceReview:data.silenceReview,id:data.intentionId,preview,subtitles,scriptFile,cues:corrected,overlays:validateImageOverlays({intentionId:data.intentionId,imageOverlays:data.imageOverlays!==undefined?data.imageOverlays:state.imageOverlays}),textOverlays:validateTextOverlays({textOverlays:data.textOverlays??state.textOverlays}),questionBoxes:validateQuestionBoxes(data.questionBoxes??state.questionBoxes??[]),pattern:data.usagePattern??state.usagePattern,
      patternStart:data.usagePatternStart??state.usagePatternStart,patternDuration:data.usagePatternDuration??state.usagePatternDuration,
      customCuts:data.customCuts??state.customCuts,timelineCuts:validateTimelineCuts(data.timelineCuts??state.timelineCuts),silence:data.silenceSettings??state.silenceSettings,skipSilenceCuts:data.skipSilenceCuts===true,approvedFile,manuallyCut,subtitleSafeArea:data.subtitleSafeArea??state.subtitleSafeArea});
    const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts,cache,data.finalMarks,data.edgeFades);
    saveLastExecution(data.intentionId,cache.stages,"completed");
    rmSync(reviewState,{force:true});
    res.end(JSON.stringify({ok:true,file:"videos/"+data.intentionId+"/work/"+(previewSeconds>0?"pilula-teste.mp4":"pilula-editado.mp4"),youtube,corrections:"videos/"+data.intentionId+"/work/pilula-legendas-corrigidas.json",...renderResult(cache,started)}));

  }catch(e){log("❌ Renderização de legendas revisadas: "+e.message);res.writeHead(500);res.end(JSON.stringify({error:e.message}));}
  finally{busy=false;rmSync(temporary,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});}
  return;
 }
 if(typeof data.script!=="string"||!data.script.trim()||data.script.length>50000){res.writeHead(400);res.end(JSON.stringify({error:"Cole o roteiro antes de gerar."}));return;}
 if(data.customCuts!==undefined&&(typeof data.customCuts!=="string"||data.customCuts.length>10000)){res.writeHead(400);res.end(JSON.stringify({error:"Lista de cortes inválida."}));return;}
 if(data.usagePattern!==undefined&&(typeof data.usagePattern!=="string"||data.usagePattern.length>300)){res.writeHead(400);res.end(JSON.stringify({error:"Padrão de uso inválido."}));return;}
 if(data.usagePattern?.trim()&&(!Number.isFinite(data.usagePatternStart)||data.usagePatternStart<0||!Number.isFinite(data.usagePatternDuration)||data.usagePatternDuration<=0||data.usagePatternDuration>120)){res.writeHead(400);res.end(JSON.stringify({error:"Início ou duração inválidos para o padrão de uso."}));return;}
 let imageOverlays,timelineCuts,textOverlays,questionBoxes;
 try{timelineCuts=validateTimelineCuts(data.timelineCuts);imageOverlays=validateImageOverlays(data);textOverlays=validateTextOverlays(data);questionBoxes=validateQuestionBoxes(data.questionBoxes??[]);}catch(e){res.writeHead(400);res.end(JSON.stringify({error:e.message}));return;}
 if(!existsSync(input)){res.writeHead(400);res.end(JSON.stringify({error:"Coloque o vídeo original (.mp4 ou .MOV) na pasta videos/"+data.intentionId+"/."}));return;}
 busy=true;
 try{
  const productionStarted=Date.now();
  const stages=cache.stages;

  log("🎬 Nova produção solicitada — "+input);
  log("📋 Roteiro recebido ("+data.script.length+" caracteres)");
  if(req.url==="/review-cuts"){
   pendingReview=null;
   if(!data.customCuts?.trim()){res.writeHead(400);res.end(JSON.stringify({error:"Informe as falas separadas por ponto e vírgula."}));return;}
   writeFileSync(cutsFile,data.customCuts,"utf-8");
   const videoStat=statSync(input);
   await cache.stage("plan","Análise de cortes · Whisper",{
    version:1,video:await cache.hash(input),phrases:data.customCuts,tool:await cache.hash(join(root,"scripts/bej-video-custom-cuts.py"))
   },cutPlan,tmp=>run(python,["scripts/bej-video-custom-cuts.py",input,"--output",manuallyCut,"--cuts",cutsFile,"--review","--plan",tmp],"Análise de cortes · Whisper"),validateList);
   const proposals=JSON.parse(readFileSync(cutPlan,"utf-8"));
   pendingReview={intentionId:data.intentionId,script:data.script,customCuts:data.customCuts,videoSize:videoStat.size,videoMtime:videoStat.mtimeMs,proposals};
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

   writeFileSync(approvedFile,JSON.stringify(selected),"utf-8");
  }
  const source=previewSeconds>0?join(work,".pilula-amostra-cache.mp4"):input;
  if(previewSeconds>0){
   await cache.stage("sample","Amostra curta",{version:1,video:await cache.hash(input),previewSeconds},source,
    tmp=>run("ffmpeg",["-hide_banner","-loglevel","error","-y","-ss","0","-i",input,"-t",String(previewSeconds),"-c","copy","-avoid_negative_ts","make_zero",tmp],"Amostra curta"),assertVideoStream);
  }

   const silence=data.silenceSettings??{minSilence:0.55,minCut:2.0,margin:0.30};
  const ranges={minSilence:[0.2,1.5],minCut:[0.1,3],margin:[0.05,0.6]};
  if(!silence||typeof silence!=="object"||Object.entries(ranges).some(([key,[min,max]])=>typeof silence[key]!=="number"||!Number.isFinite(silence[key])||silence[key]<min||silence[key]>max)){
   throw Error("Configuração de cortes de silêncio inválida.");
  }
  const sourceSeconds=await videoDuration(source);
  if(!Number.isFinite(sourceSeconds)||sourceSeconds<=0)throw Error("Não foi possível medir a duração do vídeo original.");
  writeFileSync(scriptFile,data.script,"utf-8");
  const duration=sourceSeconds;
  const transcript=await transcribe(cache,source,work);

  if(data.usagePattern?.trim()){
   if(data.usagePatternStart>=duration||data.usagePatternStart+data.usagePatternDuration>duration+0.1)throw Error("O intervalo do padrão de uso ultrapassa a duração do vídeo editado ("+duration.toFixed(1)+"s).");
   // O padrão entra na composição original, antes dos cortes. 
   log("🧩 Padrão de uso: "+data.usagePatternStart+"s por "+data.usagePatternDuration+"s");
  }
  for(const item of textOverlays){
   if(item.startSeconds>=duration||item.endSeconds>duration+0.1)throw Error("A frase sobreposta ultrapassa a duração da gravação original ("+duration.toFixed(1)+"s).");
  }
  for(const item of imageOverlays){
   if(item.startSeconds>=duration||item.startSeconds+item.durationSeconds>duration+0.1)
    throw Error("A imagem "+item.filename+" ultrapassa a duração do vídeo editado ("+duration.toFixed(1)+"s).");
  }
  if(data.reviewSubtitles===true){
   const stat=statSync(input);
   if(!existsSync(preview)||await cache.hash(preview)!==await cache.hash(source)){
    copyFileSync(source,preview+".tmp");
    renameSync(preview+".tmp",preview);
   }
   copyFileSync(transcript,cuesFile);
   writeFileSync(reviewState,JSON.stringify({script:data.script,visualEffects:data.visualEffects,transitionClips:data.transitionClips,zoomClips:data.zoomClips,imageOverlays:imageOverlays.map(({file,...item})=>item),textOverlays,questionBoxes,usagePattern:data.usagePattern||"",usagePatternStart:data.usagePatternStart||0,usagePatternDuration:data.usagePatternDuration||0,silenceSettings:silence,skipSilenceCuts:data.skipSilenceCuts===true,customCuts:data.customCuts||"",timelineCuts,subtitleSafeArea:data.subtitleSafeArea,sourceHash:await cache.hash(input),previewHash:await cache.hash(source),inputSize:stat.size,inputMtime:stat.mtimeMs,preparationStages:stages,preparationMs:Date.now()-productionStarted},null,2),"utf-8");
   saveLastExecution(data.intentionId,stages,"awaiting-subtitle-review");

   res.end(JSON.stringify({ok:true,review:true,cues:JSON.parse(readFileSync(cuesFile,"utf-8")),previewUrl:"/subtitle-preview/"+data.intentionId,note:"Revise as legendas e confirme a renderização."}));
   return;
  }
  await renderIntermediates({cache,visualEffects:data.visualEffects,transitionClips:data.transitionClips,zoomClips:data.zoomClips,finalMarks:data.finalMarks,silenceReview:data.silenceReview,transcript,id:data.intentionId,preview:source,subtitles,scriptFile,cues:JSON.parse(readFileSync(transcript,"utf-8")),overlays:imageOverlays,textOverlays,questionBoxes,pattern:data.usagePattern,patternStart:data.usagePatternStart,patternDuration:data.usagePatternDuration,customCuts:data.customCuts,timelineCuts,silence,skipSilenceCuts:data.skipSilenceCuts===true,approvedFile,manuallyCut,subtitleSafeArea:data.subtitleSafeArea});
  const youtube=await publishYoutubeVideo(data.intentionId,data.finalManualCuts,cache,data.finalMarks,data.edgeFades);
  const finalFile=previewSeconds>0?join(work,"pilula-teste.mp4"):output;
  saveLastExecution(data.intentionId,stages,"completed");
  res.end(JSON.stringify({ok:true,file:relative(root,finalFile).replaceAll("\\","/"),youtube,...renderResult(cache,productionStarted)}));

 }catch(e){log("❌ Erro na produção: "+(e instanceof Error?e.message:String(e)));res.writeHead(500);res.end(JSON.stringify({error:e instanceof Error?e.message:String(e)}));}
 finally{busy=false;rmSync(temporary,{force:true});rmSync(subtitles,{force:true});rmSync(scriptFile,{force:true});rmSync(previewInput,{force:true});rmSync(cutsFile,{force:true});rmSync(manuallyCut,{force:true});rmSync(timelineCut,{force:true});}
});
server.listen(port,"127.0.0.1",()=>console.log("BEJ Video Studio local: http://127.0.0.1:"+server.address().port+(previewSeconds>0?" — MODO TESTE "+previewSeconds+"s":"")+" — mantenha este terminal aberto."));
