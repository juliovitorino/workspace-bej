import type {VideoTextOverlay,VideoImageOverlay} from "../services/videoProject";

export const visible=(t:number,start:number,end:number)=>start<=t&&t<end;

export function panelLayout(horizontal:boolean,item?:VideoImageOverlay){
  const w=horizontal?1920:1080,h=horizontal?1080:1920;
  const full={left:0,top:0,width:w,height:h};
  if(!item)return {presenter:full,media:full};
  const size=2*Math.round(1920*(item.splitPercent??50)/200);
  if(horizontal){
    const right=item.splitPosition==="right";
    return {presenter:{...full,left:right?0:size,width:w-size},media:{...full,left:right?w-size:0,width:size}};
  }
  const top=item.splitPosition==="top";
  return {presenter:{...full,top:top?size:0,height:h-size},media:{...full,top:top?0:h-size,height:size}};
}

// Match writeTextOverlaysAss: coordinates are relative to the protected rectangle.
export function bannerLayout(v:VideoTextOverlay,w:number,h:number,bottom:number,time:number){
  const xMin=w*.10,xMax=w*.88,yMin=h*.12,yMax=h*(1-bottom/100);
  const maxWidth=xMax-xMin-32,maxHeight=yMax-yMin-32;
  const lines=v.text.split("\n");
  const measured=Math.max(1,...lines.map(line=>[...line].reduce((sum,ch)=>
    sum+(ch===" " ? .35 : /[ilI.,'!]/.test(ch) ? .32 : /[MW@]/.test(ch) ? .9 : .62),0)));
  const fontSize=Math.max(10,Math.min(v.fontSize,Math.floor(maxWidth/measured),Math.floor(maxHeight/(lines.length*1.35))));
  const width=Math.min(maxWidth,measured*fontSize+24),height=lines.length*fontSize*1.35+24;
  const center=(min:number,max:number,size:number,pct:number)=>
    Math.round(Math.max(min+size/2,Math.min(max-size/2,min+(max-min)*pct/100)));
  const fade=Math.min(v.fadeMs??0,Math.floor((v.endSeconds-v.startSeconds)*500));
  const opacity=fade?Math.max(0,Math.min(1,1000*Math.min(time-v.startSeconds,v.endSeconds-time)/fade)):1;
  return {fontSize,opacity,left:center(xMin,xMax,width,v.xPercent),top:center(yMin,yMax,height,v.yPercent)};
}

export function contrast(hex:string){
  const luminance=[.2126,.7152,.0722].reduce((sum,weight,i)=>{
    const v=parseInt(hex.slice(1+2*i,3+2*i),16)/255;
    return sum+weight*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  },0);
  return luminance>.179?"black":"white";
}

export function wrapCaption(text:string){
  const words=text.trim().split(/\s+/);
  const clean=words.join(" ");
  if(clean.length<=34||words.length<2)return clean;
  let best=1,length=0,distance=Infinity;
  for(let i=1;i<words.length;i++){
    length+=words[i-1].length+(i>1?1:0);
    const delta=Math.abs(clean.length-1-2*length);
    if(delta<distance){best=i;distance=delta;}
  }
  return words.slice(0,best).join(" ")+"\n"+words.slice(best).join(" ");
}

// Mirror the caption writer's word matching, including phrases across cue boundaries.
export function highlightedWords(cues:{text:string}[],script:string){
  const selected=new Map<number,Set<number>>();
  const norm=(s:string)=>s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu,"");
  const targets=new Map<string,string[][]>();
  for(const m of script.matchAll(/(?<!\*)\*([^*\n]+)\*(?!\*)/g)){
    const words=m[1].split(/\s+/).map(norm).filter(Boolean);
    if(!words.length)continue;
    const group=targets.get(words[0])??[];
    group.push(words);
    targets.set(words[0],group);
  }
  if(!targets.size)return selected;
  const spoken=cues.flatMap((cue,id)=>cue.text.trim().split(/\s+/)
    .map((word,index)=>({id,index,word:norm(word)})).filter(token=>token.word));
  spoken.forEach(({word},i)=>{
    for(const phrase of targets.get(word)??[]){
      if(!phrase.every((token,j)=>spoken[i+j]?.word===token))continue;
      phrase.forEach((_,j)=>{
        const {id,index}=spoken[i+j];
        if(!selected.has(id))selected.set(id,new Set());
        selected.get(id)!.add(index);
      });
    }
  });
  return selected;
}
