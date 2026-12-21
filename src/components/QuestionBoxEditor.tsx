import type {VideoQuestionBox} from "../services/videoProject";
import {QUESTION_BOX_PRESETS} from "../../scripts/bej-question-boxes.mjs";
type Props={items:VideoQuestionBox[];onChange:(items:VideoQuestionBox[])=>void;horizontal:boolean};
const presets=["instagram","bej","minimal","highlight"] as const;
function create(preset:typeof presets[number]):VideoQuestionBox{
 const p=QUESTION_BOX_PRESETS[preset];
 return {id:crypto.randomUUID(),preset,title:"PERGUNTA DO DIA",text:"Como você diria isso em inglês?",startSeconds:0,endSeconds:5,xPercent:50,yPercent:50,widthPercent:70,heightPercent:25,fadeMs:200,locked:false,backgroundColor:p.backgroundColor,titleColor:p.titleColor,textColor:p.textColor,borderColor:p.borderColor,borderWidth:p.borderWidth,radius:p.radius,opacity:p.opacity,titleSize:p.titleSize,textSize:p.textSize,padding:p.padding,align:p.align as VideoQuestionBox["align"]};
}
export function QuestionBoxEditor({items,onChange,horizontal}:Props){
 const patch=(i:number,v:Partial<VideoQuestionBox>)=>onChange(items.map((item,j)=>i===j?{...item,...v}:item));
 const num=(i:number,key:keyof VideoQuestionBox,value:string)=>patch(i,{[key]:Number(value)} as Partial<VideoQuestionBox>);
 return <details className="bej-studio-fold"><summary>❓ Caixinhas · {horizontal?"16:9":"9:16"}</summary>
 <section style={{padding:"1rem",display:"grid",gap:"1rem"}}>
 <p>Escolha um modelo e personalize título, texto, posição, duração e aparência. As caixinhas são elementos visuais do vídeo, não formulários interativos.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:8}}>{presets.map(p=><button type="button" key={p} disabled={items.length>=50} onClick={()=>onChange([...items,create(p)])}>+ {QUESTION_BOX_PRESETS[p].label}</button>)}</div>
 {items.map((box,i)=><details key={box.id} style={{border:"1px solid #64748b",padding:12,borderRadius:10}}><summary>{i+1}. {box.title||"Sem título"} · {box.preset}</summary>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:10,marginTop:12}}>
 <label>Modelo<select value={box.preset} disabled={box.locked} onChange={e=>{const p=e.target.value as typeof presets[number];patch(i,{...create(p),id:box.id,title:box.title,text:box.text,startSeconds:box.startSeconds,endSeconds:box.endSeconds});}}>{presets.map(p=><option key={p} value={p}>{QUESTION_BOX_PRESETS[p].label}</option>)}</select></label>
 <label>Título<input value={box.title} maxLength={160} disabled={box.locked} onChange={e=>patch(i,{title:e.target.value})}/></label>
 <label>Texto<textarea value={box.text} maxLength={2000} disabled={box.locked} onChange={e=>patch(i,{text:e.target.value})}/></label>
 {([["startSeconds","Início (s)",0,86400],["endSeconds","Fim (s)",0,86400],["xPercent","Posição X (%)",0,100],["yPercent","Posição Y (%)",0,100],["widthPercent","Largura (%)",10,100],["heightPercent","Altura (%)",5,100],["titleSize","Fonte título",12,120],["textSize","Fonte texto",12,160],["radius","Arredondamento",0,100],["borderWidth","Borda",0,20],["padding","Espaçamento",0,100],["opacity","Opacidade (%)",0,100],["fadeMs","Fade (ms)",0,1500]] as const).map(([key,label,min,max])=><label key={key}>{label}<input type="number" min={min} max={max} step="any" value={box[key]} disabled={box.locked} onChange={e=>num(i,key,e.target.value)}/></label>)}
 {(["backgroundColor","titleColor","textColor","borderColor"] as const).map(key=><label key={key}>{({backgroundColor:"Fundo",titleColor:"Cor título",textColor:"Cor texto",borderColor:"Cor borda"} as const)[key]}<input type="color" value={box[key]} disabled={box.locked} onChange={e=>patch(i,{[key]:e.target.value})}/></label>)}
 <label>Alinhamento<select value={box.align} disabled={box.locked} onChange={e=>patch(i,{align:e.target.value as VideoQuestionBox["align"]})}><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></label>
 </div>
 <div style={{background:box.backgroundColor,color:box.textColor,border:`${box.borderWidth}px solid ${box.borderColor}`,borderRadius:box.radius,padding:Math.min(box.padding,40),opacity:box.opacity/100,textAlign:box.align,marginTop:12,overflowWrap:"anywhere"}}>
 <strong style={{color:box.titleColor,display:"block"}}>{box.title}</strong><span style={{whiteSpace:"pre-wrap"}}>{box.text}</span></div>
 <div style={{display:"flex",gap:8,marginTop:12}}>
 <button type="button" onClick={()=>patch(i,{locked:!box.locked})}>{box.locked?"Destravar":"Travar"}</button>
 <button type="button" disabled={items.length>=50} onClick={()=>onChange([...items.slice(0,i+1),{...box,id:crypto.randomUUID()},...items.slice(i+1)])}>Duplicar</button>
 <button type="button" onClick={()=>onChange(items.filter((_,j)=>i!==j))}>Excluir</button>
 </div></details>)}
 </section></details>;
}
