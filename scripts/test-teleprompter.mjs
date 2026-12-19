import test from "node:test";
import assert from "node:assert/strict";
import {createTeleprompter, readingEstimate} from "../src/features/teleprompter/teleprompter.ts";

function fixture(max = 1000) {
  let time = 0, id = 0, top = 0;
  const queue = new Map(), states = [];
  const clock = {
    now: () => time,
    requestAnimationFrame(fn) { queue.set(++id, fn); return id; },
    cancelAnimationFrame(key) { queue.delete(key); }
  };
  const view = Object.assign(new EventTarget(), {scrollHeight: max + 100, clientHeight: 100});
  Object.defineProperty(view,"scrollTop",{get:()=>top, set:n=>{top=Math.round(n);}});
  const reader = createTeleprompter(view,{clock,onState:s=>states.push(s)});
  function step(ms) {
    time += ms;
    const callbacks = [...queue.values()];
    queue.clear();
    callbacks.forEach(fn=>fn(time));
    view.dispatchEvent(new Event("scroll"));
  }
  return {reader,view,step,queue,states};
}

for (const hz of [30,60,120]) test("subpixel speed at "+hz+" Hz",()=>{
  const {reader,view,step,queue} = fixture();
  reader.setSpeed(1);
  reader.play(); reader.play();
  assert.equal(queue.size,1);
  for(let i=0;i<3*hz;i++) step(1000/hz);
  assert.equal(view.scrollTop,3);
});

test("live speed changes, fine and quick limits",()=>{
  const {reader,step,view} = fixture();
  reader.play(); step(1000);
  assert.equal(view.scrollTop,30);
  assert.equal(reader.adjustSpeed(1),31);
  assert.equal(reader.adjustSpeed(-1,true),26);
  step(500);
  assert.equal(view.scrollTop,43);
  assert.equal(reader.setSpeed(900),200);
  assert.equal(reader.setSpeed(-1),1);
  assert.equal(reader.setSpeed(NaN),30);
});

test("pause, native seek, resume and reset",()=>{
  const {reader,view,step,queue}=fixture();
  reader.play();step(500);reader.pause();step(10000);
  assert.equal(view.scrollTop,15);
  view.scrollTop=240;step(0);reader.play();step(1000);
  assert.equal(view.scrollTop,270);
  view.scrollTop=40;step(10);step(500);
  assert.equal(view.scrollTop,55);
  reader.reset();
  assert.equal(reader.state,"paused");
  assert.equal(view.scrollTop,0);
  assert.equal(queue.size,0);
});

test("end fires once, seeking back allows another run, cleanup stops frames",()=>{
  const {reader,step,view,queue,states}=fixture(90);
  reader.play();step(4000);step(500);reader.play();
  assert.deepEqual(states,["playing","ended"]);
  assert.equal(view.scrollTop,90);
  assert.equal(queue.size,0);
  reader.seek(-10);reader.play();step(1000);
  reader.destroy();step(1000);
  assert.equal(view.scrollTop,30);
  assert.equal(queue.size,0);
});

test("no overflow and content resize",()=>{
  const {reader,view,step,queue}=fixture(0);
  reader.play();
  assert.equal(reader.state,"ended");
  assert.equal(queue.size,0);
  view.scrollHeight=300;
  reader.play();step(1000);
  assert.equal(view.scrollTop,30);
  view.scrollHeight=110;step(100);
  assert.equal(reader.state,"ended");
});

test("long scripts and estimated reading rate",()=>{
  const text="uma palavra ".repeat(6000);
  assert.deepEqual(readingEstimate(text,120000,30),{seconds:4000,wordsPerMinute:180});
  assert.equal(readingEstimate(text,0,30),null);
  const {reader,view,step}=fixture(120000);
  reader.play();step(4000000);
  assert.equal(view.scrollTop,120000);
  assert.equal(reader.state,"ended");
});

import {capturePosition,restorePosition,paragraphPosition} from "../src/features/teleprompter/readingPosition.ts";

