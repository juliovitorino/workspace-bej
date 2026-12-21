import test from "node:test";
import assert from "node:assert/strict";
import {compositionWindows,overlapsWindow,assWindowSignature,affectedItems} from "./bej-incremental-composition.mjs";

test("splits six minutes into twelve 30-second intervals",()=>{
 const windows=compositionWindows(360,30);
 assert.equal(windows.length,12);
 assert.deepEqual(windows[4],{index:4,start:120,end:150});
 assert.deepEqual(windows[11],{index:11,start:330,end:360});
});
test("keeps a short final segment",()=>{
 const windows=compositionWindows(65,30);
 assert.deepEqual(windows.map(w=>[w.start,w.end]),[[0,30],[30,60],[60,65]]);
});
test("invalidates only overlapping question boxes",()=>{
 const windows=compositionWindows(360,30);
 const question={startSeconds:130,endSeconds:138,text:"Alterado"};
 assert.deepEqual(windows.filter(w=>affectedItems([question],w).length).map(w=>w.index),[4]);
 assert.equal(overlapsWindow(120,150,windows[5]),false);
});
test("ASS signatures ignore dialogue outside the interval",()=>{
 const head="[Script Info]\nPlayResX: 1080\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n";
 const a="Dialogue: 0,0:00:03.00,0:00:07.00,Default,,0,0,0,,Primeira";
 const b="Dialogue: 0,0:00:33.00,0:00:37.00,Default,,0,0,0,,Segunda";
 const window={start:0,end:30};
 const first=assWindowSignature(head+a+"\n"+b,window);
 const changed=assWindowSignature(head+a+"\n"+b.replace("Segunda","Mudou"),window);
 assert.deepEqual(first,changed);
 assert.equal(first.events.length,1);
 assert.notDeepEqual(first,assWindowSignature(head+a.replace("Primeira","Mudou")+"\n"+b,window));
});

test("changing a question style outside the segment does not invalidate it",()=>{
 const header="[Script Info]\\n[V4+ Styles]\\nFormat: Name, Fontname, Fontsize\\n";
 const styleA="Style: QuestionTitle0,Arial,40\\n";
 const styleB="Style: QuestionTitle1,Arial,50\\n";
 const event="Dialogue: 1,0:00:05.00,0:00:08.00,QuestionTitle0,,0,0,0,,Hello";
 const first=assWindowSignature(header+styleA+styleB+event,{start:0,end:30});
 const second=assWindowSignature(header+styleA+styleB.replace("50","70")+event,{start:0,end:30});
 assert.deepEqual(first,second);
 const changed=assWindowSignature(header+styleA.replace("40","60")+styleB+event,{start:0,end:30});
 assert.notDeepEqual(first,changed);
});
