import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {validateEffects,defaultRegion,regionPixels,renderEffects} from "./bej-effects.mjs";

const clip={kind:"conceal",scope:"frame",region:defaultRegion,intensity:100,startSeconds:30.25,durationSeconds:.5};
test("Reject unsafe settings and preserve normalized project coordinates",()=>{
  for(const patch of [{region:null},{scope:"media"},{intensity:50},{fadeInSeconds:1},
    ...[{x:90},{w:0},{block:0},{shape:"css"},{y:NaN},{feather:1}].map(p=>({region:{...defaultRegion,...p}}))])
    assert.throws(()=>validateEffects([{...clip,...patch}]));
  const valid=validateEffects([clip]);
  assert.deepEqual(validateEffects(JSON.parse(JSON.stringify(valid))),valid);
  assert.deepEqual(regionPixels(defaultRegion,true),[480,378,960,324]);
  assert.deepEqual(regionPixels(defaultRegion,false),[270,672,540,576]);
});
function frames(clips,horizontal,source="color=white"){
  const size=horizontal?"1920x1080":"1080x1920";
  const fx=renderEffects(validateEffects(clips),"frame",horizontal);
  const filter="setpts=PTS+30/TB,"+(fx?fx+",":"")+"setpts=PTS-STARTPTS,scale=96:54:flags=neighbor,format=gray";
  const r=spawnSync("ffmpeg",["-v","error","-f","lavfi","-i",source+":size="+size+":r=4:d=1","-vf",filter,"-r","4","-f","rawvideo","-"]);
  assert.equal(r.status,0,r.stderr.toString());
  assert.equal(r.stdout.length,96*54*4);
  return (i,x,y)=>r.stdout[i*96*54+y*96+x];
}
for(const horizontal of [false,true]){
  for(const shape of ["rect","ellipse"])test("Opaque "+shape+" with segment time, horizontal="+horizontal,()=>{
    const read=frames([{...clip,region:{...defaultRegion,shape}}],horizontal);
    for(const i of [0,1,2,3]){
      assert.equal(read(i,48,27),i===1||i===2?0:255);
      assert.equal(read(i,5,5),255);
    }
    assert.equal(read(1,26,20),shape==="ellipse"?255:0);
  });
}
test("Multiple masks, block averaging, soft edge and segment clock",()=>{
  const active={...clip,kind:"pixelate",region:{...defaultRegion,block:50}};
  const raw=frames([],true,"testsrc2=alpha=255");
  const read=frames([active,{...active,region:{...active.region,x:1,w:10,feather:20,shape:"ellipse"},fadeInSeconds:.1}],true,"testsrc2=alpha=255");
  let changed=0;
  for(let i=0;i<4;i++)for(let x=0;x<96;x++)for(let y=0;y<54;y++){
    if(i===0||i===3||y<17||y>36||x>75)assert.equal(read(i,x,y),raw(i,x,y));
    else if(x>25&&x<70&&Math.abs(read(i,x,y)-raw(i,x,y))>2)changed++;
  }
  assert.ok(changed>0);
});
