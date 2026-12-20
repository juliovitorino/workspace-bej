import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {motionAt,validateZooms,validateMotion} from "./bej-motion.mjs";
import {motionFilter} from "./bej-motion-filter.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";
import {buildTracks} from "../src/components/projectTracks.ts";

const clip={startSeconds:1,durationSeconds:2,effects:{startScale:125,x:25,y:40}};
test("instant scale stays constant, interpolation and fades follow original seconds",()=>{
  assert.deepEqual(motionAt(clip,1),motionAt(clip,2.9));
  const item={...clip,effects:{...clip.effects,endScale:75,endX:75,fadeInSeconds:.5,fadeOutSeconds:.25}};
  assert.deepEqual(motionAt(item,2),{scale:1,x:50,y:40,alpha:1});
  assert.equal(motionAt(item,1.25).alpha,.5);
  assert.equal(motionAt(item,2.875).alpha,.5);
  assert.equal(motionAt({...item,durationSeconds:.3},1.2).alpha>0.99,true);
});
test("zoom blocks survive JSON separately from locked media, reject collisions and invalid inputs",()=>{
  const image={filename:"same.jpg",position:"center",widthPercent:70,...clip,timelineLocked:true};
  const project={id:"id",title:"Test",script:"Test",intentionId:"test",createdAt:"",updatedAt:"",
    imageOverlays:[image],zoomClips:[clip]};
  const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(project))));
  assert.deepEqual(saved.imageOverlays,[image]);
  assert.deepEqual(saved.zoomClips,[clip]);
  const model=buildTracks({...saved,approved:[]},5,"");
  assert.equal(model.items.find(i=>i.track===6).overlay,1);
  assert.throws(()=>validateZooms([clip,clip]));
  assert.equal(validateZooms([clip,{...clip,startSeconds:3}]).length,2);
  assert.throws(()=>validateMotion({x:"2;invalid"}));
  assert.throws(()=>validateMotion({startScale:0}));
});
test("FFmpeg changes only the intended frames and fades opacity on the original clock",()=>{
  const render=(camera,effects)=>execFileSync("ffmpeg",["-v","error","-f","lavfi","-i",
    "color=white:s=64x64:r=4:d=4,format=yuva420p","-vf","null"+motionFilter({...clip,effects},camera)+
    (camera?",extractplanes=y":",alphaextract"),"-f","rawvideo","-"]);
  const firstPixel=render(true,{startScale:70});
  assert.equal(firstPixel[0],235);
  assert.equal(firstPixel[4*4096],16);
  assert.equal(firstPixel[12*4096],235);
  const alpha=render(false,{startScale:100,endScale:140,fadeInSeconds:.5,fadeOutSeconds:.5});
  const sample=i=>alpha[i*4096+32*64+32];
  assert.ok(sample(4)<3&&sample(5)>120&&sample(5)<135&&sample(8)>250&&sample(11)<135);
});
