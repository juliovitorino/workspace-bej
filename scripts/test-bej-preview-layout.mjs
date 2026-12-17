// node --experimental-strip-types --test scripts/test-bej-preview-layout.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {bannerLayout,contrast,highlightedWords,panelLayout,visible,wrapCaption} from "../src/components/previewLayout.ts";

test("adjacent items switch exactly at their shared boundary",()=>{
  assert.equal(visible(1,0,1),false);
  assert.equal(visible(1,1,2),true);
});

test("vertical halves accept 9:8 media and a right panel preserves the left presenter",()=>{
  const vertical=panelLayout(false,{splitPercent:50,splitPosition:"top"});
  assert.deepEqual(vertical.media,{left:0,top:0,width:1080,height:960});
  assert.equal(vertical.presenter.top,960);
  const wide=panelLayout(true,{splitPercent:40,splitPosition:"right"});
  assert.deepEqual(wide.media,{left:1152,top:0,width:768,height:1080});
  assert.equal(wide.presenter.width,wide.media.left);
  assert.equal(panelLayout(false,{splitPercent:40,splitPosition:"bottom"}).media.top,1152);
  assert.equal(panelLayout(true,{splitPercent:40,splitPosition:"left"}).presenter.left,768);
});

test("banner coordinates use the safe area and respect capped fades",()=>{
  const v={startSeconds:1,endSeconds:2,text:"Good thing",xPercent:50,yPercent:50,fontSize:50,fadeMs:1200};
  assert.deepEqual(bannerLayout(v,1080,1920,28,1.25),{fontSize:50,opacity:.5,left:529,top:806});
  assert.equal(bannerLayout(v,1080,1920,28,1.75).opacity,.5);
  const far= bannerLayout({...v,xPercent:100,yPercent:100},1080,1920,28,1.5);
  assert.ok(far.left<1080*.88 && far.top<1920*.72);
});

test("caption emphasis spans cues and repeats, ignoring punctuation and case",()=>{
  const map=highlightedWords([{text:"I find"},{text:"it hard."},{text:"Find it HARD!"}],"*Find it hard*");
  assert.deepEqual([...map].map(([id,tokens])=>[id,[...tokens]]),[[0,[1]],[1,[0,1]],[2,[0,1,2]]]);
  assert.equal(contrast("#ffff00"),"black");
  assert.equal(contrast("#000000"),"white");
  assert.equal(wrapCaption("This is a long caption that needs a break"),"This is a long caption\nthat needs a break");
});
