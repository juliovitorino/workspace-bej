import assert from "node:assert/strict";
import test from "node:test";
import {splitPair,splitWindows,splitFilter} from "./bej-split.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";

const clip=(side,start=0,duration=6)=>({
  filename:"sample.mp4",layout:"split",position:"center",widthPercent:70,
  splitPosition:side,splitPercent:50,startSeconds:start,durationSeconds:duration
});

test("Only overlapping opposite split panels form a pair",()=>{
  const a=clip("top"),b=clip("bottom",1,2);
  assert.equal(splitPair([a],false,1),undefined);
  assert.equal(splitPair([a,b],false,3),undefined);
  assert.equal(splitPair([a,b,{...a,timelineEnabled:false}],false,1).front,1);
  assert.equal(splitPair([a,b,b],false,1),undefined);
  assert.deepEqual(splitWindows([a,b,clip("bottom",1.5,1)],false).map(p=>[p.start,p.end]),[[1,1.5],[2.5,3]]);
});

test("Both orientations use the same ramp and preserve full coverage",()=>{
  for(const [a,b,h] of [["left","right",true],["right","left",true],["top","bottom",false],["bottom","top",false]]){
    const items=[clip(a),clip(b)];
    const pair=splitPair(items,h,0);
    assert.equal(pair.half,96);
    assert.match(pair.mask,/864px.*1056px/);
    for(const percent of [0,10,100]){
      items[1].featherPercent=percent;
      items[1].splitPercent=20;
      const p=splitPair(items,h,0);
      const axis=h?"left":"top",size=h?"width":"height";
      assert.equal(Math.min(p.face[axis],p.rear[axis]),0);
      assert.equal(Math.max(...[p.face,p.rear].map(v=>v[axis]+v[size])),1920);
      assert.equal(p.face[size]+p.rear[size],1920+2*p.half);
      assert.equal(!!p.mask,percent>0);
      assert.equal(splitFilter(p.face,h,"",p).includes("alpha(X,Y)"),percent>0);
    }
  }
});

test("Projects retain explicit zero and reject invalid mixing percentages",()=>{
  const project={id:"a",intentionId:"a",title:"a",script:"",createdAt:"",updatedAt:""};
  const read=featherPercent=>toVideoProject({...project,imageOverlays:[{...clip("top"),featherPercent}]}).imageOverlays[0];
  for(const v of [undefined,0,10,100])assert.equal(read(v).featherPercent,v);
  for(const v of [-1,101,0.5,"5"])assert.throws(()=>read(v));
});
