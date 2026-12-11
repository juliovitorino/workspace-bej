import { useEffect, useMemo, useState } from "react";
import "./firstSteps.css";
import { FirstStepsPresentation, type PresentationCard } from "./FirstStepsPresentation";
import type { MentalIntention, HashmapExampleV4 } from "../../types/hashmap";

type Unit = { id: string; file: string; title: string; order: number; enabled: boolean };
type Manifest = { language: string; title: string; units: Unit[] };
type Entry = { id: string; symbol?: string; form?: string; text?: string; writtenForm?: string; spokenForm?: string; person?: string; value?: number; level?: string; type?: string };
type Group = { id: string; title: string; order?: number; items?: Entry[]; variations?: { id: string; label: string; examples: Entry[] }[] };
type Verb = { id: string; title: string; order: number; groups: Group[] };
type UnitData = { title: string; items?: Entry[]; groups?: Group[]; verbs?: Verb[] };
type GlobalManifest = { defaultLanguage: string; languages: { language: string; manifest: string; enabled: boolean }[] };

const BASE = "/primeiros-passos/";
const icons: Record<string, string> = { alphabet: "🔤", numbers: "🔢", pronouns: "👥", "sentence-structures": "🧩", vocabulary: "📚" };
const labels: Record<string, Record<string, string>> = {
  "pt-BR": { home: "Visão geral", back: "Voltar às unidades", choose: "Escolha uma unidade para começar", all: "Todos", empty: "Nenhum conteúdo disponível", retry: "Tentar novamente", speak: "Ouvir", groups: "Categorias" },
  "en-US": { home: "Overview", back: "Back to units", choose: "Choose a unit to get started", all: "All", empty: "No content available", retry: "Try again", speak: "Listen", groups: "Categories" },
  "es-ES": { home: "Vista general", back: "Volver a las unidades", choose: "Elige una unidad para empezar", all: "Todos", empty: "No hay contenido disponible", retry: "Reintentar", speak: "Escuchar", groups: "Categorías" },
  "fr-FR": { home: "Vue d'ensemble", back: "Retour aux unités", choose: "Choisissez une unité pour commencer", all: "Tous", empty: "Aucun contenu disponible", retry: "Réessayer", speak: "Écouter", groups: "Catégories" }
};


// Pronouns do not have identical cardinality across languages. Align grammatical
// roles explicitly instead of assuming example IDs or array positions match.
const roleByPerson: Record<string, Record<string, string>> = {
  "pt-BR": { eu:"first", tu:"second", ele:"third-m", ela:"third-f", "nós":"first-pl", "vós":"second-pl", eles:"third-pl-m", elas:"third-pl-f", "você":"formal", "vocês":"formal-pl" },
  "en-US": { I:"first", you:"second", he:"third-m", she:"third-f", it:"third-neutral", we:"first-pl", they:"third-pl-m" },
  "es-ES": { yo:"first", "tú":"second", "él":"third-m", ella:"third-f", nosotros:"first-pl", nosotras:"first-pl", vosotros:"second-pl", vosotras:"second-pl", ellos:"third-pl-m", ellas:"third-pl-f", usted:"formal", ustedes:"formal-pl" },
  "fr-FR": { je:"first", tu:"second", il:"third-m", elle:"third-f", on:"collective", nous:"first-pl", vous:"formal", ils:"third-pl-m", elles:"third-pl-f" }
};
const roleFallbacks: Record<string, string[]> = {
  first:["first"], second:["second","formal"], "third-m":["third-m","third-neutral"], "third-f":["third-f","third-m"],
  "third-neutral":["third-neutral","third-m"], "first-pl":["first-pl","collective"], "second-pl":["second-pl","formal-pl","formal"],
  "third-pl-m":["third-pl-m","third-pl-f"], "third-pl-f":["third-pl-f","third-pl-m"],
  formal:["formal","second","second-pl"], "formal-pl":["formal-pl","second-pl","formal"],
  collective:["collective","first-pl"]
};
function originFor(entry: Entry, unitId: string, target: UnitData, origin: UnitData, targetLanguage: string, originLanguage: string): Entry | undefined {
  if (unitId !== "sentence-structures") {
    const originItems = origin.items ?? origin.groups?.flatMap(group => group.items ?? []) ?? [];
    return originItems.find(item => item.id === entry.id);
  }
  const group = target.groups?.find(group => group.variations?.some(v => v.examples.includes(entry)));
  const variation = group?.variations?.find(v => v.examples.includes(entry));
  const sourceExamples = origin.groups?.find(g => g.id === group?.id)?.variations?.find(v => v.id === variation?.id)?.examples ?? [];
  const role = roleByPerson[targetLanguage]?.[entry.person ?? ""] ?? roleByPerson[targetLanguage]?.[(entry.person ?? "").toUpperCase() === "I" ? "I" : entry.person ?? ""];
  const sourceRoles = roleByPerson[originLanguage] ?? {};
  for (const candidate of roleFallbacks[role ?? ""] ?? [role]) {
    const match = sourceExamples.find(item => sourceRoles[item.person ?? ""] === candidate);
    if (match) return match;
  }
  return sourceExamples.find(item => item.id === entry.id);
}
function display(entry: Entry) {
  return entry.text ?? entry.writtenForm ?? entry.form ?? entry.symbol ?? "";
}

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, { signal });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json() as Promise<T>;
}

