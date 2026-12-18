// node --experimental-strip-types --test scripts/test-bej-project-tracks.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {buildTracks,restoreRanges,simulationPlan} from "../src/components/projectTracks.ts";

const project={
 approved:[],correctedSubtitles:[{text:"Oi",start:1,end:4},{text:"Hi",start:2,end:3}],
 imageOverlays:[{filename:"foto.jpg",startSeconds:2,durationSeconds:3}],
 textOverlays:[{text:"Exemplo",startSeconds:4,endSeconds:6,fontSize:30,xPercent:20,yPercent:20}],
 usagePattern:"I find it hard to",usagePatternStart:7,usagePatternDuration:3,
 timelineCuts:[{startSeconds:10,endSeconds:15}],customCuts:"Erro",
 finalManualCuts:[{startSeconds:1,endSeconds:2}],
 silenceSettings:{minSilence:0.5,minCut:0.25,margin:0.1}
};
const report={timeline:{source:"original",cuts:project.timelineCuts},min_silence_seconds:0.5,
 min_cut_seconds:0.25,margin_seconds:0.1,proposed_cuts:[{start:12,end:13}]};
test("original tracks preserve imported intervals and isolate final cuts",()=>{
 const before=structuredClone(project);
 const view=buildTracks(project,30,"original",report);
 assert.deepEqual(view.items.map(x=>[x.track,x.start,x.end,x.row]),[
  [0,1,4,0],[0,2,3,1],[1,2,5,0],[2,4,6,0],[3,7,10,0],[4,10,15,0],[5,17,18,0]
 ]);
 assert.equal(view.notes.length,2);
 assert.deepEqual(project,before);
});
test("silence spanning two deleted sections yields three source pieces",()=>{
 assert.deepEqual(restoreRanges([{start:8,end:15}],[...project.timelineCuts,{startSeconds:17,endSeconds:19}]),
   [{start:8,end:10},{start:15,end:17},{start:19,end:22}]);
});
test("stale reports and disabled silence cuts never become recording blocks",()=>{
 for(const view of [buildTracks(project,30,"other",report),
   buildTracks({...project,skipSilenceCuts:true},30,"original",report),
   buildTracks(project,30,"original",{...report,timeline:undefined})])
   assert.ok(!view.items.some(i=>i.track===5));
});
test("original silence analysis excludes margins, B-roll and overlapping manual cuts exactly once",()=>{
 const analysis={source:"original",minimum:.5,intervals:[{start:1,end:8},{start:9,end:16}]};
 const p={...project,approved:[{start:12,end:16,phrase:"Erro"}]};
 const {stats,items}=buildTracks(p,30,"original",report,analysis);
 assert.equal(stats.detected,2);
 assert.equal(stats.protectedCount,1);
 assert.equal(stats.manualTime,6);
 assert.ok(Math.abs(stats.saved-4.7)<1e-6);
 assert.ok(Math.abs(stats.projected-19.3)<1e-6);
 assert.deepEqual(items.filter(i=>i.track===5).map(i=>[i.start,i.end]),[[1,8],[9,16]]);
 assert.equal(buildTracks({...p,skipSilenceCuts:true},30,"original",report,analysis).stats.saved,0);
 assert.equal(buildTracks(p,30,"changed",report,analysis).stats,undefined);
});
test("short or fully protected pauses remain visible even with zero savings",()=>{
 const analysis={source:"original",minimum:.5,intervals:[{start:2,end:4},{start:7,end:7.6}]};
 const {stats}=buildTracks({...project,silenceSettings:{...project.silenceSettings,minCut:1}},30,"original",undefined,analysis);
 assert.equal(stats.kept,2);
 assert.equal(stats.saved,0);
});
test("independent playback switches preserve B-roll and never skip final MP4 cuts",()=>{
 const analysis={source:"original",minimum:.5,intervals:[{start:1,end:8},{start:9,end:16}]};
 const model=buildTracks(project,30,"original",report,analysis);
 const off=simulationPlan(model,30,false,false);
 assert.deepEqual(off.at(11),{next:11,elapsed:11});
 const manual=simulationPlan(model,30,true,false);
 assert.equal(manual.at(1.5).next,1.5);
 assert.equal(manual.at(10).next,15);
 assert.deepEqual(manual.at(15),{next:15,elapsed:10});
 const silence=simulationPlan(model,30,false,true);
 assert.equal(silence.at(1.5).next,2);
 assert.equal(silence.at(3).next,3);
 assert.equal(silence.at(11).next,11);
 const both=simulationPlan(model,30,true,true);
 assert.equal(both.at(9.5).next,15.9);
 assert.ok(Math.abs(both.remaining-model.stats.projected)<1e-6);
 assert.ok(Math.abs(both.at(30).elapsed-both.remaining)<1e-6);
});
test("merged manual ranges handle beginning, end and full suppression",()=>{
 const model=buildTracks({...project,timelineCuts:[{startSeconds:0,endSeconds:3},{startSeconds:8,endSeconds:10}],
   approved:[{start:2,end:8,phrase:"Erro"}]},10,"id");
 const plan=simulationPlan(model,10,true,true);
 assert.equal(plan.remaining,0);
 assert.deepEqual(plan.at(0),{next:10,elapsed:0});
 assert.deepEqual(plan.at(10),{next:10,elapsed:0});
});

