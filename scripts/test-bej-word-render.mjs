import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {captionWordPlan} from "./bej-word-timing.mjs";
import {captionRows} from "./bej-caption-layout.mjs";
import {assWindowSignature} from "./bej-incremental-composition.mjs";
import {reviewCutArgs} from "./bej-review-cuts.mjs";

const python=process.env.BEJ_STUDIO_PYTHON || (process.platform==="win32"?"python":"python3");
const tool=fileURLToPath(new URL("./bej-video-captions.py",import.meta.url));
const cue={start:.5,end:1.34,text:"isso vai ser o teste.",wordHighlight:"proportional"};
const plain={start:1.4,end:2,text:"Legenda comum."};
function workspace(t){
  const cwd=mkdtempSync(join(tmpdir(),"bej-words-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  return cwd;
}
function generate(cwd,cues,safe=false,hidden=[],wide=false){
  const args=[tool,"unused","--output","test.ass","--cues-input","cues.json","--hide-captions-ranges",JSON.stringify(hidden)];
  if(wide)args.push("--wide-captions");
  const write=(name,value)=>writeFileSync(join(cwd,name),JSON.stringify(value));
  write("cues.json",cues);
  const plan=captionWordPlan(cues);
  if(plan){
    write("words.json",plan);
    args.push("--caption-words","words.json");
  }
  if(safe){
    write("rows.json",cues.map(c=>captionRows(c,{preset:"universal",bottomPercent:25})));
    args.push("--caption-layout","rows.json");
  }
  execFileSync(python,args,{cwd});
  return readFileSync(join(cwd,"test.ass"),"utf8");
}

test("Only affected windows change, with B-roll gaps and Unicode offsets",t=>{
  const cwd=workspace(t);
  const disabled={...cue,wordHighlight:undefined};
  assert.equal(captionWordPlan([disabled]),undefined);
  const before=generate(cwd,[disabled,plain]);
  const after=generate(cwd,[cue,plain],false,[[.71,.87]]);
  assert.equal(after.match(/^Dialogue: 2,/gm).length,4);
  for(const [start,end] of [[0,0.4],[1.4,2]]){
    const signature=s=>assWindowSignature(s,{start,end});
    assert.deepEqual(signature(before),signature(after));
  }
  const [words]=captionWordPlan([{...cue,uppercase:true,text:"🎬 Straße já!"}]);
  assert.equal(words[1].from,8);
});

for(const [size,safe] of [["960x540",false],["540x960",true]]){
  test("MP4 "+size+" keeps five markers in order after trimming 200 ms",t=>{
    const cwd=workspace(t);
    generate(cwd,[{...cue,reverseStyle:safe,uppercase:safe,simultaneousText:"Translation"},plain],safe);
    const ff=(...args)=>execFileSync("ffmpeg",["-loglevel","error",...args],{cwd,maxBuffer:12000000});
    ff("-f","lavfi","-i","color=gray:s="+size+":r=30:d=2","-f","lavfi","-i","sine=d=2",
       "-vf","ass=test.ass","-c:v","libx264","-c:a","aac","in.mp4");
    ff(...reviewCutArgs("in.mp4","out.mp4",[{startSeconds:0,endSeconds:.2}],2,"30/1"));
    const [w,h]=size.split("x").map(Number);
    const frames=ff("-i","out.mp4","-vf","select='eq(n,12)+eq(n,17)+eq(n,22)+eq(n,26)+eq(n,30)+eq(n,50)'",
      "-fps_mode","vfr","-pix_fmt","rgb24","-f","rawvideo","-");
    assert.equal(frames.length,6*w*h*3);
    let prev=-1;
    for(let frame=0;frame<6;frame++){
      let count=0,sum=0;
      for(let j=frame*w*h*3;j<(frame+1)*w*h*3;j+=3){
        if(frames[j]>180&&frames[j+1]>150&&frames[j+2]<125){sum+=(j/3)%w;count++;}
      }
      if(frame===5)assert.equal(count,0);
      else{
        assert.ok(count>10 && sum/count>prev,"moving yellow marker at sample "+frame);
        prev=sum/count;
      }
    }
  });
}

test("Hidden captions omit both lines and markers without shifting the next cue",t=>{
  const cwd=workspace(t);
  const hidden={...cue,visible:false,simultaneousText:"Hidden translation"};
  assert.equal(captionWordPlan([hidden]),undefined);
  for(const safe of [false,true]){
    assert.doesNotMatch(generate(cwd,[hidden],safe),/^Dialogue:/m);
    const next={...plain,wordHighlight:"proportional"};
    const after=generate(cwd,[hidden,next],safe);
    assert.equal(after,generate(cwd,[next],safe));
    assert.match(after,/^Dialogue: 2,/m);
  }
});

for(const wide of [true,false]){
  test("Rounded chunk markers stay over the first and last words "+(wide?"16:9":"9:16"),t=>{
    const cwd=workspace(t);
    const highlightStyle={kind:"marker",color:"#111111",background:"#62ded0",opacity:85,scale:110,radius:12};
    const row={...cue,chunkBreaks:[2,4],highlightStyle};
    const ass=generate(cwd,[row],!wide,[],wide);
    assert.equal(ass.match(/^Dialogue: 2,/gm).length,3);
    assert.equal(ass.match(/\\clip\(m /g).length,3);
    const [w,h]=wide?[960,540]:[540,960];
    const frames=execFileSync("ffmpeg",["-loglevel","error","-f","lavfi","-i","color=gray:s="+w+"x"+h+":r=10:d=1.4",
      "-vf","ass=test.ass,select='eq(n,6)+eq(n,9)+eq(n,12)'","-fps_mode","vfr","-pix_fmt","rgb24","-f","rawvideo","-"],
      {cwd,maxBuffer:6000000});
    let last=-1;
    for(let frame=0;frame<3;frame++){
      let count=0,sum=0;
      for(let j=frame*w*h*3;j<(frame+1)*w*h*3;j+=3){
        if(frames[j+1]-frames[j]>50&&frames[j+2]-frames[j]>40){sum+=(j/3)%w;count++;}
      }
      assert.ok(count>100&&sum/count>last,"visible mint marker "+frame);
      last=sum/count;
    }
  });
}
test("Color and underline support long chunks, uppercasing and hidden captions",t=>{
  const cwd=workspace(t);
  const style={kind:"underline",color:"#00aaff",background:"#ffdb36",opacity:90,scale:100,radius:10};
  const row={...cue,text:"I was going to call you, but it slipped my mind.",chunkBreaks:[],highlightStyle:style,uppercase:true};
  assert.match(generate(cwd,[row]),/\\u1\}I WAS GOING TO CALL YOU,\\NBUT IT SLIPPED MY MIND/);
  assert.match(generate(cwd,[{...row,highlightStyle:{...style,kind:"color"}}]),/\\3a&HFF&\\u0/);
  assert.doesNotMatch(generate(cwd,[{...row,visible:false}]),/^Dialogue:/m);
});