export function FirstStepsPage({ language, sourceLanguage }: { language: string; sourceLanguage: string }) {
  const ui = labels[sourceLanguage] ?? labels["pt-BR"];
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [sourceManifest, setSourceManifest] = useState<Manifest | null>(null);
  const [selected, setSelected] = useState<Unit | null>(null);
  const [content, setContent] = useState<UnitData | null>(null);
  const [sourceContent, setSourceContent] = useState<UnitData | null>(null);
  const [groupId, setGroupId] = useState<string>("all");
  const [verbId, setVerbId] = useState<string>("work");
  const [presentationCards, setPresentationCards] = useState<PresentationCard[] | null>(null);
  const [presentationShuffle, setPresentationShuffle] = useState(false);
  const [variationId, setVariationId] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setManifest(null); setSourceManifest(null); setSelected(null); setPresentationCards(null); setContent(null); setSourceContent(null); setError(""); setLoading(true);
    (async () => {
      const global = await readJson<GlobalManifest>("manifest.json", controller.signal);
      const available = global.languages.find(item => item.language === language && item.enabled);
      if (!available) throw new Error("Idioma não disponível neste módulo: " + language);
      const source = global.languages.find(item => item.language === sourceLanguage && item.enabled);
      if (!source) throw new Error("Idioma de origem não disponível: " + sourceLanguage);
      const [next, origin] = await Promise.all([readJson<Manifest>(available.manifest, controller.signal), readJson<Manifest>(source.manifest, controller.signal)]);
      if (!controller.signal.aborted) { setManifest(next); setSourceManifest(origin); }
    })().catch(e => { if (!controller.signal.aborted) setError(String(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [language, sourceLanguage, reload]);

  useEffect(() => {
    if (!selected || !manifest) return;
    const controller = new AbortController();
    setContent(null); setSourceContent(null); setPresentationCards(null); setError(""); setLoading(true); setGroupId("all"); setVariationId("all"); setVerbId("work");
    Promise.all([readJson<UnitData>(manifest.language + "/" + selected.file, controller.signal),
      readJson<UnitData>(sourceLanguage + "/" + selected.file, controller.signal)])
      .then(([target, origin]) => { if (!controller.signal.aborted) { setContent(target); setSourceContent(origin); } })
      .catch(e => { if (!controller.signal.aborted) setError(String(e)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [selected, manifest, sourceLanguage, reload]);

  const verbs = content?.verbs ?? [];
  const activeVerb = verbs.find(verb => verb.id === verbId) ?? verbs[0];
  const groups = useMemo(() => [...(activeVerb?.groups ?? content?.groups ?? [])].sort((a,b) => (a.order ?? 0) - (b.order ?? 0)), [content, activeVerb]);
  const currentGroups = groupId === "all" ? groups : groups.filter(group => group.id === groupId);
  const entries = content?.items ?? currentGroups.flatMap(group => group.items ?? group.variations?.filter(v => variationId === "all" || variationId === v.id).flatMap(v => v.examples) ?? []);
  const variations = groups.find(group => group.id === groupId)?.variations ?? [];
  const originGroups = sourceContent?.verbs?.find(verb => verb.id === verbId)?.groups ?? sourceContent?.groups ?? [];
  const originVerbTitle = (id: string) => sourceContent?.verbs?.find(verb => verb.id === id)?.title ?? verbs.find(verb => verb.id === id)?.title ?? id;
  const originTitle = (id: string) => sourceManifest?.units.find(unit => unit.id === id)?.title ?? manifest?.units.find(unit => unit.id === id)?.title ?? id;
  const originGroupTitle = (id: string) => originGroups.find(group => group.id === id)?.title ?? groups.find(group => group.id === id)?.title ?? id;
  const originVariationLabel = (id: string) => originGroups.flatMap(group => group.variations ?? []).find(v => v.id === id)?.label ?? id;

  function startPresentation() {
    if (!selected || !content || !sourceContent || entries.length === 0) return;
    const target = activeVerb ? { ...content, groups } : content;
    const origin = sourceContent.verbs?.length ? { ...sourceContent, groups: originGroups } : sourceContent;
    setPresentationCards(entries.map((entry, index) => {
      const originEntry = originFor(entry, selected.id, target, origin, language, sourceLanguage);
      const source = originEntry ? display(originEntry) : "";
      const targetText = display(entry);
      const id = entry.id + "-" + index;
      const item = { id, intention: source, targetIntention: targetText, examples: [] } as unknown as MentalIntention;
      const audioExample = { id, exampleItem: entry.spokenForm || targetText, intent: "" } as HashmapExampleV4;
      return { id, intentionId: id, isExample: true, source, target: targetText, audioExample, item, favorite: false, level: entry.level ?? "A1" };
    }));
  }

  function speak(entry: Entry) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    // Alphabet cards display the symbol, but must synthesize the letter name.
    const text = selected?.id === "alphabet" ? (entry.spokenForm || display(entry)) : (display(entry) || entry.spokenForm || "");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    window.speechSynthesis.speak(utterance);
  }

  return <section className="first-steps" aria-label={sourceManifest?.title ?? "Primeiros Passos"}>
    <header className="first-steps-header">
      <div><h1>{sourceManifest?.title ?? "Primeiros Passos"}</h1><p>{selected ? originTitle(selected.id) : ui.choose}</p></div>
    </header>
    {selected && <button className="first-steps-back" type="button" onClick={() => { window.speechSynthesis?.cancel(); setSelected(null); setContent(null); setError(""); }}>{ui.back}</button>}
    {error && <div role="alert" className="first-steps-error"><p>{error}</p><button type="button" onClick={() => setReload(v => v + 1)}>{ui.retry}</button></div>}
    {loading && <p role="status" className="first-steps-status">Carregando...</p>}
    {!selected && manifest && sourceManifest && <div className="first-steps-units">
      {manifest.units.filter(unit => unit.enabled).sort((a,b) => a.order-b.order).map(unit =>
        <button key={unit.id} type="button" className="first-steps-unit" onClick={() => setSelected(unit)}>
          <span className="first-steps-unit-icon" aria-hidden="true">{icons[unit.id] ?? "📖"}</span>
          <strong>{originTitle(unit.id)}</strong><span aria-hidden="true">›</span>
        </button>
      )}
    </div>}
    {selected && content && sourceContent && <>
      {groups.length > 0 && <div className="first-steps-filters">
        {selected.id === "sentence-structures" && verbs.length > 0 && <><label htmlFor="first-steps-verb">{({ "pt-BR": "Verbo", "en-US": "Verb", "es-ES": "Verbo", "fr-FR": "Verbe" } as Record<string,string>)[sourceLanguage] ?? "Verbo"}</label><select id="first-steps-verb" value={verbId} onChange={e => { setVerbId(e.target.value); setGroupId("all"); setVariationId("all"); }}>{verbs.map(verb => <option key={verb.id} value={verb.id}>{originVerbTitle(verb.id)}</option>)}</select></>}

        <label htmlFor="first-steps-group">{ui.groups}</label>
        <select id="first-steps-group" value={groupId} onChange={e => { setGroupId(e.target.value); setVariationId("all"); }}>
          <option value="all">{ui.all}</option>
          {groups.map(group => <option key={group.id} value={group.id}>{originGroupTitle(group.id)}</option>)}
        </select>
        {variations.length > 0 && <select aria-label={sourceLanguage === "pt-BR" ? "Tipo de frase" : ui.groups} value={variationId} onChange={e => setVariationId(e.target.value)}>
          <option value="all">{ui.all}</option>
          {variations.map(variation => <option key={variation.id} value={variation.id}>{originVariationLabel(variation.id)}</option>)}
        </select>}
      </div>}
      {entries.length > 0 && <button type="button" className="first-steps-start-presentation" onClick={startPresentation}>{({ "pt-BR": "Iniciar apresentação", "en-US": "Start presentation", "es-ES": "Iniciar presentación", "fr-FR": "Démarrer la présentation" } as Record<string,string>)[sourceLanguage] ?? "Iniciar apresentação"} · {entries.length}</button>}
      <p className="first-steps-count">{entries.length} itens</p>
      <div className="first-steps-entries">
        {entries.map((entry,index) => {
          const primary = display(entry);
          const corresponding = originFor(entry, selected.id, activeVerb ? { ...content, groups } : content, sourceContent.verbs?.length ? { ...sourceContent, groups: originGroups } : sourceContent, language, sourceLanguage);
          return <article key={entry.id + "-" + index} className="first-steps-entry">
            <div className="first-steps-entry-text">
              <span className="first-steps-origin" lang={sourceLanguage}><small>{sourceLanguage}</small>{corresponding ? display(corresponding) : "—"}</span>
              <strong lang={language}>{primary}</strong>
              {entry.value !== undefined && <small>{entry.value.toLocaleString(language)}</small>}
              {entry.level && <small>{entry.level} · {entry.type ?? "word"}</small>}
            </div>
            <button type="button" aria-label={ui.speak + ": " + primary} title={ui.speak} onClick={() => speak(entry)}>🔊</button>
          </article>;
        })}
      </div>
      {entries.length === 0 && <p>{ui.empty}</p>}
    </>}
    {presentationCards && <FirstStepsPresentation cards={presentationCards} initialIndex={0} progressScope={"first-steps:"+selected?.id+":"+(selected?.id === "sentence-structures" ? verbId : "all")+":"+groupId+":"+variationId} language={language as import("../../config/languages").StudentLanguage} sourceLanguage={sourceLanguage as import("../../config/languages").SourceLanguage} onClose={() => setPresentationCards(null)} shuffle={presentationShuffle} onToggleShuffle={() => setPresentationShuffle(value => !value)} onShowDetails={() => undefined} onToggleFavorite={() => undefined} presentationKind="chunks" />}
  </section>;
}
