import test from "node:test";
import assert from "node:assert/strict";
import {keyCursor,putPose,dropPose,editPose,changePose} from "./bej-keyframe-edit.mjs";
import {defaultRegion,validateEffects} from "./bej-effects.mjs";

const [base]=validateEffects([{kind:"pixelate",scope:"frame",region:defaultRegion,
  startSeconds:30.1,durationSeconds:5,intensity:100}]);
const start=putPose(base,30.1,base.region);
const moving=changePose(start,35.1,{x:45,w:20});

test("Static edits stay static until the first point",()=>{
  const fixed=changePose(base,31,{x:10});
  assert.equal(fixed.region.x,10);
  assert.equal(fixed.keyframes,undefined);
  assert.equal(start.keyframes[0].time,0);
  assert.equal(moving.keyframes[1].time,5);
});
test("Cursor navigates in both directions and recognizes imported fractions",()=>{
  const t=32.123456;
  const clip={...moving,keyframes:[start.keyframes[0],{...start.keyframes[0],time:2.023456},moving.keyframes[1]]};
  const c=keyCursor(clip,t);
  assert.equal(c.previous.time,0);
  assert.equal(c.current.time,2.023456);
  assert.equal(c.next.time,5);
  assert.equal(keyCursor(clip,29).next.time,0);
  assert.equal(keyCursor(clip,36).previous.time,5);
});
test("Move and resize add a point, then replace it without mutating undo state",()=>{
  const prior=JSON.stringify(moving);
  const middle=changePose(moving,32.6,{y:12,h:25});
  assert.deepEqual(middle.keyframes[1],{time:2.5,x:35,y:12,w:35,h:25});
  const changed=changePose(middle,32.6,{x:5});
  assert.equal(changed.keyframes.length,3);
  assert.equal(editPose(changed,32.6).region.x,5);
  assert.equal(middle.keyframes[1].x,35);
  assert.equal(JSON.stringify(moving),prior);
  assert.deepEqual(dropPose(changed,32.6),moving);
});
test("Removing last point preserves its geometry",()=>{
  const last=dropPose(dropPose(moving,30.1),35.1);
  assert.equal(last.keyframes,undefined);
  assert.equal(last.region.x,45);
  assert.equal(last.region.w,20);
});
test("Style edits apply globally without creating an anchor",()=>{
  const changed=changePose(moving,31,{block:64,shape:"ellipse"});
  assert.deepEqual(changed.keyframes,moving.keyframes);
  assert.equal(editPose(changed,32).region.block,64);
  assert.equal(editPose(changed,35).region.shape,"ellipse");
});
test("Lock prevents changes and cursor outside effect cannot add points",()=>{
  const locked={...moving,timelineLocked:true};
  assert.equal(putPose(locked,32,base.region),locked);
  assert.equal(changePose(locked,32,{x:10}),locked);
  assert.equal(dropPose(locked,30.1),locked);
  assert.equal(putPose(moving,29,base.region),moving);
  assert.equal(putPose(moving,36,base.region),moving);
});
