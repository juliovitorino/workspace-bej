import test from "node:test";
import assert from "node:assert/strict";
import {patchBroll,dragCue,dragTiming,parseBrollTime,validTiming} from "../src/components/brollTiming.ts";
import {buildTracks} from "../src/components/projectTracks.ts";

const item={filename:"same.jpg",startSeconds:2,durationSeconds:3};
const drag=(grip,delta,targets=[])=>dragTiming(item,grip,delta,10,targets,.05);
test("moving preserves length, resizing fixes the opposite edge and respects the original",()=>{
  assert.deepEqual(drag("move",8),{...item,startSeconds:7});
  assert.deepEqual(drag("move",-10),{...item,startSeconds:0});
  assert.deepEqual(drag("start",1.123),{...item,startSeconds:3.123,durationSeconds:1.877});
  assert.deepEqual(drag("end",1.123),{...item,durationSeconds:4.123});
  assert.equal(drag("end",20).durationSeconds,8);
  assert.ok(drag("start",10).durationSeconds>0);
  assert.equal(dragTiming(item,"end",999,720,[],0).durationSeconds,600);
});
test("snapping compares either end to the nearest cue or cursor",()=>{
  assert.equal(drag("move",1.01,[6]).startSeconds,3);
  assert.equal(drag("move",1.01,[3]).startSeconds,3);
  assert.equal(drag("move",1.01).startSeconds,3.01);
  assert.equal(drag("end",1.01,[6]).durationSeconds,4);
});
test("time fields handle milliseconds and reject invalid ranges",()=>{
  assert.equal(parseBrollTime("01:02:03.005"),3723.005);
  assert.equal(parseBrollTime("1:03,005"),63.005);
  assert.equal(parseBrollTime("65.125"),65.125);
  for(const t of ["","-1","00:65:01","00:60","NaN","1.2345"])assert.ok(Number.isNaN(parseBrollTime(t)));
  assert.ok(!validTiming({...item,durationSeconds:0},10));
  assert.ok(!validTiming({...item,durationSeconds:10},10));
});
test("repeated files keep their project index across a chronological reorder",()=>{
  const project={approved:[],imageOverlays:[drag("move",4),item]};
  const {items}=buildTracks(project,10,"id");
  assert.deepEqual(items.map(i=>i.overlay),[1,0]);
});

test("cue moves preserve text, style and duration and clamp to recording bounds",()=>{
  const cue={start:1.125,end:2.625,text:"Oi",position:"center",uppercase:true};
  const move=delta=>dragCue(cue,"move",delta,5,[],0);
  assert.deepEqual(move(1),{...cue,start:2.125,end:3.625});
  assert.deepEqual(move(-5),{...cue,start:0,end:1.5});
  assert.deepEqual(move(5),{...cue,start:3.5,end:5});
});
test("cue handles keep the opposite edge fixed and support optional snapping",()=>{
  const cue={start:1,end:3};
  assert.deepEqual(dragCue(cue,"start",.73,4,[1.75],.05),{start:1.75,end:3});
  assert.deepEqual(dragCue(cue,"end",.75,4,[],0),{start:1,end:3.75});
  assert.ok(dragCue(cue,"end",-4,4,[],0).end>1);
  assert.ok(dragCue(cue,"start",4,4,[],0).start<3);
});

import {toVideoProject} from "../src/services/videoProject.ts";
test("timeline lock protects both edges without freezing appearance or other uses of the file",()=>{
  const unlocked={...item,position:"center",widthPercent:70};
  const locked={...unlocked,timelineLocked:true};
  for(const grip of ["move","start","end"])assert.equal(dragTiming(locked,grip,1,10,[],0),locked);
  assert.deepEqual(patchBroll(locked,{startSeconds:1,durationSeconds:4,widthPercent:50}),
    {...locked,widthPercent:50});
  const project={id:"id",title:"Test",script:"Test",intentionId:"test",createdAt:"",updatedAt:"",
    imageOverlays:[locked,unlocked]};
  const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(project))));
  assert.deepEqual(saved.imageOverlays,[locked,unlocked]);
  assert.equal(patchBroll(saved.imageOverlays[1],{startSeconds:1}).startSeconds,1);
  assert.equal(patchBroll(patchBroll(locked,{timelineLocked:false}),{durationSeconds:2}).durationSeconds,2);
  assert.throws(()=>toVideoProject({...project,imageOverlays:[{...locked,timelineLocked:"false"}]}));
});
test("off-tape media retain settings and consume no lanes",()=>{
  const active={...item,position:"center",widthPercent:65};
  const off=patchBroll(active,{timelineEnabled:false});
  const locked={...active,timelineLocked:true};
  assert.equal(patchBroll(locked,{timelineEnabled:false}),locked);
  assert.equal(dragTiming(off,"move",2,10,[],0),off);
  const project={id:"id",title:"Test",script:"Test",intentionId:"test",createdAt:"",updatedAt:"",
    imageOverlays:[off,active]};
  const saved=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(project))));
  assert.deepEqual(saved.imageOverlays,[off,active]);
  const model=buildTracks({...saved,approved:[]},10,"");
  assert.equal(model.items.find(i=>i.overlay===0).offTape,true);
  assert.equal(model.items.find(i=>i.overlay===1).row,0);
  assert.throws(()=>toVideoProject({...project,imageOverlays:[{...off,timelineEnabled:"false"}]}));
});
