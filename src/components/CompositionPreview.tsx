import {defaultStyle,activeWordRange,wordTimings} from "../../scripts/bej-word-timing.mjs";
import {coveredMask} from "../../scripts/bej-mask-review.mjs";
import {regionAt} from "../../scripts/bej-region-keyframes.mjs";
import {editPose,keyCursor} from "../../scripts/bej-keyframe-edit.mjs";
import {RegionSelector,useMaskPreview,type MaskEditor} from "./RegionMask";
import {slideAt} from "../../scripts/bej-slide.mjs";
import {splitPair} from "../../scripts/bej-split.mjs";
import {GreenKey} from "./GreenKey";
import {previewEffects} from "../../scripts/bej-effects.mjs";
import {elementAlpha,clipColor,clipOpacity} from "../../scripts/bej-transitions.mjs";
import {motionAt} from "../../scripts/bej-motion.mjs";
import {captionRows,safeMargins} from "../../scripts/bej-caption-layout.mjs";
import {useMemo,useLayoutEffect,useRef,useState,type CSSProperties,type ReactNode} from "react";
import type {VideoImageOverlay,VideoProject} from "../services/videoProject";
import {bannerLayout,contrast,highlightedWords,panelLayout,visible,wrapCaption} from "./previewLayout";

type Cue=NonNullable<VideoProject["correctedSubtitles"]>[number];
type Clock={time:number;playing:boolean};
type Panel=ReturnType<typeof panelLayout>["media"];

function Overlay({gain,item,url,time,playing,w,h,panel,alpha,core,mask,paired}:Clock & {
  gain:number;item:VideoImageOverlay;url:string;w:number;h:number;panel:Panel;paired:boolean;mask?:string;alpha:number;core:boolean;
}){
  const [ratio,setRatio]=useState(0);
  const [failed,setFailed]=useState(false);
  const clip=useRef<HTMLVideoElement>(null);
  useLayoutEffect(()=>{
    const v=clip.current;
    return ()=>v?.pause();
  },[]);
  useLayoutEffect(()=>{
    if(clip.current){
      clip.current.volume=gain;
      clip.current.muted=gain===0;
    }
  },[gain]);
  useLayoutEffect(()=>{
    const v=clip.current;
    if(!v||!ratio||!Number.isFinite(v.duration)||!v.duration)return;
    const target=item.scene?(time<item.startSeconds+item.scene.offset?0:Math.max(0,Math.min(v.duration,item.scene.seconds)-.001)):Math.max(0,time-item.startSeconds)%v.duration;
    if(item.scene){
      v.pause();
      if(Math.abs(v.currentTime-target)>.0001)v.currentTime=target;
      return;
    }
    if(!playing)v.pause();
    if(Math.abs(v.currentTime-target)>(playing ? .10 : .001))v.currentTime=target;
    if(playing&&v.paused)void v.play().catch(e=>{if(e.name!=="AbortError")setFailed(true);});
  },[time,playing,ratio,item.startSeconds,item.scene]);
  if(failed)return <div className="fc-media-error">Mídia indisponível na prévia · {item.filename}</div>;
  let style:CSSProperties;
  const horizontal=w>h;
  const free=item.layout==="element";
  if(item.slide){
    const rect=slideAt(item,w,h,time,ratio);
    style={width:rect.width,height:rect.height,left:rect.left,top:rect.top,objectFit:item.slide.mediaScale===undefined?"cover":"contain",opacity:item.slide.opacity/100};
    mask=rect.mask;
  }else if(item.layout==="split"){
    style={...panel,objectFit:horizontal&&!paired?"contain":"cover",background:"black"};
  }else{
    const target=free?w*.2*(item.elementScale??100)/100:w*item.widthPercent/100;
    const width=Math.min(Math.round(target/2)*2,horizontal&&!free&&ratio?h*ratio:Infinity);
    const height=ratio?width/ratio:0;
    const place=(size:number,limit:number,pct=50)=>Math.max(0,Math.min(limit-size,limit*pct/100-size/2));
    style={width,height,opacity:free?(item.elementOpacity??100)/100:1,
      left:free?place(width,w,item.elementX):(w-width)/2,
      top:free?place(height,h,item.elementY):item.position==="top"?80:item.position==="bottom"?h-height-100:(h-height)/2};
  }
  const fx=motionAt(item,time);
  const frame:CSSProperties={position:"absolute",overflow:"hidden",width:style.width,height:style.height,
    top:style.top,left:style.left,maskImage:mask,WebkitMaskImage:mask,opacity:fx.alpha*alpha};
  style={...style,left:0,top:0,transform:"scale("+fx.scale+")",transformOrigin:fx.x+"% "+fx.y+"%"};
  const blur=!item.slide&&!free&&item.layout!=="split"&&item.widthPercent<100&&item.blurBackground!==false?(item.blurIntensity??65):0;
  return <>
    {core&&blur>0&&<div style={{position:"absolute",inset:0,backdropFilter:"blur("+blur*14/65+"px)"}}/>}
    <div style={frame}>
    <GreenKey enabled={item.chromaKey}>
    {/\.(mov|mp4|webm)$/i.test(item.filename)?
      <video className="fc-overlay" ref={clip} style={style} src={url} playsInline loop preload="auto"
        onLoadedMetadata={e=>setRatio(e.currentTarget.videoWidth/e.currentTarget.videoHeight)} onError={()=>setFailed(true)}/>:
      <img className="fc-overlay" style={style} alt="" src={url}
        onLoad={e=>setRatio(e.currentTarget.naturalWidth/e.currentTarget.naturalHeight)} onError={()=>setFailed(true)}/>}
    </GreenKey>
    </div>
  </>;
}

