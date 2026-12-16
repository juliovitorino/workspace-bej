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
  const removed = cuts.map(c => "gte(t,"+c.startSeconds+")*lt(t,"+c.endSeconds+")").join("+");
  const elapsed = cuts.map(c => "gte(T,"+c.endSeconds+")*"+(c.endSeconds-c.startSeconds)).join("+");
  const filters = [
    "[0:v]select='not("+removed+")',settb=AVTB,setpts='PTS-round(("+elapsed+")/TB)',fps="+fps+"[v]",
    ...keep.map(([start,end],i) => "[0:a]atrim=start="+start+":end="+end+",asetpts=PTS-STARTPTS[a"+i+"]"),
    keep.map((_,i) => "[a"+i+"]").join("")+"concat=n="+keep.length+":v=0:a=1[a]"
  ];
  return ["-hide_banner","-loglevel","error","-y","-nostdin","-i",source,
    "-filter_complex",filters.join(";"),"-map","[v]","-map","[a]",
    "-c:v","libx264","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k",destination];
}
