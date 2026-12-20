import {useEffect,useRef,useState} from "react";
import {available,listCopies,readCopy,removeCopy,sizeLabel,type Copy} from "./recovery";
import {registerTake} from "./TakeHistory";

export function RecoveryDialog({close}:{close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [rows,setRows]=useState<Copy[]>([]);
  const [free,setFree]=useState<number>();
  const [review,setReview]=useState<{copy:Copy;url:string}>();
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState("");
  async function refresh(){
    setBusy(true);
    try{setRows(await listCopies());setFree(await available());}
    catch{setMessage("Não foi possível ler as gravações temporárias.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();void refresh();
    return ()=>el.close();
  },[]);
  useEffect(()=>()=>{if(review)URL.revokeObjectURL(review.url);},[review]);
  async function open(copy:Copy){
    setBusy(true);setMessage("");
    try{
      const blob=await readCopy(copy);
      if(dialog.current?.open)setReview({copy,url:URL.createObjectURL(blob)});
    }catch{setMessage("Não foi possível abrir a cópia. Atualize a lista e tente novamente.");}
    finally{setBusy(false);}
  }
  async function remove(copy:Copy){
    if(!window.confirm("Excluir a cópia temporária de “"+copy.info.title+"”? Confira o download antes de excluir."))return;
    setBusy(true);
    try{
      await removeCopy(copy);
      if(review?.copy===copy)setReview(undefined);
      setMessage("Cópia temporária excluída. O histórico foi preservado.");
      await refresh();
    }catch{setMessage("A cópia pode ter mudado em outra aba. Atualize a lista.");}
    finally{setBusy(false);}
  }
  return <dialog ref={dialog} className="rs-history" aria-label="Gravações temporárias"
    onCancel={e=>{e.preventDefault();close();}}>
    <div className="rs-row"><h2>Gravações temporárias</h2><button onClick={close}>Fechar</button></div>
    <p>Somente neste navegador. Baixe e confira o vídeo antes de apagar a cópia. Uma gravação interrompida pode perder o trecho final ou não abrir.</p>
    <strong>{sizeLabel(rows.reduce((sum,row)=>sum+row.bytes,0))} em uso{free!==undefined?" · "+sizeLabel(free)+" disponíveis (estimativa)":""}</strong>
    <p role="status">{message||(busy?"Carregando…":!rows.length?"Nenhuma gravação temporária.":"")}</p>
    {rows.map(row=><section className="rs-copy" key={row.info.id}>
      <h3>{row.info.title}</h3>
      <small>{new Date(row.info.started).toLocaleString("pt-BR")} · {sizeLabel(row.bytes)} · {row.complete?"Finalizada":"Parcial ou em andamento"}</small>
      <div className="rs-actions">
        <button disabled={busy} onClick={()=>void open(row)}>Rever e baixar</button>
        <button disabled={busy} className="rs-delete" onClick={()=>void remove(row)}>Excluir cópia</button>
      </div>
      {review?.copy===row&&<div className="rs-review">
        <video controls playsInline src={review.url} onError={()=>setMessage("Prévia indisponível. Você ainda pode baixar os dados recuperados.")}/>
        <a href={review.url} download={row.info.name} onClick={()=>{
          void registerTake(row.info).then(()=>setMessage("Tomada registrada no histórico."))
            .catch(()=>setMessage("Não foi possível registrar a tomada no histórico."));
        }}>Baixar vídeo recuperado</a>
      </div>}
    </section>)}
    <button disabled={busy} onClick={()=>{setReview(undefined);setMessage("");void refresh();}}>Atualizar lista</button>
  </dialog>;
}
