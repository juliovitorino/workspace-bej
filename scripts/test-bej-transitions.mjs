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
