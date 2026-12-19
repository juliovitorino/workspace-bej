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
    await track.applyConstraints({advanced:[{zoom:min} as MediaTrackConstraintSet]});
  } catch {
    // Keep the working stream if the browser rejects camera controls.
  }
}
