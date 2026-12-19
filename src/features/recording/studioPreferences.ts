import type {CameraOptions} from "./camera";

export const studioKey="bej.recording.preferences.v1";
export function studioPreferences(raw:string|null){
  let data:Record<string,unknown>={};
  try {data=JSON.parse(raw||"{}")??{};} catch { /* Ignore invalid storage. */ }
  const options:CameraOptions={
    facing:data.facing==="environment"?"environment":"user",
    cameraId:typeof data.cameraId==="string"?data.cameraId:"",
    microphoneId:typeof data.microphoneId==="string"?data.microphoneId:"",
    portrait:data.portrait!==false,
    fit:data.fit==="cover"||data.fit==="contain"?data.fit:"natural",
    resolution:typeof data.resolution==="number"&&[0,720,1080,2160].includes(data.resolution)?data.resolution:1080,
  };
  return {options,mirror:data.mirror!==false,prompt:data.prompt!==false,autoFull:data.autoFull===true,
    horizontal:typeof data.horizontal==="number"&&data.horizontal>=0&&data.horizontal<=100?data.horizontal:50};
}
export function loadStudio(){
  try {return studioPreferences(localStorage.getItem(studioKey));}
  catch {return studioPreferences(null);}
}
