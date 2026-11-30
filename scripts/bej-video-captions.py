#!/usr/bin/env python3
"""Transcreve áudio com timestamps para legendas SRT locais usando faster-whisper."""
import argparse
from pathlib import Path

def timestamp(seconds):
    millis = max(0, round(seconds * 1000))
    hours, rem = divmod(millis, 3600000)
    minutes, rem = divmod(rem, 60000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("video", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--model", default="small")
    args = parser.parse_args()
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        parser.error("Instale o transcritor uma vez: python3 -m pip install faster-whisper")
    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(str(args.video), beam_size=5, vad_filter=True, language=None)
    cues = []
    for segment in segments:
        text = segment.text.strip().replace("\n", " ")
        if text and segment.end > segment.start:
            cues.append(f"{len(cues)+1}\n{timestamp(segment.start)} --> {timestamp(segment.end)}\n{text}\n")
    if not cues:
        raise RuntimeError("Nenhuma fala detectada. Verifique o áudio do vídeo.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n".join(cues), encoding="utf-8")
    print(f"Legendas geradas: {len(cues)} trechos, {args.output}")

if __name__ == "__main__":
    main()
