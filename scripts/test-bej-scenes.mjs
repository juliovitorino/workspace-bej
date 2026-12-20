import test from "node:test";
import assert from "node:assert/strict";
import {scenePlan,sceneTime,sceneMarks} from "./bej-scenes.mjs";
import {toVideoProject} from "../src/services/videoProject.ts";
import {patchBroll} from "../src/components/brollTiming.ts";
import {sceneArgs} from "./bej-scene-render.mjs";

const item={filename:"demo.mp4",layout:"split",position:"center",widthPercent:100,splitPosition:"top",
 splitPercent:50,startSeconds:8,durationSeconds:6,scene:{offset:2,seconds:5,hold:true},audioMuted:false};
const read=entry=>toVideoProject({id:"test",intentionId:"test",title:"Demo",script:"",createdAt:"",updatedAt:"",
 imageOverlays:[entry]}).imageOverlays[0];

test("Scene survives a JSON round trip and moves with its parent",()=>{
 const copy=read(JSON.parse(JSON.stringify(item)));
 assert.deepEqual(copy.scene,item.scene);
 assert.deepEqual(scenePlan([copy,{...copy,timelineEnabled:false}]),[{index:0,at:10,seconds:5}]);
 assert.equal(scenePlan([patchBroll(copy,{startSeconds:18})])[0].at,20);
 assert.equal(patchBroll(copy,{durationSeconds:1}).scene.offset,1);
 assert.equal(patchBroll(copy,{layout:"overlay"}).scene,undefined);
 assert.equal(read({...item,scene:undefined}).scene,undefined);
 for(const change of [{filename:"photo.png"},{scene:{...item.scene,offset:7}},{scene:{...item.scene,seconds:0}}])
  assert.throws(()=>read({...item,...change}));
});

test("Original time and cuts skip inserted examples after manual/silence removal",()=>{
 const gaps=[{start:1,end:3},{start:5,end:6}],scenes=scenePlan([item]);
 assert.equal(sceneTime(10,gaps,scenes),7);
 assert.equal(sceneTime(11,gaps,scenes),13);
 assert.equal(sceneTime(20,gaps,scenes),22);
 assert.deepEqual(sceneMarks([{start:9,end:11}],gaps,scenes),[{start:6,end:7},{start:12,end:13}]);
 assert.deepEqual(sceneMarks([{start:10,end:11}],gaps,scenes),[{start:12,end:13}]);
});

test("Muted and silent scenes never reuse narration or require an absent audio stream",()=>{
 for(const muted of [true,false])for(const sound of [true,false]){
  const args=sceneArgs("in.mp4","speaker.mp4","out.mp4",[{...item,file:"clip.mp4",audioMuted:muted,sceneAudio:sound}],
    scenePlan([item]),[],false,"30000/1001");
  const graph=args[args.indexOf("-filter_complex")+1];
  assert.equal(graph.includes("anullsrc"),muted||!sound);
  assert.ok(graph.includes("concat=n=3:v=1:a=1"));
  assert.ok(graph.includes("atrim=start=10,"));
 }
});

test("Repeated slow scene preserves source length and shifts the next cut once",()=>{
 const scene={...item.scene,speed:.5,plays:3};
 const copy=read({...item,scene});
 assert.deepEqual(copy.scene,scene);
 const plan=scenePlan([copy]);
 assert.deepEqual(plan,[{index:0,at:10,seconds:30}]);
 assert.equal(sceneTime(12,[],plan),42);
 assert.deepEqual(sceneMarks([{start:9,end:11}],[],plan),[{start:9,end:10},{start:40,end:41}]);
 const args=sceneArgs("a","b","c",[{...copy,file:"clip.mp4",sceneAudio:true,audioMuted:false}],plan,[],true,30);
 const graph=args[args.indexOf("-filter_complex")+1];
 assert.equal(graph.split("atempo=0.5").length-1,3);
 assert.ok(graph.includes("concat=n=5:v=1:a=1"));
 for(const bad of [{speed:0},{speed:"1"},{plays:6},{plays:1.5},{plays:0}])
  assert.throws(()=>read({...item,scene:{...scene,...bad}}));
});

import {duplicateBroll} from "../src/components/brollTiming.ts";
test("B-roll duplicada mantém a mídia e separa os ajustes, inclusive de cenas travadas",()=>{
 const source={...item,filename:"bej-link-demo.mp4",timelineLocked:true,scene:{...item.scene,plays:2,speed:.75}};
 const [original,copy]=duplicateBroll([source],0,14,20);
 assert.equal(original,source);
 assert.deepEqual(copy,{...source,startSeconds:14,timelineLocked:false,timelineEnabled:true});
 copy.scene.speed=1;
 assert.equal(source.scene.speed,.75);
 assert.throws(()=>duplicateBroll([source],0,15,20),/fim do vídeo/);
 assert.throws(()=>duplicateBroll([source],0,8,20),/cena comentada/);
 assert.throws(()=>duplicateBroll(Array(20).fill(source),0,14,20),/20 mídias/);
});
