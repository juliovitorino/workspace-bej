import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createServer} from "node:http";
import {readdirSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {clipRoute,mediaPath,linkedName} from "./bej-clips.mjs";
import {frameTimes} from "./bej-final-editor.mjs";

test("Recortador local · limites, duração, áudio e limpeza",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"test-bej-"));
 const server=createServer((req,res)=>clipRoute(req,res,(_req,out,path)=>out.end(readFileSync(path)),dir));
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
  mkdirSync(join(dir,"_clips"),{recursive:true});
  const name="exemplo."+ext;
  writeFileSync(join(dir,"_clips",name),readFileSync(src));
  const thumb=await fetch(base+"library?thumb=1&filename="+name);
  assert.equal(thumb.headers.get("content-type"),"image/png");
  assert.equal(Buffer.from(await thumb.arrayBuffer()).toString("ascii",1,4),"PNG");
  rmSync(join(dir,"_clips",name));
  const {id,frames,audio,peaks,error}=await (await post("open",readFileSync(src))).json();
  assert.ok(id,error);
  assert.equal(frames.length,41);
  assert.equal(audio,!silent);
  assert.equal(peaks.length>0,!silent);
  assert.equal((await post(id+"/extract?first=8&end=8")).status,400);
  for(const [first,end] of [[7,24],[39,40]]){
   const saved=await (await post(id+"/extract?name=a&first="+first+"&end="+end)).json();
   assert.ok(saved.ok,saved.error);
   const file=join(dir,"out.mp4");
   writeFileSync(file,Buffer.from(await (await fetch(base+id+"/download")).arrayBuffer()));
   if(ext==="mp4"&&first===7){
    const save=project=>post(id+"/broll?project="+encodeURIComponent(project));
    assert.equal((await save("../other")).status,400);
    const one=await (await save("video-a")).json();
    assert.equal(one.filename,"bej-clip-a.mp4");
    const scan=async()=>await (await post("library")).json();
    assert.deepEqual((await scan()).clips,[]);
    assert.equal((await (await post(id+"/archive")).json()).filename,"a.mp4");
    assert.deepEqual(readFileSync(join(dir,"_clips","a.mp4")),readFileSync(file));
    assert.equal((await scan()).clips.length,1);
    const path=join(dir,"video-a",one.filename);
    assert.deepEqual(readFileSync(path),readFileSync(file));
    writeFileSync(path,"original");
    const two=await (await save("video-a")).json();
    assert.equal(two.filename,"bej-clip-a-2.mp4");
    assert.equal(readFileSync(path,"utf8"),"original");
    assert.deepEqual(readFileSync(join(dir,"video-a",two.filename)),readFileSync(file));
    assert.deepEqual((await (await fetch(base+"productions")).json()).folders,["video-a"]);
   }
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

test("Biblioteca local · busca, prévia e cópia independente entre produções",async t=>{
 const root=mkdtempSync(join(tmpdir(),"library-bej-"));
 const server=createServer((req,res)=>clipRoute(req,res,(_req,out,path)=>out.end(readFileSync(path)),root));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{server.close();rmSync(root,{recursive:true,force:true});});
 const base="http://127.0.0.1:"+server.address().port+"/clips/library";
 const folder=join(root,"origem"),filename="bej-clip-coulda.mp4";
 mkdirSync(folder);
 writeFileSync(join(folder,filename),"exemplo");
 writeFileSync(join(folder,"origem.mp4"),"principal");
 const scan=async()=>await (await fetch(base,{method:"POST"})).json();
 const list=await (await fetch(base+"?import=1",{method:"POST"})).json();
 assert.deepEqual(list.clips,[{projects:["origem"],filename:"coulda.mp4"}]);
 assert.deepEqual(list.folders,["origem"]);
 const url=base+"?filename=coulda.mp4";
 assert.equal(await (await fetch(url)).text(),"exemplo");
 const copy=id=>fetch(url+"&project="+id,{method:"POST"});
 for(const id of ["_clips","../pasta"])assert.equal((await copy(id)).status,400);
 assert.equal((await fetch(base+"?filename=../origem/origem.mp4")).status,400);
 assert.equal((await (await copy("destino")).json()).filename,filename);
 writeFileSync(join(folder,"bej-clip-alias.mp4"),"exemplo");
 assert.equal((await scan()).clips.length,1);
 writeFileSync(join(folder,filename),"outro");
 assert.equal((await (await fetch(base+"?import=1",{method:"POST"})).json()).clips.length,2);
 assert.equal(readFileSync(join(root,"_clips","coulda-2.mp4"),"utf8"),"outro");
 rmSync(folder,{recursive:true});
 rmSync(join(root,"destino"),{recursive:true});
 const after=await scan();
 assert.equal(after.clips.length,2);
 assert.deepEqual(after.folders,[]);
 assert.equal(await (await fetch(url)).text(),"exemplo");
 assert.equal((await (await copy("nova")).json()).filename,filename);
 assert.equal(readFileSync(join(root,"nova",filename),"utf8"),"exemplo");
});