// Each render owns its cursor. A wrapped chunk gets one marker per line.
function wordMarker(range:ReturnType<typeof activeWordRange>,cue:Cue,highlight?:Set<number>){
  if(!range)return undefined;
  const style=cue.highlightStyle??defaultStyle;
  let offset=0;
  return (parts:[number,string][])=>{
    const out:ReactNode[]=[];
    let active="";
    function flush(){
      if(!active)return;
      out.push(<span key={"active"+out.length} data-active-word="" style={{
        font:"inherit",color:style.color,WebkitTextStroke:"0",textShadow:"none",
        fontSize:style.scale+"%",textDecoration:style.kind==="underline"?"underline":undefined,
        ...(style.kind==="marker"?{
          backgroundColor:style.background+Math.round(255*style.opacity/100).toString(16).padStart(2,"0"),
          borderRadius:style.radius,paddingBlock:2
        }:{})
      }}>{active}</span>);
      active="";
    }
    parts.forEach(([index,word],j)=>{
      const from=Math.max(0,range.from-offset);
      const to=Math.min(word.length,range.to-offset);
      offset+=word.length;
      const plain=(value:string)=>{
        if(value)out.push(!cue.reverseStyle&&highlight?.has(index)?
          <mark key={out.length} style={{background:"none",color:"#ffd700"}}>{value}</mark>:value);
      };
      if(to<=from||from>0)flush();
      if(j&&!active)out.push(" ");
      if(to<=from){plain(word);return;}
      plain(word.slice(0,from));
      active+=(active?" ":"")+word.slice(from,to);
      if(to<word.length){flush();plain(word.slice(to));}
    });
    flush();
    return out;
  };
}

