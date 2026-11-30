#!/usr/bin/env python3
"""Remove trechos citados literalmente, com revisão obrigatória em caso de ambiguidade."""
import argparse
import difflib
import json
import re
import subprocess
import unicodedata
from pathlib import Path

def norm(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s.casefold()) if c.isalnum() and not unicodedata.combining(c))

def main():
    p = argparse.ArgumentParser()
    p.add_argument("input", type=Path)
    p.add_argument("--output", required=True, type=Path)
    p.add_argument("--cuts", required=True, type=Path)
    args = p.parse_args()
    phrases = [x.replace("*", "").strip() for x in args.cuts.read_text(encoding="utf-8").split(";") if x.strip().replace("*", "").strip()]
    if not phrases:
        raise ValueError("Nenhum corte por fala informado.")
    from faster_whisper import WhisperModel
    model = WhisperModel("small", device="cpu", compute_type="int8")
    segments, _ = model.transcribe(str(args.input), beam_size=5, vad_filter=True, word_timestamps=True)
    words = [w for seg in segments for w in (seg.words or []) if w.start is not None and w.end is not None and norm(w.word)]
    tokens = [norm(w.word) for w in words]
    transcript = " ".join(w.word.strip() for w in words)
    report_path = args.cuts.with_suffix(".transcricao.txt")
    report_path.write_text(transcript, encoding="utf-8")
    print(f"Transcrição para revisão: {report_path}", flush=True)
    cuts = []
    problems = []
    for number, phrase in enumerate(phrases, 1):
        target = [norm(t) for t in phrase.split() if norm(t)]
        matches = [i for i in range(len(tokens)-len(target)+1) if tokens[i:i+len(target)] == target] if target else []
        if len(matches) != 1:
            if not matches and target and len(tokens) >= len(target):
                candidates = [(difflib.SequenceMatcher(None, target, tokens[i:i+len(target)]).ratio(), i) for i in range(len(tokens)-len(target)+1)]
                score, index = max(candidates)
                nearby = " ".join(w.word.strip() for w in words[index:index+len(target)])
                problems.append(f"Corte {number}: frase não encontrada: '{phrase}'. Trecho mais próximo (sem corte automático, similaridade {score:.0%}): '{nearby}'")
            else:
                problems.append(f"Corte {number}: {len(matches)} ocorrências para '{phrase}' (exigida exatamente 1)")
            continue
        i = matches[0]
        a = max(0, words[i].start - 0.08)
        b = words[i+len(target)-1].end + 0.08
        cuts.append((a,b,phrase))
    if problems:
        raise ValueError("Cortes não aplicados. Confira a transcrição em " + str(report_path) + ". " + "; ".join(problems))
    cuts.sort()
    for (a,b,_),(c,d,_) in zip(cuts,cuts[1:]):
        if c < b:
            raise ValueError("Cortes sobrepostos; ajuste as falas para evitar remoção incorreta.")
    duration = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",str(args.input)],text=True).strip())
    kept = []
    cursor = 0.0
    for a,b,_ in cuts:
        if a > cursor + 0.03:
            kept.append((cursor,a))
        cursor = min(duration,b)
    if cursor < duration - 0.03:
        kept.append((cursor,duration))
    if not kept:
        raise ValueError("Os cortes eliminariam todo o vídeo.")
    filters = []
    for i,(a,b) in enumerate(kept):
        filters += [f"[0:v]trim=start={a:.6f}:end={b:.6f},setpts=PTS-STARTPTS[v{i}]",f"[0:a]atrim=start={a:.6f}:end={b:.6f},asetpts=PTS-STARTPTS[a{i}]"]
    filters.append("".join(f"[v{i}][a{i}]" for i in range(len(kept)))+f"concat=n={len(kept)}:v=1:a=1[v][a]")
    args.output.parent.mkdir(parents=True,exist_ok=True)
    subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-y","-nostdin","-i",str(args.input),"-filter_complex",";".join(filters),"-map","[v]","-map","[a]","-c:v","libx264","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k",str(args.output)],check=True)
    report = [{"start":round(a,2),"end":round(b,2),"phrase":phrase} for a,b,phrase in cuts]
    args.output.with_suffix(".manual-cuts.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print("Cortes personalizados aplicados: "+json.dumps(report,ensure_ascii=False),flush=True)

if __name__=="__main__":
    main()
