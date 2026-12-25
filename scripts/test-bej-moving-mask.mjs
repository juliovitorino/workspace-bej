import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {regionAt} from "./bej-region-keyframes.mjs";
import {windowEffects} from "./bej-moving-mask.mjs";
import {validateEffects,defaultRegion,regionPixels,renderEffects} from "./bej-effects.mjs";
import {withReviewGraph} from "./bej-review-cuts.mjs";

const [clip]=validateEffects([{kind:"conceal",scope:"frame",intensity:100,startSeconds:29.25,durationSeconds:1.5,
  region:defaultRegion,keyframes:[
    {time:0,x:0,y:0,w:10,h:12},
    {time:.75,x:40,y:20,w:20,h:30},
    {time:1.5,x:90,y:88,w:10,h:12}
  ]}]);
async function frames(clips,horizontal,offset,count,source="color=white",complex=false){
  const graph=renderEffects(clips,"frame",horizontal);
  const vf="setpts=PTS+"+offset+"/TB,"+graph+",setpts=PTS-STARTPTS,extractplanes=y";
  const args=["-v","error","-f","lavfi","-i",source+":size="+(horizontal?"1920x1080":"1080x1920")+":r=4:d="+count/4,
    ...(complex?["-filter_complex","[0:v]"+vf+"[v]","-map","[v]"]:["-vf",vf]),"-r","4","-f","rawvideo","-"];
  return withReviewGraph(args,argv=>{
    const r=spawnSync("ffmpeg",argv,{maxBuffer:32*1024*1024});
    assert.equal(r.status,0,r.stderr.toString().slice(0,800));
    assert.equal(r.stdout.length,count*1920*1080);
    return r.stdout;
  });
}
for(const horizontal of [true,false])for(const shape of ["rect","ellipse"]){
  test("Moving "+shape+" matches preview geometry in "+(horizontal?"16:9":"9:16"),async()=>{
    const c={...clip,region:{...defaultRegion,shape}};
    const raw=await frames([c],horizontal,29,8);
    const width=horizontal?1920:1080;
    for(let frame=0;frame<8;frame++){
      const t=29+frame/4;
      const pixel=(u,v)=>raw[frame*1920*1080+v*width+u];
      const [x,y,w,h]=regionPixels(regionAt(c.region,c.keyframes,t-c.startSeconds),horizontal);
      const cx=x+w/2,cy=y+h/2;
      if(frame===0||frame===7){assert.equal(pixel(cx,cy),235);continue;}
      assert.equal(pixel(cx,cy),16,"center "+t);
      assert.equal(pixel(x+1,cy),16,"left "+t);
      assert.equal(pixel(x+w-2,cy),16,"right "+t);
      assert.equal(pixel(cx,y+h-2),16,"bottom "+t);
      assert.equal(pixel(x+2,y+2),shape==="ellipse"?235:16);
      if(x>2)assert.equal(pixel(x-2,cy),235);
      if(x+w<width)assert.equal(pixel(x+w,cy),235,"outside "+t);
    }
  });
}
test("Full and segmented composition agree at 30s with concurrent masks",async()=>{
  const clips=[{...clip,kind:"pixelate",intensity:85,fadeInSeconds:.5,fadeOutSeconds:.25,
    region:{...defaultRegion,shape:"ellipse",feather:20}},
    {...clip,keyframes:clip.keyframes.map(k=>({...k,x:70,w:6}))}];
  const source="smptebars=rate=4";
  const full=await frames(clips,true,29,8,source,true);
  const pieces=[];
  for(const start of [29,30])pieces.push(await frames(windowEffects(clips,{start,end:start+1}),true,start,4,source,true));
  assert.ok(Buffer.concat(pieces).equals(full));
  assert.ok(!full.equals(await frames([clips[1]],true,29,8,source)));
});
test("Cache dependencies include bracketing anchors only",()=>{
  const c={...clip,startSeconds:0,durationSeconds:120,keyframes:[0,20,40,60,80,100,120].map(time=>({...clip.keyframes[0],time}))};
  const changed={...c,keyframes:c.keyframes.map(k=>k.time===80?{...k,x:5}:k)};
  for(const start of [0,30,60,90]){
    const view=effect=>windowEffects([effect],{start,end:start+30});
    if(start<60)assert.deepEqual(view(c),view(changed));
    else assert.notDeepEqual(view(c),view(changed));
  }
});
test("Long trajectories work in both FFmpeg graph modes",async()=>{
  const keys=Array.from({length:70},(_,i)=>({time:i/50,x:15+i/5,y:5+i/4,w:6,h:8}));
  const animated={...clip,keyframes:keys};
  assert.ok(renderEffects([animated],"frame",true).length>24000);
  for(const complex of [false,true]){
    const raw=await frames([animated],true,30,1,"color=white",complex);
    const [x,y,w,h]=regionPixels(regionAt(defaultRegion,keys,.75),true);
    assert.equal(raw[(y+h/2)*1920+x+w/2],16);
  }
});
test("Independent simultaneous margins match the expected edges in the exported frames",async()=>{
  const masks=[10,65].map((x,i)=>({...clip,marginPercent:i?25:10,
    keyframes:[{time:0,x,y:30,w:20,h:20},{time:1.5,x:x+5,y:30,w:20,h:20}]}));
  const raw=await frames(masks,true,30,1);
  const pixel=x=>raw[432*1920+Math.round(19.2*x)];
  for(const x of [11,33,63,92])assert.equal(pixel(x),16);
  for(const x of [8,36,60,94])assert.equal(pixel(x),235);
});
