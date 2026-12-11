import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PresentationStudyClock } from "../../components/PresentationStudyClock";
import { speakStudyAudio, cancelStudyAudio } from "../study/studyAudio";

export type FirstStepsPresentationCard = { id: string; source: string; target: string };
type Props = { cards: FirstStepsPresentationCard[]; sourceLanguage: string; targetLanguage: string; onClose: () => void };
const duration = 10;
const translations: Record<string, {close:string;previous:string;next:string;pause:string;resume:string;listen:string;complete:string;restart:string;source:string;target:string}> = {
 "pt-BR":{close:"Sair",previous:"Anterior",next:"Próximo",pause:"Pausar",resume:"Continuar",listen:"Ouvir",complete:"Apresentação concluída",restart:"Recomeçar",source:"Origem",target:"Estudado"},
 "en-US":{close:"Exit",previous:"Previous",next:"Next",pause:"Pause",resume:"Resume",listen:"Listen",complete:"Presentation complete",restart:"Restart",source:"Source",target:"Learning"},
 "es-ES":{close:"Salir",previous:"Anterior",next:"Siguiente",pause:"Pausar",resume:"Continuar",listen:"Escuchar",complete:"Presentación completada",restart:"Reiniciar",source:"Origen",target:"Estudiado"},
 "fr-FR":{close:"Quitter",previous:"Précédent",next:"Suivant",pause:"Pause",resume:"Reprendre",listen:"Écouter",complete:"Présentation terminée",restart:"Recommencer",source:"Origine",target:"Étudié"}
};
export function FirstStepsPresentation({ cards, sourceLanguage, targetLanguage, onClose }: Props) {
 const ui = translations[sourceLanguage] ?? translations["pt-BR"];
 const [index,setIndex]=useState(0);
 const [remaining,setRemaining]=useState(duration);
 const [paused,setPaused]=useState(false);
 const [complete,setComplete]=useState(false);
 const [visible,setVisible]=useState(!document.hidden);
 const [audioError,setAudioError]=useState(false);
 const generation=useRef(0);
 const current=cards[index];
 const active=!paused&&!complete&&visible;
 const advance=()=>{cancelStudyAudio();generation.current++;setAudioError(false);setRemaining(duration);setIndex(i=>{if(i>=cards.length-1){setComplete(true);return i;}return i+1;});};
 useEffect(()=>{const handler=()=>setVisible(!document.hidden);document.addEventListener("visibilitychange",handler);return()=>document.removeEventListener("visibilitychange",handler)},[]);
 useEffect(()=>{if(!active)return;const interval=window.setInterval(()=>setRemaining(n=>Math.max(0,n-1)),1000);return()=>window.clearInterval(interval)},[active,index]);
 useEffect(()=>{if(remaining===0&&!complete)advance()},[remaining,complete]);
 useEffect(()=>{return()=>{generation.current++;cancelStudyAudio()}},[]);
 useEffect(()=>{const onKey=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose()};document.addEventListener("keydown",onKey);return()=>document.removeEventListener("keydown",onKey)},[onClose]);
 useEffect(()=>{const old=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=old}},[]);
 function audio(){
  if(!current?.target||!("speechSynthesis" in window))return;
  setAudioError(false);
  try{
   const u=new SpeechSynthesisUtterance(current.target);u.lang=targetLanguage;u.rate=.95;
   const voice=window.speechSynthesis.getVoices().find(v=>v.lang.toLowerCase()===targetLanguage.toLowerCase());
   if(voice)u.voice=voice;
   u.onerror=()=>setAudioError(true);
   speakStudyAudio(u);
  }catch{setAudioError(true)}
 }
 function move(next:number){cancelStudyAudio();generation.current++;setIndex(Math.min(cards.length-1,Math.max(0,next)));setRemaining(duration);setComplete(false);setAudioError(false)}
 if(!current)return null;
 return createPortal(<div className="first-steps-presentation" role="dialog" aria-modal="true" aria-label="Primeiros Passos">
  <div className="first-steps-presentation-inner">
   <header className="first-steps-presentation-toolbar"><span>{index+1} / {cards.length}</span><PresentationStudyClock active={active} context="apresentação" /><button type="button" onClick={onClose}>{ui.close} ✕</button></header>
   <div className="first-steps-presentation-timer" aria-label={String(remaining)}><div style={{width:(remaining/duration*100)+"%"}} /></div>
   {complete?<div className="first-steps-presentation-complete"><h2>{ui.complete}</h2><button type="button" onClick={()=>move(0)}>{ui.restart}</button></div>:
   <div className="first-steps-presentation-card" key={current.id}>
    <div className="first-steps-presentation-part"><span>{ui.source} · {sourceLanguage}</span><p lang={sourceLanguage}>{current.source}</p></div>
    <div className="first-steps-presentation-separator" />
    <div className="first-steps-presentation-part"><span>{ui.target} · {targetLanguage}</span><p lang={targetLanguage}>{current.target}</p></div>
   </div>}
   <footer className="first-steps-presentation-controls">
    <button type="button" disabled={index===0} onClick={()=>move(index-1)}>{ui.previous}</button>
    <button type="button" disabled={complete} onClick={()=>setPaused(p=>!p)}>{paused?ui.resume:ui.pause}</button>
    <button type="button" onClick={audio}>{ui.listen} 🔊</button>
    <button type="button" disabled={complete} onClick={()=>advance()}>{ui.next}</button>
   </footer>
   {audioError&&<p role="alert">Não foi possível reproduzir o áudio neste navegador.</p>}
  </div>
 </div>,document.body);
}
