import {capturePosition,restorePosition,paragraphPosition} from "./readingPosition";
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {useTeleprompter} from "./useTeleprompter";
import {TeleprompterSettings,type Change} from "./TeleprompterSettings";
import {TeleprompterControls} from "./TeleprompterControls";
import "./teleprompter.css";

import type {ReaderFormat, ReaderProfile} from "./preferences";
import {useReaderPreferences} from "./useReaderPreferences";
import {normalizeSpeed,speedLimits} from "./teleprompter";
export interface ReadingParagraph {id:string; text:string; translation?:string}
export interface TeleprompterProps {
  profile?: ReaderProfile;
  format?: ReaderFormat;
  paragraphs: readonly ReadingParagraph[];
  onClose: ()=>void;
  background?: ReactNode;
  renderClock?: (playing: boolean) => ReactNode;
  onPlayingChange?: (playing: boolean) => void;
  title?: string;
  languages?: Record<"left" | "right", {code: string; label: string}>;
}

export function TeleprompterReader(props: TeleprompterProps) {
  return <ReaderSession key={props.profile ?? "demo"} {...props}/>;
}

function ReaderSession({profile="demo",format,paragraphs,onClose,background,renderClock,onPlayingChange,languages,title="Teleprompter"}:TeleprompterProps){
  const preferences=useReaderPreferences(profile,speedLimits.initial,{format});
  const {settings:prefs,mode,speed}=preferences.value;
  const engine=useTeleprompter(speed);
  useLayoutEffect(()=>{engine.setSpeed(speed);},[speed,engine.setSpeed]);
  const reader={...engine,speed,
    setSpeed:(value:number)=>preferences.update({speed:normalizeSpeed(value)}),
    adjustSpeed:(direction:1|-1,quick=false)=>preferences.update({
      speed:normalizeSpeed(speed+direction*(quick?speedLimits.quick:speedLimits.fine))
    })
  };
  const dialog=useRef<HTMLDialogElement>(null);
  const viewport=useRef<HTMLDivElement|null>(null);
  const bind=useCallback((node:HTMLDivElement|null)=>{
    viewport.current=node;
    reader.viewportRef(node);
  },[reader.viewportRef]);
  const bilingual=paragraphs.some(p=>p.translation?.trim());
  const display=bilingual?mode:"both";
  const [settings,setSettings]=useState(false);
  const [hidden,setHidden]=useState(false);
  const [full,setFull]=useState(false);
  const [nativeAvailable,setNativeAvailable]=useState(false);
  const ownsFullscreen=useRef(false);
  const [activity,setActivity]=useState(0);
  const reveal=()=>{setHidden(false);setActivity(n=>n+1);};
  const [height,setHeight]=useState(0);
  const anchor=useRef<{index:number;fraction:number}|null>(null);
  const guide=height*prefs.line/100;
  const playing=reader.state==="playing";
  useEffect(()=>{onPlayingChange?.(playing);},[playing,onPlayingChange]);
  useEffect(()=>{
    if(!playing || !navigator.wakeLock) return;
    let cancelled=false;
    let lock: WakeLockSentinel | undefined;
    void navigator.wakeLock.request("screen").then(result=>{
      if(cancelled) return result.release();
      lock=result;
    }).catch(()=>{ /* Reading also works without screen wake lock. */ });
    return ()=>{
      cancelled=true;
      void lock?.release().catch(()=>{});
    };
  },[playing]);
  useLayoutEffect(()=>{
    const modal=dialog.current!, view=viewport.current!;
    modal.showModal();
    const measure=()=>setHeight(view.clientHeight);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(view);
    // A modal dialog cannot itself be a fullscreen target.
    const sync=()=>{
      if(!document.fullscreenElement)ownsFullscreen.current=false;
      setFull(ownsFullscreen.current && document.fullscreenElement===document.documentElement);
      setNativeAvailable(Boolean(document.fullscreenEnabled && (!document.fullscreenElement || ownsFullscreen.current)));
    };
    sync();
    document.addEventListener("fullscreenchange",sync);
    return ()=>{
      observer.disconnect();
      document.removeEventListener("fullscreenchange",sync);
      if(ownsFullscreen.current && document.fullscreenElement===document.documentElement) void document.exitFullscreen().catch(()=>{});
      modal.close();
    };
  },[]);
  useEffect(()=>{
    if(!prefs.autoHide||!playing||settings||hidden)return;
    const id=setTimeout(()=>setHidden(true),4000);
    return ()=>clearTimeout(id);
  },[activity,playing,settings,hidden,prefs.autoHide]);
  useEffect(()=>{if(!playing)setHidden(false);},[playing]);

  // Use one coordinate system for both columns and preserve the active paragraph on reflow.
  function rows(){
    return Array.from(viewport.current!.querySelectorAll<HTMLElement>(".tp-row"));
  }
  function rememberPosition(){
    const list=rows();
    const saved=capturePosition(list,viewport.current!.scrollTop);
    anchor.current=saved?{...saved,index:Number(list[saved.index].dataset.index)}:null;
  }
  const change:Change=patch=>{
    rememberPosition();
    preferences.change(patch);
  };
  useLayoutEffect(()=>{
    const saved=anchor.current;
    if(!saved)return;
    anchor.current=null;
    const list=rows();
    const next=list.findIndex(row=>Number(row.dataset.index)>=saved.index);
    const index=next<0?list.length-1:next;
    const fraction=Number(list[index]?.dataset.index)===saved.index?saved.fraction:0;
    const target=restorePosition(list,{index,fraction});
    if(target!==undefined)reader.seek(target);
  },[prefs,guide,display,reader.seek]);

  function jump(direction:1|-1){
    const target=paragraphPosition(rows(),viewport.current!.scrollTop,direction);
    if(target!==undefined)reader.seek(target);
  }
  function toggle(){
    if(!paragraphs.length)return;
    if(playing)return reader.pause();
    if(reader.state==="ended")reader.reset();
    reader.play();
  }
  async function fullscreen(){
    try {
      if(full) {
        await document.exitFullscreen();
      } else {
        ownsFullscreen.current=true;
        await document.documentElement.requestFullscreen();
        if(!dialog.current && document.fullscreenElement===document.documentElement)
          await document.exitFullscreen();
      }
    } catch {
      if(!document.fullscreenElement){
        ownsFullscreen.current=false;
        setNativeAvailable(false);
      }
    }
  }
  function close(){reader.pause();onClose();}
  return <dialog ref={dialog} className="tp-reader" aria-label={title}
    onCancel={e=>{e.preventDefault();if(settings)setSettings(false);else close();}}
    onPointerDown={()=>setActivity(n=>n+1)}
    onKeyDown={e=>{
      reveal();
      if(e.target!==viewport.current&&e.target!==dialog.current)return;
      if(e.key===" "){e.preventDefault();toggle();}
      if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();jump(e.key==="ArrowDown"?1:-1);}
    }}>
    <div className="tp-background">{background}</div>
    <div className="tp-view" ref={bind} tabIndex={0} aria-label="Texto para leitura"
      onClick={()=>hidden&&reveal()}
      style={{backgroundColor:prefs.paper+Math.round(prefs.opacity*2.55).toString(16).padStart(2,"0"),
        color:prefs.ink,fontSize:prefs.font,lineHeight:prefs.spacing,textAlign:prefs.align,
        paddingInline:prefs.margin,paddingTop:guide,paddingBottom:Math.max(0,height-guide-prefs.font*prefs.spacing*0.5)}}>
      <div className="tp-copy" style={{width:prefs.width+"%"}}>
        {paragraphs.length===0&&"Nenhum texto para leitura."}
        {paragraphs.map((p,index)=>display==="right"&&!p.translation?.trim()?null:
          <div key={display+":"+p.id} data-index={index} className="tp-row">
          {(display==="left"||display==="both")&&<span lang={languages?.left.code}>{p.text}</span>}
          {(display==="right"||display==="both")&&p.translation?.trim()&&<span lang={languages?.right.code}>{p.translation}</span>}
        </div>)}
      </div>
    </div>
    {prefs.guide&&<div className="tp-guide" aria-hidden="true" style={{top:guide,height:prefs.font*prefs.spacing}}/>}
    <header className="tp-header" hidden={hidden}>
        {renderClock&&<div className="tp-clock">{renderClock(playing)}</div>}
        <strong>{title}</strong>
        {bilingual&&<div className="tp-languages" role="group" aria-label="Texto exibido">
          {(["left","right","both"] as const).map(side=>
            <button key={side} type="button" aria-pressed={display===side}
              onClick={()=>{
                if(side!==display){rememberPosition();preferences.update({mode:side});}
                reveal();
              }}>
              {side==="both"?"Ambos":languages?.[side].label??(side==="left"?"Esquerda":"Direita")}
            </button>
          )}
        </div>}
        {nativeAvailable&&<button type="button" onClick={fullscreen}>{full?"Restaurar":"Tela cheia"}</button>}
        <button type="button" onClick={close}>Fechar</button>
    </header>
    {hidden?<button type="button" className="tp-reveal" onClick={reveal}>Mostrar controles</button>:
      <TeleprompterControls reader={reader} font={prefs.font} change={change} toggle={toggle}
        jump={jump} hide={()=>{setSettings(false);setHidden(true);}} settings={()=>setSettings(!settings)}
        open={settings} empty={!paragraphs.length}/>
    }
    {settings&&<TeleprompterSettings format={preferences.format} value={prefs} speed={reader.speed} change={change}
      saveFailed={preferences.saveFailed}
      reset={()=>{rememberPosition();preferences.reset();}}
      setSpeed={reader.setSpeed} close={()=>setSettings(false)}/>}
  </dialog>;
}