import {validateSilenceReview} from "../scripts/bej-silence-plan.mjs";
test("review uses original time, respects protected media, manual cuts and global bypass",()=>{
 const source="a".repeat(64);
 const analysis={source,minimum:.5,intervals:[{start:0,end:1},{start:1.5,end:17}]};
 const silenceReview=validateSilenceReview({source,decisions:[
  {start:0,end:1,action:"keep"},
  {start:1.5,end:17,action:"remove",from:1.9,to:16}
 ]});
 const stats=(changes={})=>buildTracks({...project,silenceReview,...changes},30,source,undefined,analysis).stats;
 assert.deepEqual(stats().candidates,[{start:1.9,end:2},{start:5,end:10},{start:15,end:16}]);
 assert.deepEqual(stats({skipSilenceCuts:true}).candidates,[]);
 assert.equal(stats({silenceReview:undefined}).candidates[0].start,.1);
 assert.equal(stats({silenceReview:{...silenceReview,source:"b".repeat(64)}}).pending.length,2);
 analysis.intervals[1].end=16.9;
 assert.deepEqual(stats().pending,[silenceReview.decisions[1]]);
});
test("invalid and overlapping silence overrides cannot be imported",()=>{
 const source="a".repeat(64);
 const item={start:1,end:2,action:"remove",from:1,to:2};
 for(const patch of [{from:.9},{to:2.1},{from:2},{action:"other"},{start:NaN}]){
  assert.throws(()=>validateSilenceReview({source,decisions:[{...item,...patch}]}));
 }
 assert.throws(()=>validateSilenceReview({source,decisions:[item,item]}));
 assert.equal(validateSilenceReview(undefined),undefined);
});

test("original final marks have separate lanes and do not change earlier manual cuts",()=>{
 const finalMarks={source:"original",intervals:[{start:11,end:16},{start:8,end:12}]};
 const p={...project,finalMarks};
 const view=buildTracks(p,30,"original");
 const cuts=view.items.filter(item=>item.track===4);
 assert.deepEqual(cuts.map(item=>item.finalIndex),[1,undefined,0]);
 assert.equal(new Set(cuts.map(item=>item.row)).size,3);
 assert.deepEqual(simulationPlan(view,30,true,false).ranges,[{start:10,end:15}]);
 assert.ok(view.notes.some(note=>note.includes("MP4 editado")));
 const other=buildTracks(p,30,"other");
 assert.ok(other.items.every(item=>item.finalIndex===undefined));
 assert.ok(other.notes.some(note=>note.includes("outra gravação")));
});

import {projectFinalMarks} from "./bej-silence-plan.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";
test("final marks retain boundaries in JSON and combine with earlier cuts only at playback",()=>{
 const source="b".repeat(64);
 const finalMarks={source,intervals:[{start:4,end:7},{start:6,end:11},{start:11,end:12}]};
 const input={...project,finalMarks,id:"test",intentionId:"test",title:"Test",script:"Hi",createdAt:"",updatedAt:"",imageOverlays:[],textOverlays:[]};
 const saved=toVideoProject(JSON.parse(JSON.stringify(input)));
 assert.deepEqual(saved.finalMarks,finalMarks);
 assert.deepEqual(saved.finalManualCuts,project.finalManualCuts);
 assert.equal(toVideoProject({...input,finalMarks:undefined}).finalMarks,undefined);
 for(const intervals of [[{start:1,end:1}],[{start:-1,end:2}],Array(101).fill({start:0,end:1})]){
  assert.throws(()=>toVideoProject({...input,finalMarks:{source,intervals}}));
 }
 const view=buildTracks({...project,finalMarks,imageOverlays:[]},20,source,undefined,
   {source,minimum:.5,intervals:[{start:2.9,end:5.1}]});
 assert.equal(simulationPlan(view,20,false,false,true).remaining,12);
 assert.equal(simulationPlan(view,20,true,true,true).remaining,8);
 assert.deepEqual(simulationPlan(view,20,true,true,true).at(6),{next:15,elapsed:3});
 assert.deepEqual(projectFinalMarks(finalMarks.intervals,[{start:10,end:15},{start:3,end:5}],20),[{start:3,end:8}]);
});

