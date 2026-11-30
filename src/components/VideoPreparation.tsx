import { extractHighlights, toVideoProject, type VideoProject } from "../services/videoProject";
import { useEffect, useState } from "react";

interface Production {
  id: string;
  intentionId: string;
  title: string;
  script: string;
  createdAt: string;
  updatedAt: string;
  revision?: number;
  cuts?: VideoProject["cuts"];
  localVideoFilename?: string;
}
const STORAGE_KEY = "bej-video-productions-v1";

function readProductions(): Production[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is Production =>
      typeof entry === "object" && entry !== null &&
      typeof entry.id === "string" && typeof entry.intentionId === "string" &&
      typeof entry.title === "string" && typeof entry.script === "string" &&
      typeof entry.createdAt === "string" && typeof entry.updatedAt === "string");
  } catch { return []; }
}

export function buildVideoEditingPrompt(production: Pick<Production, "title" | "script">): string {
  return [
    "BEJ VIDEO STUDIO — INSTRUÇÕES PARA EDIÇÃO",
    "Produção: " + production.title,
    "",
    "ROTEIRO FINAL (fonte de referência, não reescrever):",
    production.script,
    "",
    "OBJETIVO: entregar um YouTube Short vertical 9:16 em MP4 (H.264/AAC).",
    "IMPORTANTE: este texto NÃO é o vídeo. Solicite também o arquivo original MOV/MP4.",
    "ETAPA 1 — PRÉVIA CONSERVADORA DE SILÊNCIOS (sem transcrição):",
    "No repositório BEJ, execute: python3 scripts/bej-video-silences.py video-original.mp4 --output previa-bej.mp4",
    "Requer Python 3, FFmpeg e FFprobe instalados no computador. O comando produz MP4 e relatório .cuts.json; não altera o original.",
    "Parâmetros padrão: limiar -35 dB, silêncio mínimo 0,55 s, corte removível mínimo 2 s e margem de 0,30 s em cada lado.",
    "Revise visualmente a prévia antes de publicar. O detector não reconhece erros de fala nem repetições didáticas.",
    "",
    "ETAPA 2 — EDIÇÃO INTELIGENTE (depende de transcrição):",
    "1. Inspecione o vídeo e obtenha uma transcrição com timestamps.",
    "2. Compare a fala ao roteiro final. Detecte pausas longas, tentativas interrompidas e retomadas.",
    "3. Prefira a tomada completa e correta; não elimine repetições didáticas ou pausas expressivas.",
    "4. Apresente um plano de cortes com timestamps e justificativas para revisão humana.",
    "5. Só depois da aprovação, aplique os cortes usando FFmpeg e monte o vídeo com Remotion.",
    "6. Gere legendas sincronizadas e destaque expressões em inglês sem inventar falas.",
    "7. Renderize o MP4 final. Se o ambiente não tiver acesso ao vídeo, FFmpeg ou Remotion, explique o que falta e forneça o projeto/instruções executáveis.",
    "Nunca afirme ter gerado um MP4 sem realmente renderizar e verificar o arquivo."
  ].join("\n");
}

