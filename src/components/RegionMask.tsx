import {useId,useLayoutEffect,useMemo,useRef,type PointerEvent} from "react";
import {regionPixels,ramps,type VisualEffect,type Region} from "../../scripts/bej-effects.mjs";

export type MaskEditor={
  drawing?:boolean;clip:VisualEffect;
  change:(region:Region)=>void;
  begin:()=>void;
  finish:(cancel:boolean)=>void;
};

// Each tile points to one sample of the blurred frame. This works for
// external video URLs and includes the DOM captions and B-roll layers.
function tile(size:number){
  const c=document.createElement("canvas");
  c.width=c.height=size;
  const ctx=c.getContext("2d")!,data=ctx.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    data.data.set([255*(1-(x+.5)/size),255*(1-(y+.5)/size),0,255],4*(y*size+x));
  }
  ctx.putImageData(data,0,0);
  return c.toDataURL();
}
function stencil(width:number,height:number,r:Region){
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d")!;
  ctx.scale(width/2,height/2);
  ctx.translate(1,1);
  const count=Math.max(1,Math.ceil(r.feather));
  for(let i=0;i<count;i++){
    const a=1-r.feather*i/(100*count);
    ctx.globalAlpha=1/(count-i);
    ctx.beginPath();
    if(r.shape==="ellipse")ctx.arc(0,0,a,0,Math.PI*2);
    else ctx.rect(-a,-a,2*a,2*a);
    ctx.fill();
  }
  return canvas.toDataURL();
}
function MaskSteps({clip,horizontal,time,index}:{clip:VisualEffect;horizontal:boolean;time:number;index:number}){
  const r=clip.region!,[x,y,width,height]=regionPixels(r,horizontal);
  const size=Math.min(r.block,width/2,height/2);
  const image=useMemo(()=>tile(size),[size]);
  const mask=useMemo(()=>stencil(width,height,r),[width,height,r.shape,r.feather]);
  const input=index?"covered"+(index-1):"SourceGraphic";
  const [a,b]=ramps(clip),t=time-clip.startSeconds;
  const alpha=clip.intensity/100*Math.min(1,a?t/a:1,b?(clip.durationSeconds-t)/b:1);
  return <>
    <feImage href={mask} x={x} y={y} width={width} height={height} preserveAspectRatio="none"/>
    <feComponentTransfer result="mask"><feFuncA type="linear" slope={alpha}/></feComponentTransfer>

      <feImage href={image} x={x} y={y} width={size} height={size} preserveAspectRatio="none"/>
      <feTile result="offsets"/>
      <feGaussianBlur in={input} stdDeviation={size/3} edgeMode="duplicate" result="soft"/>
      <feDisplacementMap in="soft" in2="offsets" scale={size} xChannelSelector="R" yChannelSelector="G"/>
    <feComposite in2="mask" operator="in"/>
    <feComposite in2={input} operator="over" result={"covered"+index}/>
  </>;
}
export function useMaskPreview(clips:VisualEffect[]|undefined,time:number,horizontal:boolean){
  const id="privacy"+useId().replace(/[^a-z0-9]/gi,"");
  const active=clips?.filter(c=>c.region&&c.kind!=="monochrome"&&c.intensity&&time>=c.startSeconds&&time<c.startSeconds+c.durationSeconds);
  if(!active?.length)return {};
  const pixels=active.filter(c=>c.kind==="pixelate");
  const covers=active.filter(c=>c.kind==="conceal").map((c,i)=>{
    const [left,top,width,height]=regionPixels(c.region!,horizontal);
    return <div key={i} aria-hidden="true" style={{position:"absolute",left,top,width,height,
      background:"#000",borderRadius:c.region!.shape==="ellipse"?"50%":0,pointerEvents:"none",zIndex:900}}/>;
  });
  if(!pixels.length)return {covers};
  return {covers,filter:"url(#"+id+")",defs:<svg width="0" height="0" style={{position:"absolute",pointerEvents:"none"}} aria-hidden="true">
    <defs><filter id={id} filterUnits="userSpaceOnUse" x="0" y="0" width={horizontal?1920:1080} height={horizontal?1080:1920} colorInterpolationFilters="sRGB">
      {pixels.map((clip,index)=><MaskSteps key={index} {...{clip,index,horizontal,time}}/>)}
    </filter></defs>
  </svg>};
}

