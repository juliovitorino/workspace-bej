import test from "node:test";
import assert from "node:assert/strict";
import {mergeTracking,clearTracking,requestTracking} from "../src/components/trackingClient.ts";
import {defaultRegion} from "./bej-effects.mjs";

const key=(time,x)=>({time,x,y:20,w:10,h:15});
const clip={kind:"conceal",scope:"frame",intensity:100,region:defaultRegion,startSeconds:12,durationSeconds:5,
  keyframes:[key(0,5),key(1,15),key(2,20),key(4,35),key(5,40)]};

test("Merge only the accepted span and preserve undo data",()=>{
  const original=JSON.stringify(clip);
  const result=mergeTracking(clip,[key(1,12),key(3,32)]);
  assert.deepEqual(result.keyframes,[key(0,5),key(1,12),key(3,32),key(4,35),key(5,40)]);
  const fixed=clearTracking(result,14);
  assert.equal(fixed.keyframes,undefined);
  assert.equal(fixed.region.x,22);
  assert.equal(JSON.stringify(clip),original);
  assert.equal(result.keyframes.length,5);
  const locked={...clip,timelineLocked:true};
  assert.equal(clearTracking(locked,14),locked);
  assert.equal(mergeTracking(locked,[key(0,1)]),locked);
});

test("Read partial NDJSON chunks and recognize loss without applying it",async t=>{
  const events=[];
  const data=[{type:"progress",done:2,total:7},
    {ok:true,lostAt:1.5,keyframes:[key(1,12),key(1.25,19)],trackedFrames:2,totalFrames:7}];
  const bytes=new TextEncoder().encode(data.map(v=>JSON.stringify(v)).join("\n"));
  t.mock.method(globalThis,"fetch",async()=>new Response(new ReadableStream({
    start(out){for(let i=0;i<bytes.length;i+=11)out.enqueue(bytes.slice(i,i+11));out.close();}
  })));
  const suggestion=await requestTracking({studio:"local"},clip,1,"forward","CSRT",new AbortController().signal,p=>events.push(p));
  assert.equal(suggestion.lostAt,1.5);
  assert.equal(events[0].done,2);
  assert.equal(clip.keyframes[1].x,15);
});
