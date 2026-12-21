import {useState} from "react";
import type {VideoQuestionBox} from "../services/videoProject";
import {QUESTION_BOX_PRESETS} from "../../scripts/bej-question-boxes.mjs";
type Props={items:VideoQuestionBox[];onChange:(items:VideoQuestionBox[])=>void;horizontal:boolean};
const presets=["instagram","bej","minimal","highlight","titleBand"] as const;
function create(preset:typeof presets[number]):VideoQuestionBox{
 const p=QUESTION_BOX_PRESETS[preset];
 return {id:crypto.randomUUID(),preset,title:"PERGUNTA DO DIA",text:"Como você diria isso em inglês?",startSeconds:0,endSeconds:5,xPercent:50,yPercent:50,widthPercent:70,heightPercent:25,fadeMs:200,locked:false,backgroundColor:p.backgroundColor,titleColor:p.titleColor,textColor:p.textColor,borderColor:p.borderColor,borderWidth:p.borderWidth,radius:p.radius,opacity:p.opacity,titleSize:p.titleSize,textSize:p.textSize,padding:p.padding,align:p.align as VideoQuestionBox["align"],titleBackgroundColor:p.titleBackgroundColor??p.backgroundColor,titleVerticalAlign:p.titleVerticalAlign??"top",titleBandHeightPercent:p.titleBandHeightPercent??25};
}
export function QuestionBoxEditor({items,onChange,horizontal}:Props){
 const [previewSeconds,setPreviewSeconds]=useState(0);
 const patch=(i:number,v:Partial<VideoQuestionBox>)=>onChange(items.map((item,j)=>i===j?{...item,...v}:item));
 const num=(i:number,key:keyof VideoQuestionBox,value:string)=>patch(i,{[key]:Number(value)} as Partial<VideoQuestionBox>);
 return <details className="bej-studio-fold"><summary>❓ Caixinhas · {horizontal?"16:9":"9:16"}</summary>
 <section style={{padding:"1rem",display:"grid",gap:"1rem"}}>
 <p>Escolha um modelo e personalize título, texto, posição, duração e aparência. As caixinhas são elementos visuais do vídeo, não formulários interativos.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:8}}>{presets.map(p=><button type="button" key={p} disabled={items.length>=50} onClick={()=>onChange([...items,create(p)])}>+ {QUESTION_BOX_PRESETS[p].label}</button>)}</div>
 <div style={{display:"grid",gap:8}}>
 <label>Prévia temporal · {previewSeconds.toFixed(1)}s<input type="range" min={0} max={Math.max(10,...items.map(item=>item.endSeconds))} step={0.1} value={previewSeconds} onChange={e=>setPreviewSeconds(Number(e.target.value))}/></label>
 <div style={{position:"relative",aspectRatio:horizontal?"16 / 9":"9 / 16",width:"min(100%, 420px)",background:"#111827",border:"1px solid #64748b",overflow:"hidden",margin:"auto"}}>
 {items.filter(item=>previewSeconds>=item.startSeconds&&previewSeconds<item.endSeconds).map(item=><div key={item.id} style={{position:"absolute",left:`${Math.max(0,Math.min(100-item.widthPercent,item.xPercent-item.widthPercent/2))}%`,top:`${Math.max(0,Math.min(100-item.heightPercent,item.yPercent-item.heightPercent/2))}%`,width:`${item.widthPercent}%`,height:`${item.heightPercent}%`,boxSizing:"border-box",display:"flex",flexDirection:"column",minHeight:0,background:item.backgroundColor,color:item.textColor,opacity:item.opacity/100,border:`${item.borderWidth}px solid ${item.borderColor}`,borderRadius:item.radius/2,textAlign:item.align,overflow:"hidden"}}>
 <strong style={{order:item.titleVerticalAlign==="bottom"?2:0,flexShrink:0,color:item.titleColor,display:"block",fontSize:`${item.titleSize}px`,lineHeight:1.2,background:item.titleBackgroundColor??item.backgroundColor,padding:"3% 4%",overflowWrap:"anywhere",boxSizing:"border-box"}}>{item.title}</strong>
 <span style={{order:1,flex:"1 1 auto",minHeight:0,display:"block",overflowY:"auto",overflowX:"hidden",padding:"3% 4%",whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:`${item.textSize}px`,lineHeight:1.25,alignContent:item.titleVerticalAlign==="middle"?"end":"start"}}>{item.text}</span>
 </div>)}
 </div><small>Prévia esquemática de posição e tempo. A renderização final deve ser conferida no MP4.</small></div>
 {items.map((box,i)=><details key={box.id} style={{border:"1px solid #64748b",padding:12,borderRadius:10}}><summary>{i+1}. {box.title||"Sem título"} · {box.preset}</summary>
 <QuestionBoxFields box={box} onChange={next=>patch(i,next)}/>
 <div style={{background:box.backgroundColor,color:box.textColor,border:`${box.borderWidth}px solid ${box.borderColor}`,borderRadius:box.radius,padding:Math.min(box.padding,40),opacity:box.opacity/100,textAlign:box.align,marginTop:12,overflowWrap:"anywhere"}}>
 <strong style={{color:box.titleColor,display:"block",fontSize:`${box.titleSize}px`,lineHeight:1.2,background:box.titleBackgroundColor??box.backgroundColor,padding:8,marginTop:box.titleVerticalAlign==="middle"?"15%":box.titleVerticalAlign==="bottom"?"30%":0}}>{box.title}</strong><span style={{whiteSpace:"pre-wrap",fontSize:`${box.textSize}px`,lineHeight:1.25}}>{box.text}</span></div>
 <div style={{display:"flex",gap:8,marginTop:12}}>
 <button type="button" onClick={()=>patch(i,{locked:!box.locked})}>{box.locked?"Destravar":"Travar"}</button>
 <button type="button" disabled={items.length>=50} onClick={()=>onChange([...items.slice(0,i+1),{...box,id:crypto.randomUUID()},...items.slice(i+1)])}>Duplicar</button>
 <button type="button" onClick={()=>onChange(items.filter((_,j)=>i!==j))}>Excluir</button>
 </div></details>)}
 </section></details>;
}

