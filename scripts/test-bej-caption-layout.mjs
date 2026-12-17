import test from "node:test";
import assert from "node:assert/strict";
import {captionRows,safeMargins} from "./bej-caption-layout.mjs";

test("asymmetric short captions wrap upwards without losing highlight indices",()=>{
  const text="Good thing, you found the key. I was starting to get worried because we are running late.";
  const rows=captionRows({text},{bottomPercent:25});
  assert.ok(rows.length>=3);
  assert.ok(rows.every(r=>r.x===459&&r.size===52&&r.y<1440-26));
  assert.deepEqual(rows.flatMap(r=>r.parts),text.split(" ").map((word,i)=>[i,word]));
  assert.equal(rows.at(-1).y,captionRows({text:"Hi"},{}).at(-1).y);
  assert.throws(()=>safeMargins({rightPercent:41}));
});
test("both captions fit even in a narrow, short area with opaque boxes",()=>{
  const area={leftPercent:30,rightPercent:40,topPercent:30,bottomPercent:40};
  const rows=captionRows({text:"W".repeat(500),simultaneousText:"more ".repeat(100),fontSize:88,reverseStyle:true},area);
  assert.equal(rows.filter(r=>!r.secondary).flatMap(r=>r.parts).map(p=>p[1]).join(""),"W".repeat(500));
  assert.ok(rows.some(r=>r.secondary));
  assert.ok(rows.every(r=>r.y-r.size/2-12>=576&&r.y+r.size/2+12<=1152));
});
