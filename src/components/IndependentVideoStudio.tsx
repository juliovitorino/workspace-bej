import {ClipCutter} from "./ClipCutter";
import { useState } from "react";
import { VideoPreparation } from "./VideoPreparation";

interface IndependentVideo { id: string; title: string; createdAt: string; }
const KEY = "bej-studio-independent-videos-v1";
function load(): IndependentVideo[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(value) ? value.filter((v): v is IndependentVideo =>
      !!v && typeof v.id === "string" && v.id.startsWith("video-") && typeof v.title === "string" && typeof v.createdAt === "string") : [];
  } catch { return []; }
}
export function IndependentVideoStudio() {
  const [items, setItems] = useState<IndependentVideo[]>(load);
  const [title, setTitle] = useState("");
  const [active, setActive] = useState<IndependentVideo | null>(null);
  const [error, setError] = useState("");
  function create() {
    const name = title.trim();
    if (!name) { setError("Informe o tema do vídeo."); return; }
    const slug = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0,48) || "tema-diverso";
    const item = { id: "video-" + crypto.randomUUID() + "-" + slug, title: name, createdAt: new Date().toISOString() };
    const next = [item, ...items];
    try { localStorage.setItem(KEY, JSON.stringify(next)); setItems(next); setTitle(""); setError(""); setActive(item); }
    catch { setError("Não foi possível salvar o catálogo local."); }
  }
  return <section style={{padding:"1rem 0"}}>
    <h2>🎬 BEJ Video Studio — Vídeos 16:9</h2>
    <ClipCutter/>
    <p>Produções horizontais independentes das intenções. O editor e o processamento local são compartilhados com as Pílulas.</p>
    <label htmlFor="independent-video-title">Tema do novo vídeo</label>
    <div style={{display:"flex",gap:"0.5rem",flexWrap:"wrap",margin:"0.5rem 0 1rem"}}>
      <input id="independent-video-title" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex.: Como utilizar o BEJ App" style={{flex:"1 1 240px"}}/>
      <button type="button" onClick={create}>+ Nova produção 16:9</button>
    </div>
    {error && <p role="alert">{error}</p>}
    <p>Para cada produção, coloque o vídeo original em <code>videos/ID-DA-PRODUCAO/ID-DA-PRODUCAO.mp4</code> e os B-rolls na mesma pasta. Os arquivos temporários ficam em <code>work/</code> e o vídeo liberado em <code>output/</code>.</p>
    <h3>Minhas produções horizontais</h3>
    {items.length===0 ? <p>Nenhuma produção criada ainda.</p> :
      <div style={{display:"grid",gap:"0.5rem"}}>{items.map(item=><div key={item.id} style={{border:"1px solid #888",borderRadius:"8px",padding:"0.75rem"}}>
        <strong>{item.title}</strong>
        <div style={{overflowWrap:"anywhere",fontSize:"0.8rem"}}><code>videos/{item.id}/</code></div>
        <button type="button" className="secondary-button" onClick={()=>setActive(item)} style={{marginTop:"0.5rem"}}>🎬 Abrir editor</button>
      </div>)}</div>}
    {active && <VideoPreparation key={active.id} intentionId={active.id} initialTitle={active.title} horizontal onClose={()=>setActive(null)}/>}
  </section>;
}
