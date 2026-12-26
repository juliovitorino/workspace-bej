import {recoveryWriter} from "./recovery";
import {registerTake,type TakeInfo} from "./TakeHistory";
import {loadStudio,studioKey} from "./studioPreferences";
import {useReaderPreferences} from "../teleprompter/useReaderPreferences";
import {defaults} from "../teleprompter/preferences";
import {TeleprompterSettings} from "../teleprompter/TeleprompterSettings";
import "../teleprompter/teleprompter.css";
import {useTeleprompter} from "../teleprompter/useTeleprompter";
import {createTake,takeName,frameFit,outputFrame} from "./recorder";
import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {watchPreviewOrientation, alignCamera, minimizeFrontZoom, captureConstraints, captureError, signalLevel, stopStream, type CameraOptions} from "./camera";
import {isPracticeShort,type Script} from "./scripts";
import "./camera.css";

const baseline={...defaults,font:26,opacity:55,line:10,width:78,align:"center" as const,autoHide:false};

export function CameraPreview({script,close,autoPreview=false}:{autoPreview?:boolean;script?:Script;close:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const meter=useRef<HTMLMeterElement>(null);
  const stream=useRef<MediaStream|null>(null);
  const audio=useRef<AudioContext|null>(null);
  const frame=useRef<number>(0);
  const revision=useRef(0);
  const [saved]=useState(loadStudio);
  const [autoFull,setAutoFull]=useState(saved.autoFull);
  const [full,setFull]=useState(false);
  const stage=useRef<HTMLDivElement>(null);
  const ownsScreen=useRef(false);
  const [reveal,setReveal]=useState(false);
  const [panel,setPanel]=useState(false);
  const [failed,setFailed]=useState(false);
  const practiceShort=isPracticeShort(script?.modulo_origem);
  const [options,setOptions]=useState(()=>practiceShort?{...saved.options,portrait:true}:saved.options);
  const preferences=useReaderPreferences("recording",script?.wpm??130,{
    format:options.portrait?"9:16":"16:9",initialSettings:baseline,enabled:!!script,
    horizontal:saved.horizontal,prompt:saved.prompt
  });
  const {settings,speed:rate,horizontal=50,prompt:savedPrompt=true}=preferences.value;
  const [showAtLaunch,setShowAtLaunch]=useState(autoPreview);
  const prompt=showAtLaunch || savedPrompt;
  const setRate=(speed:number)=>preferences.update({speed});
  const font=settings.font;
  function leaveScreen(){
    setFull(false);
    if(ownsScreen.current&&document.fullscreenElement)
      void document.exitFullscreen().catch(()=>{});
    ownsScreen.current=false;
  }
  function enterScreen(){
    setFull(true);
    modal.current?.scrollTo(0,0);
    if(!document.fullscreenElement&&document.fullscreenEnabled){
      ownsScreen.current=true;
      void stage.current!.requestFullscreen().catch(()=>{ownsScreen.current=false;});
    }
  }
  useEffect(()=>{
    const changed=()=>{
      if(ownsScreen.current&&!document.fullscreenElement)leaveScreen();
    };
    document.addEventListener("fullscreenchange",changed);
    return ()=>{
      document.removeEventListener("fullscreenchange",changed);
      if(ownsScreen.current&&document.fullscreenElement)
        void document.exitFullscreen().catch(()=>{});
    };
  },[]);
  const [devices,setDevices]=useState<MediaDeviceInfo[]>([]);
  const [phase,setPhase]=useState<"off"|"waiting"|"live">("off");
  const [error,setError]=useState("");
  const [warning,setWarning]=useState("");
  const [mirror,setMirror]=useState(saved.mirror);
  useEffect(()=>{
    let ok=true;
    try {localStorage.setItem(studioKey,JSON.stringify({...options,portrait:practiceShort?saved.options.portrait:options.portrait,mirror,autoFull,prompt:saved.prompt,horizontal:saved.horizontal}));}
    catch {ok=false;}
    setFailed(!ok);
  },[options,mirror,autoFull,saved,practiceShort]);
  const [size,setSize]=useState({width:0,height:0});
  const fit=frameFit(size.width,size.height,options.portrait,options.fit);
  const output=size.width>=32 && size.height>=32
    ? outputFrame(size.width,size.height,options.portrait,options.fit) : null;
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
  const [take,setTake]=useState<{url:string;info:TakeInfo}|null>(null);
  const [registering,setRegistering]=useState(false);
  const [copyStatus,setCopyStatus]=useState("");
  const currentCopy=useRef("");
  const [notice,setNotice]=useState("");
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
    if(script && (!script.text.trim() || script.reviewedAt===null || !script.scheduled)){
      setError("Preencha e revise o roteiro e programe a publicação no calendário antes de gravar.");
      return;
    }
    if(!video.current||!stream.current||recording.current||busy||adjusting)return;
    setError("");
    try {
      interruptedTake.current=false;
      const startedAt=new Date();
      setNotice("");
      const id=startedAt.getTime()+"-"+Math.random().toString(36).slice(2);
      currentCopy.current=id;
      setCopyStatus("Aguardando o primeiro trecho…");
      const infoFor=(type:string):TakeInfo=>({
        id,started:startedAt.getTime(),title:script?.title||"Gravação sem roteiro",
        scriptId:script?.id,scriptUid:script?.uid,referenceId:script?.referenceId||script?.referenceUuid,
        name:takeName(script?.referenceId||script?.referenceUuid||script?.title||"BEJ",type,startedAt)
      });
      const writer=recoveryWriter(infoFor,message=>{
        if(mounted.current&&currentCopy.current===id)setCopyStatus(message);
      });
      recording.current=createTake(video.current,stream.current,options.portrait,(blob,interrupted)=>{
        void writer.finish(interrupted||interruptedTake.current);
        if(!mounted.current)return;
        recording.current=null;
        stop(!blob.size?"Gravação vazia. Tente novamente.":(interrupted||interruptedTake.current)?"Gravação interrompida. Confira o vídeo antes de baixar.":"");
        setSaving(false);
        if(blob.size)setTake({url:URL.createObjectURL(blob),info:infoFor(blob.type)});
      },writer.append,options.fit);
      setReveal(false);
      if(autoFull&&!full)enterScreen();
      setPanel(false);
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
    leaveScreen();setPanel(false);
    reader.pause();
    if(reason&&recording.current)interruptedTake.current=true;
    release();
    setPhase("off");setError(reason);setWarning("");setSize({width:0,height:0});setActual("");
  }
  function discard(){
    if(!window.confirm("Sair da revisão? Baixe o vídeo para garantir sua cópia. As gravações temporárias permanecem no navegador."))return false;
    setTake(null);setError("");
    return true;
  }
  function dismiss(){
    if(busy||registering||take&&!discard())return;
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
    // Delay until mount is confirmed, including in React Strict Mode.
    const launch=autoPreview && supported ? window.setTimeout(()=>{
      if (!document.hidden) void start(options);
    },0) : undefined;
    void refreshDevices();
    const leave=()=>{if(stream.current||audio.current||video.current?.srcObject)stop(recording.current?"Captura interrompida.":"");};
    const pageHide=leave;
    const visibility=()=>{if(document.hidden)leave();};
    const changed=()=>{void refreshDevices();};
    navigator.mediaDevices?.addEventListener?.("devicechange",changed);
    window.addEventListener("pagehide",pageHide);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{
      window.clearTimeout(launch);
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
        setSize({width:element.videoWidth,height:element.videoHeight});
    }
    element.addEventListener("resize",resize);
    return ()=>element.removeEventListener("resize",resize);
  },[]);

  const [adjusting,setAdjusting]=useState(false);
  const orientation=useRef<ReturnType<typeof watchPreviewOrientation>|null>(null);
  useEffect(()=>{
    setAdjusting(false);
    const element=video.current;
    const track=stream.current?.getVideoTracks()[0];
    if (!live || busy || !element || !track) return;
    const token=revision.current;
    const watcher=watchPreviewOrientation(element,track,options,
      ()=>token===revision.current && !recording.current,
      pending=>{
        setAdjusting(pending);
        setSize({width:element.videoWidth,height:element.videoHeight});
      });
    orientation.current=watcher;
    return ()=>{watcher.dispose();orientation.current=null;};
  },[live,busy,options]);
  useEffect(()=>{orientation.current?.schedule();},[full]);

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
      await minimizeFrontZoom(camera,next);
      if(token!==revision.current)return;
      const element=video.current!;
      element.muted=true;
      element.srcObject=media;
      await element.play();
      if(token!==revision.current)return;
      await alignCamera(element,camera,next,()=>token===revision.current);
      if(token!==revision.current)return;
      setSize({width:element.videoWidth,height:element.videoHeight});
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
  return <dialog className="rs-camera" data-full={full} data-quiet={full&&reading&&settings.autoHide&&!reveal} ref={modal} aria-labelledby="rs-camera-title"
    onCancel={e=>{e.preventDefault();if(panel)setPanel(false);else if(full)leaveScreen();else dismiss();}}>
    <header>
      <div><small>BEJ Recording Studio</small><h2 id="rs-camera-title">Câmera e microfone</h2></div>
      <button type="button" disabled={busy||registering} onClick={dismiss}>Fechar</button>
    </header>
    {(failed||preferences.saveFailed)&&<p role="alert">Não foi possível salvar as preferências neste navegador.</p>}
    {script&&<p className="rs-selected">Roteiro · {script.revision && "V"+script.revision+" · "}{script.title}</p>}
    {take&&<section className="rs-review">
      <video controls playsInline src={take.url} aria-label="Rever tomada"/>
      {error&&<p role="alert">{error}</p>}
      <p role="status">{copyStatus}</p>
      <p>Gravado em {new Date(take.info.started).toLocaleString("pt-BR")}</p>
      <a href={take.url} download={take.info.name} onClick={()=>{
        if(registering)return;
        setRegistering(true);setNotice("Registrando tomada…");
        void registerTake(take.info).then(()=>setNotice("Tomada registrada em Tomadas e publicações."))
          .catch(()=>setNotice("Falha ao registrar o histórico. Clique em baixar para tentar novamente."))
          .finally(()=>setRegistering(false));
      }}>Baixar vídeo ({take.info.name.split(".").pop()?.toUpperCase()})</a>
      {notice&&<p role="status">{notice}</p>}
      <button type="button" disabled={registering} onClick={discard}>Nova tomada</button>
    </section>}
    <div ref={stage} className="rs-camera-layout" data-recording={busy} hidden={!!take}>
    {panel&&<TeleprompterSettings format={preferences.format} value={settings} speed={rate} setSpeed={setRate}
      recording={{horizontal,setHorizontal:n=>preferences.update({horizontal:n})}} saveFailed={failed||preferences.saveFailed}
      change={preferences.change} close={()=>setPanel(false)}
      reset={preferences.reset}/>}
      <div className="rs-monitor">
        <div className={"rs-frame "+(options.portrait?"rs-portrait":"rs-landscape")}>
          <video ref={video} muted playsInline autoPlay aria-label="Prévia da câmera"
            style={{objectFit:fit,backgroundColor:"#000",transform:mirror?"scaleX(-1)":"none"}}/>
          {!live&&<span>{waiting?"Aguardando câmera e microfone…":"Câmera desligada"}</span>}
          {live&&!busy&&<small>Câmera · {size.width} × {size.height}</small>}
        </div>
        {script&&live&&<div ref={reader.viewportRef} className="rs-prompt" style={{visibility:prompt?"visible":"hidden",
            width:settings.width+"%",left:(100-settings.width)*horizontal/100+"%",
            backgroundColor:settings.paper+Math.round(settings.opacity*2.55).toString(16).padStart(2,"0"),
            color:settings.ink,["--reading-line" as string]:settings.line+"%"}}
          tabIndex={0} aria-label="Roteiro do teleprompter">
          <div ref={content} style={{fontSize:font,lineHeight:settings.spacing,textAlign:settings.align,
            paddingInline:"min("+settings.margin+"px, 20%)"}}>{script.text}</div>
        </div>}
        {script&&live&&prompt&&settings.guide&&<div className="rs-line" style={{top:settings.line+"%",height:font*settings.spacing}}/>}
      </div>
      <div className="rs-camera-controls">
        {live&&<div className="rs-screen-tools">
          <button type="button" onClick={full?leaveScreen:enterScreen}>{full?"Sair da tela cheia":"Tela cheia"}</button>
          {full&&reading&&settings.autoHide&&<button type="button" onClick={()=>setReveal(!reveal)}>{reveal?"Ocultar controles":"Controles"}</button>}
          {full&&script&&<button type="button" onClick={()=>setPanel(!panel)}>Ajustes</button>}
        </div>}
        {script&&<button type="button" className="rs-settings-button" onClick={()=>setPanel(true)}>Ajustes do teleprompter</button>}
        {!busy&&<label className="rs-mirror rs-auto"><input type="checkbox" checked={autoFull} onChange={e=>setAutoFull(e.target.checked)}/> Tela cheia ao iniciar REC</label>}
        <div role="status" hidden={busy}>
          {!supported?<p role="alert">Abra o BEJ por HTTPS ou em localhost em um navegador com suporte à câmera e ao microfone.</p>:
            error?<p role="alert">{error}</p>:live?<small>{actual}</small>:<small>A lista de dispositivos aparece após a autorização.</small>}
        </div>
        {started!==null&&<span className="rs-copy-status">{copyStatus}</span>}
        {saving?<strong role="status">Finalizando vídeo…</strong>:started!==null?
          <button type="button" className="rs-rec" onClick={()=>stop()}>■ STOP · {new Date(elapsed*1000).toISOString().slice(11,19)}</button>:
          live&&(typeof MediaRecorder==="undefined"?<p role="alert">Este navegador não suporta gravação.</p>:
            <button type="button" className="rs-rec" disabled={adjusting} onClick={record}>{adjusting?"Ajustando orientação…":"● REC · Iniciar gravação"}</button>)}
        {script&&live&&<div className="rs-reading">
          <div className="rs-read-actions">
            <button type="button" aria-pressed={prompt} onClick={()=>{
              if(prompt)reader.pause();
              else if(busy)reader.play();
              setShowAtLaunch(false);
              preferences.update({prompt:!prompt});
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
              <input type="range" min="16" max="120" value={font} onChange={e=>preferences.change({font:+e.target.value})}/>
            </label>
            <small>{busy?"Pausar a leitura mantém a gravação ativa.":"REC inicia a leitura do começo. O texto fica fora do vídeo."}</small>
          </>}
        </div>}
        <button type="button" hidden={busy} className={live||waiting?"":"rs-primary"} disabled={!supported}
          onClick={()=>live||waiting?stop():void start(options)}>
          {waiting?"Cancelar":live?"Desligar câmera e microfone":"Ativar câmera e microfone"}
        </button>
        <label>Nível do microfone<meter ref={meter} aria-label="Nível do microfone" min={0} max={100} value={0}/></label>
        {!busy&&<small>Ao gravar, os trechos ficam em Gravações temporárias neste navegador até você excluir as cópias ou limpar os dados do site.</small>}
        {warning&&<small>{warning}</small>}
        <label>Câmera<select disabled={waiting||busy} value={facing} onChange={e=>{
          const id=e.target.value;
          if(id==="user"||id==="environment"){
            setMirror(id==="user");configure({cameraId:"",facing:id});
          } else configure({cameraId:id});
        }}>
          <option value="user">Frontal (preferencial)</option>
          <option value="environment">Traseira (preferencial)</option>
          {options.cameraId&&!cameras.some(d=>d.deviceId===options.cameraId)&&<option disabled value={options.cameraId}>Câmera salva (verificar acesso)</option>}
          {cameras.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Câmera "+(i+1)}</option>)}
        </select></label>
        <label>Microfone<select disabled={waiting||busy} value={options.microphoneId} onChange={e=>configure({microphoneId:e.target.value})}>
          <option value="">Padrão do dispositivo</option>
          {options.microphoneId&&!microphones.some(d=>d.deviceId===options.microphoneId)&&<option disabled value={options.microphoneId}>Microfone salvo (verificar acesso)</option>}
          {microphones.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||"Microfone "+(i+1)}</option>)}
        </select></label>
        <label>Enquadramento<select disabled={waiting||busy} value={options.portrait?"portrait":"landscape"}
          onChange={e=>configure({portrait:e.target.value==="portrait"})}>
          <option value="portrait">Vertical · 9:16</option><option value="landscape">Horizontal · 16:9</option>
        </select></label>
        <label>Ajuste da imagem<select disabled={waiting||busy} value={options.fit}
          onChange={e=>setOptions({...options,fit:e.target.value as CameraOptions["fit"]})}>
          <option value="natural">Natural · automático</option>
          <option value="cover">Preencher · recorte central</option>
          <option value="contain">Ajustar · imagem inteira</option>
        </select></label>
        {live&&output&&<small role="status">Câmera · {size.width} × {size.height}
          <br/>Gravação · {output.width} × {output.height}
          {size.width*output.height!==size.height*output.width &&
            (fit==="contain"?" · Imagem inteira com faixas pretas":" · Recorte central")}
        </small>}
        {live && !adjusting && output && (options.portrait ? size.width>size.height : size.height>size.width) &&
          <small role="status">A câmera entrega imagem {options.portrait?"horizontal":"vertical"}. Se o aparelho já estiver na posição desejada, tente reiniciar a prévia.</small>}
        <label>Resolução desejada<select disabled={waiting||busy} value={options.resolution}
          onChange={e=>configure({resolution:Number(e.target.value)})}>
          <option value="0">Automática</option><option value="720">HD · 720p</option>
          <option value="1080">Full HD · 1080p</option><option value="2160">4K · 2160p</option>
        </select></label>
        <label className="rs-mirror"><input type="checkbox" disabled={busy} checked={mirror}
          onChange={e=>setMirror(e.target.checked)}/> Espelhar prévia</label>
        <small>Natural preserva a imagem inteira quando a orientação da câmera difere da escolhida. A gravação segue o enquadramento da prévia. O espelhamento afeta apenas a prévia.</small>
      </div>
    </div>
  </dialog>;
}
