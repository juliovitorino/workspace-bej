import { useEffect, useRef, useState } from "react";

function copySelection(text: string) {
  const previous = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px;pointer-events:none";
  const host = previous?.closest("dialog[open]") ?? document.body;
  try {
    host.appendChild(field);
    field.focus({preventScroll:true});
    field.select();
    field.setSelectionRange(0, field.value.length);
    return document.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
  }
}

function ManualCopy({text, close}: {text:string; close:()=>void}) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  function select() {
    const node = field.current;
    if (!node) return;
    node.focus({preventScroll:true});
    node.select();
    node.setSelectionRange(0,node.value.length);
  }
  useEffect(()=>{
    const node = modal.current!;
    if (typeof node.showModal === "function") node.showModal();
    else node.open = true;
    select();
    return ()=>node.close?.();
  },[]);
  return <dialog ref={modal} aria-label="Copiar texto manualmente" onCancel={close}
    onKeyDown={event=>event.stopPropagation()}
    style={{width:"min(90vw, 34rem)",maxHeight:"85dvh",padding:"1rem",borderRadius:16,
      background:"var(--surface, #19263b)",color:"var(--text, white)",border:"1px solid #8492aa"}}>
    <strong>Copiar texto manualmente</strong>
    <p>A cópia automática falhou. Mantenha o dedo sobre o texto selecionado e toque em “Copiar”.</p>
    <textarea ref={field} aria-label="Texto para copiar" readOnly value={text}
      style={{width:"100%",boxSizing:"border-box",height:"32vh",fontSize:16,userSelect:"text",WebkitUserSelect:"text"}}/>
    <button type="button" className="secondary-button" onClick={select}>Selecionar tudo</button>
    <button type="button" className="secondary-button" onClick={close}>Fechar</button>
  </dialog>;
}

export function useTextCopy(id:string|undefined, language:string) {
  const [manual,setManual] = useState("");
  const request = useRef(0);
  useEffect(()=>{
    setManual("");
    return ()=>{ request.current++; };
  },[id,language]);

  async function copyText(text:string) {
    const token = ++request.current;
    if (!text.trim()) throw new Error("Texto vazio");
    let timer: number | undefined;
    try {
      if (navigator.clipboard?.writeText) {
        const write = navigator.clipboard.writeText(text);
        await Promise.race([write,new Promise<never>((_,reject)=>{
          timer = window.setTimeout(reject,3000);
        })]);
        return token===request.current;
      }
    } catch {
      // The browser can expose the API but reject this write.
    } finally {
      window.clearTimeout(timer);
    }
    if (token!==request.current) return false;
    if (copySelection(text)) return true;
    setManual(text);
    return false;
  }
  return {copyText,copyDialog:manual ? <ManualCopy text={manual} close={()=>setManual("")}/> : null};
}
