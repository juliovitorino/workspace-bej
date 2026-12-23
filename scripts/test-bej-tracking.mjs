import test from "node:test";
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdirSync,mkdtempSync,rmSync} from "node:fs";
import {join,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {once} from "node:events";
import {defaultRegion,validateEffects} from "./bej-effects.mjs";
import {trackingPlan} from "./bej-tracking.mjs";
import {regionAt} from "./bej-region-keyframes.mjs";

const effect={kind:"conceal",scope:"frame",intensity:100,startSeconds:.4,durationSeconds:1,region:defaultRegion};
test("Presentation times, half-open interval and validation",()=>{
  const timeline={duration:2,frames:[0,.37,.55,.62,1.15,1.4,1.45]};
  const plan=trackingPlan({effect,intentionId:"video-test"},timeline);
  assert.equal(plan.first,1);
  assert.deepEqual(plan.times,[0,.55-.4,.62-.4,1.15-.4]);
  for(const patch of [{timelineLocked:true},{durationSeconds:5},{kind:"monochrome"},{region:{...defaultRegion,x:-1}}])
    assert.throws(()=>trackingPlan({effect:{...effect,...patch},intentionId:"abc"},timeline));
  assert.throws(()=>trackingPlan({effect,algorithm:"invalid"},timeline));
});

test("Studio API tracks moving targets locally and stops on loss",{timeout:90000},async t=>{
  const root=fileURLToPath(new URL("../",import.meta.url));
  mkdirSync(join(root,"videos"),{recursive:true});
  const server=spawn(process.execPath,["scripts/bej-video-studio-local.mjs"],{cwd:root,
    env:{...process.env,BEJ_STUDIO_PORT:"0"},stdio:["ignore","pipe","inherit"]});
  t.after(()=>server.kill());
  const [line]=await once(server.stdout,"data");
  server.stdout.resume();
  const url=line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  async function post(route,data){
    const res=await fetch(url+route,{method:"POST",headers:{origin:"http://localhost:5173","Content-Type":"application/json"},body:JSON.stringify(data)});
    return res.json();
  }
  for(const horizontal of [true,false]){
    const folder=mkdtempSync(join(root,"videos",horizontal?"video-test-tracking-":"test-tracking-"));
    t.after(()=>rmSync(folder,{recursive:true,force:true}));
    const intentionId=basename(folder),w=horizontal?640:360,h=horizontal?360:640;
    execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","color=gray:s="+w+"x"+h+":r=20:d=2",
      "-f","lavfi","-i","smptebars=s=80x60:r=20:d=2","-f","lavfi","-i","sine=d=2",
      "-filter_complex","[0:v][1:v]overlay=x='40+2*n':y=100:enable='lt(t,1.5)'[out]",
      "-map","[out]","-map","2:a","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac",join(folder,intentionId+".mp4")]);
    const prepared=await post("/prepare-original-editor",{intentionId});
    assert.ok(prepared.ok,prepared.error);
    const region={...defaultRegion,x:50/w*100,y:100/h*100,w:80/w*100,h:60/h*100};
    const data={intentionId,source:prepared.source,effect:{...effect,kind:horizontal?"conceal":"pixelate",region}};
    assert.equal((await post("/track-object",{...data,source:"stale"})).ok,false);
    for(const algorithm of ["CSRT","KCF"]){
      const result=await post("/track-object",{...data,algorithm});
      assert.ok(result.ok,result.error);
      assert.equal(result.status,"complete",JSON.stringify(result));
      assert.equal(result.trackedFrames,20);
      assert.ok(result.keyframes.length<result.trackedFrames);
      validateEffects([{...data.effect,keyframes:result.keyframes}]);
      for(let i=0;i<20;i++){
        const r=regionAt(region,result.keyframes,i/20);
        assert.ok(Math.abs((r.x+r.w/2)*w/100-(90+2*i))<8);
      }
      const lost=await post("/track-object",{...data,algorithm,effect:{...data.effect,durationSeconds:1.6}});
      assert.equal(lost.status,"lost",JSON.stringify(lost));
      assert.ok(Math.abs(lost.lostAt-1.1)<.06);
      assert.ok(lost.keyframes.at(-1).time<lost.lostAt);
      assert.equal(lost.requiresReview,true);
      t.diagnostic(algorithm+" "+w+"x"+h+": "+result.trackedFrames+" frames, "+result.keyframes.length+" keyframes");
    }
  }
});
