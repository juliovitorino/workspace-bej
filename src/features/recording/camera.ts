export type CameraOptions = {
  facing: "user" | "environment";
  cameraId: string;
  microphoneId: string;
  resolution: number;
  portrait: boolean;
  fit: "natural" | "cover" | "contain";
};

export function captureConstraints(options: CameraOptions): MediaStreamConstraints {
  const short = options.resolution;
  const long = Math.round(short * 16 / 9);
  return {
    video: {
      aspectRatio:{ideal:options.portrait ? 9/16 : 16/9},
      ...(options.cameraId ? {deviceId:{exact:options.cameraId}} : {facingMode:{ideal:options.facing}}),
      ...(short ? {
        width:{ideal:options.portrait ? short : long},
        height:{ideal:options.portrait ? long : short},
      } : {}),
    },
    audio: options.microphoneId ? {deviceId:{exact:options.microphoneId}} : true,
  };
}

export function captureError(error: unknown): string {
  switch ((error as {name?:string})?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Acesso bloqueado. Permita câmera e microfone nas configurações do site e tente novamente.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Dispositivo indisponível. Selecione a câmera ou o microfone padrão e tente novamente.";
    case "NotReadableError":
    case "AbortError":
      return "Não foi possível iniciar a captura. Feche outros aplicativos que usam a câmera ou o microfone e tente novamente.";
    default:
      return "Falha ao abrir a prévia. Confira os dispositivos e tente novamente.";
  }
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach(track=>track.stop());
}

export function signalLevel(samples: Uint8Array) {
  let energy=0;
  for (const sample of samples) energy+=((sample-128)/128)**2;
  const rms=Math.sqrt(energy/samples.length);
  return rms ? Math.max(0,Math.min(100,100+20*Math.log10(rms)*100/60)) : 0;
}

// Zoom controls are optional and sometimes unavailable until capture starts.
export async function minimizeFrontZoom(track:MediaStreamTrack, options:CameraOptions) {
  try {
    const facing=track.getSettings?.().facingMode;
    if (facing ? facing!=="user" : options.cameraId || options.facing!=="user") return;
    const caps=track.getCapabilities?.() as (MediaTrackCapabilities & {zoom?:{min:number}}) | undefined;
    const min=caps?.zoom?.min;
    if (typeof min!=="number" || !Number.isFinite(min) || min<0) return;
    const current={...track.getConstraints?.(),...captureConstraints(options).video as MediaTrackConstraints};
    await track.applyConstraints({...current,advanced:[...(current.advanced??[]),{zoom:min} as MediaTrackConstraintSet]});
  } catch {
    // Keep the working stream if the browser rejects camera controls.
  }
}

// Some mobile cameras negotiate sensor dimensions before the browser applies rotation.
// Inspect decoded frames, not track settings, and never rotate an already upright face.
export async function alignCamera(video:HTMLVideoElement,track:MediaStreamTrack,options:CameraOptions,
  active:()=>boolean, settle=()=>new Promise<void>(resolve=>setTimeout(resolve,350))) {
  const matches=()=>video.videoWidth>0 && video.videoHeight>0 &&
    (options.portrait ? video.videoWidth<video.videoHeight : video.videoWidth>video.videoHeight);
  if (!active() || matches() || !track.applyConstraints) return;
  await settle();
  if (!active() || matches() || !video.videoWidth || !video.videoHeight) return;

  const requested=captureConstraints(options).video as MediaTrackConstraints;
  const alternate=captureConstraints({...options,portrait:!options.portrait}).video as MediaTrackConstraints;
  const current=track.getConstraints?.() ?? {};
  try {
    await track.applyConstraints({...current,...alternate});
    if (!active()) return;
    await settle();
    if (!active() || matches()) return;
    // A fixed-orientation camera cannot be forced. Restore the original request.
    await track.applyConstraints({...current,...requested});
    if (active()) await settle();
  } catch {
    // Unsupported constraints leave the current stream available for normal framing.
  }
}

// Recheck after a physical rotation or fullscreen transition. The decoded dimensions
// can change after play() resolves, even if the track settings never change.
export function watchPreviewOrientation(video:HTMLVideoElement,track:MediaStreamTrack,
  options:CameraOptions,active:()=>boolean,report:(adjusting:boolean)=>void) {
  let disposed=false;
  let running=false;
  let pending=false;
  let timer:number|undefined;
  const valid=()=>!disposed && active();
  const mismatch=()=>video.videoWidth>0 && video.videoHeight>0 &&
    (options.portrait ? video.videoWidth>video.videoHeight : video.videoHeight>video.videoWidth);
  const settle=()=>new Promise<void>(resolve=>window.setTimeout(resolve,350));

  async function correct(){
    if (!valid() || running) return;
    if (!mismatch()) {report(false);return;}
    running=true;
    report(true);
    try {
      // A request with swapped axes that worked in portrait may now be wrong.
      const requested=captureConstraints(options).video as MediaTrackConstraints;
      try {
        await track.applyConstraints({...track.getConstraints?.(),...requested});
        await settle();
      } catch { /* Try the sensor-axis fallback below. */ }
      if (valid() && mismatch()) await alignCamera(video,track,options,valid,settle);
    } finally {
      running=false;
      if (valid()) {
        report(false);
        if (pending) {pending=false;schedule();}
      }
    }
  }

  function schedule(){
    if (!valid()) return;
    if (running) {pending=true;return;}
    window.clearTimeout(timer);
    report(mismatch());
    timer=window.setTimeout(()=>void correct(),250);
  }
  function decodedResize(){
    // Ignore resize events caused by our own applyConstraints calls.
    if (!running) schedule();
  }
  video.addEventListener("resize",decodedResize);
  window.addEventListener("orientationchange",schedule);
  window.addEventListener("resize",schedule);
  window.screen.orientation?.addEventListener?.("change",schedule);
  document.addEventListener("fullscreenchange",schedule);
  return {
    schedule,
    dispose(){
      disposed=true;
      window.clearTimeout(timer);
      video.removeEventListener("resize",decodedResize);
      window.removeEventListener("orientationchange",schedule);
      window.removeEventListener("resize",schedule);
      window.screen.orientation?.removeEventListener?.("change",schedule);
      document.removeEventListener("fullscreenchange",schedule);
    }
  };
}
