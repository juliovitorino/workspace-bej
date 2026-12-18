import {useTeleprompter} from "../teleprompter/useTeleprompter";
import {createTake,takeName} from "./recorder";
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

  const recording=useRef<null|(()=>void)>(null);
  const interruptedTake=useRef(false);
  const mounted=useRef(false);
  const [started,setStarted]=useState<number|null>(null);
  const [elapsed,setElapsed]=useState(0);
  const [saving,setSaving]=useState(false);
  const [take,setTake]=useState<{url:string;name:string}|null>(null);
  const busy=started!==null||saving;

  useEffect(()=>{
    if(started===null)return;
    const timer=setInterval(()=>setElapsed(Math.floor((performance.now()-started)/1000)),250);
    return ()=>clearInterval(timer);
  },[started]);
  useEffect(()=>()=>{if(take)URL.revokeObjectURL(take.url);},[take]);
  useEffect(()=>{
    if(!busy&&!take)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[busy,take]);

  const reader=useTeleprompter();
  const [font,setFont]=useState(26);
  const [prompt,setPrompt]=useState(true);
  const [rate,setRate]=useState(script?.wpm??130);
  const content=useRef<HTMLDivElement>(null);
  const reading=reader.state==="playing";
  const {setSpeed}=reader;
  useLayoutEffect(()=>{
    const text=content.current;
    const view=text?.parentElement;
    if(!text||!view||!script)return;
    const words=script.text.match(/\S+/gu)?.length||1;
    let distance=0;
    function resize(){
      if(!view)return;
      const next=view.scrollHeight-view.clientHeight;
      if(distance>0&&next!==distance)view.scrollTop=view.scrollTop*next/distance;
      distance=next;
      setSpeed(distance*rate/(60*words));
    }
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(text);
    observer.observe(view);
    return ()=>observer.disconnect();
  },[script,live,rate,setSpeed]);

  function record(){
    if(!video.current||!stream.current||recording.current||busy)return;
    setError("");
    try {
      interruptedTake.current=false;
      recording.current=createTake(video.current,stream.current,options.portrait,(blob,interrupted)=>{
        if(!mounted.current)return;
        recording.current=null;
        stop(!blob.size?"Gravação vazia. Tente novamente.":(interrupted||interruptedTake.current)?"Gravação interrompida. Confira o vídeo antes de baixar.":"");
        setSaving(false);
        if(blob.size)setTake({url:URL.createObjectURL(blob),name:takeName(script?.referenceId||script?.title||"BEJ",blob.type)});
      });
      if(script&&prompt){
        reader.reset();
        reader.play();
        modal.current?.scrollTo(0,0);
      }
      setElapsed(0);
      setStarted(performance.now());
    } catch {setError("Não foi possível gravar. Tente outra resolução ou navegador.");}
  }

  function release(){
    if(recording.current){
      recording.current();
      recording.current=null;
      setSaving(true);
      setStarted(null);
    }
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
    reader.pause();
    if(reason&&recording.current)interruptedTake.current=true;
    release();
    setPhase("off");setError(reason);setWarning("");setSize("");setActual("");
  }
  function discard(){
    if(!window.confirm("Descartar esta tomada? Baixe o vídeo antes se quiser guardá-lo."))return false;
    setTake(null);setError("");
    return true;
  }
  function dismiss(){
    if(busy||take&&!discard())return;
    release();close();
  }

  async function refreshDevices(){
    const token=revision.current;
    try {
      const entries=await navigator.mediaDevices.enumerateDevices();
      if(token===revision.current)setDevices(entries.filter(d=>d.deviceId));
    } catch { /* Capture can still work with the default devices. */ }
  }

  useLayoutEffect(()=>{
    const dialog=modal.current!;
    mounted.current=true;
    dialog.showModal();
    const leave=()=>{if(stream.current||audio.current||video.current?.srcObject)stop(recording.current?"Captura interrompida.":"");};
    const pageHide=leave;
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
      mounted.current=false;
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
      <button type="button" disabled={busy} onClick={dismiss}>Fechar</button>
    </header>
    {script&&<p className="rs-selected">Roteiro · {script.title}</p>}
    {take&&<section className="rs-review">
      <video controls playsInline src={take.url} aria-label="Rever tomada"/>
      {error&&<p role="alert">{error}</p>}
      <p>Baixe a tomada antes de sair. O vídeo está apenas nesta tela.</p>
      <a href={take.url} download={take.name}>Baixar vídeo ({take.name.split(".").pop()?.toUpperCase()})</a>
      <button type="button" onClick={discard}>Nova tomada</button>
    </section>}
    <div className="rs-camera-layout" data-recording={busy} hidden={!!take}>
      <div className="rs-monitor">
        <div className={"rs-frame "+(options.portrait?"rs-portrait":"rs-landscape")}>
          <video ref={video} muted playsInline autoPlay aria-label="Prévia da câmera"
            style={{transform:mirror?"scaleX(-1)":"none"}}/>
          {!live&&<span>{waiting?"Aguardando câmera e microfone…":"Câmera desligada"}</span>}
          {live&&!busy&&<small>Prévia · {size}</small>}
        </div>
        {script&&live&&<div ref={reader.viewportRef} className="rs-prompt" style={{visibility:prompt?"visible":"hidden"}}
          tabIndex={0} aria-label="Roteiro do teleprompter">
          <div ref={content} style={{fontSize:font}}>{script.text}</div>
        </div>}
      </div>
      <div className="rs-camera-controls">
        <div role="status" hidden={busy}>
          {!supported?<p role="alert">Abra o BEJ por HTTPS ou em localhost em um navegador com suporte à câmera e ao microfone.</p>:
            error?<p role="alert">{error}</p>:live?<small>{actual}</small>:<small>A lista de dispositivos aparece após a autorização.</small>}
        </div>
        {saving?<strong role="status">Finalizando vídeo…</strong>:started!==null?
          <button type="button" className="rs-rec" onClick={()=>stop()}>■ STOP · {new Date(elapsed*1000).toISOString().slice(11,19)}</button>:
          live&&(typeof MediaRecorder==="undefined"?<p role="alert">Este navegador não suporta gravação.</p>:
            <button type="button" className="rs-rec" onClick={record}>● REC · Iniciar gravação</button>)}
        {script&&live&&<div className="rs-reading">
          <div className="rs-read-actions">
            <button type="button" aria-pressed={prompt} onClick={()=>{
              if(prompt)reader.pause();
              else if(busy)reader.play();
              setPrompt(!prompt);
            }}>{prompt?"Ocultar texto":"Exibir texto"}</button>
            {prompt&&<>
              <button type="button" onClick={()=>{
                if(reading)reader.pause();
                else {if(reader.state==="ended")reader.reset();reader.play();}
              }}>{reading?"Pausar leitura":reader.state==="ended"?"Reler":"Ler"}</button>
              <button type="button" onClick={reader.reset}>Início</button>
            </>}
          </div>
          {prompt&&<>
            <label>Velocidade · ~{rate} palavras/min
              <input type="range" min="30" max="400" value={rate} onChange={e=>setRate(+e.target.value)}/>
            </label>
            <label>Fonte · {font} px
              <input type="range" min="16" max="56" value={font} onChange={e=>setFont(+e.target.value)}/>
            </label>
            <small>{busy?"Pausar a leitura mantém a gravação ativa.":"REC inicia a leitura do começo. O texto fica fora do vídeo."}</small>
          </>}
        </div>}
        <button type="button" hidden={busy} className={live||waiting?"":"rs-primary"} disabled={!supported}
          onClick={()=>live||waiting?stop():void start(options)}>
          {waiting?"Cancelar":live?"Desligar câmera e microfone":"Ativar câmera e microfone"}
        </button>
        <label>Nível do microfone<meter ref={meter} aria-label="Nível do microfone" min={0} max={100} value={0}/></label>
        {warning&&<small>{warning}</small>}
        <label>Câmera<select disabled={waiting||busy} value={facing} onChange={e=>{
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
        <label>Microfone<select disabled={waiting||busy} value={options.microphoneId} onChange={e=>configure({microphoneId:e.target.value})}>
          <option value="">Padrão do dispositivo</option>
          {options.microphoneId&&!microphones.some(d=>d.deviceId===options.microphoneId)&&<option disabled value={options.microphoneId}>Microfone indisponível</option>}
          {microphones.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microfone "+(i+1)}</option>)}
        </select></label>
        <label>Enquadramento<select disabled={waiting||busy} value={options.portrait?"portrait":"landscape"}
          onChange={e=>configure({portrait:e.target.value==="portrait"})}>
          <option value="portrait">Vertical · 9:16</option><option value="landscape">Horizontal · 16:9</option>
        </select></label>
        <label>Resolução desejada<select disabled={waiting||busy} value={options.resolution}
          onChange={e=>configure({resolution:Number(e.target.value)})}>
          <option value="0">Automática</option><option value="720">HD · 720p</option>
          <option value="1080">Full HD · 1080p</option><option value="2160">4K · 2160p</option>
        </select></label>
        <label className="rs-mirror"><input type="checkbox" disabled={busy} checked={mirror}
          onChange={e=>setMirror(e.target.checked)}/> Espelhar prévia</label>
        <small>A prévia recorta a imagem para o enquadramento escolhido. A resolução exibida é a recebida da câmera. O espelhamento afeta apenas a prévia.</small>
      </div>
    </div>
  </dialog>;
}