function Caption({cue,opacity,margin,secondary=false,highlight,range}:{range?:ReturnType<typeof activeWordRange>;cue:Cue;opacity:number;margin:number;secondary?:boolean;highlight?:Set<number>}){
  const marker=wordMarker(range,cue,highlight);
  const both=!!cue.simultaneousText;
  const bg=secondary?"#ffd700":cue.reverseBackgroundColor??"#000000";
  const text=secondary?cue.simultaneousText:wrapCaption(cue.uppercase?cue.text.toUpperCase():cue.text);
  let wordIndex=0;
  const content=marker&&text?text.split("\n").map((line,i)=>
    <span key={i}>{i>0?"\n":""}{marker(line.split(" ").map(word=>[wordIndex++,word]))}</span>
  ):secondary||cue.reverseStyle||!highlight?text:text?.split(/(\s+)/).map((word,i)=>
    highlight.has(i/2)?<mark key={i} style={{background:"none",color:"#ffd700"}}>{word}</mark>:word);
  const y=cue.position==="top"?(secondary?410:270):cue.position==="center"?(secondary?1070:both?850:960):
    1920-margin-(secondary?120:both?230:0);
  const offset=cue.position==="top"?0:cue.position==="center"?-50:-100;
  return <div className="fc-caption" style={{opacity,top:y,transform:"translate(-50%,"+offset+"%)",
    fontSize:.88*(secondary?46:cue.fontSize??52),color:cue.reverseStyle?contrast(bg):secondary?"#ffd700":"white",
    background:cue.reverseStyle?bg:undefined,padding:cue.reverseStyle?12:0,
    WebkitTextStroke:cue.reverseStyle?undefined:"8px black"}}>{content}</div>;
}

