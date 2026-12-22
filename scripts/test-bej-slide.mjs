import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {slideAt,slideFields,slideFilters,slideTiming} from "./bej-slide.mjs";

const slide={mode:"return",from:"left",size:40,enter:1,exit:1,pause:0,
  smooth:true,push:true,feather:0,opacity:100};
const item={layout:"overlay",startSeconds:1,durationSeconds:4,slide};
test("Projetos antigos, validação e ajuste de tempos curtos",()=>{
  assert.deepEqual(slideFields({}),{});
  for(const bad of [{size:120},{from:"x"},{opacity:NaN},{pause:-1},{enter:0}]){
    assert.throws(()=>slideFields({...item,slide:{...slide,...bad}}));
  }
  assert.deepEqual(slideTiming(slide,.5),{enter:.25,exit:.25,pause:0});
  assert.equal(slideAt(item,1920,1080,3).dx,384);
  assert.equal(slideAt(item,1920,1080,5).dx,0);
  const cross={...item,slide:{...slide,mode:"cross",pause:2}};
  for(const time of [2,3,4])assert.equal(slideAt(cross,1920,1080,time).left,576);
});

const available=spawnSync("ffmpeg",["-version"]).status===0;
for(const from of ["left","right","top","bottom"])for(const mode of ["cross","return"]){
  test(from+" "+mode+" — prévia e FFmpeg",{skip:!available},()=>{
    const x=from==="left"||from==="right";
    const [w,h]=x?[160,90]:[90,160];
    const clip={...item,slide:{...slide,from,mode,smooth:from!=="right",feather:from==="bottom"?10:0}};
    const at=t=>slideAt(clip,w,h,t);
    const pos=t=>x?at(t).left:at(t).top;
    const reverse=from==="right"||from==="bottom";
    assert.equal(pos(1),reverse?160:-64);
    assert.equal(pos(3),mode==="cross"?48:reverse?96:0);
    assert.equal(pos(5),mode==="return"?pos(1):reverse?-64:160);
    function render(offset){
      const filters=slideFilters(clip,w,h,"[1:v]","","base",0,"gte(t,1)*lt(t,5)");
      const graph=["[0:v]setpts=PTS+"+offset+"/TB[base]",...filters,"[ov0]setpts=PTS-STARTPTS,format=gray[out]"].join(";");
      const r=spawnSync("ffmpeg",["-nostdin","-v","warning","-filter_complex_threads","1",
        "-f","lavfi","-i","color=black:s="+w+"x"+h+":r=4:d="+(6-offset),
        "-f","lavfi","-i","color=white:s=80x80:r=4:d=6",
        "-filter_complex",graph,"-map","[out]","-r","4","-f","rawvideo","pipe:1"]);
      if(r.status)throw Error(String(r.stderr)+r.status+" bytes="+r.stdout.length);
      return r.stdout;
    }
    const frames=render(0);
    assert.equal(frames.length,24*w*h);
    assert.ok(frames.subarray(10*w*h).equals(render(2.5)));
    for(let f=0;f<24;f++){
      const p=pos(f/4);
      for(let j=0;j<160;j++){
        if(Math.min(Math.abs(j-p),Math.abs(j-p-64))<7)continue;
        const index=x?45*w+j:j*w+45;
        assert.equal(frames[f*w*h+index]>128,j>=p&&j<p+64,"frame "+f+" pixel "+j);
      }
    }
  });
}

test("Escala proporcional respeita os limites e não desloca o apresentador",()=>{
  for(const mediaScale of [0,101,NaN,"50"]){
    assert.throws(()=>slideFields({...item,slide:{...slide,mediaScale}}));
  }
  for(const mediaScale of [5,40,100]){
    const rect=slideAt({...item,slide:{...slide,mediaScale}},1920,1080,3,.5);
    assert.equal(rect.height,1080*mediaScale/100);
    assert.ok(Math.abs(rect.width-rect.height/2)<=1);
    assert.equal(rect.dx,0);
  }
});

for(const from of ["left","right","top","bottom"])for(const mode of ["cross","return"]){
  test("Mídia inteira "+from+" "+mode,{skip:!available},()=>{
    const horizontal=from==="left"||from==="right";
    const [w,h,mw,mh]=horizontal?[160,96,40,80]:[96,160,80,40];
    const clip={...item,slide:{...slide,from,mode,mediaScale:50,pause:from==="right"?1:0}};
    const filters=slideFilters(clip,w,h,"[1:v]","","0:v",0,"gte(t,1)*lt(t,5)");
    const graph=[...filters,"[ov0]format=gray[out]"].join(";");
    const r=spawnSync("ffmpeg",["-nostdin","-v","error","-filter_complex_threads","1",
      "-f","lavfi","-i","color=black:s="+w+"x"+h+":r=4:d=6",
      "-f","lavfi","-i","color=white:s="+mw+"x"+mh+":r=4:d=6",
      "-filter_complex",graph,"-map","[out]","-r","4","-f","rawvideo","pipe:1"]);
    assert.equal(r.status,0,String(r.stderr));
    assert.equal(r.stdout.length,24*w*h);
    for(let f=0;f<24;f++){
      const rect=slideAt(clip,w,h,f/4,mw/mh);
      assert.equal(rect.width/rect.height,mw/mh);
      let count=0;
      for(let i=0;i<w*h;i++){
        const x=i%w,y=Math.floor(i/w);
        if(r.stdout[f*w*h+i]<=128)continue;
        count++;
        assert.ok(x>=rect.left-2&&x<rect.left+rect.width+2&&y>=rect.top-2&&y<rect.top+rect.height+2);
      }
      if(f===12)assert.equal(count,24*48);
      if(f<=4||f>=20)assert.equal(count,0);
    }
  });
}
