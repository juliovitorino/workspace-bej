import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createServer} from "node:http";
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {clipRoute} from "./bej-clips.mjs";
import {frameTimes} from "./bej-final-editor.mjs";

test("Recortador local · limites, duração, áudio e limpeza",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"test-bej-"));
 const server=createServer((req,res)=>clipRoute(req,res,(_req,out,path)=>out.end(readFileSync(path))));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{server.close();rmSync(dir,{recursive:true,force:true});});
 const base="http://127.0.0.1:"+server.address().port+"/clips/";
 const post=(p,body)=>fetch(base+p,{method:"POST",body});
 for(const ext of ["mp4","mov","webm"]){
  const src=join(dir,"fonte."+ext);
  const silent=ext==="mov";
  execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=s=160x120:r=20:d=2",
    ...(silent?[]:["-f","lavfi","-i","sine=frequency=440:duration=2"]),
    "-c:v",ext==="webm"?"libvpx":"libx264",src]);
  const {id,frames,audio,peaks,error}=await (await post("open",readFileSync(src))).json();
  assert.ok(id,error);
  assert.equal(frames.length,41);
  assert.equal(audio,!silent);
  assert.equal(peaks.length>0,!silent);
  assert.equal((await post(id+"/extract?first=8&end=8")).status,400);
  for(const [first,end] of [[7,24],[39,40]]){
   const saved=await (await post(id+"/extract?first="+first+"&end="+end)).json();
   assert.ok(saved.ok,saved.error);
   const file=join(dir,"out.mp4");
   writeFileSync(file,Buffer.from(await (await fetch(base+id+"/download")).arrayBuffer()));
   const measured=await frameTimes(file);
   assert.equal(measured.length,end-first);
   assert.equal(measured[0],0);
   const info=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","stream=codec_type,duration","-of","json",file]));
   assert.equal(info.streams.length,silent?1:2);
   assert.ok(Math.abs(Number(info.streams[0].duration)-(frames[end]-frames[first]))<.002);
  }
  await post(id+"/close");
  assert.equal((await fetch(base+id+"/download")).status,404);
 }
});
