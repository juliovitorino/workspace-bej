// Store review intervals in effect seconds. Applying a new run clears only
// the part actually observed, never the gap between loss and manual resume.
export function reviewAfterRun(clip,keys,direction,lostAt){
  const duration=clip.durationSeconds;
  const before=clip.review?.gaps??[{start:0,end:duration}];
  const left=direction==="backward"?(lostAt===null?0:keys[0].time):keys[0].time;
  const right=direction==="forward"?(lostAt===null?duration:lostAt):keys.at(-1).time;
  const gaps=[];
  for(const {start,end} of before){
    if(start<left)gaps.push({start,end:Math.min(end,left)});
    if(end>right)gaps.push({start:Math.max(start,right),end});
  }
  // A failed retry supersedes earlier confidence on the unobserved side.
  if(lostAt!==null){
    if(direction==="forward")gaps.push({start:lostAt,end:duration});
    else gaps.push({start:0,end:left});
  }
  const merged=[];
  for(const gap of gaps.sort((a,b)=>a.start-b.start)){
    if(gap.end-gap.start<1e-8)continue;
    const last=merged.at(-1);
    if(last&&gap.start<=last.end+1e-8)last.end=Math.max(last.end,gap.end);
    else merged.push(gap);
  }
  return {confirmed:false,gaps:merged};
}

export function validateMaskOptions(clip){
  const {marginPercent,review,durationSeconds}=clip;
  const options={};
  if(marginPercent!==undefined){
    if(!Number.isFinite(marginPercent)||marginPercent<0||marginPercent>50)
      throw Error("Margem de proteção inválida.");
    options.marginPercent=marginPercent;
  }
  if(review!==undefined){
    if(!review||typeof review.confirmed!=="boolean"||!Array.isArray(review.gaps))
      throw Error("Revisão de rastreamento inválida.");
    let last=0;
    const gaps=review.gaps.map(({start,end})=>{
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<last||end<=start||end>durationSeconds)
        throw Error("Intervalo de revisão inválido.");
      last=end;
      return {start,end};
    });
    options.review={confirmed:review.confirmed,gaps};
  }
  return options;
}

export function pendingReview(c){
  return !!c.region&&!!(c.review||c.keyframes?.length)&&!c.review?.confirmed;
}

// Apply the same expanded anchors before interpolation in the browser and FFmpeg.
// Never feed this geometry back to the tracker or persist it as a manual edit.
export function coveredMask(clip){
  if(!clip.region||!clip.marginPercent)return clip;
  const m=clip.marginPercent/100;
  function expand(box){
    const {x,y,w,h}=box;
    const ellipse=clip.region.shape==="ellipse";
    const dx=ellipse?Math.max(0,Math.min(w*m,x,100-x-w)):w*m;
    const dy=ellipse?Math.max(0,Math.min(h*m,y,100-y-h)):h*m;
    const left=Math.max(0,x-dx),top=Math.max(0,y-dy);
    return {...box,x:left,y:top,w:Math.min(100,x+w+dx)-left,h:Math.min(100,y+h+dy)-top};
  }
  return {...clip,region:expand(clip.region),keyframes:clip.keyframes?.map(expand)};
}

export function reviewEdit(before,after){
  if(!before?.review||!after.region||!after.review)return after;
  if(before.startSeconds!==after.startSeconds||before.durationSeconds!==after.durationSeconds)
    return {...after,review:{confirmed:false,gaps:[{start:0,end:after.durationSeconds}]}};
  if(!after.review.confirmed)return after;
  const geometry=c=>[c.kind,c.region,c.keyframes,c.marginPercent,c.intensity,c.fadeInSeconds,c.fadeOutSeconds];
  return JSON.stringify(geometry(before))===JSON.stringify(geometry(after))?after:
    {...after,review:{...after.review,confirmed:false}};
}

export function effectWarning(clip){
  if(!clip.region)return [];
  const warnings=[];
  if(pendingReview(clip))warnings.push("Trajetória pendente de revisão");
  if(clip.intensity<100||clip.fadeInSeconds||clip.fadeOutSeconds||clip.region.feather)
    warnings.push("Opacidade, transição ou bordas podem revelar a imagem");
  if(clip.kind==="pixelate"&&(clip.review||clip.keyframes?.length))
    warnings.push("Pixelização pode deixar detalhes reconhecíveis. Para privacidade, prefira cobertura opaca");
  return warnings;
}
