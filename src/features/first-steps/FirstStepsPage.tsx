import { useEffect, useMemo, useState } from "react";
import "./firstSteps.css";

type Unit = { id: string; file: string; title: string; order: number; enabled: boolean };
type Manifest = { language: string; title: string; units: Unit[] };
type Entry = { id: string; symbol?: string; form?: string; text?: string; writtenForm?: string; spokenForm?: string; person?: string; value?: number; level?: string; type?: string };
type Group = { id: string; title: string; order?: number; items?: Entry[]; variations?: { id: string; label: string; examples: Entry[] }[] };
type UnitData = { title: string; items?: Entry[]; groups?: Group[] };
type GlobalManifest = { defaultLanguage: string; languages: { language: string; manifest: string; enabled: boolean }[] };

const BASE = "/primeiros-passos/";
const icons: Record<string, string> = { alphabet: "🔤", numbers: "🔢", pronouns: "👥", "sentence-structures": "🧩", vocabulary: "📚" };
const labels: Record<string, Record<string, string>> = {
  "pt-BR": { home: "Visão geral", back: "Voltar às unidades", choose: "Escolha uma unidade para começar", all: "Todos", empty: "Nenhum conteúdo disponível", retry: "Tentar novamente", speak: "Ouvir", groups: "Categorias" },
  "en-US": { home: "Overview", back: "Back to units", choose: "Choose a unit to get started", all: "All", empty: "No content available", retry: "Try again", speak: "Listen", groups: "Categories" },
  "es-ES": { home: "Vista general", back: "Volver a las unidades", choose: "Elige una unidad para empezar", all: "Todos", empty: "No hay contenido disponible", retry: "Reintentar", speak: "Escuchar", groups: "Categorías" },
  "fr-FR": { home: "Vue d'ensemble", back: "Retour aux unités", choose: "Choisissez une unité pour commencer", all: "Tous", empty: "Aucun contenu disponible", retry: "Réessayer", speak: "Écouter", groups: "Catégories" }
};

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, { signal });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json() as Promise<T>;
}

export function FirstStepsPage({ language, sourceLanguage }: { language: string; sourceLanguage: string }) {
  const ui = labels[sourceLanguage] ?? labels["pt-BR"];
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [selected, setSelected] = useState<Unit | null>(null);
  const [content, setContent] = useState<UnitData | null>(null);
  const [groupId, setGroupId] = useState<string>("all");
  const [variationId, setVariationId] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setManifest(null); setSelected(null); setContent(null); setError(""); setLoading(true);
    (async () => {
      const global = await readJson<GlobalManifest>("manifest.json", controller.signal);
      const available = global.languages.find(item => item.language === language && item.enabled);
      if (!available) throw new Error("Idioma não disponível neste módulo: " + language);
      const next = await readJson<Manifest>(available.manifest, controller.signal);
      if (!controller.signal.aborted) setManifest(next);
    })().catch(e => { if (!controller.signal.aborted) setError(String(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [language, reload]);

  useEffect(() => {
    if (!selected || !manifest) return;
    const controller = new AbortController();
    setContent(null); setError(""); setLoading(true); setGroupId("all"); setVariationId("all");
    readJson<UnitData>(manifest.language + "/" + selected.file, controller.signal)
      .then(data => { if (!controller.signal.aborted) setContent(data); })
      .catch(e => { if (!controller.signal.aborted) setError(String(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, manifest, reload]);

  const groups = useMemo(() => [...(content?.groups ?? [])].sort((a,b) => (a.order ?? 0) - (b.order ?? 0)), [content]);
  const currentGroups = groupId === "all" ? groups : groups.filter(group => group.id === groupId);
  const entries = content?.items ?? currentGroups.flatMap(group => group.items ?? group.variations?.filter(v => variationId === "all" || variationId === v.id).flatMap(v => v.examples) ?? []);
  const variations = groups.find(group => group.id === groupId)?.variations ?? [];

  function speak(entry: Entry) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const text = entry.text ?? entry.writtenForm ?? entry.form ?? entry.symbol ?? entry.spokenForm ?? "";
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    window.speechSynthesis.speak(utterance);
  }

  return <section className="first-steps" aria-label={manifest?.title ?? "Primeiros Passos"}>
    <header className="first-steps-header">
      <div><h1>{manifest?.title ?? "Primeiros Passos"}</h1><p>{selected ? selected.title : ui.choose}</p></div>
      <span className="first-steps-language">{sourceLanguage} → {language}</span>
    </header>
    {selected && <button className="first-steps-back" type="button" onClick={() => { window.speechSynthesis?.cancel(); setSelected(null); setContent(null); setError(""); }}>{ui.back}</button>}
    {error && <div role="alert" className="first-steps-error"><p>{error}</p><button type="button" onClick={() => setReload(v => v + 1)}>{ui.retry}</button></div>}
    {loading && <p role="status" className="first-steps-status">Carregando...</p>}
    {!selected && manifest && <div className="first-steps-units">
      {manifest.units.filter(unit => unit.enabled).sort((a,b) => a.order-b.order).map(unit =>
        <button key={unit.id} type="button" className="first-steps-unit" onClick={() => setSelected(unit)}>
          <span className="first-steps-unit-icon" aria-hidden="true">{icons[unit.id] ?? "📖"}</span>
          <strong>{unit.title}</strong><span aria-hidden="true">›</span>
        </button>
      )}
    </div>}
    {selected && content && <>
      {groups.length > 0 && <div className="first-steps-filters">
        <label htmlFor="first-steps-group">{ui.groups}</label>
        <select id="first-steps-group" value={groupId} onChange={e => { setGroupId(e.target.value); setVariationId("all"); }}>
          <option value="all">{ui.all}</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}
        </select>
        {variations.length > 0 && <select aria-label="Tipo de frase" value={variationId} onChange={e => setVariationId(e.target.value)}>
          <option value="all">{ui.all}</option>
          {variations.map(variation => <option key={variation.id} value={variation.id}>{variation.label}</option>)}
        </select>}
      </div>}
      <p className="first-steps-count">{entries.length} itens</p>
      <div className="first-steps-entries">
        {entries.map((entry,index) => {
          const primary = entry.text ?? entry.writtenForm ?? entry.form ?? entry.symbol ?? "";
          return <article key={entry.id + "-" + index} className="first-steps-entry">
            <div><strong>{primary}</strong>{entry.value !== undefined && <small>{entry.value.toLocaleString(language)}</small>}
              {entry.person && <small>{entry.person}</small>}
              {entry.level && <small>{entry.level} · {entry.type ?? "word"}</small>}
              {entry.spokenForm && entry.spokenForm !== primary && <small>{entry.spokenForm}</small>}
            </div>
            <button type="button" aria-label={ui.speak + ": " + primary} title={ui.speak} onClick={() => speak(entry)}>🔊</button>
          </article>;
        })}
      </div>
      {entries.length === 0 && <p>{ui.empty}</p>}
    </>}
  </section>;
}
