import test from "node:test";
import assert from "node:assert/strict";
import {validateEffects,defaultRegion,renderEffects} from "./bej-effects.mjs";
import {reviewAfterRun,reviewEdit,coveredMask,pendingReview,effectWarning} from "./bej-mask-review.mjs";

const key=time=>({time,x:20,y:40,w:20,h:10});
const [c]=validateEffects([{kind:"conceal",scope:"frame",intensity:100,region:defaultRegion,startSeconds:5,durationSeconds:10,keyframes:[key(0),key(10)]}]);
test("Untracked time survives a correction, a second run and a JSON round trip",()=>{
  const review=reviewAfterRun(c,[key(0),key(3.95)],"forward",4);
  assert.deepEqual(review.gaps,[{start:4,end:10}]);
  const resumed=reviewAfterRun({...c,review},[key(6),key(9.95)],"forward",null);
  assert.deepEqual(resumed.gaps,[{start:4,end:6}]);
  const [saved]=validateEffects(JSON.parse(JSON.stringify([{...c,review:resumed,marginPercent:20}])));
  assert.equal(saved.marginPercent,20);
  assert.deepEqual(saved.review,resumed);
  assert.deepEqual(reviewAfterRun(saved,[key(0),key(6)],"backward",null).gaps,[]);
});
test("Reverse loss and multiple gaps remain explicit",()=>{
  const review=reviewAfterRun(c,[key(2),key(8)],"backward",1.95);
  assert.deepEqual(review.gaps,[{start:0,end:2},{start:8,end:10}]);
  assert.throws(()=>validateEffects([{...c,review:{confirmed:true,gaps:[{start:2,end:11}]}}]));
  assert.throws(()=>validateEffects([{...c,marginPercent:60}]));
});
test("Review status does not change the video. Geometry changes reopen it",()=>{
  const approved={...c,review:{confirmed:true,gaps:[]}};
  assert.ok(pendingReview(c));
  assert.deepEqual(effectWarning(approved),[]);
  assert.equal(renderEffects([approved],"frame"),renderEffects([c],"frame"));
  for(const change of [{marginPercent:10},{keyframes:[key(3)]},{durationSeconds:7},{startSeconds:7},{kind:"pixelate"}])
    assert.ok(pendingReview(reviewEdit(approved,{...approved,...change})));
  assert.ok(!pendingReview(reviewEdit(approved,{...approved,timelineLocked:true})));
  assert.ok(effectWarning({...approved,kind:"pixelate",intensity:0}).length>=2);
});
test("Protection margin is separate from the tracking target and stays inside the frame",()=>{
  const grown=coveredMask({...c,marginPercent:20});
  assert.deepEqual(grown.keyframes[0],{time:0,x:16,y:38,w:28,h:14});
  assert.deepEqual(c.keyframes[0],key(0));
  const corner=coveredMask({...c,marginPercent:50,region:{...defaultRegion,x:0,y:70}});
  assert.equal(corner.region.x,0);
  assert.equal(corner.region.y+corner.region.h,100);
});
