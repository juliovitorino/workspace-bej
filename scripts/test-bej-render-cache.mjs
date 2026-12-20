// node --test scripts/test-bej-render-cache.mjs — real ffmpeg/ffprobe, deterministic Whisper stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, existsSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync,spawn} from "node:child_process";
import {once} from "node:events";
import {RenderCache,clearRenderCache} from "./bej-render-cache.mjs";

test("failed replacement, restart and cleanup preserve previous output and user data",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"bej-manifest-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"pilula-intermediario-01.mp4");
 const build=(inputs,fail=false)=>new RenderCache(dir,false,()=>{}).stage("one","test",inputs,file,
  tmp=>writeFileSync(tmp,inputs.text),()=>{if(fail)throw Error("invalid");});
 await build({text:"A"});
 await assert.rejects(build({text:"B"},true),/invalid/);
 assert.equal(readFileSync(file,"utf8"),"A");
 await build({text:"A"},true);
 writeFileSync(file,"X");
 await build({text:"A"});
 assert.equal(readFileSync(file,"utf8"),"A");
 const authored=["pilula-editado.mp4","pilula-legendas-corrigidas.json",".pilula-legendas-rascunho.json",".pilula-cortes-aprovados.json"];
 for(const name of authored)writeFileSync(join(dir,name),"keep");
 clearRenderCache(dir);
 assert.ok(!existsSync(file));
 for(const name of authored)assert.equal(readFileSync(join(dir,name),"utf8"),"keep");
});

