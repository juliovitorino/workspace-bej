// Run with node --test scripts/test-bej-review-cuts.mjs (requires ffmpeg and ffprobe).
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {reviewCuts, reviewCutArgs, reviewFrameRate} from "./bej-review-cuts.mjs";

const cut = (startSeconds,endSeconds) => ({startSeconds,endSeconds});

test("custom cuts and scissors share the original clock without double deletion", () => {
  const scissors = [cut(6,7),cut(2,3),cut(3,4),cut(1.2,1.3)];
  assert.deepEqual(reviewCuts([cut(1,2.5)],scissors,8),[cut(1,4),cut(6,7)]);
  assert.equal(scissors[0].startSeconds,6);
  assert.deepEqual(reviewCuts([],[],8),[]);
  assert.throws(() => reviewCuts([], [cut(3,9)],8));
  assert.throws(() => reviewCutArgs("in","out",[cut(0,8)],8));
});

test("short cuts preserve the original audio and video markers without accumulating padding", async () => {
  const dir=mkdtempSync(join(tmpdir(),"bej-review-"));
  try {
    const input=join(dir,"original.mp4"), output=join(dir,"second.mp4");
    // Each kept section ends between frames. Paired A/V concat used to add
    // about 720 ms of silence across these 24 joins at 30 fps.
    const scissors=Array.from({length:24},(_,i)=>cut(i*0.5+0.301,i*0.5+0.499));
    for (const fps of ["30","30000/1001","60"]) {
      execFileSync("ffmpeg",["-v","error","-y","-f","lavfi","-i",
        "color=black:size=96x64:rate="+fps+":duration=12,drawbox=color=white:t=fill:enable='gte(t,11.6)'",
        "-f","lavfi","-i","sine=sample_rate=48000:duration=12,volume=0:enable='lt(t,11.6)'",
        "-c:v","libx264","-c:a","aac",input]);
      const cuts=reviewCuts([],scissors,12);
      execFileSync("ffmpeg",reviewCutArgs(input,output,cuts,12,await reviewFrameRate(input)));
      const streams=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries",
        "stream=codec_type,duration","-of","json",output])).streams;
      const duration=type=>Number(streams.find(s=>s.codec_type===type).duration);
      assert.ok(Math.abs(duration("audio")-7.248)<0.002);
      assert.ok(Math.abs(duration("video")-7.248)<0.035);
      const samples=execFileSync("ffmpeg",["-v","error","-i",output,"-f","s16le","-ac","1","-ar","48000","-"]);
      const firstSound=new Int16Array(samples.buffer,samples.byteOffset,samples.length/2).findIndex(x=>Math.abs(x)>500)/48000;
      const marker=11.6-23*0.198;
      assert.ok(Math.abs(firstSound-marker)<0.025, "audio marker "+firstSound);
      const frames=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v","-show_entries",
        "frame=pts_time","-of","json",output])).frames;
      const pixels=execFileSync("ffmpeg",["-v","error","-i",output,"-vf","scale=1:1","-fps_mode","passthrough","-enc_time_base","1:1000000",
        "-pix_fmt","gray","-f","rawvideo","-"]);
      const firstWhite=Number(frames[pixels.findIndex(x=>x>128)]?.pts_time);
      assert.ok(Math.abs(firstWhite-marker)<0.04, "video marker "+firstWhite);
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test("final cuts preserve the exact surviving VFR timestamps, including single frames",()=>{
  const dir=mkdtempSync(join(tmpdir(),"bej-final-"));
  try{
    const input=join(dir,"vfr.mp4"),output=join(dir,"final.mp4");
    execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=size=96x64:rate=30000/1001:duration=3",
      "-f","lavfi","-i","sine=duration=3","-vf","select='not(mod(n,2))+gte(n,25)'",
      "-fps_mode","vfr","-c:v","libx264","-c:a","aac",input]);
    const times=file=>JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0",
      "-show_entries","packet=pts_time","-of","json",file])).packets.map(p=>Number(p.pts_time)).sort((a,b)=>a-b);
    const frames=times(input);
    const cuts=[cut(0,frames[2]),cut(frames[7],frames[8]),cut(frames[28],frames[35]),cut(frames[60],3)];
    execFileSync("ffmpeg",reviewCutArgs(input,output,cuts,3,null));
    const expected=frames.filter(t=>!cuts.some(c=>t>=c.startSeconds&&t<c.endSeconds))
      .map(t=>t-cuts.reduce((delta,c)=>delta+(t>=c.endSeconds?c.endSeconds-c.startSeconds:0),0));
    const actual=times(output);
    assert.equal(actual.length,expected.length);
    actual.forEach((t,i)=>assert.ok(Math.abs(t-expected[i])<0.000002,t+" vs "+expected[i]));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