test("Vínculo compartilhado · sem MP4 local, idempotente e protegido",async t=>{
 const root=mkdtempSync(join(tmpdir(),"links-bej-"));
 const server=createServer((req,res)=>clipRoute(req,res,null,root));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{server.close();rmSync(root,{recursive:true,force:true});});
 const base="http://127.0.0.1:"+server.address().port+"/clips/";
 const source=join(root,"_clips","demo.mp4");
 mkdirSync(join(root,"_clips"));
 writeFileSync(source,"original");
 const link=id=>fetch(base+"link?filename=demo.mp4&project="+id,{method:"POST"});
 for(const id of ["_clips","../other"])assert.equal((await link(id)).status,400);
 for(const id of ["first","first","second"]){
  const result=await (await link(id)).json();
  assert.equal(result.filename,"bej-link-demo.mp4");
  const files=readdirSync(join(root,id));
  assert.equal(files.length,1);
  assert.equal(linkedName(files[0]),result.filename);
  assert.equal(mediaPath(root,id,result.filename),source);
 }
 const scan=await (await fetch(base+"library",{method:"POST"})).json();
 assert.deepEqual(scan.clips[0].links,["first","second"]);
 assert.equal((await fetch(base+"library?filename=demo.mp4",{method:"DELETE"})).status,403);
 assert.equal(readFileSync(source,"utf8"),"original");
 rmSync(source);
 assert.equal(mediaPath(root,"first","bej-link-demo.mp4"),null);
 assert.equal((await link("third")).status,404);
});

test("Mídias do Explorador preservam nome, extensão e conteúdo ao vincular ou copiar",async t=>{
 const root=mkdtempSync(join(tmpdir(),"bej-media-"));
 const server=createServer((req,res)=>clipRoute(req,res,null,root));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 t.after(()=>{server.close();rmSync(root,{recursive:true,force:true});});
 const base="http://127.0.0.1:"+server.address().port+"/clips/";
 const post=path=>fetch(base+path,{method:"POST"});
 const names=["Inscrição (1).webm","logo.PNG","cena.MOV","dia.jpeg","dia.jpg","teste.mp4"];
 mkdirSync(join(root,"_clips"));
 for(const name of [...names,".hidden.png","texto.txt"])writeFileSync(join(root,"_clips",name),name);
 const scan=async()=> (await (await post("library")).json()).clips;
 assert.deepEqual((await scan()).map(c=>c.filename).sort(),names.slice().sort());
 for(const name of names){
  const query="?filename="+encodeURIComponent(name)+"&project=teste";
  const link=await (await post("link"+query)).json();
  assert.equal(mediaPath(root,"teste",link.filename),join(root,"_clips",name));
  const copy=await (await post("library"+query)).json();
  assert.equal(copy.filename,"bej-clip-"+name);
  assert.equal(readFileSync(join(root,"teste",copy.filename),"utf8"),name);
 }
 for(const item of await scan()){
  assert.deepEqual(item.projects,["teste"]);
  assert.deepEqual(item.links,["teste"]);
 }
 assert.equal((await post("link?filename=..%2Flogo.png&project=teste")).status,400);
});
