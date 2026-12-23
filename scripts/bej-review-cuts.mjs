import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFile} from "node:child_process";
import {promisify} from "node:util";

export async function reviewFrameRate(source) {
  const {stdout} = await promisify(execFile)("ffprobe", ["-v","error","-select_streams","v:0",
    "-show_entries","stream=avg_frame_rate","-of","csv=p=0",source]);
  const rate = stdout.trim();
  if (!/^[1-9][0-9]*\/[1-9][0-9]*$/.test(rate)) throw Error("Taxa de quadros inválida no intermediário 1.");
  return rate;
}

// Both sources use the original recording clock. Merge only at render time,
// leaving individual scissors in the project so each one can be undone.
export function reviewCuts(approved, scissors, duration) {
  const result = [];
  for (const {startSeconds, endSeconds} of [...approved, ...scissors].sort((a,b) => a.startSeconds-b.startSeconds)) {
    if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) ||
        startSeconds < 0 || endSeconds <= startSeconds || startSeconds >= duration || endSeconds > duration + 0.01) {
      throw Error("Corte fora da duração da gravação original.");
    }
    const last = result.at(-1);
    const end = Math.min(duration, endSeconds);
    if (last && startSeconds <= last.endSeconds) last.endSeconds = Math.max(last.endSeconds, end);
    else result.push({startSeconds, endSeconds:end});
  }
  return result;
}

// Limit FFmpeg expression depth while retaining the original short sums.
function sum(terms) {
  if (terms.length <= 32) return terms.join("+") || "0";
  const mid = Math.floor(terms.length / 2);
  return "(" + sum(terms.slice(0, mid)) + ")+(" + sum(terms.slice(mid)) + ")";
}

// Large filter graphs can exceed the Windows process command line limit.
export async function withReviewGraph(args, render) {
  const complex = args.includes("-filter_complex");
  const index = args.indexOf(complex ? "-filter_complex" : "-vf");
  if (index < 0 || args[index + 1].length < 24000) return render(args);
  const dir = await mkdtemp(join(tmpdir(), "bej-cuts-"));
  try {
    const file = join(dir, "graph.txt");
    await writeFile(file, args[index + 1]);
    const shortArgs = [...args];
    shortArgs.splice(index, 2, complex ? "-filter_complex_script" : "-filter_script:v", file);
    return await render(shortArgs);
  } finally {
    await rm(dir, {recursive:true, force:true});
  }
}

export function reviewCutArgs(source, destination, cuts, duration, fps) {
  const keep = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.startSeconds > cursor) keep.push([cursor, cut.startSeconds]);
    cursor = cut.endSeconds;
  }
  if (cursor < duration) keep.push([cursor, duration]);
  if (!keep.length) throw Error("Os cortes removeriam todo o vídeo.");

  // A/V concat pads audio to the longest track at EACH join. Instead concatenate
  // audio alone at sample precision and subtract elapsed cuts from original video PTS.
  // Final editor uses FFprobe timestamps with microsecond precision. Align
  // comparisons at the same resolution and preserve variable presentation times.
  const boundary=t=>fps?t:Math.max(0,t-0.00000051).toFixed(8);
  const removed = sum(cuts.map(c => "gte(t,"+boundary(c.startSeconds)+")*lt(t,"+boundary(c.endSeconds)+")"));
  // After settb=AVTB compare integer microseconds. T can round below the
  // exact cut end (e.g. 0.2), making the first kept frame jump ahead.
  const elapsed = sum(cuts.map(c => "gte(PTS,"+Math.round(c.endSeconds*1e6)+")*"+(c.endSeconds-c.startSeconds)));
  const filters = [
    "[0:v]select='not("+removed+")',settb=AVTB,setpts='PTS-round(("+elapsed+")/TB)'"+(fps?",fps="+fps:"")+"[v]",
    ...keep.map(([start,end],i) => "[0:a]atrim=start="+start+":end="+end+",asetpts=PTS-STARTPTS[a"+i+"]"),
    keep.map((_,i) => "[a"+i+"]").join("")+"concat=n="+keep.length+":v=0:a=1[a]"
  ];
  return ["-hide_banner","-loglevel","error","-y","-nostdin","-i",source,
    "-filter_complex",filters.join(";"),"-map","[v]","-map","[a]",
    ...(fps?[]:["-fps_mode","passthrough","-enc_time_base:v","1:1000000"]),
    "-c:v","libx264","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k",destination];
}