test("hiding the silence lane frees space without changing simulation or other tracks",()=>{
 const analysis={source:"original",minimum:.5,intervals:[{start:1,end:8}]};
 const visible=buildTracks(project,30,"original",report,analysis);
 const hidden=buildTracks(project,30,"original",report,analysis,true);
 assert.ok(visible.height>hidden.height);
 assert.equal(hidden.offsets[5],hidden.offsets[6]);
 assert.equal(hidden.offsets[4],visible.offsets[4]);
 assert.deepEqual(hidden.items,visible.items);
 assert.deepEqual(hidden.stats,visible.stats);
 assert.deepEqual(simulationPlan(hidden,30,true,true).ranges,simulationPlan(visible,30,true,true).ranges);
});

test("free transitions can overlap independently of camera zoom, silences and cuts",()=>{
 const effect={kind:"flash",startSeconds:4,durationSeconds:1,intensity:85,color:"#ffffff",audio:false};
 const model=buildTracks({approved:[],imageOverlays:project.imageOverlays,
  zoomClips:[{startSeconds:4,durationSeconds:2,effects:{startScale:120}}],
  transitionClips:[effect,{...effect,kind:"in",startSeconds:4.4}]},10,"original");
 assert.deepEqual(model.items.filter(b=>b.track===7).map(b=>[b.overlay,b.row]),[[2,0],[3,1]]);
 assert.equal(simulationPlan(model,10,true,true,true).remaining,10);
});

test("transition lanes follow edits and exclude deleted or detached owners",()=>{
 const fade={type:"fade",durationSeconds:.5,scope:"element",intensity:100,color:"#000000",audio:false};
 const cue={...project.correctedSubtitles[0],transitions:{in:fade,out:fade}};
 const image={...project.imageOverlays[0],transitions:{in:fade}};
 const spans=(correctedSubtitles,imageOverlays=[])=>buildTracks({approved:[],correctedSubtitles,imageOverlays},10,"original")
  .items.filter(b=>b.linked).map(b=>[b.start,b.end]);
 assert.deepEqual(spans([cue]),[[.5,1],[4,4.5]]);
 assert.deepEqual(spans([{...cue,start:2,end:6}]),[[1.5,2],[6,6.5]]);
 assert.deepEqual(spans([], [image]),[[1.5,2]]);
 assert.deepEqual(spans([], [{...image,timelineEnabled:false}]),[]);
});

test("silence simulation keeps free and linked fades and skips only unprotected pieces",()=>{
 const fade={type:"fade",durationSeconds:.5,scope:"element",intensity:100,color:"#000000",audio:false};
 const p={approved:[],silenceSettings:project.silenceSettings,
  transitionClips:[{...fade,kind:"in",startSeconds:1}],
  correctedSubtitles:[{text:"Oi",start:1.5,end:2,transitions:{in:fade,out:{...fade,scope:"frame"}}}],
  imageOverlays:[{...project.imageOverlays[0],startSeconds:3.5,protectFromSilenceCuts:false,transitions:{in:fade}}]};
 const m=buildTracks(p,8,"original",undefined,{source:"original",minimum:.5,intervals:[{start:0,end:4}]});
 assert.deepEqual(m.stats.candidates,[{start:.1,end:1},{start:1.5,end:2},{start:2.5,end:3},{start:3.5,end:3.9}]);
 assert.match(m.items.find(b=>b.pause).detail,/transição/);
 const plan=simulationPlan(m,8,false,true);
 assert.equal(plan.at(.3).next,1);
 assert.equal(plan.at(1.25).next,1.25);
});

test("pattern timing and lock survive project export without changing old projects",async()=>{
 const {toVideoProject}=await import("../src/services/videoProject.ts");
 const old={id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",usagePattern:"Good thing"};
 assert.equal(toVideoProject(old).usagePatternLocked,false);
 const edited={...old,usagePatternStart:.456,usagePatternDuration:2,usagePatternLocked:true};
 const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(edited))));
 assert.equal(saved.usagePatternLocked,true);
 const block=buildTracks({...saved,approved:[]},10,"original").items.find(b=>b.track===3);
 assert.deepEqual([block.label,block.start,block.end],["Good thing",.456,2.456]);
});

