import {useEffect, useState} from "react";
import {defaults, readPreferences, savePreferences, type Preferences, type ReaderFormat, type ReaderProfile, type Settings} from "./preferences";
import {normalizeSpeed} from "./teleprompter";

const portraitQuery="(orientation: portrait)";

export function useReaderPreferences(profile:ReaderProfile, initialSpeed:number, options:{
  format?:ReaderFormat; initialSettings?:Settings; horizontal?:number; prompt?:boolean; enabled?:boolean;
}={}) {
  const [screenFormat,setScreenFormat]=useState<ReaderFormat>(()=>
    window.matchMedia?.(portraitQuery).matches?"9:16":"16:9");
  useEffect(()=>{
    if (options.format || !window.matchMedia) return;
    const media=window.matchMedia(portraitQuery);
    const sync=()=>setScreenFormat(media.matches?"9:16":"16:9");
    sync();
    media.addEventListener("change",sync);
    return ()=>media.removeEventListener("change",sync);
  },[options.format]);
  const format=options.format??screenFormat;

  // Keep the two snapshots separate even when storage is unavailable.
  function load(key:ReaderFormat):Preferences {
    const p=readPreferences(profile,initialSpeed,options.initialSettings,key);
    if (profile==="recording") {
      p.horizontal??=options.horizontal??50;
      p.prompt??=options.prompt??true;
      p.speed=Math.min(400,Math.max(30,p.speed));
    } else p.speed=normalizeSpeed(p.speed);
    return p;
  }
  const [profiles,setProfiles]=useState(()=>({"9:16":load("9:16"),"16:9":load("16:9")}));
  const value=profiles[format];
  const [saveFailed,setSaveFailed]=useState(false);
  useEffect(()=>{
    if (options.enabled!==false) setSaveFailed(!savePreferences(profile,value,format));
  },[profile,format,value,options.enabled]);

  function update(patch:Partial<Preferences>) {
    setProfiles(all=>({...all,[format]:{...all[format],...patch}}));
  }
  function change(patch:Partial<Settings>) {
    setProfiles(all=>({...all,[format]:{...all[format],settings:{...all[format].settings,...patch}}}));
  }
  function reset() {
    update({settings:options.initialSettings??defaults,speed:initialSpeed,mode:"both",
      ...(profile==="recording"?{horizontal:50,prompt:true}:{})});
  }
  return {format,value,saveFailed,update,change,reset};
}