const rows=[{offsetTop:0,offsetHeight:120},{offsetTop:120,offsetHeight:240},{offsetTop:360,offsetHeight:60}];
test("paragraph jumps respect variable bilingual heights and boundaries",()=>{
  assert.equal(paragraphPosition(rows,0,-1),0);
  assert.equal(paragraphPosition(rows,0,1),120);
  assert.equal(paragraphPosition(rows,120,-1),0);
  assert.equal(paragraphPosition(rows,119.7,1),360);
  assert.equal(paragraphPosition(rows,360,1),undefined);
});
test("font changes retain the relative reading position",()=>{
  const anchor=capturePosition(rows,180);
  assert.deepEqual(anchor,{index:1,fraction:0.25});
  assert.equal(restorePosition([{offsetTop:0,offsetHeight:150},{offsetTop:150,offsetHeight:400}],anchor),250);
  assert.equal(capturePosition([],0),null);
});

import {defaults, readPreferences, savePreferences} from "../src/features/teleprompter/preferences.ts";

test("teleprompter preferences are isolated by use and exclude session data", t=>{
  const entries=new Map();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:key=>entries.get(key), setItem:(key,value)=>entries.set(key,value)
  }});
  t.after(()=>delete globalThis.localStorage);
  const choice={settings:{...defaults,font:54,autoHide:false,opacity:0,spacing:1.8},speed:43,mode:"left"};
  assert.equal(savePreferences("interpretation",{...choice,text:"private",seconds:60}),true);
  assert.deepEqual(readPreferences("interpretation",30),choice);
  assert.deepEqual(readPreferences("demo",30),{settings:defaults,speed:30,mode:"both"});
  savePreferences("recording",{...choice,speed:82,mode:"right"});
  assert.equal(readPreferences("recording",30).speed,82);
  assert.equal(readPreferences("interpretation",30).speed,43);
  assert.ok([...entries.values()].every(value=>!value.includes("private")&&!value.includes("seconds")));
});

test("broken or unavailable storage does not prevent reading",t=>{
  let raw="{";
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:()=>raw, setItem:()=>{throw Error("quota");}
  }});
  t.after(()=>delete globalThis.localStorage);
  const fallback={settings:defaults,speed:30,mode:"both"};
  assert.deepEqual(readPreferences("interpretation",30),fallback);
  raw=JSON.stringify({mode:"unknown",speed:"slow",settings:{font:-8,ink:"invalid",guide:false}});
  assert.deepEqual(readPreferences("interpretation",30),{...fallback,settings:{...defaults,guide:false}});
  assert.equal(savePreferences("demo",fallback),false);
  delete globalThis.localStorage;
  assert.deepEqual(readPreferences("demo",30),fallback);
});

test("recording accepts a guide at the top and falls back to its own default",t=>{
  let raw=null;
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{getItem:()=>raw}});
  t.after(()=>delete globalThis.localStorage);
  const read=()=>readPreferences("recording",130,{...defaults,line:10}).settings.line;
  assert.equal(read(),10);
  for(const line of [0,1,9,14,80,-1,81]){
    raw=JSON.stringify({settings:{line}});
    assert.equal(read(),line<0||line>80?10:line);
  }
});

test("each reader seeds both formats from its legacy settings and keeps subsequent changes isolated",t=>{
  const data=new Map();
  Object.defineProperty(globalThis,"localStorage",{configurable:true,value:{
    getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)
  }});
  t.after(()=>delete globalThis.localStorage);
  const profiles=["recording","interpretation","demo"];
  profiles.forEach((profile,i)=>{
    const legacy={settings:{...defaults,font:32+i},mode:"left",speed:50+i};
    savePreferences(profile,legacy);
    const read=format=>readPreferences(profile,30,defaults,format);
    assert.deepEqual(read("9:16"),legacy);
    savePreferences(profile,{...legacy,speed:60+i,horizontal:13,prompt:false},"9:16");
    assert.deepEqual(read("16:9"),legacy);
    savePreferences(profile,{...legacy,speed:70+i,horizontal:86,prompt:true},"16:9");
    assert.deepEqual(readPreferences(profile,30),legacy);
  });
  profiles.forEach((profile,i)=>{
    const vertical=readPreferences(profile,30,defaults,"9:16");
    const horizontal=readPreferences(profile,30,defaults,"16:9");
    assert.equal(vertical.speed,60+i);
    assert.equal(horizontal.speed,70+i);
    assert.equal(vertical.horizontal,i===0?13:undefined);
    assert.equal(horizontal.horizontal,i===0?86:undefined);
    assert.equal(vertical.prompt,i===0?false:undefined);
    assert.equal(horizontal.prompt,i===0?true:undefined);
  });
});