/** Shared controls for the Studio panel and the visual editor sidebar. */
export function QuestionBoxFields({box,onChange}:{box:VideoQuestionBox;onChange:(box:VideoQuestionBox)=>void}){
 const patch=(v:Partial<VideoQuestionBox>)=>onChange({...box,...v});
 const num=(key:keyof VideoQuestionBox,value:string)=>{if(value.trim()!==""&&Number.isFinite(Number(value)))patch({[key]:Number(value)} as Partial<VideoQuestionBox>);};
 return <> <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:10,marginTop:12}}>
 <label>Modelo<select value={box.preset} disabled={box.locked} onChange={e=>{const p=e.target.value as typeof presets[number];patch({...create(p),id:box.id,title:box.title,text:box.text,startSeconds:box.startSeconds,endSeconds:box.endSeconds,locked:box.locked});}}>{presets.map(p=><option key={p} value={p}>{QUESTION_BOX_PRESETS[p].label}</option>)}</select></label>
 <label>Título<input value={box.title} maxLength={160} disabled={box.locked} onChange={e=>patch({title:e.target.value})}/></label>
 <label>Texto<textarea value={box.text} maxLength={2000} disabled={box.locked} onChange={e=>patch({text:e.target.value})}/></label>
 {([["startSeconds","Início (s)",0,86400],["endSeconds","Fim (s)",0,86400],["titleSize","Fonte título",12,120],["textSize","Fonte texto",12,160],["radius","Arredondamento",0,100],["borderWidth","Borda",0,20],["padding","Espaçamento",0,100],["fadeMs","Fade (ms)",0,1500]] as const).map(([key,label,min,max])=><label key={key}>{label}<input type="number" min={min} max={max} step="any" value={box[key]} disabled={box.locked} onChange={e=>num(key,e.target.value)}/></label>)}
 {([["xPercent","Posição horizontal (X)",0,100],["yPercent","Posição vertical (Y)",0,100]] as const).map(([key,label,min,max])=><label key={key} style={{display:"grid",gap:6}}><span>{label}: <strong>{box[key].toFixed(1)}%</strong></span><input type="range" min={min} max={max} step={0.5} value={box[key]} disabled={box.locked} onChange={e=>num(key,e.target.value)} style={{width:"100%",cursor:box.locked?"not-allowed":"pointer"}}/><span style={{display:"flex",justifyContent:"space-between",fontSize:11,opacity:.7}}><span>0%</span><span>100%</span></span></label>)}
 {([["widthPercent","Largura",10,100],["heightPercent","Altura",5,100],["titleBandHeightPercent","Altura da faixa",10,80],["opacity","Opacidade",0,100]] as const).map(([key,label,min,max])=><label key={key} style={{display:"grid",gap:6}}><span>{label}: <strong>{(box[key]??25).toFixed(1)}%</strong></span><input type="range" min={min} max={max} step={0.5} value={box[key]} disabled={box.locked} onChange={e=>num(key,e.target.value)} style={{width:"100%",cursor:box.locked?"not-allowed":"pointer"}}/><span style={{display:"flex",justifyContent:"space-between",fontSize:11,opacity:.7}}><span>{min}%</span><span>{max}%</span></span></label>)}
 {(["backgroundColor","titleBackgroundColor","titleColor","textColor","borderColor"] as const).map(key=><label key={key}>{({backgroundColor:"Fundo",titleBackgroundColor:"Fundo do título",titleColor:"Cor título",textColor:"Cor texto",borderColor:"Cor borda"} as const)[key]}<input type="color" value={box[key]??box.backgroundColor} disabled={box.locked} onChange={e=>patch({[key]:e.target.value})}/></label>)}
 <label>Posição vertical do título<select value={box.titleVerticalAlign??"top"} disabled={box.locked} onChange={e=>patch({titleVerticalAlign:e.target.value as "top"|"middle"|"bottom"})}><option value="top">Topo</option><option value="middle">Meio</option><option value="bottom">Fundo</option></select></label>
 <label>Alinhamento<select value={box.align} disabled={box.locked} onChange={e=>patch({align:e.target.value as VideoQuestionBox["align"]})}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></label>
 </div>
 </>;
}
