import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {transitionPlan,validateEdges,transition} from "./bej-transitions.mjs";
import {transitionArgs} from "./bej-transition-render.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";

const fade={kind:"fade",color:"#000000",audio:true,seconds:.4};
const cross={...fade,kind:"cross"};
test("project transitions persist and reject invalid times, colors and edge dissolves",()=>{
 const source="a".repeat(64);
 const p={id:"id",intentionId:"sample",title:"Teste",script:"Teste",createdAt:"",updatedAt:"",
  edgeFades:{opening:fade,closing:fade},
  finalMarks:{source,intervals:[{start:3,end:4,transition:cross}]},
  silenceReview:{source,decisions:[{start:1,end:2,action:"remove",from:1.1,to:1.9,transition:fade}]}};
 const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(p))));
 for(const key of ["edgeFades","finalMarks","silenceReview"])assert.deepEqual(saved[key],p[key]);
 assert.throws(()=>validateEdges({opening:cross}));
 assert.throws(()=>transition({...cross,seconds:0}));
 assert.throws(()=>transition({...fade,color:"invalid"}));
});
test("project joins through original cuts and edited MP4 cuts, deduplicating merged seams",()=>{
 const plan=transitionPlan(12,[{start:1,end:2},{start:5,end:7}],[{start:2,end:3}],
  [{start:5,transition:fade},{start:6,transition:cross}],{opening:fade,closing:fade});
 assert.deepEqual(plan.effects.map(e=>e.at),[0,3,8]);
 assert.equal(plan.length,7.6);
});
test("fade through black recovers both streams and audio bypass keeps sound",t=>{
 const dir=mkdtempSync(join(tmpdir(),"bej-fade-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const ff=(...args)=>execFileSync("ffmpeg",["-v","error",...args]);
 const input=join(dir,"input.mp4"),output=join(dir,"out.mp4");
 ff("-f","lavfi","-i","color=white:s=96x64:r=30:d=3","-f","lavfi","-i","sine=duration=3","-c:v","libx264","-c:a","aac",input);
 ff(...transitionArgs(input,output,[{...fade,edge:"opening",at:0,audio:false},{...fade,at:1.5},
  {...fade,edge:"closing",at:3}],"30"));
 const frames=ff("-i",output,"-vf","scale=2:2","-pix_fmt","gray","-f","rawvideo","-");
 const light=i=>frames[4*i];
 assert.ok(light(0)<10&&light(30)>240&&light(45)<20&&light(60)>240&&light(89)<40,
  [0,30,45,60,89].map(light).join(","));
 const pcm=ff("-i",output,"-ar","8000","-ac","1","-f","s16le","-");
 const peak=time=>Math.max(...Array.from({length:80},(_,i)=>Math.abs(pcm.readInt16LE(2*(time*8000+i)))));
 assert.ok(peak(.02)>2500&&peak(1.5)<1000&&peak(2)>2500);
});

import {silencePlan,validateSilenceReview} from "./bej-silence-plan.mjs";
test("adding a fade to an automatic silence does not unprotect short sections",()=>{
 const source="b".repeat(64),pause={start:1,end:6};
 const review=validateSilenceReview({source,decisions:[{...pause,action:"auto",transition:fade}]});
 const calculate=value=>silencePlan({source,intervals:[pause]},7,{margin:.2,minCut:1},[],[{start:1.6,end:3}],value).rows[0];
 assert.deepEqual(calculate(review).parts,calculate(undefined).parts);
 assert.deepEqual(calculate(review).decision.transition,fade);
});

import {clipOpacity,validateTransitionClips} from "./bej-transitions.mjs";
import {clipFilters} from "./bej-transition-render.mjs";
const independent={startSeconds:.5,durationSeconds:1,kind:"dip",intensity:100,color:"#ff0000",audio:true};
test("free transitions use recording time and survive project export without cuts",()=>{
 const p={id:"id",intentionId:"sample",title:"Test",script:"Test",createdAt:"",updatedAt:"",transitionClips:[independent]};
 assert.deepEqual(toVideoProject(JSON.parse(JSON.stringify(toVideoProject(p)))).transitionClips,p.transitionClips);
 for(const patch of [{intensity:120},{kind:"cross"},{startSeconds:-1},{color:"bad"},{durationSeconds:0},{audio:1}])
   assert.throws(()=>validateTransitionClips([{...independent,...patch}]));
 assert.throws(()=>validateTransitionClips([independent],1));
 assert.deepEqual([.49,.5,.75,1,1.25,1.5].map(t=>clipOpacity(independent,t)),[0,0,.5,1,.5,0]);
});
test("FFmpeg free fades match the preview and recover outside the effect",()=>{
 for(const kind of ["in","out","dip","flash","color"]){
  const clip={...independent,kind,intensity:kind==="dip"?35:100};
  const {video}=clipFilters([clip]);
  const ff=(...args)=>execFileSync("ffmpeg",["-v","error",...args]);
  const rgb=ff("-f","lavfi","-i","color=blue:s=32x32:r=30:d=2","-filter_complex","[0:v]null"+video+",scale=2:2[out]","-map","[out]","-pix_fmt","rgb24","-f","rawvideo","-");
  for(const n of [0,15,22,30,37,44,45,50]){
    const opacity=clipOpacity(clip,n/30);
    const r=kind==="flash"||kind==="color"?opacity*255:0,b=kind==="flash"?255:(1-opacity)*255;
    assert.ok(Math.abs(rgb[n*12]-r)<15&&Math.abs(rgb[n*12+2]-b)<15,[kind,n,r,b,rgb[n*12],rgb[n*12+2]].join(","));
  }
 }
 const {audio}=clipFilters([independent]);
 const data=execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","sine=duration=2","-af",audio,"-f","s16le","-"]);
 const peak=t=>Math.max(...Array.from({length:440},(_,i)=>Math.abs(data.readInt16LE(2*(Math.floor(t*44100)+i)))));
 assert.ok(peak(.2)>3500&&peak(1)<500&&peak(1.7)>3500);
 assert.equal(clipFilters([{...independent,audio:false}]).audio,"");
});

import {linkedFields,linkedSpans,linkedClips,elementAlpha,clipColor as linkedColor} from "./bej-transitions.mjs";
test("linked fades follow original anchors, respect scope and disappear off tape",()=>{
 const fade={type:"fade",scope:"element",durationSeconds:.5,intensity:100,color:"#312957",audio:false};
 const owner={start:1,end:2,...linkedFields({transitions:{in:fade,out:{...fade,scope:"frame"}}})};
 assert.equal(elementAlpha(owner,.75,4,true),.5);
 assert.equal(elementAlpha(owner,.75,4,false),0);
 assert.equal(elementAlpha(owner,2.1,4,true),0);
 const clips=linkedClips({correctedSubtitles:[owner]},4);
 assert.equal(clips.length,1);
 assert.equal(linkedColor(clips[0]),fade.color);
 assert.equal(linkedSpans({...owner,start:.1},4)[0].start,0);
 assert.equal(linkedSpans({...owner,end:3},4)[1].start,3);
 assert.deepEqual(linkedSpans({...owner,timelineEnabled:false},4),[]);
 assert.throws(()=>linkedFields({transitions:{in:{...fade,color:"unsafe"}}}));
});
