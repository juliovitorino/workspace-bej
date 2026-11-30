#!/usr/bin/env python3
"""Transcreve fala e cria legendas curtas com timestamps por palavra."""
import argparse
from pathlib import Path

MAX_WORDS = 5
MAX_CHARS = 29
MAX_DURATION = 2.6
MIN_DURATION = 0.28

def timestamp(seconds):
    millis = max(0, round(seconds * 1000))
    hours, rem = divmod(millis, 3600000)
    minutes, rem = divmod(rem, 60000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"

def cues_from_words(segments):
    cues = []
    for segment in segments:
        words = list(segment.words or [])
        if not words:
            # Fallback if the transcription model does not return word timestamps.
            tokens = segment.text.strip().split()
            if not tokens:
                continue
            duration = max(0.1, segment.end - segment.start)
            words = [type("Word", (), {"word": " " + token, "start": segment.start + duration * i / len(tokens), "end": segment.start + duration * (i + 1) / len(tokens)}) for i, token in enumerate(tokens)]
        group = []
        for word in words:
            if word.start is None or word.end is None:
                continue
            candidate = " ".join([w.word.strip() for w in group] + [word.word.strip()])
            if group and (len(group) >= MAX_WORDS or len(candidate) > MAX_CHARS or word.end - group[0].start > MAX_DURATION or word.start - group[-1].end > 0.45):
                cues.append(group)
                group = []
            group.append(word)
            if word.word.strip().endswith((".", "!", "?", "…")):
                cues.append(group)
                group = []
        if group:
            cues.append(group)
    result = []
    for group in cues:
        text = " ".join(w.word.strip() for w in group).strip()
        start = max(0, group[0].start)
        end = max(start + MIN_DURATION, group[-1].end)
        if text:
            result.append((start, end, text))
    return result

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
    segments, _ = model.transcribe(str(args.video), beam_size=5, vad_filter=True, language=None, word_timestamps=True)
    cues = cues_from_words(segments)
    if not cues:
        raise RuntimeError("Nenhuma fala detectada. Verifique o áudio do vídeo.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n\n".join(
        f"{i}\n{timestamp(start)} --> {timestamp(end)}\n{text}"
        for i, (start, end, text) in enumerate(cues, 1)
    ) + "\n", encoding="utf-8")
    print(f"Legendas geradas: {len(cues)} trechos curtos, {args.output}", flush=True)

if __name__ == "__main__":
    main()