test("incremental local Studio with real media",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"bej-incremental-"));
 const folder=join(dir,"videos","sample"),work=join(folder,"work"),scripts=join(dir,"scripts");
 mkdirSync(work,{recursive:true});mkdirSync(scripts);
 for(const file of ["bej-effects.mjs","bej-transitions.mjs","bej-transition-render.mjs","bej-motion.mjs","bej-motion-filter.mjs","bej-caption-layout.mjs","bej-silence-plan.mjs","bej-video-captions.py","bej-video-silences.py","bej-video-studio-local.mjs","bej-render-cache.mjs","bej-review-cuts.mjs","bej-final-editor.mjs"]){
  copyFileSync(new URL(file,import.meta.url),join(scripts,file));
 }
 writeFileSync(join(scripts,"faster_whisper.py"),`
from types import SimpleNamespace
class WhisperModel:
    def __init__(self,*args,**kwargs): pass
    def transcribe(self,*args,**kwargs):
        with open("calls","a") as f: f.write("x")
        return [SimpleNamespace(words=[],text="Test",start=0,end=0.6)],None
`);
 const ff=(...args)=>execFileSync("ffmpeg",["-v","error","-y",...args]);
 ff("-f","lavfi","-i","color=blue:size=128x96:rate=30:duration=1.5","-f","lavfi","-i","sine=duration=1.5","-c:v","libx264","-c:a","aac",join(folder,"sample.mp4"));
 const server=spawn(process.execPath,["scripts/bej-video-studio-local.mjs"],{
  cwd:dir,env:{...process.env,BEJ_STUDIO_PREVIEW_SECONDS:"0",BEJ_STUDIO_PORT:"0"}
 });
 t.after(async()=>{
  if(server.exitCode===null){server.kill();await once(server,"exit");}
  rmSync(dir,{recursive:true,force:true});
 });
 server.stderr.pipe(process.stderr);
 const [startup]=await Promise.race([once(server.stdout,"data"),once(server,"exit").then(()=>{throw Error("Studio stopped");})]);
 const url=startup.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
 server.stdout.resume();
 const data={intentionId:"sample",script:"Test",skipSilenceCuts:true};
 async function request(route,payload){
  const response=await fetch(url+route,{method:"POST",headers:{Origin:"http://localhost:5173","Content-Type":"application/json"},body:JSON.stringify(payload)});
  const result=await response.json();
  assert.ok(result.ok,result.error);
  return result;
 }
 async function render(expected,route="/generate",extra={}){
  const result=await request(route,{...data,...extra});
  const actual=result.timings.stages.map(stage=>stage.label.includes("Reutilizado")?"R":"G").join("");
  assert.equal(actual,expected,JSON.stringify(result.timings));
 }
 const navigate=id=>request("/prepare-original-editor",{intentionId:id});
 await assert.rejects(navigate("missing"),/missing.mp4/);
 const initial=await navigate("sample");
 assert.equal(initial.reused,false);
 assert.ok(initial.peaks.length && initial.thumbs.length);
 assert.deepEqual(await navigate("sample"),{...initial,reused:true});
 assert.equal(existsSync(join(work,"pilula-editado.mp4")),false);
 assert.equal(existsSync(join(dir,"calls")),false);
 const quiet=join(dir,"videos","quiet");
 mkdirSync(quiet);
 ff("-f","lavfi","-i","color=blue:size=128x96:duration=4","-f","lavfi","-i","sine=duration=4",
    "-vf","drawbox=color=red:t=fill:enable='between(t,3.2,3.5)'",
    "-af","volume=enable='between(t,1,3)':volume=0","-c:v","libx264","-c:a","aac",join(quiet,"quiet.mp4"));
 const source=(await navigate("quiet")).source;
 const payload={source,intentionId:"quiet",minSilence:.55};
 await assert.rejects(request("/analyze-silences",{...payload,source:"old"}),/mudou/);
 const first=await request("/analyze-silences",payload);
 assert.equal(first.analysis.intervals.length,1);
 assert.ok(Math.abs(first.analysis.intervals[0].start-1)<.05);
 assert.ok(Math.abs(first.analysis.intervals[0].end-3)<.05);
 assert.ok((await request("/analyze-silences",payload)).reused);
 const forced=await request("/analyze-silences",{...payload,force:true});
 assert.equal(forced.reused,false);
 assert.deepEqual(forced.analysis,first.analysis);
 assert.equal((await request("/analyze-silences",payload)).reused,true);
 const previous=join(quiet,"work",".pilula-final-silence.cuts.json");
 writeFileSync(previous,JSON.stringify({proposed_cuts:[{start:1,end:2}]}));
 await assert.rejects(request("/clear-silences",{...payload,source:"old"}),/mudou/);
 assert.ok(existsSync(previous));
 assert.deepEqual((await navigate("quiet")).analysis,first.analysis);
 await request("/clear-silences",payload);
 const cleared=await navigate("quiet");
 assert.equal(cleared.reused,true);
 assert.equal(cleared.analysis,undefined);
 assert.equal(cleared.silenceReport,undefined);
 assert.equal(existsSync(previous),false);
 assert.equal((await request("/analyze-silences",payload)).reused,false);
 assert.deepEqual((await navigate("quiet")).analysis,first.analysis);
 assert.ok(!existsSync(join(quiet,"work","pilula-editado.mp4")));
 assert.ok(!existsSync(join(dir,"calls")));
 const pause=first.analysis.intervals[0];
 const reviewed={intentionId:"quiet",script:"Test",cues:[{start:0,end:.3,text:"Test"}],
  silenceSettings:{minSilence:.55,minCut:2,margin:.3},timelineCuts:[{startSeconds:.4,endSeconds:.9}]};
 const renderPause=async (decision,extra={})=>{
  await request("/render-imported-subtitles",{...reviewed,silenceReview:{source,decisions:[{...pause,...decision}]},...extra});
  return Number(execFileSync("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0",join(quiet,"work","pilula-editado.mp4")]));
 };
 const keep={action:"keep"},remove={action:"remove",from:1.5,to:2.5};
 assert.ok(Math.abs(await renderPause(keep)-3.5)<.1);
 assert.ok(Math.abs(await renderPause(remove)-2.5)<.1);
 const freeFade={kind:"in",startSeconds:1.6,durationSeconds:.4,color:"#000000",intensity:100,audio:false};
 assert.ok(Math.abs(await renderPause(remove,{transitionClips:[freeFade]})-2.9)<.1);
 assert.ok(Math.abs(await renderPause(remove,{skipSilenceCuts:true})-3.5)<.1);
 await assert.rejects(renderPause({...keep,start:1.33}),/correspondência/);
 await assert.rejects(renderPause(keep,{silenceReview:{source:"0".repeat(64),decisions:[{...pause,...keep}]}}),/outra gravação/);
 await request("/clear-render-cache",{intentionId:"quiet"});
 assert.ok(Math.abs(await renderPause(remove)-2.5)<.1);
 const finalMarks={source,intervals:[{start:3.1,end:3.6}]};
 const published=join(quiet,"output","pilula-liberada-youtube.mp4");
 const lengthOf=()=>Number(execFileSync("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0",published]));
 const redFrame=file=>{
  const pixels=ff("-i",file,"-vf","crop=16:16,scale=2:2","-pix_fmt","rgb24","-f","rawvideo","-");
  return pixels.some((v,i)=>i%3===0&&v>160&&pixels[i+2]<80);
 };
 for(const decision of [keep,remove]){
  const length=await renderPause(decision,{finalMarks});
  assert.ok(Math.abs(lengthOf()-(length-.5))<.1);
  assert.ok(redFrame(join(quiet,"work","pilula-editado.mp4")));
  assert.equal(redFrame(published),false,"the same red frames must disappear after either silence decision");
 }
 const cross={kind:"cross",seconds:.15,audio:true,color:"#000000"};
 const fade={...cross,kind:"fade"};
 await renderPause({...remove,transition:cross},{edgeFades:{opening:fade,closing:fade},
   finalMarks:{source,intervals:[{start:3.1,end:3.6,transition:{...cross,audio:false}}]}});
 assert.ok(Math.abs(lengthOf()-1.7)<.12,"crossfades reduce both streams by the overlap");
 await renderPause({...remove,transition:fade},{finalMarks});
 assert.ok(Math.abs(lengthOf()-2)<.1);
 await renderPause(remove,{finalMarks});
 const editor=await request("/prepare-final-editor",{intentionId:"quiet"});
 await request("/render-final-cuts",{intentionId:"quiet",editorSource:editor.source,finalMarks,
   finalManualCuts:[{startSeconds:1.8,endSeconds:2.3}]});
 assert.ok(Math.abs(lengthOf()-1.8)<.1);
 await renderPause(remove,{skipSilenceCuts:true,finalMarks});
 assert.ok(Math.abs(lengthOf()-3)<.1);
 await request("/render-imported-subtitles",{...reviewed,finalMarks});
 assert.equal(redFrame(published),false);
 await assert.rejects(renderPause(remove,{finalMarks:{...finalMarks,source:"a".repeat(64)}}),/outra gravação/);
 await assert.rejects(renderPause(remove,{finalMarks:{source,intervals:[{start:3,end:5}]}}),/fora da gravação/);
 const visual={...reviewed,job:"studio-test",editorSource:source,approved:[{start:0,end:.2,phrase:"intro"}],
  finalMarks,finalManualCuts:[{startSeconds:1,endSeconds:1.2}],cues:[{start:.2,end:.4,text:"Nova fala"}],
  silenceReview:{source,decisions:[{...pause,...remove}]}};
 await assert.rejects(request("/render-visual",{...visual,editorSource:"stale"}),/gravação mudou/);
 const finished=await request("/render-visual",visual);
 assert.ok(Math.abs(finished.youtube.seconds-1.6)<.1);
 assert.equal(finished.youtube.file,"videos/quiet/output/pilula-liberada-youtube.mp4");
 assert.equal(redFrame(published),false);
 assert.match(readFileSync(join(quiet,"work",".pilula-cache.ass"),"utf8"),/Nova fala/);
 assert.ok((await request("/render-visual",visual)).timings.stages.every(s=>s.label.includes("Reutilizado")));
 await assert.rejects(request("/render-visual",{...visual,cues:[{start:0,end:1,text:" "}]}),/inválida/);
 const bare=await request("/render-visual",{...reviewed,job:"no-captions",editorSource:source,approved:[],cues:[],skipSilenceCuts:true});
 assert.ok(Math.abs(bare.youtube.seconds-3.5)<.1);
 assert.ok(!existsSync(join(dir,"calls")));
 const vertical=join(dir,"videos","video-vertical");
 mkdirSync(vertical);
 const mov=join(vertical,"video-vertical.mov");
 ff("-f","lavfi","-i","testsrc2=size=90x160:rate=30:duration=2","-f","lavfi","-i","sine=duration=2",
    "-vf","select='lt(n,20)+mod(n,2)'","-fps_mode","vfr","-c:v","libx264","-c:a","pcm_s16le",mov);
 const vfr=await navigate("video-vertical");
 const expected=execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","frame=best_effort_timestamp_time","-of","csv=p=0",mov],{encoding:"utf8"}).trim().split("\n").map(parseFloat).filter(Number.isFinite);
 assert.deepEqual(vfr.frames,expected);
 const range=await fetch(url+"/original-proxy/video-vertical",{headers:{Origin:"http://localhost:5173",Range:"bytes=0-31"}});
 assert.equal(range.status,206);
 assert.equal((await range.arrayBuffer()).byteLength,32);
 await render("GGGGGG");
 await render("RRRRRR");
 const edited=join(work,"pilula-editado.mp4");
 const original=readFileSync(edited);
 const info=await request("/prepare-final-editor",data);
 assert.ok(info.frames.length>=40 && info.peaks.length>=140 && info.thumbs.length>0);
 assert.deepEqual(await request("/prepare-final-editor",data),info);
 assert.equal((await navigate("sample")).reused,true);
 assert.deepEqual(readFileSync(edited),original);
 const edit={...data,editorSource:info.source,finalManualCuts:[{startSeconds:info.frames[6],endSeconds:info.frames[12]}]};
 await assert.rejects(request("/render-final-cuts",{...edit,editorSource:"old"}),/mudou/);
 const result=await request("/render-final-cuts",edit);
 assert.ok(Math.abs(result.duration-info.duration+0.2)<0.04);
 assert.deepEqual(readFileSync(edited),original);
 await request("/render-final-cuts",{...edit,finalManualCuts:[]});
 assert.deepEqual(readFileSync(join(folder,"output","pilula-liberada-youtube.mp4")),original);
 writeFileSync(join(work,"pilula-intermediario-02.mp4"),"corrupt");
 await render("RRRGRR");
 const lastGood=readFileSync(join(folder,"output","pilula-liberada-youtube.mp4"));
 await assert.rejects(request("/generate",{...data,finalManualCuts:[{startSeconds:1,endSeconds:10}]}),/fora da duração/);
 assert.deepEqual(readFileSync(join(folder,"output","pilula-liberada-youtube.mp4")),lastGood);
 await render("RRRRRR");
 data.timelineCuts=[{startSeconds:0.716,endSeconds:0.914}];
 await render("RRRGGG");
 data.finalManualCuts=[{startSeconds:0.2,endSeconds:0.4}];
 await render("RRRRRG");
 data.skipSilenceCuts=false;
 await render("RRRRGR");
 assert.equal(readFileSync(join(dir,"calls"),"utf8"),"x");
 const review=await request("/generate",{...data,reviewSubtitles:true});
 data.cues=review.cues;
 data.cues[0].text="Revisado";
 await render("GGGGG","/render-subtitles");
 const imported="/render-imported-subtitles";
 await render("RRRRR",imported);
 const attached={type:"fade",scope:"element",durationSeconds:.2,intensity:75,color:"#442200",audio:false};
 const safe={subtitleSafeArea:{preset:"custom",bottomPercent:25,rightPercent:20},
   textOverlays:[{text:"Banner",startSeconds:.3,endSeconds:.8,fontSize:44,backgroundColor:"#000000",textColor:"#ffffff",xPercent:50,yPercent:50,transitions:{in:attached}}],
   cues:[{...data.cues[0],transitions:{out:attached},text:"Good thing, you found the key. I was starting to get worried because we are running late."}]};
 await render("GGGGG",imported,safe);
 assert.match(readFileSync(join(work,".pilula-frases.ass"),"utf8"),/\\fade\(/);
 await render("RRRRR",imported,safe);
 await render("GGGGG",imported);
 const image=color=>ff("-f","lavfi","-i","color="+color+":size=128x96","-frames:v","1",join(folder,"image.png"));
 image("red");
 data.imageOverlays=[{filename:"image.png",layout:"split",splitPosition:"top",splitPercent:50,startSeconds:0,durationSeconds:0.6,position:"center",widthPercent:80}];
 await render("RGGGG",imported);
 const effects={startScale:110,endScale:120,x:40,y:60,fadeInSeconds:.1,fadeOutSeconds:.2};
 const motion={visualEffects:["recording","media","frame"].map((scope,i)=>({scope,kind:"monochrome",startSeconds:i*.3,durationSeconds:.3,intensity:80})),transitionClips:[{kind:"dip",startSeconds:.1,durationSeconds:.6,intensity:70,color:"#000000",audio:true}],imageOverlays:[{...data.imageOverlays[0],startSeconds:.2,transitions:{in:attached,out:{...attached,scope:"frame",audio:true}},effects}],zoomClips:[{startSeconds:.1,durationSeconds:.25,effects:{startScale:120}}]};
 await render("RGGGG",imported,motion);
 await render("RRRRR",imported,motion);
 // Red split-screen media, blue recording and green banner distinguish the three scopes.
 const scopes={
  visualEffects:["recording","media","frame"].map((scope,i)=>({scope,kind:"monochrome",startSeconds:i*.4,durationSeconds:.4,intensity:100})),
  imageOverlays:[{...data.imageOverlays[0],durationSeconds:1.4}],
  textOverlays:[{...safe.textOverlays[0],startSeconds:0,endSeconds:1.4,backgroundColor:"#00ff00",transitions:undefined}]
 };
 await render("RGGGG",imported,scopes);
 function colors(t){
  const pixels=ff("-ss",String(t),"-i",join(work,"pilula-intermediario-01.mp4"),"-frames:v","1","-vf","scale=270:480","-pix_fmt","rgb24","-f","rawvideo","-");
  const rgb=[false,false,false];
  for(let i=0;i<pixels.length;i+=3)for(let c=0;c<3;c++){
   if(pixels[i+c]>Math.max(pixels[i+(c+1)%3],pixels[i+(c+2)%3])+65)rgb[c]=true;
  }
  return rgb;
 }
 assert.deepEqual(colors(.2),[true,true,false]);
 assert.deepEqual(colors(.6),[false,true,false]);
 assert.deepEqual(colors(1),[false,false,false]);
 assert.deepEqual(colors(1.3),[true,true,true]);
 await render("RGGGG",imported);
 data.imageOverlays[0].timelineLocked=true;
 await render("RRRRR",imported,{imageOverlays:[...data.imageOverlays,
   {...data.imageOverlays[0],filename:"missing.png",timelineLocked:false,timelineEnabled:false}]});
 await render("RRRRR",imported);
 image("green");
 await render("RGGGG",imported);
 await render("RRRRR",imported);
 await render("GGGGG",imported,{forceRender:true});
 await request("/generate",{...data,reviewSubtitles:true});
 const duplicate={...data,cues:[...data.cues,{...data.cues[0],start:.8,end:1.2,text:"Cópia",position:"center"}]};
 await assert.rejects(request(imported,duplicate),/revisão anterior/);
 await assert.rejects(request(imported,{...data,cues:[{...data.cues[0],start:.2}]}),/intervalo/);
 await assert.rejects(request(imported,{...duplicate,confirmCueTiming:true,script:"Outro"}),/roteiro alterado/);
 await request(imported,{...duplicate,confirmCueTiming:true});
 assert.equal(JSON.parse(readFileSync(join(work,"pilula-legendas-corrigidas.json")))[1].text,"Cópia");
 await request("/clear-render-cache",{intentionId:"sample"});
 assert.ok(!existsSync(join(work,".pilula-build-manifest.json")));
 assert.equal(JSON.parse(readFileSync(join(work,"pilula-legendas-corrigidas.json")))[0].text,"Revisado");
 assert.ok(existsSync(join(folder,"output","pilula-liberada-youtube.mp4")));
 assert.equal(readFileSync(join(dir,"calls"),"utf8"),"x");
});
