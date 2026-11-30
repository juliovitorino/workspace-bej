import { extractHighlights, toVideoProject, type VideoProject } from "../services/videoProject";
import { useEffect, useState } from "react";

interface Production {
  id: string;
  intentionId: string;
  title: string;
  script: string;
  customCuts?: string;
  usagePattern?: string;
  usagePatternStart?: number;
  usagePatternDuration?: number;
  createdAt: string;
  updatedAt: string;
  revision?: number;
  cuts?: VideoProject["cuts"];
  localVideoFilename?: string;
}
interface CutCandidate { id: number; recognized: string; start: number; end: number; similarity: number; }
interface CutProposal { id: number; phrase: string; candidates: CutCandidate[]; }
interface CutSelection { id: number; candidateId: number; approved: boolean; }
function formatMinutesSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds * 10));
  const minutes = Math.floor(total / 600);
  const wholeSeconds = Math.floor((total % 600) / 10);
  const tenths = total % 10;
  return String(minutes).padStart(2, "0") + ":" + String(wholeSeconds).padStart(2, "0") + (tenths ? "." + tenths : "");
}
function parseMinutesSeconds(value: string): number | null {
  const match = /^(\d+):([0-5]\d)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const result = Number(match[1]) * 60 + Number(match[2]) + Number("0." + (match[3] ?? "0"));
  return Number.isFinite(result) ? result : null;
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
  const [customCuts, setCustomCuts] = useState("");
  const [usagePattern, setUsagePattern] = useState("");
  const [usagePatternStart, setUsagePatternStart] = useState(0);
  const [usagePatternStartText, setUsagePatternStartText] = useState("00:00");
  const [usagePatternDuration, setUsagePatternDuration] = useState(5);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [proposals, setProposals] = useState<CutProposal[]>([]);
  const [selections, setSelections] = useState<CutSelection[]>([]);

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
    if (usagePattern.trim() && parseMinutesSeconds(usagePatternStartText) === null) { setError("Informe o início no formato mm:ss, por exemplo 01:25."); return; }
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
      customCuts,
      usagePattern,
      usagePatternStart,
      usagePatternDuration,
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
    setCustomCuts(entry.customCuts ?? "");
    setUsagePattern(entry.usagePattern ?? "");
    setUsagePatternStart(entry.usagePatternStart ?? 0);
    setUsagePatternStartText(formatMinutesSeconds(entry.usagePatternStart ?? 0));
    setUsagePatternDuration(entry.usagePatternDuration ?? 5);
    setProposals([]); setSelections([]);
    setError("");
    setMessage("");
  }

  async function reviewCuts() {
    if (!script.trim() || !customCuts.trim()) { setError("Informe o roteiro e os cortes."); return; }
    setGenerating(true); setError(""); setProposals([]); setSelections([]); setMessage("Analisando falas com Whisper...");
    try {
      const response = await fetch("http://127.0.0.1:4789/review-cuts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, customCuts })
      });
      const result: { ok?: boolean; error?: string; proposals?: CutProposal[] } = await response.json();
      if (!response.ok || !result.ok || !result.proposals) throw new Error(result.error || "Falha na análise.");
      setProposals(result.proposals);
      setMessage("Confira cada trecho e marque sua aprovação.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível analisar os cortes.");
      setMessage("");
    } finally { setGenerating(false); }
  }

  async function generateVideo() {
    if (!script.trim()) { setError("Cole o roteiro da Pílula."); return; }
    if (customCuts.trim() && (!proposals.length || (selections.length !== proposals.length || selections.some(item => !item.approved)))) { setError("Analise e aprove todos os cortes antes de gerar."); return; }
    if (usagePattern.trim() && (parseMinutesSeconds(usagePatternStartText) === null || !Number.isFinite(usagePatternStart) || usagePatternStart < 0 || !Number.isFinite(usagePatternDuration) || usagePatternDuration <= 0)) { setError("Informe início e duração válidos para o padrão de uso."); return; }
    setGenerating(true); setError(""); setMessage("Gerando vídeo no MacBook...");
    try {
      const response = await fetch("http://127.0.0.1:4789/generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, customCuts, selections, usagePattern, usagePatternStart, usagePatternDuration })
      });
      const result: { ok?: boolean; error?: string; file?: string; note?: string } = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "Falha na renderização.");
      setMessage("Vídeo gerado: " + result.file + ". " + (result.note || ""));
    } catch (cause) {
      setError(cause instanceof TypeError
        ? "Serviço local indisponível. Execute npm run studio na raiz do BEJ e abra o BEJ em localhost:5173."
        : cause instanceof Error ? cause.message : "Não foi possível gerar o vídeo.");
      setMessage("");
    } finally { setGenerating(false); }
  }

  async function pasteScript() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) { setError("A área de transferência está vazia."); return; }
      setScript(value);
      setProposals([]); setSelections([]);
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
    const data = entry && entry.title === title.trim() && entry.script === script && entry.customCuts === customCuts && entry.usagePattern === usagePattern && entry.usagePatternStart === usagePatternStart && entry.usagePatternDuration === usagePatternDuration
      ? entry : { id: crypto.randomUUID(), intentionId, title, script, customCuts, usagePattern, usagePatternStart, usagePatternDuration, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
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
      setCustomCuts(incoming.customCuts ?? "");
      setUsagePattern(incoming.usagePattern ?? "");
      setUsagePatternStart(incoming.usagePatternStart ?? 0);
      setUsagePatternStartText(formatMinutesSeconds(incoming.usagePatternStart ?? 0));
      setUsagePatternDuration(incoming.usagePatternDuration ?? 5);
      setProposals([]); setSelections([]);
      setMessage("Projeto importado. Somente metadados; o MP4 permanece no MacBook.");
      setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "Falha ao importar projeto."); }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose} style={{ zIndex: 1100 }}>
      <article className="detail-panel" role="dialog" aria-modal="true" aria-label="Preparar vídeo" onMouseDown={event => event.stopPropagation()} style={{ maxWidth: "760px" }}>
        <button type="button" className="close-button" onClick={onClose} aria-label="Fechar">×</button>
        <h2>🎬 Preparar vídeo</h2>
        <p>Cole a Pílula de Inglês e gere o vídeo com a gravação fixa do MacBook.</p>
        <label htmlFor="bej-video-existing">Produções desta intenção</label>
        <select id="bej-video-existing" value={selectedId} onChange={event => {
          if (!event.target.value) { setSelectedId(""); setTitle(initialTitle); setScript(""); setCustomCuts(""); setUsagePattern(""); setUsagePatternStart(0); setUsagePatternStartText("00:00"); setUsagePatternDuration(5); setProposals([]); setSelections([]); setMessage(""); }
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
        <textarea id="bej-video-script" value={script} onChange={event => { setScript(event.target.value); setProposals([]); setSelections([]); setMessage(""); }} rows={13} placeholder="Cole aqui o texto copiado da Pílula YouTube. Você poderá substituí-lo depois da gravação." style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        <label htmlFor="bej-video-pattern">🧩 Padrão de uso (opcional)</label>
        <textarea id="bej-video-pattern" rows={2} maxLength={300} value={usagePattern} onChange={event => setUsagePattern(event.target.value)} placeholder="back in the day / back then + clause" style={{ display: "block", width: "100%", marginBottom: "0.5rem" }}/>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", marginBottom: "1rem" }}>
          <label>Início (minuto:segundo do vídeo editado) <input type="text" inputMode="numeric" placeholder="01:25" value={usagePatternStartText} onChange={event => { const value = event.target.value; setUsagePatternStartText(value); const parsed = parseMinutesSeconds(value); if (parsed !== null) setUsagePatternStart(parsed); }} style={{ display: "block", width: "9rem" }}/></label>
          <label>Duração (segundos) <input type="number" min={0.1} step={0.1} value={usagePatternDuration} onChange={event => setUsagePatternDuration(Number(event.target.value))} style={{ display: "block", width: "9rem" }}/></label>
        </div>
        <p>O padrão aparece no topo do MP4 durante o intervalo informado, após os cortes de fala e silêncio. Não altera as legendas inferiores.</p>
        <label htmlFor="bej-video-custom-cuts">✂️ Cortes personalizados por fala (opcional)</label>
        <p>Separe as falas com ponto e vírgula (;). O Whisper procura cada fala no vídeo e mostra correspondências exatas ou aproximadas para sua aprovação. Escolha um dos até três candidatos e aprove explicitamente o trecho que deseja remover.</p>
        <textarea id="bej-video-custom-cuts" value={customCuts} onChange={event => { setCustomCuts(event.target.value); setProposals([]); setSelections([]); setMessage(""); }} rows={5} placeholder="Back then, I was going to school by bike; Deixa eu falar isso de novo;" style={{ display: "block", width: "100%", marginBottom: "1rem" }}/>
        {customCuts.trim() && <button type="button" className="secondary-button" disabled={generating || !script.trim()} onClick={() => void reviewCuts()}>{generating ? "⏳ Analisando..." : "🔎 Analisar cortes"}</button>}
        {proposals.length > 0 && <section aria-label="Revisão dos cortes" style={{ margin: "1rem 0" }}>
          <h3>✂️ Revisão dos cortes propostos</h3>
          {proposals.map(proposal => <div key={proposal.id} style={{ padding: "0.75rem", border: "1px solid #888", borderRadius: "8px", marginBottom: "0.75rem" }}>
            <p><strong>Corte {proposal.id}</strong> — solicitado: {proposal.phrase}</p>
            {proposal.candidates.length === 0 && <p>Nenhum candidato encontrado. Ajuste a frase e analise novamente.</p>}
            {proposal.candidates.map(candidate => {
              const selected = selections.find(item => item.id === proposal.id && item.candidateId === candidate.id);
              return <label key={candidate.id} style={{ display: "block", margin: "0.5rem 0", padding: "0.5rem", border: "1px solid #aaa", borderRadius: "6px" }}>
                <input type="radio" name={"bej-cut-" + proposal.id} checked={Boolean(selected)} onChange={() => setSelections(current => [...current.filter(item => item.id !== proposal.id), { id: proposal.id, candidateId: candidate.id, approved: false }])} />
                <strong> Opção {candidate.id}</strong> · {candidate.start.toFixed(2)}s a {candidate.end.toFixed(2)}s · {Math.round(candidate.similarity * 100)}% de similaridade
                <div>Whisper: {candidate.recognized}</div>
                {selected && <span style={{ display: "block", marginTop: "0.5rem" }}><input type="checkbox" checked={selected.approved} onChange={event => setSelections(current => current.map(item => item.id === proposal.id ? { ...item, approved: event.target.checked } : item))} /> Aprovo remover este trecho</span>}
              </label>;
            })}
          </div>)}
        </section>}
        <p>Entrada fixa: <code>videos/pilula-original.mp4</code>. Saída: <code>videos/pilula-editado.mp4</code>.</p>
        <button type="button" className="primary-button" disabled={generating || !script.trim() || (Boolean(customCuts.trim()) && (!proposals.length || (selections.length !== proposals.length || selections.some(item => !item.approved))))} onClick={() => void generateVideo()}>
          {generating ? "⏳ Gerando vídeo..." : "🎬 Gerar vídeo"}
        </button>
        <p>Para usar no MacBook: execute <code>npm run studio</code> na raiz do repositório e abra o BEJ localmente com <code>npm run dev</code>. Esta versão remove silêncios, transcreve a fala e incorpora legendas sincronizadas ao MP4 vertical. Revise as legendas: o reconhecimento pode errar. Os cortes por fala são aplicados antes dos silêncios e das legendas; revise o resultado antes de publicar.</p>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" style={{ color: "var(--bad)" }}>{error}</p>}
      </article>
    </div>
  );
}
