// node --experimental-strip-types --test scripts/test-bej-project-tracks.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {buildTracks,restoreRanges} from "../src/components/projectTracks.ts";

const project={
 approved:[],correctedSubtitles:[{text:"Oi",start:1,end:4},{text:"Hi",start:2,end:3}],
 imageOverlays:[{filename:"foto.jpg",startSeconds:2,durationSeconds:3}],
 textOverlays:[{text:"Exemplo",startSeconds:4,endSeconds:6,fontSize:30,xPercent:20,yPercent:20}],
 usagePattern:"I find it hard to",usagePatternStart:7,usagePatternDuration:3,
 timelineCuts:[{startSeconds:10,endSeconds:15}],customCuts:"Erro",
 finalManualCuts:[{startSeconds:1,endSeconds:2}],
 silenceSettings:{minSilence:0.5,minCut:0.25,margin:0.1}
};
const report={timeline:{source:"original",cuts:project.timelineCuts},min_silence_seconds:0.5,
 min_cut_seconds:0.25,margin_seconds:0.1,proposed_cuts:[{start:12,end:13}]};
test("original tracks preserve imported intervals and isolate final cuts",()=>{
 const before=structuredClone(project);
 const view=buildTracks(project,30,"original",report);
 assert.deepEqual(view.items.map(x=>[x.track,x.start,x.end,x.row]),[
  [0,1,4,0],[0,2,3,1],[1,2,5,0],[2,4,6,0],[3,7,10,0],[4,10,15,0],[5,17,18,0]
 ]);
 assert.equal(view.notes.length,2);
 assert.deepEqual(project,before);
});
test("silence spanning two deleted sections yields three source pieces",()=>{
 assert.deepEqual(restoreRanges([{start:8,end:15}],[...project.timelineCuts,{startSeconds:17,endSeconds:19}]),
   [{start:8,end:10},{start:15,end:17},{start:19,end:22}]);
});
test("stale reports and disabled silence cuts never become recording blocks",()=>{
 for(const view of [buildTracks(project,30,"other",report),
   buildTracks({...project,skipSilenceCuts:true},30,"original",report),
   buildTracks(project,30,"original",{...report,timeline:undefined})])
   assert.ok(!view.items.some(i=>i.track===5));
});
