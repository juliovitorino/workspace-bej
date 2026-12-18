import {useEffect,useState} from "react";
import {listTakes,markEdited,matches,type TakeInfo} from "./TakeHistory";


const choices=new Map<string,string>();
export function useEditingTake(project:string){
  const [rows,setRows]=useState<TakeInfo[]>([]);
  const [selected,setSelected]=useState<string>();
  const [warning,setWarning]=useState("");
  useEffect(()=>{
    let active=true;
    setSelected(undefined);
    setRows([]);
    setWarning("");
    void listTakes().then(items=>{
      if(!active)return;
      items.sort((a,b)=>b.started-a.started);
      const related=items.filter(item=>matches(item,project));
      const saved=choices.get(project);
      setRows(related);
      setSelected(saved!==undefined&&(!saved||related.some(t=>t.id===saved))?saved:related[0]?.id??"");
    }).catch(()=>{if(active)setWarning("Histórico indisponível. A geração continua sem salvar a data de edição.");});
    return ()=>{active=false;};
  },[project]);

  function recordEdit(){
    const when=Date.now();
    setWarning("");
    // Keep rendering independent of browser storage, even on a very fast click.
    void (async()=>{
      let id=selected??choices.get(project);
      if(id===undefined){
        const takes=await listTakes();
        id=takes.filter(t=>matches(t,project)).sort((a,b)=>b.started-a.started)[0]?.id;
      }
      if(id)await markEdited(id,when,project);
    })().catch(()=>setWarning("Não foi possível registrar a data de edição da tomada."));
  }

  const picker=rows.length?<label style={{display:"grid",gap:4,minWidth:0,maxWidth:"100%"}}>
    Tomada para registrar a edição
    <select style={{width:"100%",minWidth:0}} value={selected??""} onChange={e=>{
      choices.set(project,e.target.value);
      setSelected(e.target.value);
    }}>
      <option value="">Sem vínculo com uma tomada</option>
      {rows.map(item=><option key={item.id} value={item.id}>
        Gravado em {new Date(item.started).toLocaleString("pt-BR")} · {item.title}
      </option>)}
    </select>
  </label>:null;
  return {recordEdit,picker,warning};
}
