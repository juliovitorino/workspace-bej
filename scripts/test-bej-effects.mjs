import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {validateEffects,previewEffects,renderEffects} from "./bej-effects.mjs";
import {buildTracks} from "../src/components/projectTracks.ts";
import {toVideoProject} from "../src/services/videoProject.ts";

const clip={kind:"monochrome",scope:"recording",startSeconds:1,durationSeconds:2,intensity:100,fadeInSeconds:.5,fadeOutSeconds:.5};
test("visual effects use half-open intervals, scoped intensity and proportional ramps",()=>{
 const show=(time,c=clip)=>previewEffects([c],"recording",time);
 assert.equal(show(.99),undefined);
 assert.equal(show(1.25),"grayscale(0.5)");
 assert.equal(show(2),"grayscale(1)");
 assert.equal(show(2.75),"grayscale(0.5)");
 assert.equal(show(3),undefined);
 assert.equal(show(1.125,{...clip,durationSeconds:.5}),"grayscale(0.5)");
 assert.equal(previewEffects([clip],"frame",2),undefined);
 for(const invalid of [{kind:"constructor"},{intensity:102},{scope:"bad"},{fadeOutSeconds:-1},{durationSeconds:0},{startSeconds:3}]){
  assert.throws(()=>validateEffects([{...clip,...invalid}],4));
 }
});
test("visual effects survive JSON, have separate lanes and optionally protect silence",()=>{
 const p=toVideoProject({id:"id",intentionId:"sample",title:"Test",script:"Hi",createdAt:"",updatedAt:"",
  visualEffects:[{...clip,timelineLocked:true},{...clip,startSeconds:2,protectFromSilenceCuts:false}]});
 assert.equal(p.visualEffects[0].timelineLocked,true);
 const model=buildTracks({...p,approved:[],silenceSettings:{minSilence:.5,minCut:.1,margin:.1}},6,"x",undefined,
  {source:"x",minimum:.5,intervals:[{start:0,end:5}]});
 assert.deepEqual(model.items.filter(b=>b.track===8).map(b=>b.row),[0,1]);
 assert.deepEqual(model.stats.candidates,[{start:.1,end:1},{start:3,end:4.9}]);
});
test("FFmpeg keeps color outside the block and applies ramps and partial strength",()=>{
 const graph=renderEffects([clip],"recording");
 const pixels=execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","color=red:size=16x16:rate=4:duration=4","-vf",graph,"-pix_fmt","rgb24","-f","rawvideo","-"]);
 const chroma=i=>pixels[i*768]-pixels[i*768+1];
 assert.ok(chroma(3)>240&&chroma(12)>240);
 assert.ok(chroma(5)>110&&chroma(5)<145);
 assert.ok(chroma(8)<5);
 assert.ok(chroma(11)>110&&chroma(11)<145);
});
