// Store only user settings. Derive both preview and FFmpeg coordinates from the clip clock.
export function slideFields(item) {
  const s = item.slide;
  if (s === undefined) return {};
  const range = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  if (!s || item.layout !== "overlay" || !["return", "cross"].includes(s.mode) ||
      !["left", "right", "top", "bottom"].includes(s.from) ||
      !range(s.size, 10, 100) || !range(s.enter, .1, 5) || !range(s.exit, .1, 5) ||
      !range(s.pause, 0, 600) || !range(s.feather, 0, 30) || !range(s.opacity, 0, 100) ||
      typeof s.smooth !== "boolean" || typeof s.push !== "boolean")
    throw Error("Configuração de deslizamento inválida.");
  return {slide:s};
}

export function slideTiming(s, duration) {
  if (s.mode === "cross") {
    const pause = Math.min(s.pause, Math.max(0, duration - .2));
    const travel = (duration - pause) / 2;
    return {enter:travel, exit:travel, pause};
  }
  const factor = Math.min(1, duration / (s.enter + s.exit));
  return {enter:s.enter * factor, exit:s.exit * factor, pause:Math.max(0, duration-s.enter-s.exit)};
}

function geometry(item, w, h) {
  const {slide:s} = slideFields(item);
  const x = s.from === "left" || s.from === "right";
  const reverse = s.from === "bottom" || s.from === "right";
  const axis = x ? w : h;
  const size = Math.max(2, 2 * Math.round(axis * s.size / 200));
  const start = reverse ? axis : -size;
  const cross = s.mode === "cross";
  const stop = cross ? (axis-size)/2 : reverse ? axis-size : 0;
  const end = cross ? (reverse ? -size : axis) : start;
  return {x, width:x?size:w, height:x?h:size, start, stop, end,
    push:!cross && s.push ? (reverse?-1:1)*size/2 : 0,
    fade:size*s.feather/100, ...slideTiming(s,item.durationSeconds)};
}

export function slideAt(item,w,h,time) {
  const g = geometry(item,w,h), s = item.slide;
  const t = time-item.startSeconds, d = item.durationSeconds;
  function ease(n) {
    const u = Math.min(1, Math.max(0,n));
    return s.smooth ? u*u*(3-2*u) : u;
  }
  const a = ease(t/g.enter), b = ease((t-d+g.exit)/g.exit);
  const pos = s.mode==="cross" && !g.pause
    ? g.start+(g.end-g.start)*ease(t/d)
    : g.start+(g.stop-g.start)*a+(g.end-g.stop)*b;
  const shift = g.push*(a-b);
  const edge = s.feather+"%";
  const mask = g.fade ? "linear-gradient(to "+(g.x?"right":"bottom")+",transparent,black "+edge+",black calc(100% - "+edge+"),transparent)" : undefined;
  return {width:g.width,height:g.height,left:g.x?pos:0,top:g.x?0:pos,mask,
    dx:g.x?shift:0,dy:g.x?0:shift};
}

export function slideFilters(item,w,h,media,fx,current,i,enabled) {
  const g = geometry(item,w,h), s = item.slide;
  const start = item.startSeconds, end = start+item.durationSeconds;
  function ramp(t, length) {
    const u = "clip((t-"+t+")/"+length+",0,1)";
    return s.smooth ? "("+u+"*"+u+"*(3-2*"+u+"))" : u;
  }
  const a = ramp(start,g.enter), b = ramp(Math.max(start,end-g.exit),g.exit);
  const pos = s.mode==="cross" && !g.pause
    ? g.start+"+("+(g.end-g.start)+")*"+ramp(start,item.durationSeconds)
    : g.start+"+("+ (g.stop-g.start) +")*"+a+"+("+(g.end-g.stop)+")*"+b;
  const overlay = p => "overlay="+(g.x?"x='"+p+"':y=0":"x=0:y='"+p+"'")+
    ":enable='"+enabled+"':eof_action=repeat:shortest=0";
  const filters = [];
  if (g.push) {
    filters.push("["+current+"]split[under"+i+"][moving"+i+"]",
      "[under"+i+"]drawbox=color=black:t=fill:enable='"+enabled+"'[still"+i+"]",
      "[still"+i+"][moving"+i+"]"+overlay(g.push+"*("+a+"-"+b+")")+"[push"+i+"]");
    current = "push"+i;
  }
  const dim = g.width+":"+g.height;
  const dist = g.x ? "min(X,W-1-X)" : "min(Y,H-1-Y)";
  const feather = g.fade ? ",geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='alpha(X,Y)*min(1,"+dist+"/"+g.fade+")'" : "";
  filters.push(media+"scale="+dim+":force_original_aspect_ratio=increase,crop="+dim+
    ",setsar=1,format=rgba,colorchannelmixer=aa="+s.opacity/100+",format=yuva420p"+fx+feather+"[slide"+i+"]",
    "["+current+"][slide"+i+"]"+overlay(pos)+"[ov"+i+"]");
  return filters;
}
