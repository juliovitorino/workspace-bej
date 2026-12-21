import test from "node:test";
import assert from "node:assert/strict";
import {QUESTION_BOX_PRESETS,createQuestionBox,validateQuestionBoxes,questionBoxCanvasRect} from "./bej-question-boxes.mjs";
test("four customizable presets share the same contract",()=>{
 assert.deepEqual(Object.keys(QUESTION_BOX_PRESETS),["instagram","bej","minimal","highlight","titleBand"]);
 for(const preset of Object.keys(QUESTION_BOX_PRESETS)){
  const item=createQuestionBox(preset,{text:"Believe it or not",title:"English tip",textColor:"#123456"});
  assert.equal(validateQuestionBoxes([item])[0].textColor,"#123456");
 }
});
test("question boxes scale with both studio aspect ratios",()=>{
 const box=createQuestionBox("bej");
 const portrait=questionBoxCanvasRect(box,1080,1920);
 const landscape=questionBoxCanvasRect(box,1920,1080);
 assert.equal(portrait.width,756);
 assert.equal(landscape.width,1344);
 assert.ok(portrait.y>=0&&landscape.y>=0);
});
test("invalid timings, colors and untrusted dimensions are rejected",()=>{
 const item=createQuestionBox();
 for(const patch of [{endSeconds:-1},{textColor:"red"},{widthPercent:101},{fadeMs:2000}]){
  assert.throws(()=>validateQuestionBoxes([{...item,...patch}]));
 }
});

test("title band supports independent background and three vertical alignments",()=>{
 for(const position of ["top","middle","bottom"]){
  const box=createQuestionBox("titleBand",{titleVerticalAlign:position,titleBackgroundColor:"#336699",titleBandHeightPercent:30});
  assert.equal(validateQuestionBoxes([box])[0].titleVerticalAlign,position);
  assert.equal(box.titleBackgroundColor,"#336699");
 }
 assert.throws(()=>validateQuestionBoxes([createQuestionBox("titleBand",{titleVerticalAlign:"invalid"})]));
});
