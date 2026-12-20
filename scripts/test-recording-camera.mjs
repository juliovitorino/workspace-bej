import test from "node:test";
import assert from "node:assert/strict";
import {watchPreviewOrientation,alignCamera,minimizeFrontZoom,captureConstraints,signalLevel,stopStream,captureError} from "../src/features/recording/camera.ts";
const options={fit:"natural",portrait:true,resolution:1080,facing:"user",cameraId:"",microphoneId:""};
test("9:16 and 16:9 prefer sizes without requiring hardware support",()=>{
 assert.deepEqual(captureConstraints(options),{audio:true,video:{aspectRatio:{ideal:9/16},width:{ideal:1080},height:{ideal:1920},facingMode:{ideal:"user"}}});
 const {video}=captureConstraints({...options,portrait:false,resolution:2160,facing:"environment"});
 assert.deepEqual(video,{aspectRatio:{ideal:16/9},width:{ideal:3840},height:{ideal:2160},facingMode:{ideal:"environment"}});
});
test("specific cameras and microphones take priority over defaults",()=>{
 assert.deepEqual(captureConstraints({...options,cameraId:"c",microphoneId:"m",resolution:0}),
   {video:{aspectRatio:{ideal:9/16},deviceId:{exact:"c"}},audio:{deviceId:{exact:"m"}}});
});
test("level meter distinguishes silence, speech and clipping",()=>{
 const level=n=>signalLevel(new Uint8Array([128-n,128+n]));
 assert.equal(level(0),0);
 assert.ok(level(5)>0 && level(5)<level(70) && level(70)<100);
 assert.equal(signalLevel(new Uint8Array([0])),100);
});
test("release every track on close",()=>{
 let stopped=0;
 const track=()=>({stop(){stopped++}});
 stopStream({getTracks:()=>[track(),track()]});
 stopStream(null);
 assert.equal(stopped,2);
});
test("permission, missing devices and busy hardware have distinct messages",()=>{
 const messages=["NotAllowedError","NotFoundError","NotReadableError"].map(name=>captureError({name}));
 assert.equal(new Set(messages).size,3);
});

import {framing,takeName,frameFit,outputFrame} from "../src/features/recording/recorder.ts";
test("output matches preview aspect with even dimensions and no upscaling",()=>{
 for(const [w,h] of [[1920,1080],[1080,1920],[640,480],[3840,2160]]){
  for(const vertical of [true,false]){
   const {width,height}=framing(w,h,vertical);
   assert.equal(width/height,vertical?9/16:16/9);
   assert.ok(width<=w&&height<=h&&width%2===0&&height%2===0);
  }
 }
 assert.deepEqual(framing(1080,1920,true),{width:1080,height:1920});
 assert.throws(()=>framing(0,0,true));
});
test("download uses recording container and safe title",()=>{
 const date=new Date("2026-12-18T15:00:00Z");
 assert.equal(takeName("Pílula /1","video/mp4;codecs=avc1",date),"Pílula 1-20261218T150000Z.mp4");
 assert.match(takeName("","video/webm;codecs=vp8,opus"),/^BEJ-.*\.webm$/);
});

import {studioPreferences} from "../src/features/recording/studioPreferences.ts";
test("restore camera and layout without starting a recording",()=>{
 const saved={...options,facing:"environment",cameraId:"rear",microphoneId:"usb",portrait:false,resolution:720};
 const data=studioPreferences(JSON.stringify({...saved,mirror:false,prompt:false,horizontal:0,autoFull:true,live:true}));
 assert.deepEqual(data,{options:saved,mirror:false,prompt:false,horizontal:0,autoFull:true});
});
test("invalid preferences fall back to safe defaults",()=>{
 const defaults=studioPreferences(null);
 assert.deepEqual(studioPreferences("{"),defaults);
 assert.deepEqual(studioPreferences('{"resolution":999,"horizontal":101,"cameraId":3,"autoFull":"true"}'),defaults);
});

import {available,recoveryWriter} from "../src/features/recording/recovery.ts";
test("insufficient quota stops temporary writes without throwing or blocking the recorder",async t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 Object.defineProperty(globalThis,"navigator",{configurable:true,value:{storage:{estimate:async()=>({quota:1024,usage:1020})}}});
 t.after(()=>{if(original)Object.defineProperty(globalThis,"navigator",original);else delete globalThis.navigator;});
 assert.equal(await available(),4);
 const notices=[];
 const writer=recoveryWriter(()=>({id:"test"}),s=>notices.push(s));
 writer.append(new Blob(["first"]));
 writer.append(new Blob(["second"]));
 await writer.finish(false);
 assert.equal(notices.length,1);
 assert.match(notices[0],/baixe o vídeo/);
});
test("unavailable storage does not prevent finalizing the in-memory recording",async()=>{
 const notices=[];
 const writer=recoveryWriter(()=>({id:"test"}),s=>notices.push(s));
 writer.append(new Blob(["bytes"]));
 await writer.finish(true);
 assert.match(notices.at(-1),/incompleta/);
});

