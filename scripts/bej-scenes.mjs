// Scene anchors live on the original clock. Only the finished movie gains time.
export const sceneSpeeds=[.5,.75,1,1.25,1.5,2];
export const maxPlays=5;
export function sceneDuration(scene){
  return scene.seconds*(scene.plays??1)/(scene.speed??1);
}

export function sceneFields(item){
  if(item.scene===undefined)return {};
  const s=item.scene;
  if(!s || item.layout!=="split" || !/\.(mp4|mov|webm)$/i.test(item.filename) ||
     !Number.isFinite(s.offset)||s.offset<0||s.offset>item.durationSeconds||
     !Number.isFinite(s.seconds)||s.seconds<.1||s.seconds>600||
     typeof s.hold!=="boolean")throw Error("Cena comentada inválida. Confira o ponto de inserção e a duração.");
  if(s.speed!==undefined&&!sceneSpeeds.includes(s.speed)||
     s.plays!==undefined&&(!Number.isInteger(s.plays)||s.plays<1||s.plays>maxPlays))
    throw Error("Velocidade ou número de reproduções inválido.");
  return {scene:{offset:s.offset,seconds:s.seconds,hold:s.hold,
    ...(s.speed!==undefined?{speed:s.speed}:{}),...(s.plays!==undefined?{plays:s.plays}:{})}};
}

export function scenePlan(items=[]){
  return items.flatMap((item,index)=>item.timelineEnabled===false||!item.scene?[]:
    [{index,at:item.startSeconds+item.scene.offset,seconds:sceneDuration(item.scene)}]).sort((a,b)=>a.at-b.at);
}

export function sceneTime(t,removed,scenes){
  return t-removed.reduce((sum,r)=>sum+Math.max(0,Math.min(t,r.end)-r.start),0)
    +scenes.reduce((sum,s)=>sum+(s.at<t?s.seconds:0),0);
}

// A mark made on the recording must never cut an inserted example.
export function sceneMarks(marks,removed,scenes){
  return marks.flatMap(mark=>{
    const points=[mark.start,...scenes.map(s=>s.at).filter(t=>t>mark.start&&t<mark.end),mark.end];
    return points.slice(1).map((end,i)=>({
      start:sceneTime(points[i],removed,scenes)+scenes.filter(s=>s.at===points[i]).reduce((n,s)=>n+s.seconds,0),
      end:sceneTime(end,removed,scenes)
    })).filter(r=>r.end>r.start);
  });
}
