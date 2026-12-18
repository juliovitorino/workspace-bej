import test from "node:test";
import assert from "node:assert/strict";
import {captureConstraints,signalLevel,stopStream,captureError} from "../src/features/recording/camera.ts";
const options={portrait:true,resolution:1080,facing:"user",cameraId:"",microphoneId:""};
test("9:16 and 16:9 prefer sizes without requiring hardware support",()=>{
 assert.deepEqual(captureConstraints(options),{audio:true,video:{width:{ideal:1080},height:{ideal:1920},facingMode:{ideal:"user"}}});
 const {video}=captureConstraints({...options,portrait:false,resolution:2160,facing:"environment"});
 assert.deepEqual(video,{width:{ideal:3840},height:{ideal:2160},facingMode:{ideal:"environment"}});
});
test("specific cameras and microphones take priority over defaults",()=>{
 assert.deepEqual(captureConstraints({...options,cameraId:"c",microphoneId:"m",resolution:0}),
   {video:{deviceId:{exact:"c"}},audio:{deviceId:{exact:"m"}}});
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