test("natural preserves the entire landscape input on a portrait iPhone",()=>{
 assert.equal(frameFit(1920,1080,true,"natural"),"contain");
 assert.deepEqual(outputFrame(1920,1080,true,"natural"),{width:1080,height:1920});
 assert.deepEqual(outputFrame(1080,1920,true,"natural"),{width:1080,height:1920});
 assert.deepEqual(outputFrame(1920,1080,false,"natural"),{width:1920,height:1080});
 assert.equal(frameFit(1080,1920,false,"natural"),"contain");
 assert.equal(frameFit(640,480,false,"natural"),"cover");
 assert.equal(frameFit(640,480,false,"contain"),"contain");
 assert.deepEqual(outputFrame(1920,1080,true,"cover"),framing(1920,1080,true));
});
test("framing preference defaults to natural and respects explicit choices",()=>{
 for(const fit of ["natural","cover","contain"])
   assert.equal(studioPreferences(JSON.stringify({fit})).options.fit,fit);
 assert.equal(studioPreferences('{"fit":"invalid"}').options.fit,"natural");
});
test("minimum zoom is optional and only requested for front cameras",async()=>{
 const calls=[];
 const track={getCapabilities:()=>({zoom:{min:0.5}}),applyConstraints:async c=>calls.push(c)};
 await minimizeFrontZoom(track,options);
 await minimizeFrontZoom({...track,getSettings:()=>({facingMode:"environment"})},options);
 await minimizeFrontZoom({},options);
 await minimizeFrontZoom({...track,applyConstraints:async()=>{throw Error("unsupported");}},options);
 assert.deepEqual(calls,[{...captureConstraints(options).video,advanced:[{zoom:0.5}]}]);
});

test("retry reversed sensor axes only when decoded Full HD frames disagree",async()=>{
 for(const portrait of [true,false]){
  const video={videoWidth:portrait?1920:1080,videoHeight:portrait?1080:1920};
  const calls=[];
  const track={getConstraints:()=>({advanced:[{zoom:1}]}),applyConstraints:async c=>{
    calls.push(c);
    video.videoWidth=c.height.ideal;
    video.videoHeight=c.width.ideal;
  }};
  const config={...options,portrait,cameraId:"front"};
  await alignCamera(video,track,config,()=>true,async()=>{});
  assert.equal(video.videoWidth,portrait?1080:1920);
  assert.equal(video.videoHeight,portrait?1920:1080);
  assert.equal(calls[0].deviceId.exact,"front");
  assert.deepEqual(calls[0].advanced,[{zoom:1}]);
  await alignCamera(video,track,config,()=>true,async()=>{});
  assert.equal(calls.length,1);
 }
});
test("fixed cameras restore requested constraints and stale streams are ignored",async()=>{
 const video={videoWidth:1920,videoHeight:1080};
 const widths=[];
 const track={applyConstraints:async c=>widths.push(c.width.ideal)};
 await alignCamera(video,track,options,()=>true,async()=>{});
 assert.deepEqual(widths,[1920,1080]);
 await alignCamera(video,track,options,()=>false,async()=>{});
 await alignCamera(video,track,options,()=>true,async()=>{video.videoWidth=1080;video.videoHeight=1920;});
 assert.equal(widths.length,2);
});

test("rotation after startup or fullscreen renegotiates the live preview without touching REC",async t=>{
 const events=Object.assign(new EventTarget(),{screen:{orientation:new EventTarget()},setTimeout,clearTimeout});
 globalThis.window=events;
 globalThis.document=new EventTarget();
 t.after(()=>{delete globalThis.window;delete globalThis.document;});
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 for (const portrait of [false,true]){
   const video=Object.assign(new EventTarget(),{videoWidth:portrait?1080:1920,videoHeight:portrait?1920:1080});
   let calls=0,recording=false,pending=false;
   const track={applyConstraints:async c=>{
     calls++;
     video.videoWidth=c.width.ideal;
     video.videoHeight=c.height.ideal;
     video.dispatchEvent(new Event("resize"));
   }};
   const watcher=watchPreviewOrientation(video,track,{...options,portrait},()=>!recording,value=>{pending=value;});
   function rotate(){
     [video.videoWidth,video.videoHeight]=[video.videoHeight,video.videoWidth];
     video.dispatchEvent(new Event("resize"));
   }
   rotate();
   events.dispatchEvent(new Event("orientationchange"));
   document.dispatchEvent(new Event("fullscreenchange"));
   assert.equal(pending,true);
   await wait(720);
   assert.equal(pending,false);
   assert.equal(calls,1);
   assert.equal(video.videoWidth,portrait?1080:1920);
   assert.equal(video.videoHeight,portrait?1920:1080);
   recording=true;
   rotate();
   await wait(300);
   assert.equal(calls,1);
   recording=false;
   watcher.schedule();
   watcher.dispose();
   await wait(300);
   assert.equal(calls,1);
 }
});