test("example markers follow captions across JSON and chronological sorting",async()=>{
 const {toVideoProject}=await import("../src/services/videoProject.ts");
 const input={id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",
  correctedSubtitles:[{start:2,end:3,text:"Example",isExample:true},{start:0,end:1,text:"Intro"}]};
 const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(input))));
 const rows=p=>buildTracks({...p,approved:[]},4,"original").items.filter(b=>b.isExample);
 assert.deepEqual(rows(saved).map(b=>b.label),["Example"]);
 saved.correctedSubtitles[0].isExample=false;
 assert.deepEqual(rows(toVideoProject(saved)),[]);
});

test("phrase copies, timing locks and associations survive editing and JSON",async()=>{
 const {copyPhrase,retimePhrase}=await import("../src/components/brollTiming.ts");
 const {toVideoProject}=await import("../src/services/videoProject.ts");
 const fade={type:"fade",scope:"element",color:"#000000",intensity:100,durationSeconds:.5,audio:false};
 const phrase={text:"💥 ERRADO !",startSeconds:1,endSeconds:3,fontSize:100,xPercent:50,yPercent:20,
  backgroundColor:"#000000",textColor:"#ffffff",linkedToCue:true,timelineLocked:true,transitions:{in:fade}};
 const copy=copyPhrase(phrase,4,8,true);
 assert.equal(copy.endSeconds,6);
 assert.equal(copy.timelineLocked,false);
 assert.equal(copyPhrase(phrase,7,8),undefined);
 assert.equal(retimePhrase(phrase,2,4),phrase);
 assert.equal(retimePhrase(copy,4,7).linkedToCue,true);
 assert.equal(retimePhrase(copy,5,7).linkedToCue,false);
 copy.transitions.in.intensity=10;
 assert.equal(phrase.transitions.in.intensity,100);
 const saved=toVideoProject(JSON.parse(JSON.stringify({id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",
  textOverlays:[phrase,copy],correctedSubtitles:[{start:0,end:1,text:"Hi",timelineLocked:true}],
  zoomClips:[{startSeconds:1,durationSeconds:1,effects:{startScale:120},timelineLocked:true}],
  transitionClips:[{...fade,startSeconds:0,kind:"in",timelineLocked:true}]})));
 for(const list of [saved.textOverlays,saved.correctedSubtitles,saved.zoomClips,saved.transitionClips])
  assert.equal(list[0].timelineLocked,true);
 assert.ok(!saved.textOverlays[1].timelineLocked);
});

test("B-roll volumes are per occurrence, validated and opt-in on old projects",async()=>{
 const {toVideoProject}=await import("../src/services/videoProject.ts");
 const file={filename:"test.mp4",position:"top",widthPercent:60,startSeconds:0,durationSeconds:2};
 const input={id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",
  imageOverlays:[file,{...file,startSeconds:3,audioMuted:false,audioVolume:35,originalVolume:0}]};
 const [old,clip]=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(input)))).imageOverlays;
 assert.equal(old.audioMuted,undefined);
 assert.equal(clip.audioMuted,false);
 assert.equal(clip.audioVolume,35);
 assert.equal(clip.originalVolume,0);
 for(const bad of [{audioMuted:"false"},{audioVolume:-1},{originalVolume:101},{audioVolume:0.25}]){
  assert.throws(()=>toVideoProject({...input,imageOverlays:[{...file,...bad}]}));
 }
});

test("WebM alpha and keyed video elements round-trip per occurrence",()=>{
 const clip={filename:"CTA.WEBM",position:"center",widthPercent:70,startSeconds:5,durationSeconds:7,
  layout:"element",elementX:50,elementY:65,elementScale:400,elementOpacity:95,audioMuted:false};
 const input={id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",
  imageOverlays:[clip,{...clip,filename:"green.mp4",chromaKey:true},{...clip,filename:"green.mp4",chromaKey:false}]};
 const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(input))));
 assert.deepEqual(saved.imageOverlays.map(x=>x.chromaKey),[undefined,true,false]);
 assert.equal(saved.imageOverlays[0].elementScale,400);
 assert.equal(saved.imageOverlays[0].audioMuted,false);
 for(const patch of [{filename:"clip.exe"},{chromaKey:1},{filename:"a.png",chromaKey:true},{elementScale:501}]){
  assert.throws(()=>toVideoProject({...input,imageOverlays:[{...clip,...patch}]}));
 }
});
