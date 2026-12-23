import test from "node:test";
import assert from "node:assert/strict";
import {regionAt,validateKeyframes,setKeyframe,removeKeyframe} from "./bej-region-keyframes.mjs";
import {defaultRegion,renderEffects,validateEffects} from "./bej-effects.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";

const region={...defaultRegion,shape:"ellipse"};
const a=Object.freeze({time:1,x:10,y:20,w:10,h:8});
const b=Object.freeze({time:5,x:70,y:40,w:30,h:16});
const frames=Object.freeze([a,b]);
const clip={kind:"pixelate",scope:"frame",intensity:100,startSeconds:29,durationSeconds:5,region};
const project={id:"test",intentionId:"video-test",title:"",script:"",createdAt:"",updatedAt:""};
test("Linear geometry, exact anchors and held endpoints",()=>{
  assert.deepEqual(regionAt(region,frames,2),{...region,x:25,y:25,w:15,h:10});
  for(const time of [0,1,5,7]){
    const {x,y,w,h}=time<=1?a:b;
    assert.deepEqual(regionAt(region,frames,time),{...region,x,y,w,h});
  }
  assert.deepEqual(regionAt(region,[a],5),regionAt(region,frames,1));
  assert.throws(()=>regionAt(region,frames,NaN));
});
test("Insert, replace and remove without mutating history",()=>{
  const mid={...a,time:3,x:30};
  const next=setKeyframe(frames,mid,5);
  assert.deepEqual(next,[a,mid,b]);
  assert.equal(regionAt(region,next,4).x,50);
  const changed=setKeyframe(next,{...mid,x:40},5);
  assert.equal(changed.length,3);
  assert.equal(changed[1].x,40);
  assert.equal(next[1].x,30);
  assert.deepEqual(removeKeyframe(changed,3),frames);
});
test("Reject malformed geometry, duplicate, unordered and out-of-range times",()=>{
  for(const input of [null,{},[b,a],[a,a],[null],Array(1),...[{time:NaN},{time:-1},{time:5.1},{w:0},{x:-1},{h:81},{y:Infinity},{w:91}].map(p=>[{...a,...p}])])
    assert.throws(()=>validateKeyframes(input,5));
  assert.throws(()=>validateEffects([{...clip,kind:"monochrome",keyframes:frames}]));
});
test("Legacy projects preserve static effects and omit the new property",()=>{
  const [old]=toVideoProject({...project,visualEffects:[clip]}).visualEffects;
  assert.ok(!("keyframes" in old));
  assert.deepEqual(regionAt(region,old.keyframes,2),region);
  assert.equal(renderEffects([old],"frame"),renderEffects([{...old,keyframes:[]}],"frame"));
});
for(const kind of ["pixelate","conceal"])test(kind+" project JSON round trip and relative time",()=>{
  const model=toVideoProject({...project,visualEffects:[{...clip,kind,keyframes:frames}]});
  const [saved]=toVideoProject(JSON.parse(JSON.stringify(model))).visualEffects;
  assert.deepEqual(saved.keyframes,frames);
  const [moved]=validateEffects([{...saved,startSeconds:120}]);
  assert.deepEqual(regionAt(saved.region,saved.keyframes,32-saved.startSeconds),
    regionAt(moved.region,moved.keyframes,123-moved.startSeconds));
  assert.throws(()=>renderEffects([moved],"frame"),/Keyframes/);
});
