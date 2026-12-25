"""Local CPU worker. Input and output are JSON, video stays on disk."""
import json
import math
import sys
import time as clock

try:
    import cv2 as cv
except ImportError:
    sys.exit("OpenCV indisponível. Instale scripts/requirements-tracking.txt no Python de rastreamento.")


def tracker_for(algorithm):
    name = "Tracker" + algorithm + "_create"
    create = getattr(cv, name, None) or getattr(getattr(cv, "legacy", None), name, None)
    if not create:
        raise ValueError("Instale opencv-contrib-python-headless com CSRT e KCF.")
    return create()


def simplify(points, tolerance=1.5):
    """Retain both endpoints and bound the interpolation error of all four edges in proxy pixels."""
    if len(points) < 3:
        return points
    keep = {0, len(points)-1}
    tasks = [(0, len(points)-1)]
    while tasks:
        lo, hi = tasks.pop()
        start, a = points[lo]
        end, b = points[hi]
        worst, split = tolerance, None
        for i in range(lo+1, hi):
            t, edges = points[i]
            ratio = (t-start)/(end-start)
            error = max(abs(v-x-(y-x)*ratio) for v, x, y in zip(edges, a, b))
            if error > worst:
                worst, split = error, i
        if split is not None:
            # Avoid pathological recursion for noisy, long recordings.
            if hi-lo > 256 and min(split-lo, hi-split) < (hi-lo)/8:
                split = (lo+hi)//2
            keep.add(split)
            tasks.extend([(lo, split), (split, hi)])
    return [points[i] for i in sorted(keep)]


def patch(frame, box):
    x, y, w, h = box
    return cv.resize(cv.cvtColor(frame[y:y+h, x:x+w], cv.COLOR_BGR2GRAY), (48, 48))


def appearance_score(sample, reference):
    # Small center errors and scale jitter should not look like a lost target.
    # Compare an interior template with a local search, never the full scene.
    template = reference[5:-5, 5:-5]
    if template.std() < 4:
        template = reference
    best = -1.0
    for size in (48, 46, 50, 44, 52):
        candidate = sample if size == 48 else cv.resize(sample, (size, size))
        if size < template.shape[0]:
            continue
        scores = cv.matchTemplate(candidate, template, cv.TM_CCOEFF_NORMED)
        best = max(best, cv.minMaxLoc(scores)[1])
    return best


def read_frames(video, data):
    # Decode small forward batches in reverse order without buffering the whole clip.
    first = data["first"]
    reverse = data["reverse"]
    remaining = len(data["times"])
    while remaining:
        count = min(24, remaining) if reverse else remaining
        start = first-count+1 if reverse else first
        if (not video.set(cv.CAP_PROP_POS_FRAMES, start) or
                abs(video.get(cv.CAP_PROP_POS_FRAMES)-start) > .5):
            raise ValueError("Não foi possível localizar o quadro inicial.")
        batch = []
        for _ in range(count):
            ok, frame = video.read()
            if not ok:
                raise ValueError("Falha de leitura antes do fim do trecho.")
            if reverse:
                batch.append(frame)
            else:
                yield frame
        yield from reversed(batch)
        remaining -= count
        first -= count


def run(data, video):
    width = int(video.get(cv.CAP_PROP_FRAME_WIDTH))
    height = int(video.get(cv.CAP_PROP_FRAME_HEIGHT))
    if not video.isOpened() or min(width, height) <= 0:
        raise ValueError("Não foi possível abrir a prévia original.")
    # Match the full-frame contain/pad transform in the Studio.
    ratio = 16/9 if data["horizontal"] else 9/16
    cw, ch = max(width, height*ratio), max(height, width/ratio)
    dx, dy = (cw-width)/2, (ch-height)/2
    r = data["region"]
    x = max(0, math.floor(cw*r["x"]/100-dx))
    y = max(0, math.floor(ch*r["y"]/100-dy))
    w = min(width, math.ceil(cw*(r["x"]+r["w"])/100-dx))-x
    h = min(height, math.ceil(ch*(r["y"]+r["h"])/100-dy))-y
    if min(w,h) < 8:
        raise ValueError("Selecione uma área maior dentro da gravação (mínimo de 8 pixels na prévia).")
    tracker = tracker_for(data["algorithm"])
    points = []
    lost = None
    last_update = 0
    for index, (time, frame) in enumerate(zip(data["times"], read_frames(video, data))):
        if index == 0:
            box = (x,y,w,h)
            tolerance = min(3.0, max(1.0, min(w,h)*.045))
            reference = patch(frame, box)
            if cv.meanStdDev(reference)[1].item() < 5:
                raise ValueError("Área sem contraste suficiente. Inclua detalhes do objeto na seleção.")
            if tracker.init(frame, box) is False:
                raise ValueError("Falha ao iniciar o rastreador.")
            if data["algorithm"] == "KCF":
                tracker.update(frame)  # KCF learns its template on the first update.
        else:
            found, candidate = tracker.update(frame)
            nx, ny, nw, nh = map(int, candidate) if found else (0,0,0,0)
            if not found or min(nx,ny) < 0 or nx+nw > width or ny+nh > height or min(nw,nh) < 5:
                lost = time
                break
            # Do not accept an abrupt jump to a different object or a scale collapse.
            jump = math.hypot((nx+nw/2-x-w/2)/w, (ny+nh/2-y-h/2)/h)
            if jump > .85 or max(w/nw,nw/w,h/nh,nh/h) > 1.6:
                lost = time
                break
            box = (nx,ny,nw,nh)
            sample = patch(frame, box)
            score = appearance_score(sample, reference)
            if not math.isfinite(score) or score < .28 or cv.meanStdDev(sample)[1].item() < 4:
                lost = time
                break
        x,y,w,h = box
        points.append((time,(x,y,x+w,y+h)))
        if data["progress"] and (clock.monotonic()-last_update >= .15 or index+1 == len(data["times"])):
            print("BEJ_FRAME", index+1, file=sys.stderr, flush=True)
            last_update = clock.monotonic()
    keys = [{"time":t, "x":100*(x+dx)/cw, "y":100*(y+dy)/ch,
             "w":100*(right-x)/cw, "h":100*(bottom-y)/ch}
            for t,(x,y,right,bottom) in simplify(points, tolerance)]
    return {"keyframes":keys,"trackedFrames":len(points),"lostAt":lost}


if __name__ == "__main__":
    cv.setNumThreads(2)
    cv.ocl.setUseOpenCL(False)
    cap = cv.VideoCapture(sys.argv[1], cv.CAP_FFMPEG)
    try:
        print(json.dumps(run(json.load(sys.stdin), cap), allow_nan=False))
    except (ValueError, cv.error) as error:
        sys.exit(str(error))
    finally:
        cap.release()
