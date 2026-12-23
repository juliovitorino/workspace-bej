#!/usr/bin/env python3
"""Transcreve fala e cria legendas curtas com timestamps por palavra."""
import argparse
import json
import re
import unicodedata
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


def norm(value):
    return "".join(c for c in unicodedata.normalize("NFKD", value.casefold()) if c.isalnum() and not unicodedata.combining(c))

def ass_time(value):
    cs = max(0, round(value * 100))
    h, rem = divmod(cs, 360000)
    m, rem = divmod(rem, 6000)
    sec, cent = divmod(rem, 100)
    return f"{h}:{m:02}:{sec:02}.{cent:02}"

def subtitle_line_break(words, max_chars=34):
    """Escolhe uma quebra visual sem alterar palavras ou timestamps."""
    if len(words) < 2 or len(" ".join(words)) <= max_chars:
        return None
    return min(range(1, len(words)), key=lambda i: (
        max(len(" ".join(words[:i])), len(" ".join(words[i:]))),
        abs(len(" ".join(words[:i])) - len(" ".join(words[i:])))
    ))


def visible_caption_intervals(start, end, hidden_ranges):
    intervals = [(start, end)]
    for hidden_start, hidden_end in hidden_ranges:
        next_intervals = []
        for a, b in intervals:
            if hidden_end <= a or hidden_start >= b:
                next_intervals.append((a, b))
            else:
                if hidden_start > a: next_intervals.append((a, hidden_start))
                if hidden_end < b: next_intervals.append((hidden_end, b))
        intervals = next_intervals
    return [(a, b) for a, b in intervals if b - a >= 0.01]

def ass_color(hex_color):
    # ASS uses BGR rather than RGB.
    return "&H" + hex_color[5:7] + hex_color[3:5] + hex_color[1:3] + "&"