export function CompositionPreview({editor,insert,scenePlayer,audioGain=1,duration,children,project,time,playing,enabled,simulateEffects,simulateTransitions,guides,base,horizontal,onToggle}:Clock & {
  editor?:MaskEditor;insert?:VideoImageOverlay;scenePlayer?:ReactNode;audioGain?:number;duration:number;onToggle:()=>void;children:ReactNode;project:Partial<VideoProject>;enabled:boolean;simulateEffects:boolean;simulateTransitions:boolean;guides:boolean;base:string;horizontal:boolean;
}){
  const box=useRef<HTMLDivElement>(null);
  const [scale,setScale]=useState(0);
  const w=horizontal?1920:1080,h=horizontal?1080:1920;
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setScale(Math.min(entry.contentRect.width/w,entry.contentRect.height/h)));
    observer.observe(box.current!);
    return ()=>observer.disconnect();
  },[w,h]);
  const alpha=(item:Parameters<typeof elementAlpha>[0])=>elementAlpha(item,time,duration,simulateTransitions);
  const visibleItems=(project.imageOverlays??[]).map(item=>item.scene&&!item.scene.hold&&time>=item.startSeconds+item.scene.offset
    ? {...item,timelineEnabled:false}:item);
  const layers=enabled?visibleItems.map((item,id)=>({item,id,core:visible(time,item.startSeconds,item.startSeconds+item.durationSeconds)}))
    .filter(({item})=>item.timelineEnabled!==false&&alpha(item)>0):[];
  const pair=enabled?splitPair(visibleItems,horizontal,time):undefined;
  const split=layers.map(({item,core})=>core?item.layout:undefined).lastIndexOf("split");
  const {presenter,media:scenePanel}=panelLayout(horizontal,insert??layers[split]?.item);
  const zoom=!insert&&enabled&&project.zoomClips?.find(z=>visible(time,z.startSeconds,z.startSeconds+z.durationSeconds));
  const camera=zoom?motionAt(zoom,time):undefined;
  const push=layers.slice(split+1).reduce((offset,{item,core})=>{
    if(core&&item.slide?.push&&item.slide.mode==="return"){
      const {dx,dy}=slideAt(item,w,h,time);
      offset.x+=dx;
      offset.y+=dy;
    }
    return offset;
  },{x:0,y:0});
  const hide=layers.some(({item,core})=>core&&!item.slide&&item.layout!=="split"&&item.layout!=="element");
  const indexed=useMemo(()=>{
    const all=project.correctedSubtitles??[];
    const selected=highlightedWords(all,project.script??"");
    return all.map((cue,id)=>({cue,highlight:selected.get(id),timings:cue.visible!==false&&cue.wordHighlight?wordTimings(cue):undefined}));
  },[project.correctedSubtitles,project.script]);
  const cues=enabled&&!hide?indexed.filter(({cue})=>cue.visible!==false&&alpha(cue)>0):[];
  const area=project.subtitleSafeArea;
  const safe=!horizontal&&area&&area.preset!=="legacy"?area:undefined;
  const margins=safeMargins(safe);
  const bottom=horizontal?10:area?.bottomPercent??28;
  const margin=horizontal||!area||area.preset==="legacy"?245:Math.round(19.2*bottom);
  const effects=!insert&&enabled&&simulateEffects?project.visualEffects:undefined;
  const poses=effects?.map(coveredMask).map(c=>{
    if(!c.region||!c.keyframes?.length)return c;
    if(playing)return {...c,region:regionAt(c.region,c.keyframes,time-c.startSeconds)};
    const pose=editPose(c,time);
    // Show an anchor exactly at the exclusive out point while editing.
    if(keyCursor(c,time).current?.time===c.durationSeconds)
      return {...pose,durationSeconds:c.durationSeconds+.001};
    return pose;
  });
  const mask=useMaskPreview(poses,time,horizontal);
  const start=project.usagePatternStart??0;
  return <div className="fc-monitor" ref={box} onClick={onToggle}>
    <div className="fc-stage" style={{width:w,height:h,transform:"translate(-50%,-50%) scale("+scale+")"}}>
      {mask.defs}
      <div data-effect-scope="frame" style={{position:"absolute",inset:0,filter:[previewEffects(effects,"frame",time),mask.filter].filter(Boolean).join(" ")||undefined}}>
      <div data-effect-scope="media" style={{position:"absolute",inset:0,filter:previewEffects(effects,"media",time)}}>
      <div className="fc-presenter" data-effect-scope="recording" style={{...presenter,translate:push.x||push.y?push.x+"px "+push.y+"px":undefined,filter:previewEffects(effects,"recording",time),overflow:"hidden",background:"black"}} data-split={split>=0}>
        <div style={{width:"100%",height:"100%",transform:camera?"scale("+camera.scale+")":undefined,
          transformOrigin:camera?camera.x+"% "+camera.y+"%":undefined}}>{children}</div>
      </div>
      {insert&&<div style={{...scenePanel,position:"absolute",overflow:"hidden",background:"black"}}>
        {scenePlayer}
      </div>}
      {!insert&&layers.map(({item,id,core},index)=>{
        const gain=core&&!item.scene&&item.audioMuted===false?audioGain*(item.audioVolume??100)/100:0;
        const rear=id===pair?.back,face=id===pair?.front;
        const hidden=index<split&&!rear;
        if(hidden&&!gain)return null;
        return <div key={id+":"+item.filename} style={{display:hidden?"none":"contents"}}>
        <Overlay gain={gain} item={item} url={base+encodeURIComponent(item.filename)}
          time={time} playing={playing} w={w} h={h} core={core} alpha={alpha(item)} paired={face||rear} mask={face?pair?.mask:undefined}
          panel={pair&&rear?pair.rear:pair&&face?pair.face:panelLayout(horizontal,item.layout==="split"?item:undefined).media}/></div>;})}
      </div>
      {!insert&&enabled&&<div className="fc-ass" style={{left:(w-1080*h/1920)/2,transform:"scale("+h/1920+")"}}>
        {safe?cues.flatMap(({cue,highlight,timings},i)=>{
          const marker=wordMarker(activeWordRange(cue,timings,time),cue,highlight);
          return captionRows(cue,safe).map(({x,y,parts,size,secondary},line)=>{
          const bg=secondary?"#ffd700":cue.reverseBackgroundColor??"#000000";
          return <div className="fc-caption" key={i+"-"+line} style={{opacity:alpha(cue),left:x,top:y,transform:"translate(-50%,-50%)",
            fontSize:.88*size,color:cue.reverseStyle?contrast(bg):secondary?"#ffd700":"white",
            background:cue.reverseStyle?bg:undefined,padding:cue.reverseStyle?12:0,
            WebkitTextStroke:cue.reverseStyle?undefined:"8px black"}}>
            {!secondary&&marker?marker(parts):parts.map(([index,word],j)=><span key={j} style={{color:!secondary&&!cue.reverseStyle&&highlight?.has(index)?"#ffd700":undefined}}>{j?" ":""}{word}</span>)}
          </div>;
        });}):<>
        {cues.map(({cue,highlight,timings},i)=><Caption range={activeWordRange(cue,timings,time)} opacity={alpha(cue)} key={i} highlight={highlight} cue={cue} margin={margin}/>)}
        {cues.map(({cue},i)=>cue.simultaneousText&&<Caption opacity={alpha(cue)} key={i} cue={cue} margin={margin} secondary/>)}
        </>}
        {project.usagePattern?.trim()&&visible(time,start,start+(project.usagePatternDuration??5))&&
          <div className="fc-pattern">{project.usagePattern.replace(/[{}\\]/g,"").split("\n").slice(0,3).join("\n")}</div>}
      </div>}
      {!insert&&enabled&&project.questionBoxes?.map(box=>{
        if(!visible(time,box.startSeconds,box.endSeconds))return null;
        const width=w*box.widthPercent/100,height=h*box.heightPercent/100;
        const left=Math.max(0,Math.min(w-width,w*box.xPercent/100-width/2));
        const top=Math.max(0,Math.min(h-height,h*box.yPercent/100-height/2));
        const fade=Math.min((box.fadeMs??0)/1000,(box.endSeconds-box.startSeconds)/2);
        const opacity=fade>0?Math.min(1,(time-box.startSeconds)/fade,(box.endSeconds-time)/fade):1;
        const position=box.titleVerticalAlign??"top";
        const bandHeight=Math.max(10,Math.min(80,box.titleBandHeightPercent??25));
        return <div key={box.id} data-question-box={box.id} style={{
          position:"absolute",left,top,width,height,boxSizing:"border-box",overflow:"hidden",
          background:box.backgroundColor,border:box.borderWidth+"px solid "+box.borderColor,
          borderRadius:box.radius,opacity:Math.max(0,opacity)*box.opacity/100,
          display:"flex",flexDirection:"column",textAlign:box.align,
          pointerEvents:"none",color:box.textColor
        }}>
          <div style={{
            order:position==="bottom"?2:0,flexShrink:0,boxSizing:"border-box",
            minHeight:height*bandHeight/100,display:"flex",alignItems:"center",
            justifyContent:box.align==="left"?"flex-start":box.align==="right"?"flex-end":"center",
            background:box.titleBackgroundColor??box.backgroundColor,color:box.titleColor,
            fontSize:box.titleSize,fontWeight:700,lineHeight:1.2,padding:"0 "+box.padding+"px",
            overflowWrap:"anywhere",whiteSpace:"pre-wrap"
          }}>{box.title}</div>
          <div style={{
            order:1,flex:"1 1 auto",minHeight:0,overflow:"hidden",boxSizing:"border-box",
            padding:box.padding,fontSize:box.textSize,lineHeight:1.25,whiteSpace:"pre-wrap",
            overflowWrap:"anywhere",display:"flex",flexDirection:"column",
            justifyContent:position==="middle"?"center":"flex-start"
          }}>{box.text}</div>
        </div>;
      })}
      {!insert&&enabled&&project.textOverlays?.map((v,i)=>alpha(v)>0&&
        <div key={i} className="fc-banner" style={{...bannerLayout(v,w,h,bottom,time),
          ...(v.transitions?.in?.scope==="element"||v.transitions?.out?.scope==="element"?{opacity:alpha(v)}:{}),color:v.textColor,
          background:v.backgroundColor}}>{v.text.replace(/[{}\\]/g,"")}</div>)}
      {!insert&&enabled&&simulateTransitions&&project.transitionClips?.map((clip,i)=>{
        const opacity=clipOpacity(clip,time);
        return opacity>0?<div key={i} data-transition-layer={i} aria-hidden="true"
          style={{position:"absolute",inset:0,background:clipColor(clip),opacity,pointerEvents:"none"}}/>:null;
      })}
      </div>
      {mask.covers}
      {editor&&effects&&!playing&&keyCursor(editor.clip,time).inside&&
        <RegionSelector {...editor}/>}
      {guides&&enabled&&<div className="fc-guides" style={safe?{left:margins.leftPercent+"%",right:margins.rightPercent+"%",top:margins.topPercent+"%",bottom:bottom+"%"}:{bottom:bottom+"%"}}/>}
    </div>
  </div>;
}
