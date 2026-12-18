export function framing(width:number,height:number,portrait:boolean){
  const x=portrait?9:16, y=portrait?16:9;
  const unit=2*Math.floor(Math.min(width/x,height/y)/2);
  if(unit<2)throw new Error("Camera frame unavailable");
  return {width:x*unit,height:y*unit};
}

export function takeName(title:string,mime:string,date=new Date()){
  const base=title.replace(/[^\p{L}\p{N} _-]+/gu,"").trim().slice(0,140)||"BEJ";
  const stamp=date.toISOString().replace(/[-:]/g,"").slice(0,15);
  return base+"-"+stamp+"Z."+(mime.toLowerCase().startsWith("video/mp4")?"mp4":"webm");
}

export function createTake(video:HTMLVideoElement,source:MediaStream,portrait:boolean,
  finish:(blob:Blob,interrupted:boolean)=>void,saveChunk?:(chunk:Blob)=>void){
  const size=framing(video.videoWidth,video.videoHeight,portrait);
  let output=source;
  let cleanup=()=>{};
  // Keep native capture when possible. Otherwise match the centered object-fit:cover crop.
  if(size.width!==video.videoWidth||size.height!==video.videoHeight){
    const canvas=Object.assign(document.createElement("canvas"),size);
    const ctx=canvas.getContext("2d",{alpha:false})!;
    let frame=0;
    const draw=()=>{
      const scale=Math.max(size.width/video.videoWidth,size.height/video.videoHeight);
      const w=video.videoWidth*scale,h=video.videoHeight*scale;
      if(video.readyState>=2)ctx.drawImage(video,(size.width-w)/2,(size.height-h)/2,w,h);
      frame=requestAnimationFrame(draw);
    };
    output=canvas.captureStream(30);
    cleanup=()=>{
      cancelAnimationFrame(frame);
      output.getVideoTracks().forEach(track=>track.stop());
    };
    output.addTrack(source.getAudioTracks()[0]);
    draw();
  }
  try {
    const types=["video/mp4;codecs=avc1,mp4a.40.2","video/mp4","video/webm;codecs=vp8,opus","video/webm"];
    const chunks:Blob[]=[];
    let interrupted=false;
    let recorder:MediaRecorder|undefined;
    for(const mimeType of types){
      if(!MediaRecorder.isTypeSupported(mimeType))continue;
      try {recorder=new MediaRecorder(output,{mimeType});break;} catch { /* Try next codec. */ }
    }
    const active=recorder??new MediaRecorder(output);
    active.ondataavailable=e=>{
      if(!e.data.size)return;
      const part=e.data.type?e.data:new Blob([e.data],{type:active.mimeType});
      chunks.push(part);
      saveChunk?.(part);
    };
    active.onerror=()=>{interrupted=true;};
    active.onstop=()=>{
      cleanup();
      finish(new Blob(chunks,{type:chunks[0]?.type||active.mimeType}),interrupted);
    };
    active.start(1000);
    return ()=>{
      if(active.state!=="inactive")active.stop();
    };
  } catch(e){cleanup();throw e;}
}
