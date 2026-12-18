import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {reviewCutArgs, withReviewGraph} from "./bej-review-cuts.mjs";

const dir = mkdtempSync(join(tmpdir(), "bej-test-"));
try {
  const source = join(dir, "in.mkv");
  const output = join(dir, "out.mp4");
  execFileSync("ffmpeg", ["-v","error","-f","lavfi","-i","testsrc2=s=64x64:r=20:d=27",
    "-f","lavfi","-i","sine=sample_rate=48000:duration=27","-c:v","ffv1","-c:a","pcm_s16le",source]);
  for (const count of [130, 270]) {
    const cuts = Array.from({length:count}, (_,i) => ({startSeconds:(2*i+1)/20,endSeconds:(2*i+2)/20}));
    const args = reviewCutArgs(source, output, cuts, 27, null);
    let script;
    await withReviewGraph(args, argv => {
      if (argv.includes("-filter_complex_script")) script = argv[argv.indexOf("-filter_complex_script")+1];
      execFileSync("ffmpeg", argv);
    });
    if (count === 270) assert.ok(script);
    if (script) assert.ok(!existsSync(script));
    const {streams:[video,audio]} = JSON.parse(execFileSync("ffprobe",
      ["-v","error","-show_streams","-of","json",output]));
    assert.equal(Number(video.nb_frames), 540-count);
    const pts = execFileSync("ffprobe", ["-v","error","-select_streams","v:0",
      "-show_entries","packet=pts_time","-of","csv=p=0",output], {encoding:"utf8"})
      .trim().split("\n").map(Number).sort((a,b) => a-b);
    assert.deepEqual(pts, Array.from({length:540-count}, (_,i) => i/20));
    assert.ok(Math.abs(Number(audio.duration)-(540-count)/20) < 0.022);
  }
} finally {
  rmSync(dir, {recursive:true,force:true});
}
