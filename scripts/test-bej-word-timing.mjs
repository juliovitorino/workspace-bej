import test from "node:test";
import assert from "node:assert/strict";
import {activeWordRange,wordTimings} from "./bej-word-timing.mjs";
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

test("Preview uses half-open times and supports backward seeks",()=>{
  const row={...cue,text:"Go go! Go."};
  const at=time=>activeWordRange(row,wordTimings(row),time);
  assert.equal(at(1.99),undefined);
  assert.deepEqual(at(2),{from:0,to:2});
  assert.deepEqual(at(3),{from:2,to:4});
  assert.deepEqual(at(4.99),{from:5,to:7});
  assert.equal(at(5),undefined);
  assert.deepEqual(at(2.1),at(2));
  assert.equal(activeWordRange(row,undefined,3),undefined);
});
test("Preview accounts for uppercase expansion, punctuation and reflow",()=>{
  const row={...cue,text:"   Straße,   já!  ",uppercase:true};
  const timings=wordTimings(row);
  assert.deepEqual(activeWordRange(row,timings,2),{from:0,to:7});
  assert.deepEqual(activeWordRange(row,timings,4.99),{from:8,to:10});
});

test("Visibility is optional, validated and independent of the saved word highlight",()=>{
  const hidden={...cue,visible:false,simultaneousText:"Tradução"};
  const restored=toVideoProject(JSON.parse(JSON.stringify({...project,correctedSubtitles:[legacy,hidden]})));
  assert.deepEqual(restored.correctedSubtitles,[legacy,hidden]);
  assert.throws(()=>toVideoProject({...project,correctedSubtitles:[{...cue,visible:"false"}]}),/Visibilidade/);
});

test("Chunks join word intervals and preserve punctuation inside each group",()=>{
  const row={...cue,text:"I was going to call you, but it slipped my mind.",chunkBreaks:[4,6,7]};
  const groups=wordTimings(row);
  assert.deepEqual(groups.map(g=>g.word),["I was going to","call you","but","it slipped my mind"]);
  const words=wordTimings({...row,chunkBreaks:undefined});
  assert.equal(groups[0].end,words[4].start);
  assert.equal(groups[3].end,row.end);
  assert.equal(wordTimings({...row,chunkBreaks:[]}).length,1);
  assert.deepEqual(wordTimings({...row,wordHighlight:undefined}),[]);
  assert.deepEqual(activeWordRange(row,groups,groups[1].start),{from:11,to:18});
  assert.equal(wordTimings({...cue,text:"I'm here,  I'm here.",chunkBreaks:[]})[0].word,"I'm here,  I'm here");
});

test("JSON preserves group boundaries and styles, rejects malformed controls",()=>{
  const highlightStyle={kind:"marker",color:"#111111",background:"#62ded0",opacity:70,scale:110,radius:12};
  const row={...cue,chunkBreaks:[1],highlightStyle};
  const restore=c=>toVideoProject(JSON.parse(JSON.stringify({...project,correctedSubtitles:[c]}))).correctedSubtitles[0];
  assert.deepEqual(restore(row),row);
  for(const patch of [{kind:"invalid"},{radius:25},{scale:0},{opacity:101},{color:"invalid"}]){
    assert.throws(()=>restore({...row,highlightStyle:{...highlightStyle,...patch}}),/Estilo/);
  }
  for(const chunkBreaks of [[-1],[2,1],[1,1],[0],true]){
    assert.throws(()=>restore({...row,chunkBreaks}),/chunks/);
  }
});
