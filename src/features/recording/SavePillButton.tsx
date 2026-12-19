import {useState} from "react";
import {saveYoutubePill} from "./library";

export function SavePillButton({referenceId,intention,text}:{
  referenceId:string; intention:string; text:string;
}) {
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const [proposed,setProposed]=useState<number>();
  const [failed,setFailed]=useState(false);

  async function save() {
    if (saving || message) return;
    setSaving(true);
    setFailed(false);
    try {
      const result=await saveYoutubePill(referenceId,intention,text,proposed);
      setProposed(result.proposed);
      setMessage(result.message);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return <>
    {proposed && <span role="status">Já existe um roteiro para esta intenção. Criar uma nova versão sem alterar as anteriores?</span>}
    <button type="button" className="secondary-button" disabled={saving || !!message}
      onClick={save} style={{width:"100%"}}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20V4h5v16H4Zm5-14h4v14H9m8-12 4 11-4 1-4-11z"/>
      </svg>
      <span>{saving?"Salvando…":proposed?"Criar versão V"+proposed:"Cadastrar na biblioteca de roteiros"}</span>
    </button>
    {proposed && <button type="button" className="secondary-button" disabled={saving}
      onClick={()=>{setProposed(undefined);setFailed(false);}}>Cancelar</button>}
    {message && <span role="status">{message}</span>}
    {failed && <span role="alert">Não foi possível salvar neste navegador. Tente novamente.</span>}
  </>;
}