const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
export function RegionSelector({drawing,clip,begin,finish,change}:MaskEditor){
  const r=clip.region!;
  const drag=useRef<{x:number;y:number;r:Region;mode:string;id:number}|null>(null);
  useLayoutEffect(()=>{
    const reset=(event:KeyboardEvent)=>{if(event.key==="Escape")drag.current=null;};
    window.addEventListener("keydown",reset,true);
    return ()=>window.removeEventListener("keydown",reset,true);
  },[]);
  function point(e:PointerEvent<HTMLDivElement>){
    const box=e.currentTarget.getBoundingClientRect();
    return {x:clamp(100*(e.clientX-box.left)/box.width,0,100),y:clamp(100*(e.clientY-box.top)/box.height,0,100)};
  }
  function move(e:PointerEvent<HTMLDivElement>){
    const d=drag.current;
    if(!d||d.id!==e.pointerId)return;
    const p=point(e),{x,y,w,h}=d.r,m=d.mode;
    if(m==="move")return change({...d.r,x:clamp(x+p.x-d.x,0,100-w),y:clamp(y+p.y-d.y,0,100-h)});
    if(m==="draw"){
      const w=Math.abs(p.x-d.x),h=Math.abs(p.y-d.y);
      if(w>=.5&&h>=.5)change({...d.r,x:Math.min(p.x,d.x),y:Math.min(p.y,d.y),w,h});
      return;
    }
    const left=m.includes("w")?Math.min(x+w-.5,p.x):x,top=m.includes("n")?Math.min(y+h-.5,p.y):y;
    const right=m.includes("e")?Math.max(x+.5,p.x):x+w,bottom=m.includes("s")?Math.max(y+.5,p.y):y+h;
    change({...d.r,x:left,y:top,w:Math.max(.5,right-left),h:Math.max(.5,bottom-top)});
  }
  function end(id:number,cancel:boolean){
    if(drag.current?.id!==id)return;
    drag.current=null;finish(cancel);
  }
  return <div style={{position:"absolute",inset:0,zIndex:1000,cursor:"crosshair",pointerEvents:"auto",touchAction:"none",userSelect:"none"}}
    onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
    onPointerDown={e=>{
      if(e.button!==0||drag.current||!e.isPrimary)return;
      e.preventDefault();e.stopPropagation();
      const mode=drawing||e.shiftKey?"draw":(e.target as HTMLElement).dataset.mode??"draw";
      drag.current={...point(e),r,mode,id:e.pointerId};
      e.currentTarget.setPointerCapture(e.pointerId);begin();
    }} onPointerMove={move} onPointerUp={e=>end(e.pointerId,false)}
    onLostPointerCapture={e=>end(e.pointerId,true)} onPointerCancel={e=>end(e.pointerId,true)}>
    <div data-mode="move" style={{pointerEvents:drawing?"none":"auto",position:"absolute",left:r.x+"%",top:r.y+"%",width:r.w+"%",height:r.h+"%",cursor:"move",
      boxSizing:"border-box",border:"5px dashed #3df4ff",boxShadow:"0 0 0 2px black",borderRadius:r.shape==="ellipse"?"50%":0}}>
      {["nw","n","ne","e","se","s","sw","w"].map(m=><span key={m} data-mode={m} style={{position:"absolute",
        left:m.includes("w")?0:m.includes("e")?"100%":"50%",top:m.includes("n")?0:m.includes("s")?"100%":"50%",
        transform:"translate(-50%,-50%)",width:32,height:32,background:"white",border:"4px solid #006879",cursor:m+"-resize"}}/>)}
    </div>
  </div>;
}