def contrasting_text_color(hex_color):
    rgb = [int(hex_color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb]
    luminance = sum(a * b for a, b in zip(linear, (0.2126, 0.7152, 0.0722)))
    return "#000000" if luminance > 0.179 else "#FFFFFF"

def rounded_clips(header, lines, probes, wide):
    """Measure the actual font with libass in one local pass, only for rounded markers."""
    import subprocess
    import tempfile

    width,height = (1920,1080) if wide else (1080,1920)

    def shape(x, y, w, h, radius):
        r = min(round(radius*height/1920), w//2, h//2)
        k = round(r * .5523)
        u, v = x+w, y+h
        path = (f"m {x+r} {y} l {u-r} {y} b {u-r+k} {y} {u} {y+r-k} {u} {y+r} "
                f"l {u} {v-r} b {u} {v-r+k} {u-r+k} {v} {u-r} {v} "
                f"l {x+r} {v} b {x+r-k} {v} {x} {v-r+k} {x} {v-r} "
                f"l {x} {y+r} b {x} {y+r-k} {x+r-k} {y} {x+r} {y}")

        # Vector clip coordinates scale to the full frame, unlike centered glyphs.
        return re.sub(r"(\d+) (\d+)", lambda m:
                      f"{round(int(m[1])*1080/width)} {round(int(m[2])*1920/height)}", path)

    # Markers spanning two lines need separate rounded rectangles.
    events, owners = [], []
    for index, body, margin, radius in probes:
        parts = body.split(r"\N")
        for row in range(len(parts)):
            if r"\alpha&H00&" not in parts[row] and not (row and r"\alpha&H00&" in parts[0] and r"\fscx100" not in parts[0]):
                continue
            sample = body
            if len(parts) == 2:
                if row == 0:
                    sample = parts[0] + r"\N{\alpha&HFF&}" + parts[1]
                elif r"\alpha&H00&" in parts[0]:
                    sample = parts[0].replace(r"\alpha&H00&",r"\alpha&HFF&") + r"\N{\alpha&H00&}" + parts[1]
            n = len(events)
            events.append(f"Dialogue: 0,{ass_time(n)},{ass_time(n+1)},Reverse,,0,0,{margin},,{sample}\n")
            owners.append((index, radius))
    if not events:
        return
    with tempfile.TemporaryDirectory() as directory:
        Path(directory, "measure.ass").write_text(header+"".join(events), encoding="utf-8")
        result = subprocess.run(["ffmpeg","-nostdin","-hide_banner","-loglevel","info","-f","lavfi",
            "-i",f"color=black:s={width}x{height}:r=1:d={len(events)}",
            "-vf","ass=measure.ass,bbox=min_val=80","-f","null","-"],
            cwd=directory, stderr=subprocess.PIPE, check=True)
    clips = {}
    for match in re.finditer(rb"Parsed_bbox_\d+ [^\n]*?n:\s*(\d+) .*?crop=(\d+):(\d+):(\d+):(\d+)",result.stderr):
        n,w,h,x,y = map(int,match.groups())
        index,radius=owners[n]
        clips.setdefault(index,[]).append(shape(x,y,w,h,radius))
    for index,paths in clips.items():
        lines[index]=lines[index].replace(",,{",r",,{\clip("+" ".join(paths)+")",1)

def write_ass(path, cues, script, bottom_percent=None, hidden_ranges=(), layout=None, fades=None, word_plan=None, hidden_cues=(), wide=False):
    phrases = re.findall(r"(?<!\*)\*([^*\n]+)\*(?!\*)", script)
    spoken = [(i, j, norm(w)) for i, (_, _, words, *_) in enumerate(cues) for j, w in enumerate(words)]
    spoken = [item for item in spoken if item[2]]
    # Match each distinct highlighted phrase independently, regardless of the
    # order of Portuguese/English examples in the script or subtitle timeline.
    # Highlight every spoken occurrence, including repetitions.
    selected = set()
    matched = 0
    unmatched = []
    seen = set()
    normalized_spoken = [word for _, _, word in spoken]
    for phrase in phrases:
        target = tuple(norm(w) for w in phrase.split() if norm(w))
        if not target or target in seen:
            continue
        seen.add(target)
        occurrences = 0
        for pos in range(len(spoken) - len(target) + 1):
            if tuple(normalized_spoken[pos:pos + len(target)]) == target:
                selected.update((i, j) for i, j, _ in spoken[pos:pos + len(target)])
                occurrences += 1
        if occurrences:
            matched += 1
        else:
            unmatched.append(phrase)
    header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,2,75,75,245,1
Style: Simultaneous,Arial,46,&H0000D7FF,&H0000D7FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,4,0,2,75,75,185,1
Style: Reverse,Arial,52,&H0000D7FF,&H0000D7FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,3,12,0,2,75,75,245,1
Style: ReverseSimultaneous,Arial,46,&H00000000,&H00000000,&H0000D7FF,&H0000D7FF,-1,0,0,0,100,100,0,0,3,12,0,2,75,75,185,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    # Legacy captions stay at 245 px. Safe-area margins use 1920px canvas.
    base_margin = 245 if bottom_percent is None else round(1920 * bottom_percent / 100)
    lines = [header]
    probes = []
    for i, (start, end, words, simultaneous, position, reverse_style, background_color, uppercase, font_size) in enumerate(cues):
        if i in hidden_cues:
            continue
        effects = {s["side"]: s for s in fades[i]} if fades else {}
        core_start, core_end = start, end
        if "in" in effects:
            start = effects["in"]["start"]
        if "out" in effects:
            end = effects["out"]["end"]

        def fade_tag(origin):
            if not effects:
                return ""
            def alpha(side):
                return round(effects[side]["effect"]["intensity"] * 2.55) if side in effects else 0
            times = [round((t-origin)*1000) for t in (start, core_start, core_end, end)]
            return r"{\fade(" + ",".join(map(str, [alpha("in"), 0, alpha("out"), *times])) + ")}"

        if uppercase:
            words = [word.upper() for word in words]
        parts = []
        for j, word in enumerate(words):
            clean = word.replace("{", "(").replace("}", ")")
            if (i, j) in selected:
                parts.append((r"{\c&HFFFFFF&}" + clean + r"{\c&H00D7FF&}") if reverse_style else (r"{\c&H00D7FF&}" + clean + r"{\c&HFFFFFF&}"))
            else:
                parts.append(clean)
        # Custom background colors must not be overwritten by the script's word highlights.
        if reverse_style:
            parts = [word.replace("{", "(").replace("}", ")") for word in words]
        break_at = subtitle_line_break(words)
        rendered = " ".join(parts) if break_at is None else " ".join(parts[:break_at]) + r"\N" + " ".join(parts[break_at:])
        # Keep both simultaneous captions above YouTube Shorts bottom controls.
        primary_margin = base_margin + 230 if simultaneous else base_margin
        alignment = {"bottom": 2, "center": 5, "top": 8}.get(position, 2)
        # ASS alignment override moves each cue without changing its timestamps.
        placement = rf"{{\an{alignment}}}"
        if font_size is not None:
            placement += rf"{{\fs{font_size}}}"
        if reverse_style:
            text_color = contrasting_text_color(background_color)
            placement += r"{\1c" + ass_color(text_color) + r"\3c" + ass_color(background_color) + r"\4c" + ass_color(background_color) + "}"
        if reverse_style:
            # Opaque-box captions need explicit border padding to show a visible background.
            placement += r"{\bord12\shad0}"
        def markers(fragments, tags, margin, intervals, offset=0, split=None, indices=None):
            if not word_plan or not word_plan[i]:
                return False
            # Work in displayed characters, excluding whitespace from the timed offsets.
            text = ""
            positions = []
            spans = []
            for k, fragment in enumerate(fragments):
                if k:
                    text += "\n" if k == split else " "
                clean = fragment.replace("{", "(").replace("}", ")").replace("\\", "/")
                spans.append((len(text), len(text)+len(clean)))
                positions.extend(range(len(text), len(text)+len(clean)))
                text += clean
            if not positions:
                return False
            normal = "Reverse" if reverse_style else "Default"

            def base_body(left, right, size):
                result = []
                for k, (first, last) in enumerate(spans):
                    if k:
                        result.append(r"\N" if k == split else " ")
                    index = indices[k] if indices is not None else k
                    accent = not reverse_style and (i, index) in selected
                    if accent:
                        result.append(r"{\c&H00D7FF&}")
                    a, b = max(first, left), min(last, right)
                    if a < b:
                        result.append(text[first:a])
                        result.append(size + (r"{\1a&HFF&}" if reverse_style else r"{\alpha&HFF&}"))
                        result.append(text[a:b])
                        result.append(r"{\alpha&H00&\fscx100\fscy100}" + text[b:last])
                    else:
                        result.append(text[first:last])
                    if accent:
                        result.append(r"{\c&HFFFFFF&}")
                return "".join(result)

            def emit_base(a, b, body):
                if b > a and ass_time(a) != ass_time(b):
                    lines.append(f"Dialogue: 0,{ass_time(a)},{ass_time(b)},{normal},,0,0,{margin},,{fade_tag(a)}{tags}{body}\n")

            plain = base_body(0, 0, "")
            for a, b in intervals:
                previous = a
                for step in word_plan[i]:
                    left = max(0, step["from"] - offset)
                    right = min(len(positions), step["to"] - offset)
                    lo, hi = max(a, step["start"]), min(b, step["end"])
                    if left >= right or lo >= hi or ass_time(lo) == ass_time(hi):
                        continue
                    left, right = positions[left], positions[right-1] + 1
                    fmt = step.get("style", {})
                    scale = fmt.get("scale", 100)
                    size = rf"{{\fscx{scale}\fscy{scale}}}"
                    emit_base(previous, lo, plain)
                    emit_base(lo, hi, base_body(left, right, size))
                    previous = hi
                    kind = fmt.get("kind", "marker")
                    ink = ass_color(fmt.get("color", "#111111"))
                    bg = ass_color(fmt.get("background", "#ffdb36"))
                    alpha = round(255*(1-fmt.get("opacity", 100)/100)) if kind == "marker" else 255
                    radius = fmt.get("radius", 0) if alpha < 255 else 0
                    underline = int(kind == "underline")
                    paint = rf"{{\bord2\shad0\1c{ink}\3c{bg}\alpha&HFF&}}"
                    active = rf"{{\1a&H00&\3a&H{alpha:02X}&\u{underline}}}"
                    reset = r"{\alpha&HFF&\u0\fscx100\fscy100}"
                    # Include spaces inside a chunk. Measure each wrapped line independently.
                    before, group, after = text[:left], text[left:right], text[right:]
                    def overlay(on):
                        return tags + paint + (before + size + on + group + reset + after).replace("\n", r"\N")
                    body = overlay(active)
                    if radius:
                        probe = overlay(r"{\1c&HFFFFFF&\3c&HFFFFFF&\alpha&H00&}")
                        probes.append((len(lines), probe, margin, radius))
                    lines.append(f"Dialogue: 2,{ass_time(lo)},{ass_time(hi)},Reverse,,0,0,{margin},,{body}\n")
                emit_base(previous, b, plain)
            return True

        if layout is not None:
            intervals = visible_caption_intervals(start, end, hidden_ranges)
            offset = 0
            for row in layout[i]:
                second = row["secondary"]
                style = ("Reverse" if reverse_style else "") + ("Simultaneous" if second else "")
                tags = rf"{{\an5\pos({row['x']},{row['y']})\fs{row['size']}}}"
                if reverse_style:
                    if second:
                        tags += r"{\bord12\shad0\3c&H00D7FF&\4c&H00D7FF&}"
                    else:
                        tags += r"{\bord12\shad0\1c" + ass_color(text_color) + r"\3c" + ass_color(background_color) + r"\4c" + ass_color(background_color) + "}"
                if not second and word_plan and word_plan[i]:
                    raw = [part for _, part in row["parts"]]
                    handled = markers(raw, tags, 0, intervals, offset, indices=[n for n,_ in row["parts"]])
                    offset += sum(map(len, raw))
                    if handled:
                        continue
                fragments = []
                for index, word in row["parts"]:
                    clean = word.replace("{", "(").replace("}", ")").replace("\\", "/")
                    if not second and not reverse_style and (i, index) in selected:
                        clean = r"{\c&H00D7FF&}" + clean + r"{\c&HFFFFFF&}"
                    fragments.append(clean)
                for a, b in intervals:
                    lines.append(f"Dialogue: {int(second)},{ass_time(a)},{ass_time(b)},{style or 'Default'},,0,0,0,,{fade_tag(a)}{tags}{' '.join(fragments)}\n")
            continue
        if position == "top":
            placement += r"{\pos(540,270)}" if not simultaneous else r"{\pos(540,270)}"
        elif position == "center":
            placement += r"{\pos(540,960)}" if not simultaneous else r"{\pos(540,850)}"
        style = "Reverse" if reverse_style else "Default"
        visible_intervals = visible_caption_intervals(start, end, hidden_ranges)
        if not markers(words, placement, primary_margin, visible_intervals, split=break_at):
            for visible_start, visible_end in visible_intervals:
                lines.append(f"Dialogue: 0,{ass_time(visible_start)},{ass_time(visible_end)},{style},,0,0,{primary_margin},,{fade_tag(visible_start)}{placement}{rendered}\n")
        if simultaneous:
            secondary = simultaneous.replace("{", "(").replace("}", ")").replace("\\", "/")
            secondary_style = "ReverseSimultaneous" if reverse_style else "Simultaneous"
            secondary_placement = r"{\an8\pos(540,410)}" if position == "top" else (r"{\an5\pos(540,1070)}" if position == "center" else "")
            if reverse_style:
                secondary_placement += r"{\bord12\shad0\3c&H00D7FF&\4c&H00D7FF&}"
            for visible_start, visible_end in visible_intervals:
                lines.append(f"Dialogue: 1,{ass_time(visible_start)},{ass_time(visible_end)},{secondary_style},,0,0,{base_margin + 120},,{fade_tag(visible_start)}{secondary_placement}{secondary}\n")
    if probes:
        rounded_clips(header, lines, probes, wide)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(lines), encoding="utf-8")
    print(f"Destaques do roteiro reconhecidos: {matched}/{len(seen)} expressões únicas", flush=True)
    if unmatched:
        print("Destaques não encontrados nas legendas: " + "; ".join(unmatched), flush=True)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("video", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--model", default="small")
    parser.add_argument("--script", type=Path)
    parser.add_argument("--cues-output", type=Path, help="Salva trechos editáveis com timestamps.")
    parser.add_argument("--allow-empty-cues", action="store_true", help="Permite uma montagem sem legendas no editor visual.")
    parser.add_argument("--cues-input", type=Path, help="Regera ASS de trechos revisados sem executar Whisper.")
    parser.add_argument("--caption-fades", type=Path)
    parser.add_argument("--wide-captions", action="store_true")
    parser.add_argument("--caption-words", type=Path)
    parser.add_argument("--caption-layout", type=Path)
    parser.add_argument("--safe-bottom-percent", type=float, help="Área inferior reservada (10 a 40 por cento da altura 9:16).")
    parser.add_argument("--hide-captions-ranges", default="[]", help="JSON de intervalos [início,fim] para ocultar legendas durante B-roll tradicional.")
    args = parser.parse_args()
    try:
        hidden_ranges = json.loads(args.hide_captions_ranges)
        if not isinstance(hidden_ranges, list) or len(hidden_ranges) > 1000 or any(not isinstance(r, list) or len(r) != 2 or any(not isinstance(v, (int, float)) or isinstance(v, bool) or not 0 <= v < 86400 for v in r) or r[1] <= r[0] for r in hidden_ranges):
            raise ValueError()
    except (ValueError, TypeError):
        parser.error("Intervalos de ocultação das legendas inválidos")
    if args.safe_bottom_percent is not None and not 10 <= args.safe_bottom_percent <= 40:
        parser.error("Área segura inferior deve estar entre 10 e 40 por cento")
    script = args.script.read_text(encoding="utf-8") if args.script else ""
    if args.cues_input:
        cues = json.loads(args.cues_input.read_text(encoding="utf-8"))
        if not isinstance(cues, list) or (not cues and not args.allow_empty_cues) or len(cues) > 10000:
            raise ValueError("Lista de legendas inválida.")
        normalized = []
        hidden_cues = set()
        for index, cue in enumerate(cues):
            if not isinstance(cue, dict) or not isinstance(cue.get("text"), str) or not cue["text"].strip() or len(cue["text"]) > 500:
                raise ValueError("Texto de legenda inválido.")
            if not isinstance(cue.get("visible", True), bool):
                raise ValueError("Visibilidade de legenda inválida.")
            if cue.get("visible") is False:
                hidden_cues.add(index)
            a, b = cue.get("start"), cue.get("end")
            if not isinstance(a, (float, int)) or not isinstance(b, (float, int)) or a < 0 or b <= a:
                raise ValueError("Timestamp de legenda inválido.")
            simultaneous = cue.get("simultaneousText", "")
            if not isinstance(simultaneous, str) or len(simultaneous) > 500 or "\n" in simultaneous or "\r" in simultaneous:
                raise ValueError("Texto simultâneo inválido.")
            position = cue.get("position", "bottom")
            reverse_style = cue.get("reverseStyle", False)
            if position not in ("bottom", "center", "top") or not isinstance(reverse_style, bool):
                raise ValueError("Posição ou estilo reverso inválido.")
            background_color = cue.get("reverseBackgroundColor", "#000000")
            uppercase = cue.get("uppercase", False)
            font_size = cue.get("fontSize")
            if not isinstance(background_color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", background_color):
                raise ValueError("Cor de fundo reverso inválida.")
            if not isinstance(uppercase, bool):
                raise ValueError("Maiúsculas inválidas.")
            if font_size is not None and (not isinstance(font_size, int) or isinstance(font_size, bool) or not 28 <= font_size <= 88):
                raise ValueError("Tamanho de fonte inválido.")
            normalized.append((a, b, cue["text"].split(), simultaneous.strip(), position, reverse_style, background_color, uppercase, font_size))
        write_ass(args.output, normalized, script, args.safe_bottom_percent, hidden_ranges,
                  json.loads(args.caption_layout.read_text(encoding="utf-8")) if args.caption_layout else None,
                  json.loads(args.caption_fades.read_text(encoding="utf-8")) if args.caption_fades else None,
                  json.loads(args.caption_words.read_text(encoding="utf-8")) if args.caption_words else None, hidden_cues, args.wide_captions)
        return
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        parser.error("Instale o transcritor uma vez: python3 -m pip install faster-whisper")
    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(str(args.video), beam_size=5, vad_filter=True, language=None, word_timestamps=True)
    cues = cues_from_words(segments)
    if not cues:
        raise RuntimeError("Nenhuma fala detectada. Verifique o áudio do vídeo.")
    if args.cues_output:
        args.cues_output.parent.mkdir(parents=True, exist_ok=True)
        args.cues_output.write_text(json.dumps([{"start": a, "end": b, "text": t} for a, b, t in cues], ensure_ascii=False, indent=2), encoding="utf-8")
    write_ass(args.output, [(a, b, t.split(), "", "bottom", False, "#000000", False, None) for a, b, t in cues], script, args.safe_bottom_percent, hidden_ranges)
    print(f"Legendas geradas: {len(cues)} trechos, {args.output}", flush=True)

if __name__ == "__main__":
    main()
