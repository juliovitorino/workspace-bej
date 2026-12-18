import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {captureConstraints, captureError, signalLevel, stopStream, type CameraOptions} from "./camera";
import type {Script} from "./scripts";
import "./camera.css";

const initial:CameraOptions={facing:"user",cameraId:"",microphoneId:"",portrait:true,resolution:1080};

export function CameraPreview({script,close}:{script?:Script;close:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const meter=useRef<HTMLMeterElement>(null);
  const stream=useRef<MediaStream|null>(null);
  const audio=useRef<AudioContext|null>(null);
  const frame=useRef<number>(0);
  const revision=useRef(0);
  const [options,setOptions]=useState(initial);
  const [devices,setDevices]=useState<MediaDeviceInfo[]>([]);
  const [phase,setPhase]=useState<"off"|"waiting"|"live">("off");
  const [error,setError]=useState("");
  const [warning,setWarning]=useState("");
  const [mirror,setMirror]=useState(true);
  const [size,setSize]=useState("");
  const [actual,setActual]=useState("");
  const live=phase==="live";
  const waiting=phase==="waiting";
  const supported=window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  function release(){
    revision.current++;
    cancelAnimationFrame(frame.current);
    if(meter.current)meter.current.value=0;
    const ctx=audio.current;
    audio.current=null;
    if(ctx)void ctx.close().catch(()=>{});
    stopStream(stream.current);
    stream.current=null;
    if(video.current)video.current.srcObject=null;
  }

  function stop(reason=""){
    release();
    setPhase("off");setError(reason);setWarning("");setSize("");setActual("");
  }
  function dismiss(){release();close();}

  async function refreshDevices(){
    const token=revision.current;
    try {
      const entries=await navigator.mediaDevices.enumerateDevices();
      if(token===revision.current)setDevices(entries.filter(d=>d.deviceId));
    } catch { /* Capture can still work with the default devices. */ }
  }

  useLayoutEffect(()=>{
    const dialog=modal.current!;
    dialog.showModal();
    const leave=()=>{if(stream.current||audio.current||video.current?.srcObject)stop();};
    const pageHide=()=>stop();
    const visibility=()=>{if(document.hidden)leave();};
    const changed=()=>{void refreshDevices();};
    navigator.mediaDevices?.addEventListener?.("devicechange",changed);
    window.addEventListener("pagehide",pageHide);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{
      navigator.mediaDevices?.removeEventListener?.("devicechange",changed);
      window.removeEventListener("pagehide",pageHide);
      document.removeEventListener("visibilitychange",visibility);
      release();
      dialog.close();
    };
  },[]);

  useEffect(()=>{
    const element=video.current!;
    function resize(){
      if(element.videoWidth && element.srcObject)
        setSize(element.videoWidth+" × "+element.videoHeight);
    }
    element.addEventListener("resize",resize);
    return ()=>element.removeEventListener("resize",resize);
  },[]);

  function monitor(ctx:AudioContext, media:MediaStream, token:number){
    const analyser=ctx.createAnalyser();
    analyser.fftSize=1024;
    ctx.createMediaStreamSource(media).connect(analyser);
    const samples=new Uint8Array(analyser.fftSize);
    const read=()=>{
      if(token!==revision.current)return;
      analyser.getByteTimeDomainData(samples);
      if(meter.current)meter.current.value=signalLevel(samples);
      frame.current=requestAnimationFrame(read);
    };
    read();
  }

  async function start(next:CameraOptions){
    stop();
    const token=revision.current;
    setPhase("waiting");
    // Resume on the user gesture, before the permission prompt on mobile.
    try {
      audio.current=new AudioContext();
      void audio.current.resume().catch(()=>{
        if(token===revision.current)setWarning("Medidor de áudio indisponível neste navegador.");
      });
    } catch {setWarning("Medidor de áudio indisponível neste navegador.");}
    try {
      const media=await navigator.mediaDevices.getUserMedia(captureConstraints(next));
      if(token!==revision.current){stopStream(media);return;}
      if(document.hidden){stopStream(media);stop();return;}
      stream.current=media;
      const camera=media.getVideoTracks()[0], mic=media.getAudioTracks()[0];
      if(!camera||!mic||media.getTracks().some(track=>track.readyState==="ended")){
        stop("A prévia requer uma câmera e um microfone ativos.");return;
      }
      for(const track of media.getTracks()){
        track.addEventListener("ended",()=>{
          if(token===revision.current)stop("Captura interrompida. Confira os dispositivos e reative a prévia.");
        },{once:true});
      }
      const element=video.current!;
      element.muted=true;
      element.srcObject=media;
      await element.play();
      if(token!==revision.current)return;
      setSize(element.videoWidth+" × "+element.videoHeight);
      setActual([camera.label,mic.label].filter(Boolean).join(" · "));
      setPhase("live");
      void refreshDevices();
      try {
        if(audio.current)monitor(audio.current,media,token);
      } catch {setWarning("Medidor de áudio indisponível neste navegador.");}
    } catch(e) {
      if(token===revision.current)stop(captureError(e));
    }
  }

  function configure(patch: Partial<CameraOptions>){
    const next={...options,...patch};
    setOptions(next);
    if(live)void start(next);
  }

  const cameras=devices.filter(d=>d.kind==="videoinput");
  const microphones=devices.filter(d=>d.kind==="audioinput");
  const facing=options.cameraId||options.facing;
  return <dialog className="rs-camera" ref={modal} aria-labelledby="rs-camera-title"
    onCancel={e=>{e.preventDefault();dismiss();}}>
    <header>
      <div><small>BEJ Recording Studio</small><h2 id="rs-camera-title">Câmera e microfone</h2></div>
      <button type="button" onClick={dismiss}>Fechar</button>
    </header>
    {script&&<p className="rs-selected">Roteiro · {script.title}</p>}
    <div className="rs-camera-layout">
      <div className="rs-monitor">
        <div className={"rs-frame "+(options.portrait?"rs-portrait":"rs-landscape")}>
          <video ref={video} muted playsInline autoPlay aria-label="Prévia da câmera"
            style={{transform:mirror?"scaleX(-1)":"none"}}/>
          {!live&&<span>{waiting?"Aguardando câmera e microfone…":"Câmera desligada"}</span>}
          {live&&<small>Prévia · {size}</small>}
        </div>
      </div>
      <div className="rs-camera-controls">
        <div role="status">
          {!supported?<p role="alert">Abra o BEJ por HTTPS ou em localhost em um navegador com suporte à câmera e ao microfone.</p>:
            error?<p role="alert">{error}</p>:live?<small>{actual}</small>:<small>A lista de dispositivos aparece após a autorização.</small>}
        </div>
        <button type="button" className={live||waiting?"":"rs-primary"} disabled={!supported}
          onClick={()=>live||waiting?stop():void start(options)}>
          {waiting?"Cancelar":live?"Desligar câmera e microfone":"Ativar câmera e microfone"}
        </button>
        <label>Nível do microfone<meter ref={meter} aria-label="Nível do microfone" min={0} max={100} value={0}/></label>
        {warning&&<small>{warning}</small>}
        <label>Câmera<select disabled={waiting} value={facing} onChange={e=>{
          const id=e.target.value;
          if(id==="user"||id==="environment"){
            setMirror(id==="user");configure({cameraId:"",facing:id});
          } else configure({cameraId:id});
        }}>
          <option value="user">Frontal (preferencial)</option>
          <option value="environment">Traseira (preferencial)</option>
          {options.cameraId&&!cameras.some(d=>d.deviceId===options.cameraId)&&<option disabled value={options.cameraId}>Câmera indisponível</option>}
          {cameras.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Câmera "+(i+1)}</option>)}
        </select></label>
        <label>Microfone<select disabled={waiting} value={options.microphoneId} onChange={e=>configure({microphoneId:e.target.value})}>
          <option value="">Padrão do dispositivo</option>
          {options.microphoneId&&!microphones.some(d=>d.deviceId===options.microphoneId)&&<option disabled value={options.microphoneId}>Microfone indisponível</option>}
          {microphones.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microfone "+(i+1)}</option>)}
        </select></label>
        <label>Enquadramento<select disabled={waiting} value={options.portrait?"portrait":"landscape"}
          onChange={e=>configure({portrait:e.target.value==="portrait"})}>
          <option value="portrait">Vertical · 9:16</option><option value="landscape">Horizontal · 16:9</option>
        </select></label>
        <label>Resolução desejada<select disabled={waiting} value={options.resolution}
          onChange={e=>configure({resolution:Number(e.target.value)})}>
          <option value="0">Automática</option><option value="720">HD · 720p</option>
          <option value="1080">Full HD · 1080p</option><option value="2160">4K · 2160p</option>
        </select></label>
        <label className="rs-mirror"><input type="checkbox" checked={mirror}
          onChange={e=>setMirror(e.target.checked)}/> Espelhar prévia</label>
        <small>A prévia recorta a imagem para o enquadramento escolhido. A resolução exibida é a recebida da câmera. Nenhum vídeo é gravado.</small>
      </div>
    </div>
  </dialog>;
}