export function VideoPreparation({ intentionId, initialTitle, onClose }: {
  intentionId: string;
  initialTitle: string;
  onClose: () => void;
}) {
  const [productions, setProductions] = useState<Production[]>(readProductions);
  const [selectedId, setSelectedId] = useState<string>("");
  const [title, setTitle] = useState(initialTitle);
  const [script, setScript] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const relevant = productions.filter(entry => entry.intentionId === intentionId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, [onClose]);

  function save() {
    if (!title.trim() || !script.trim()) {
      setError("Informe o título e cole o roteiro final.");
      return;
    }
    const now = new Date().toISOString();
    const existing = productions.find(entry => entry.id === selectedId);
    const entry: Production = {
      id: existing?.id ?? crypto.randomUUID(),
      intentionId,
      title: title.trim(),
      script,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      revision: (existing?.revision ?? 0) + 1,
      cuts: existing?.cuts ?? [],
      localVideoFilename: existing?.localVideoFilename
    };
    const next = [entry, ...productions.filter(value => value.id !== entry.id)];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setProductions(next);
      setSelectedId(entry.id);
      setError("");
      setMessage("Produção salva neste dispositivo.");
    } catch {
      setError("Não foi possível salvar. Verifique o armazenamento do navegador.");
    }
  }

  function choose(id: string) {
    const entry = productions.find(value => value.id === id);
    if (!entry) return;
    setSelectedId(entry.id);
    setTitle(entry.title);
    setScript(entry.script);
    setError("");
    setMessage("");
  }

  async function pasteScript() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) { setError("A área de transferência está vazia."); return; }
      setScript(value);
      setMessage("Roteiro colado. Salve a produção para conservar as alterações.");
      setError("");
    } catch { setError("Não foi possível acessar a área de transferência. Use Ctrl+V ou Cmd+V."); }
  }

  async function copyPrompt() {
    if (!script.trim()) { setError("Cole o roteiro antes de gerar o prompt."); return; }
    try {
      await navigator.clipboard.writeText(buildVideoEditingPrompt({ title, script }));
      setMessage("Prompt copiado. Anexe também o vídeo original no ambiente de edição.");
      setError("");
    } catch { setError("Não foi possível copiar o prompt."); }
  }

  function exportJson() {
    if (!script.trim()) { setError("Cole o roteiro antes de exportar."); return; }
    const entry = productions.find(value => value.id === selectedId);
    const data = entry && entry.title === title.trim() && entry.script === script
      ? entry : { id: crypto.randomUUID(), intentionId, title, script, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const portable = toVideoProject({ ...data, schemaVersion: 1 });
    const url = URL.createObjectURL(new Blob([JSON.stringify(portable, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "bej-video-" + intentionId.replace(/[^a-zA-Z0-9_-]/g, "-") + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importProject(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error("Projeto JSON excede 1 MB.");
      const incoming = toVideoProject(JSON.parse(await file.text()));
      if (incoming.intentionId !== intentionId) throw new Error("Projeto pertence a outra intenção.");
      const existing = productions.find(item => item.id === incoming.id);
      if (existing && (existing.revision ?? 1) > incoming.revision) {
        throw new Error("A versão local é mais recente. Exportação recomendada antes de substituir.");
      }
      if (existing && existing.updatedAt !== incoming.updatedAt &&
          !window.confirm("Já existe uma versão desta produção neste dispositivo. Substituir? Exporte a versão local antes, se necessário.")) return;
      const next = [incoming, ...productions.filter(item => item.id !== incoming.id)];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setProductions(next);
      setSelectedId(incoming.id);
      setTitle(incoming.title);
      setScript(incoming.script);
      setMessage("Projeto importado. Somente metadados; o MP4 permanece no MacBook.");
      setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao importar projeto."); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose} style={{ zIndex: 1100 }}>
      <article className="detail-panel" role="dialog" aria-modal="true" aria-label="Preparar vídeo" onMouseDown={event => event.stopPropagation()} style={{ maxWidth: "760px" }}>
        <button type="button" className="close-button" onClick={onClose} aria-label="Fechar">×</button>
        <h2>🎬 Preparar vídeo</h2>
        <p>Modo autor: cole a Pílula YouTube, atualize o roteiro após gravar e exporte o prompt de edição.</p>
        <label htmlFor="bej-video-existing">Produções desta intenção</label>
        <select id="bej-video-existing" value={selectedId} onChange={event => {
          if (!event.target.value) { setSelectedId(""); setTitle(initialTitle); setScript(""); setMessage(""); }
          else choose(event.target.value);
        }} style={{ display: "block", width: "100%", marginBottom: "1rem" }}>
          <option value="">Nova produção</option>
          {relevant.map(entry => <option key={entry.id} value={entry.id}>{entry.title} — {new Date(entry.updatedAt).toLocaleString("pt-BR")}</option>)}
        </select>
        <label htmlFor="bej-video-title">Nome da produção</label>
        <input id="bej-video-title" value={title} onChange={event => setTitle(event.target.value)} style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <label htmlFor="bej-video-script">Roteiro exato do teleprompter</label>
          <button type="button" className="secondary-button" onClick={() => void pasteScript()}>📋 Colar</button>
        </div>
        <textarea id="bej-video-script" value={script} onChange={event => { setScript(event.target.value); setMessage(""); }} rows={13} placeholder="Cole aqui o texto copiado da Pílula YouTube. Você poderá substituí-lo depois da gravação." style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        <section style={{ marginBottom: "1rem" }}>
          <h3>✨ Destaques didáticos</h3>
          <p>Expressões entre asteriscos no roteiro (os tempos serão sincronizados na etapa de legendas):</p>
          <p>{extractHighlights(script).map(item => item.text).join(" · ") || "Nenhuma expressão marcada com *asteriscos*."}</p>
        </section>
        <section style={{ marginBottom: "1rem" }} aria-label="Prévia de silêncios com FFmpeg">
          <h3>✂️ Prévia automática de silêncios</h3>
          <p>Primeira versão validada: reduz apenas pausas longas, preservando as falas. O processamento é executado no seu computador com Python 3, FFmpeg e FFprobe, não no navegador.</p>
          <p>Coloque o vídeo na pasta de trabalho do repositório e execute:</p>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>python3 scripts/bej-video-silences.py video-original.mp4 --output previa-bej.mp4</pre>
          <p>O comando gera a prévia e um relatório <code>previa-bej.cuts.json</code> com os cortes propostos. Valores padrão: −35 dB, silêncio mínimo 0,55s, corte removível mínimo 2s, margem 0,30s em cada extremidade.</p>
          <button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText("python3 scripts/bej-video-silences.py video-original.mp4 --output previa-bej.mp4").then(() => { setMessage("Comando copiado. Substitua video-original.mp4 pelo nome do arquivo."); setError(""); }).catch(() => setError("Não foi possível copiar o comando."))}>📋 Copiar comando FFmpeg</button>
          <p>O arquivo original não é sobrescrito. Revise a prévia antes de publicar: silêncios não comprovam erros de fala.</p>
        </section>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="primary-button" onClick={save}>💾 {selectedId ? "Atualizar produção" : "Salvar produção"}</button>
          <button type="button" className="secondary-button" onClick={() => void copyPrompt()}>📋 Copiar prompt Remotion</button>
          <button type="button" className="secondary-button" onClick={exportJson}>⬇️ Exportar projeto JSON</button>
          <label className="secondary-button" style={{ cursor: "pointer" }}>
            ⬆️ Importar projeto JSON
            <input type="file" accept=".json,application/json" style={{ display: "none" }}
              onChange={event => { void importProject(event.target.files?.[0]); event.target.value = ""; }} />
          </label>
        </div>
        <p style={{ marginTop: "1rem" }}>Os projetos ficam no navegador. Use Exportar/Importar JSON para transferi-los entre dispositivos; a integração automática com Google Drive ainda não está habilitada. Vídeos MP4 nunca são incluídos no projeto.</p>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
      </article>
    </div>
  );
}
