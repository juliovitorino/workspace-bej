import {capturePosition,restorePosition,paragraphPosition} from "./readingPosition";
import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {useTeleprompter} from "./useTeleprompter";
import {defaults,TeleprompterSettings,type Change} from "./TeleprompterSettings";
import {TeleprompterControls} from "./TeleprompterControls";
import "./teleprompter.css";

export interface ReadingParagraph {id:string; text:string; translation?:string}
export interface TeleprompterProps {
  paragraphs: readonly ReadingParagraph[];
  onClose: ()=>void;
  background?: ReactNode;
  title?: string;
}

export function TeleprompterReader({paragraphs,onClose,background,title="Teleprompter"}:TeleprompterProps){
  const reader=useTeleprompter();
  const dialog=useRef<HTMLDialogElement>(null);
  const viewport=useRef<HTMLDivElement|null>(null);
  const bind=useCallback((node:HTMLDivElement|null)=>{
    viewport.current=node;
    reader.viewportRef(node);
  },[reader.viewportRef]);
  const [prefs,setPrefs]=useState(defaults);
  const [settings,setSettings]=useState(false);
  const [hidden,setHidden]=useState(false);
  const [full,setFull]=useState(false);
  const [activity,setActivity]=useState(0);
  const reveal=()=>{setHidden(false);setActivity(n=>n+1);};
  const [height,setHeight]=useState(0);
  const anchor=useRef<{index:number;fraction:number}|null>(null);
  const guide=height*prefs.line/100;
  const playing=reader.state==="playing";
  useLayoutEffect(()=>{
    const modal=dialog.current!, view=viewport.current!;
    modal.showModal();
    const measure=()=>setHeight(view.clientHeight);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(view);
    const sync=()=>setFull(document.fullscreenElement===modal);
    document.addEventListener("fullscreenchange",sync);
    return ()=>{
      observer.disconnect();
      document.removeEventListener("fullscreenchange",sync);
      if(document.fullscreenElement===modal) void document.exitFullscreen().catch(()=>{});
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
  const change:Change=patch=>{
    anchor.current=capturePosition(rows(),viewport.current!.scrollTop);
    setPrefs(old=>({...old,...patch}));
  };
  useLayoutEffect(()=>{
    const saved=anchor.current;
    if(!saved)return;
    anchor.current=null;
    const target=restorePosition(rows(),saved);
    if(target!==undefined)reader.seek(target);
  },[prefs,guide,reader.seek]);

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
    const modal=dialog.current!;
    try {
      if(document.fullscreenElement===modal)await document.exitFullscreen();
      else if(full)setFull(false);
      else await modal.requestFullscreen();
    }catch{setFull(true);}
  }
  function close(){reader.pause();onClose();}
  return <dialog ref={dialog} className={"tp-reader"+(full?" tp-full":"")} aria-label={title}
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
        {paragraphs.map(p=><div key={p.id} className="tp-row">
          <span>{p.text}</span>{p.translation&&<span>{p.translation}</span>}
        </div>)}
      </div>
    </div>
    {prefs.guide&&<div className="tp-guide" aria-hidden="true" style={{top:guide,height:prefs.font*prefs.spacing}}/>}
    {hidden?<button type="button" className="tp-reveal" onClick={reveal}>Mostrar controles</button>:<>
      <header className="tp-header">
        <strong>{title}</strong>
        <button type="button" onClick={fullscreen}>{full?"Restaurar":"Tela cheia"}</button>
        <button type="button" onClick={close}>Fechar</button>
      </header>
      <TeleprompterControls reader={reader} font={prefs.font} change={change} toggle={toggle}
        jump={jump} hide={()=>{setSettings(false);setHidden(true);}} settings={()=>setSettings(!settings)}
        open={settings} empty={!paragraphs.length}/>
    </>}
    {settings&&<TeleprompterSettings value={prefs} speed={reader.speed} change={change}
      setSpeed={reader.setSpeed} close={()=>setSettings(false)}/>}
  </dialog>;
}
