import test from "node:test";
import assert from "node:assert/strict";
import {renderProgress,keptSeconds} from "./bej-render-progress.mjs";
import {reviewCuts} from "./bej-review-cuts.mjs";

test("partial lines, repeated reports and success-only completion",()=>{
 const cache={};
 const tracker=renderProgress(cache,600);
 assert.equal(cache.progress.percent,0);
 tracker.read("out_time_us=27");
 tracker.read("0000000\r\nspeed= 0.53x\r\n");
 assert.equal(cache.progress.percent,45);
 assert.equal(cache.progress.speed,"0.53x");
 tracker.read("out_time_us=N/A\nout_time_us=-1000\n");
 assert.equal(cache.progress.percent,45);
 tracker.read("out_time_us=600020000\nprogress=end\n");
 assert.equal(cache.progress.percent,99.9);
 tracker.finish();
 assert.equal(cache.progress.percent,100);
});

test("overlapping cuts are counted once and the next pass resets",()=>{
 const cuts=reviewCuts([{startSeconds:1,endSeconds:3}],[{startSeconds:2,endSeconds:5}],10);
 const cache={},total=keptSeconds(10,cuts);
 assert.equal(total,6);
 renderProgress(cache,total,"cuts").read("out_time_us=3000000\n");
 assert.equal(cache.progress.percent,50);
 renderProgress(cache,total,"effects");
 assert.equal(cache.progress.percent,0);
 assert.equal(cache.progress.pass,"effects");
});

test("silence analysis waits for the retained duration",()=>{
 const cache={progress:{percent:100}};
 const tracker=renderProgress(cache);
 tracker.read("bej_duration=0\n");
 assert.equal(cache.progress,undefined);
 tracker.read("bej_duration=3\nout_time_us=1000000\n");
 assert.equal(cache.progress.percent,33.3);
});
