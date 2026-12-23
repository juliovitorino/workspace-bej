import test from "node:test";
import assert from "node:assert/strict";
import {wordTimings} from "./bej-word-timing.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";

const cue={start:2,end:5,text:"It goes!",wordHighlight:"proportional"};
const legacy={start:0,end:2,text:"Hello"};
const project={id:"1",intentionId:"1",title:"",script:"",createdAt:"",updatedAt:"",
  correctedSubtitles:[legacy,cue]};

test("Disabled captions skip text processing",()=>{
  assert.deepEqual(wordTimings({get text(){throw Error("unexpected");}}),[]);
});
test("Weight by letters and keep exact source boundaries",()=>{
  assert.deepEqual(wordTimings(cue),[
    {word:"It",offset:0,start:2,end:3},
    {word:"goes",offset:3,start:3,end:5}
  ]);
});
test("Recalculate on text and duration edits",()=>{
  assert.equal(wordTimings({...cue,text:"Go go!"})[0].end,3.5);
  assert.equal(wordTimings({...cue,end:8})[0].end,4);
});
test("Keep original offsets, contractions, accents and repeated words",()=>{
  const text="🎬 I’d, don't... guarda-chuva café  café 123!";
  const rows=wordTimings({...cue,text,end:2.001});
  assert.deepEqual(rows.map(t=>t.word),["I’d","don't","guarda-chuva","café","café","123"]);
  rows.forEach((t,i)=>{
    assert.equal(text.slice(t.offset,t.offset+t.word.length),t.word);
    assert.equal(t.start,i?rows[i-1].end:2);
    assert.ok(t.end>t.start);
  });
  assert.equal(rows.at(-1).end,2.001);
});
test("Ignore punctuation-only captions and invalid intervals",()=>{
  assert.deepEqual(wordTimings({...cue,text:"..." }),[]);
  assert.deepEqual(wordTimings({...cue,end:2}),[]);
});
test("JSON round trip preserves mixed captions without adding legacy fields",()=>{
  const restored=toVideoProject(JSON.parse(JSON.stringify(toVideoProject(project))));
  assert.deepEqual(restored.correctedSubtitles,[legacy,cue]);
});
test("Reject unsupported methods",()=>{
  assert.throws(()=>toVideoProject({...project,correctedSubtitles:[{...cue,wordHighlight:true}]}),/Destaque/);
});
