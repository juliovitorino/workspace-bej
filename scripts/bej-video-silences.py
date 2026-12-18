#!/usr/bin/env python3
"""BEJ Video Studio: conservative silence trimming using local FFmpeg/FFprobe.

Usage:
  python3 scripts/bej-video-silences.py input.mp4 --output preview.mp4
Requires ffmpeg and ffprobe on PATH. Does not overwrite the input.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


def run(args):
    return subprocess.run(args, text=True, capture_output=True, check=True)


def probe_duration(path):
    result = run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                  "-of", "default=noprint_wrappers=1:nokey=1", str(path)])
    return float(result.stdout.strip())


def find_silences(path, threshold, minimum, duration):
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostdin", "-i", str(path), "-vn", "-af",
         f"silencedetect=noise={threshold}dB:d={minimum}", "-f", "null", "-"],
        text=True, capture_output=True
    )
    if result.returncode:
        raise RuntimeError(result.stderr[-2500:])
    starts = []
    intervals = []
    for line in result.stderr.splitlines():
        match = re.search(r"silence_start:\s*([0-9.]+)", line)
        if match:
            starts.append(float(match.group(1)))
        match = re.search(r"silence_end:\s*([0-9.]+)", line)
        if match and starts:
            intervals.append((starts.pop(0), float(match.group(1))))
    for start in starts:
        intervals.append((start, duration))
    return [(max(0, a), min(duration, b)) for a, b in intervals if b > a]


def build_cuts(silences, duration, minimum_cut, margin):
    cuts = []
    for start, end in silences:
        a = max(0, start + margin)
        b = min(duration, end - margin)
        if b - a >= minimum_cut:
            cuts.append((a, b))
    return cuts


def exclude_protected(cuts, protected, minimum_cut):
    result = []
    for start, end in cuts:
        fragments = [(start, end)]
        for safe_start, safe_end in protected:
            remaining = []
            for a, b in fragments:
                if safe_end <= a or safe_start >= b:
                    remaining.append((a, b))
                else:
                    if a < safe_start:
                        remaining.append((a, min(b, safe_start)))
                    if safe_end < b:
                        remaining.append((max(a, safe_end), b))
            fragments = remaining
        result.extend((a, b) for a, b in fragments if b - a >= minimum_cut)
    return sorted(result)


def keep_segments(cuts, duration):
    keeps = []
    cursor = 0.0
    for a, b in cuts:
        if a > cursor + 0.001:
            keeps.append((cursor, a))
        cursor = b
    if duration > cursor + 0.001:
        keeps.append((cursor, duration))
    return keeps


def windows_compatible_path(path):
    """Use Windows extended-length paths for long local file names."""
    if os.name != "nt":
        return path
    absolute = os.path.abspath(str(path))
    if len(absolute) < 248 or absolute.startswith("\\\\?\\"):
        return Path(absolute)
    if absolute.startswith("\\\\"):
        return Path("\\\\?\\UNC\\" + absolute[2:])
    return Path("\\\\?\\" + absolute)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--output", type=Path, default=Path("bej-preview.mp4"))
    parser.add_argument("--noise-db", type=float, default=-35.0)
    parser.add_argument("--min-silence", type=float, default=0.55)
    parser.add_argument("--min-cut", type=float, default=2.0,
                        help="Only remove silences with at least this much removable time")
    parser.add_argument("--margin", type=float, default=0.30,
                        help="Seconds preserved on each side of detected silence")
    parser.add_argument("--report", type=Path, default=None)
    parser.add_argument("--protected-ranges", type=Path, default=None)
    parser.add_argument("--analyze-only", action="store_true", help="Write the analysis report without encoding video")
    parser.add_argument("--fast-preview", action="store_true", help="Lightweight review preview only")
    parser.add_argument("--progress", action="store_true", help="Emit FFmpeg progress to stdout")
    args = parser.parse_args()
    args.input = windows_compatible_path(args.input)
    args.output = windows_compatible_path(args.output)
    if args.report is not None:
        args.report = windows_compatible_path(args.report)
    if args.input.resolve() == args.output.resolve():
        parser.error("O arquivo de saída deve ser diferente do original.")
    if not args.input.is_file():
        parser.error("Arquivo de vídeo não encontrado.")
    if args.min_cut <= 0 or args.margin < 0 or args.min_silence <= 0:
        parser.error("Os parâmetros de duração devem ser positivos.")
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        parser.error("FFmpeg e FFprobe precisam estar instalados no PATH.")
    try:
        duration = probe_duration(args.input)
        silences = find_silences(args.input, args.noise_db, args.min_silence, duration)
        cuts = build_cuts(silences, duration, args.min_cut, args.margin)
        protected = []
        if args.protected_ranges is not None:
            values = json.loads(args.protected_ranges.read_text(encoding="utf-8"))
            if not isinstance(values, list) or len(values) > 20:
                raise ValueError("Intervalos protegidos inválidos.")
            for item in values:
                if (not isinstance(item, dict)
                        or not isinstance(item.get("start"), (int, float))
                        or not isinstance(item.get("end"), (int, float))
                        or not (0 <= item["start"] < item["end"] <= duration + 0.1)):
                    raise ValueError("Intervalo protegido inválido.")
                protected.append((item["start"], min(duration, item["end"])))
            cuts = exclude_protected(cuts, protected, args.min_cut)
        keeps = keep_segments(cuts, duration)
        report = {
            "input": str(args.input), "output": str(args.output),
            "duration_seconds": duration, "noise_db": args.noise_db,
            "min_silence_seconds": args.min_silence, "min_cut_seconds": args.min_cut,
            "margin_seconds": args.margin,
            "detected_silences": [{"start": a, "end": b} for a, b in silences],
            "protected_ranges": [{"start": a, "end": b} for a, b in protected],
            "proposed_cuts": [{"start": a, "end": b} for a, b in cuts],
            "kept_segments": [{"start": a, "end": b} for a, b in keeps],
            "estimated_removed_seconds": sum(b - a for a, b in cuts),
            "warning": "Cortes baseados apenas em silêncio. Revise a prévia antes de publicar."
        }
        report_path = args.report or args.output.with_suffix(".cuts.json")
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        if args.analyze_only:
            return 0
        if not cuts:
            if args.fast_preview:
                args.output.parent.mkdir(parents=True, exist_ok=True)
                run(["ffmpeg", "-hide_banner", "-y", "-nostdin", "-i", str(args.input),
                     "-vf", "scale=640:-2", "-c:v", "libx264", "-preset", "ultrafast",
                     "-crf", "29", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
                     "-movflags", "+faststart", str(args.output)])
            print(f"Nenhum silêncio elegível. Relatório: {report_path}")
            return 0
        if not keeps:
            raise RuntimeError("Não restaram trechos de vídeo após os cortes.")
        # Re-encode at exact timestamps; preserve original dimensions and frame rate.
        filters = []
        for i, (start, end) in enumerate(keeps):
            filters.append(f"[0:v]trim=start={start:.6f}:end={end:.6f},setpts=PTS-STARTPTS[v{i}]")
            filters.append(f"[0:a]atrim=start={start:.6f}:end={end:.6f},asetpts=PTS-STARTPTS[a{i}]")
        inputs = "".join(f"[v{i}][a{i}]" for i in range(len(keeps)))
        filters.append(f"{inputs}concat=n={len(keeps)}:v=1:a=1[v][a]")
        video_map = "[v]"
        if args.fast_preview:
            filters.append("[v]scale=640:-2[previewv]")
            video_map = "[previewv]"
        args.output.parent.mkdir(parents=True, exist_ok=True)
        command = ["ffmpeg", "-hide_banner", "-y", "-nostdin", "-i", str(args.input),
             "-filter_complex", ";".join(filters), "-map", video_map, "-map", "[a]",
             "-c:v", "libx264", "-preset", "ultrafast" if args.fast_preview else "medium",
             "-crf", "29" if args.fast_preview else "20",
             "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k" if args.fast_preview else "192k",
             "-movflags", "+faststart", str(args.output)]
        if args.progress:
            print(f"bej_duration={sum(end-start for start, end in keeps)}", flush=True)
            subprocess.run(command[:1] + ["-progress", "pipe:1", "-nostats", "-loglevel", "error"] + command[1:], check=True)
        else:
            run(command)
        rendered = probe_duration(args.output)
        print(f"Prévia: {args.output} ({rendered:.2f}s)")
        print(f"Relatório: {report_path} | Cortes: {len(cuts)}")
        return 0
    except (subprocess.CalledProcessError, RuntimeError, ValueError) as error:
        print(f"Falha: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
