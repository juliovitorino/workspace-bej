// Presentation and local pronoun-order validation; the structural analyzer
// and inspector retain their original blocks.
import nlp from "compromise/two";
import { normalizeContractions, type FullBlock } from "./english.ts";
import type { MentalIntention } from "../../types/hashmap";

type Entry = { name: string; forms: string[]; particles: string[]; separable: boolean; origins?: string[]; catalogOnly?: boolean };
type Piece = { block: FullBlock; text: string; role: "verb" | "object" | "particle" };
export type PronounOrderIssue = { message: string; suggestion: string; kind: "separable" | "inseparable" };
export type DisplayBlock = { block: FullBlock; phrasal?: { name: string; pieces: Piece[]; separated: boolean; origins: string[]; issue?: PronounOrderIssue; embedded?: { before: string; after: string; match: string } } };
type OrderMatch = { particleAt: number; objectAt: number; end: number; issue: PronounOrderIssue };

// Explicit inflections keep recognition deterministic (including irregular verbs).
const definitions: [string, string, boolean][] = [
  ["get around to", "get gets got gotten getting", false],
  ["run out of", "run runs ran running", false],
  ["look forward to", "look looks looked looking", false],
  ["put up with", "put puts putting", false],
  ["come up with", "come comes came coming", false],
  ["look after", "look looks looked looking", false],
  ["look for", "look looks looked looking", false],
  ["get along with", "get gets got gotten getting", false],
  ["get over", "get gets got gotten getting", false],
  ["go through", "go goes went gone going", false],
  ["give up", "give gives gave given giving", true],
  ["turn off", "turn turns turned turning", true],
  ["turn on", "turn turns turned turning", true],
  ["turn down", "turn turns turned turning", true],
  ["pick up", "pick picks picked picking", true],
  ["put off", "put puts putting", true],
  ["figure out", "figure figures figured figuring", true],
  ["find out", "find finds found finding", true],
  ["work out", "work works worked working", true],
  ["sort out", "sort sorts sorted sorting", true],
  ["carry out", "carry carries carried carrying", true],
  ["bring up", "bring brings brought bringing", true],
  ["take off", "take takes took taken taking", true],
  ["take out", "take takes took taken taking", true],
  ["put away", "put puts putting", true],
  ["throw away", "throw throws threw thrown throwing", true],
  ["calm down", "calm calms calmed calming", true],
  ["wake up", "wake wakes woke woken waking", true],
  ["look up", "look looks looked looking", true],
  ["call off", "call calls called calling", true],
  ["set up", "set sets setting", true],
  ["fill out", "fill fills filled filling", true],
  ["hand in", "hand hands handed handing", true],
  ["write down", "write writes wrote written writing", true],
  ["break down", "break breaks broke broken breaking", true],
  ["show up", "show shows showed shown showing", false],
  ["come back", "come comes came coming", false],
  ["go on", "go goes went gone going", false],
];
const entries: Entry[] = definitions.map(([name, forms, separable]) => ({
  name, forms: forms.split(" "), particles: name.split(" ").slice(1), separable,
}));
const particles = new Set("about across after along around away back by down for forward in into off on out over through to together up with of".split(" "));
const pronouns = new Set("me you him her it us them myself yourself himself herself itself ourselves yourselves themselves".split(" "));
// Only known, transitive inseparable expressions may yield the inverse error.
// Other entries (e.g. show up) can have different, separable senses.
const inseparableObjects = new Set(["get around to", "run out of", "look forward to", "put up with",
  "come up with", "look after", "look for", "get along with", "go through"]);
// A following clause or possessive noun phrase is not an object pronoun.
// Limit diagnoses to a closed object or a clear trailing adjunct.
const trailingAdjunct = /^(?:yesterday|today|tonight|tomorrow|now|again|already|soon|here|there|then|please|quickly|slowly|carefully|immediately|finally|right now|later|earlier|at|in|on|before|after|for|with|from|because|when|while|and|but|or)\b/i;
const clauseTaking = new Set(["find out", "figure out", "work out"]);
const word = /^[a-z]+(?:['’-][a-z]+)*$/i;
const lexiconCache = new WeakMap<readonly MentalIntention[], Entry[]>();
function dictionary(catalog?: readonly MentalIntention[]) {
  if (!catalog?.length) return entries;
  const cached = lexiconCache.get(catalog);
  if (cached) return cached;
  const result = entries.map(e => ({ ...e, origins: [] as string[] }));
  for (const item of catalog) {
    if (item.category !== "phrasal-verbs") continue;
    // Only a literal verb + particle segment of the English pattern is safe.
    // Separation is never inferred from catalogue prose.
    for (const segment of (item.pattern ?? "").toLowerCase().split("+")) {
      const tokens = segment.trim().split(/\s+/);
      const forms = tokens[0].split("/");
      const tail = tokens.slice(1);
      if (!tail.length || tail.length > 2 || !forms.every(v => word.test(v)) ||
          !tail.every(p => particles.has(p))) continue;
      const known = result.find(e => forms.some(f => e.forms.includes(f)) &&
        e.particles.join(" ") === tail.join(" "));
      if (known) {
        if (!known.origins.includes(item.id)) known.origins.push(item.id);
      } else {
        result.push({ name: [forms[0], ...tail].join(" "), forms, particles: tail,
          separable: false, catalogOnly: true, origins: [item.id] });
      }
    }
  }
  lexiconCache.set(catalog, result);
  return result;
}
const lower = (s: string) => s.toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function literalMatches(tokens: string[], sentence: string) {
  return [...sentence.matchAll(new RegExp("(?<![\\p{L}\\p{N}_])" + tokens.map(escape).join("\\s+") +
    "(?![\\p{L}\\p{N}_])", "giu"))];
}
function wrongPronounOrder(entry: Entry, tokens: string[], at: number, sentence: string): OrderMatch | undefined {
  // Catalog-only entries have no verified separability metadata.
  if (entry.catalogOnly || (!entry.separable && !inseparableObjects.has(entry.name))) return;
  const normalized = tokens.map(lower);
  const end = at + 2 + entry.particles.length;
  // Inseparable expressions may have several particles: look forward it to
  // is just as invalid as look it forward to.
  const objectPositions = entry.separable ? [end - 1] :
    entry.particles.map((_, k) => at + 1 + k);
  for (const objectAt of objectPositions) {
    if (!pronouns.has(normalized[objectAt])) continue;
    const particlePositions = Array.from({ length: end - at - 1 }, (_, k) => at + 1 + k)
      .filter(k => k !== objectAt);
    if (entry.particles.some((p,k) => normalized[particlePositions[k]] !== p)) continue;
    const original = tokens.slice(at, end);
    const matches = literalMatches(original, sentence);
    if (!matches.length) continue;
    // A possessive noun phrase or clause subject is not an object pronoun.
    // Also avoid corrections that would leave an unrelated bare noun behind.
    if (matches.some(m => {
      const suffix = sentence.slice(m.index! + m[0].length).trimStart();
      const closed = /^[.!?](?:\s|$)/.test(suffix);
      if (entry.separable && clauseTaking.has(entry.name) && /^(?:you|it)$/.test(normalized[objectAt]))
        return !closed;
      if (entry.name === "put up with" && /^[\p{L}\p{N}]/u.test(suffix)) return true;
      return Boolean(suffix && !/^[.!?,;:]/.test(suffix) && !trailingAdjunct.test(suffix));
    })) continue;
    const surfaceParticles = particlePositions.map(k => tokens[k]);
    const corrected = [tokens[at], ...(entry.separable ? [tokens[objectAt], ...surfaceParticles] :
      [...surfaceParticles, tokens[objectAt]])].join(" ");
    // If a literal repeats, show the local correction rather than editing the wrong occurrence.
    const suggestion = matches.length === 1 ? sentence.slice(0, matches[0].index!) + corrected +
      sentence.slice(matches[0].index! + matches[0][0].length) : corrected;
    return { particleAt: particlePositions[0], objectAt, end, issue: {
      kind: entry.separable ? "separable" : "inseparable",
      message: entry.separable ?
        "Pronome objeto em posição incorreta: neste phrasal verb separável, o pronome deve ficar entre o verbo e a partícula." :
        "Pronome objeto em posição incorreta: neste phrasal verb inseparável, o pronome deve ficar depois da expressão completa.",
      suggestion: suggestion.trim(),
    } };
  }
}
function nominalObject(tokens: string[]) {
  if (tokens.length === 1 && pronouns.has(tokens[0])) return true;
  if (!tokens.length || tokens.length > 6 || !tokens.every(t => word.test(t)) ||
      tokens.some(t => /^(i|he|she|we|they|and|or|but|that|because|when|while|if)$/.test(t))) return false;
  const terms = nlp(tokens.join(" ")).json().flatMap((s: { terms: { tags: string[] }[] }) => s.terms);
  // Bounded noun phrases only; never jump over a clause or an arbitrary adverb.
  return terms.length === tokens.length &&
    terms.at(-1)?.tags.includes("Noun") &&
    terms.every((t: { tags: string[] }) =>
      !t.tags.some(tag => ["Verb", "Conjunction", "Preposition", "Adverb"].includes(tag)) &&
      t.tags.some(tag => ["Noun", "Adjective", "Determiner", "Value", "Possessive"].includes(tag)));
}
const verbBlock = (b: FullBlock) => (b.label === "[verb infinitive]" && /infinitive/i.test(b.source.role)) || /main verb|infinitive verb|simple past|present participle|gerund|past participle|^verb\b|^irregular verb/i.test(b.source.role);
const tailBlock = (b: FullBlock) => b.label === "<complement | object>" || /^(Unclassified|Determiner)$/.test(b.source.role);
const rank = ["valid","pending","unknown","hint","missing","error"] as const;
function aggregate(pieces: Piece[]): FullBlock["status"] {
  return pieces.reduce<FullBlock["status"]>((status, piece) =>
    rank.indexOf(piece.block.status) > rank.indexOf(status) ? piece.block.status : status, "valid");
}

export function groupPhrasalVerbs(blocks: readonly FullBlock[], sentence: string,
  catalog?: readonly MentalIntention[]): DisplayBlock[] {
  const expanded = blocks.map(b => ({ ...b }));
  const result: DisplayBlock[] = [];
  const lexicon = dictionary(catalog);
  for (let i = 0; i < expanded.length; i++) {
    const first = expanded[i];
    const start = first.text.trim().split(/\s+/);
    // Preserve the existing catalogue chunks unless they start at the verb.
    if (!verbBlock(first) && first.source.role !== "Chunk" &&
        !(i === 0 && first.source.role === "Unclassified")) {
      result.push({ block: first }); continue;
    }
    if (first.source.role === "Chunk" && start.length > 2) {
      // Active intention chunks may already include a subject or auxiliary.
      // Keep their original boundary and annotate the phrasal verb inside it.
      const prefix = /^(?:i|you|he|she|it|we|they|did|do|does|will|would|shall|should|can|could|may|might|must|have|has|had|not|never|already|just|to|didn't|don't|doesn't)$/i;
      const embedded = lexicon.flatMap(entry => start.flatMap((token, at) => {
        if (!entry.forms.includes(lower(token)) || !normalizeContractions(start.slice(0, at).join(" ")).text.split(/\s+/).filter(Boolean).every(t => prefix.test(t))) return [];
        const hits: { entry: Entry; at: number; particleAt: number; end: number; match: string; order?: OrderMatch }[] = [];
        const order = wrongPronounOrder(entry, start, at, sentence);
        if (order) hits.push({ entry, at, particleAt: order.particleAt, end: order.end,
          match: start.slice(at, order.end).join(" "), order });
        for (let particleAt = at + 1; particleAt <= at + (entry.separable ? 7 : 1); particleAt++) {
          const end = particleAt + entry.particles.length;
          if (!at && end === start.length) continue;
          if (entry.particles.some((p,k) => lower(start[particleAt + k] ?? "") !== p)) continue;
          if (particleAt > at + 1 && !nominalObject(start.slice(at + 1, particleAt).map(lower))) continue;
          if (particleAt === at + 1 && entry.separable && pronouns.has(lower(start[end] ?? "")) &&
            (order || !/^(?:her|you|it)$/.test(lower(start[end] ?? "")))) continue;
          const match = start.slice(at, end).join(" ");
          if (!new RegExp("(?<![\\p{L}\\p{N}_])" + start.slice(at, end).map(escape).join("\\s+") + "(?![\\p{L}\\p{N}_])", "iu").test(sentence)) continue;
          hits.push({ entry, at, particleAt, end, match });
        }
        return hits;
      })).sort((a,b) => b.entry.particles.length - a.entry.particles.length || a.particleAt - b.particleAt)[0];
      if (embedded) {
        const { entry, at, particleAt, end, match, order } = embedded;
        const pieces: Piece[] = [];
        for (let n = at; n < end; n++) {
          const role = n === at ? "verb" : order ? (n === order.objectAt ? "object" : "particle") :
            n < particleAt ? "object" : "particle";
          const last = pieces.at(-1);
          if (last?.role === role) last.text += " " + start[n];
          else pieces.push({ block: first, text: start[n], role });
        }
        result.push({ block: { ...first, label: first.label + " · phrasal verb: " + entry.name,
          status: order ? "error" : first.status },
          phrasal: { name: entry.name, separated: particleAt > at + 1, origins: entry.origins ?? [], pieces, issue: order?.issue,
            embedded: { before: start.slice(0, at).join(" "), after: start.slice(end).join(" "), match } } });
        continue;
      }
    }
    const candidates = lexicon.filter(e => e.forms.includes(lower(start[0])));
    if (!candidates.length) { result.push({ block: first }); continue; }
    // The incremental analyzer may withhold the unfinished complement until
    // punctuation. Recover only a clearly matched pronoun-order error from
    // that raw suffix, without changing its original analysis or gap.
    if (start.length === 1 && expanded.slice(i + 1).every(b => b.text === "Ø" || b.text === "…")) {
      const occurrences = literalMatches(start, sentence);
      if (occurrences.length === 1) {
        const remaining = sentence.slice(occurrences[0].index! + occurrences[0][0].length).trimStart();
        const suffix = remaining.match(/^[a-z]+(?:\s+[a-z]+)*/i)?.[0]?.split(/\s+/) ?? [];
        if (suffix.length && candidates.some(e => wrongPronounOrder(e, [...start, ...suffix], 0, sentence))) {
          const text = suffix.join(" ");
          expanded.splice(i + 1, 0, { text, label: "<complement | object>", status: "pending",
            source: { text, role: "Object / complement", status: "pending" } });
        }
      }
    }
    const tokens: { text: string; index: number }[] = [];
    for (let j = i; j < expanded.length && (j === i || tailBlock(expanded[j]) ||
      (i === 0 && first.source.role === "Unclassified" && pronouns.has(lower(expanded[j].text)) &&
        expanded.slice(j + 1).every(b => b.text === "Ø"))); j++) {
      for (const token of expanded[j].text.trim().split(/\s+/)) tokens.push({ text: token, index: j });
      if (tokens.length > 12) break;
    }
    const normalized = tokens.map(t => lower(t.text));
    const hits: { entry: Entry; particleAt: number; end: number; order?: OrderMatch }[] = [];
    for (const entry of candidates) {
      const order = wrongPronounOrder(entry, tokens.map(t => t.text), 0, sentence);
      if (order && !(first.source.role === "Chunk" && order.end < start.length))
        hits.push({ entry, particleAt: order.particleAt, end: order.end, order });
      for (let at = 1; at <= (entry.separable ? 7 : 1); at++) {
        const end = at + entry.particles.length;
        if (entry.particles.some((p, k) => normalized[at + k] !== p)) continue;
        if (at > 1 && !nominalObject(normalized.slice(1, at))) continue;
        if (at === 1 && entry.separable && pronouns.has(normalized[end]) &&
            (order || !/^(?:her|you|it)$/.test(normalized[end]))) continue;
        if (at === 1 && entry.name === "look up" &&
            /^(?:(?:the|a|an) )?(?:street|road|hill|stairs|path|sky)\b/.test(normalized.slice(end).join(" "))) continue;
        if (first.source.role === "Chunk" && end < start.length) continue;
        // Verify spelling/adjacency against the actual input, including punctuation.
        const literal = tokens.slice(0, end).map(t => escape(t.text)).join("\\s+");
        if (!new RegExp("(?<![\\p{L}\\p{N}_])" + literal + "(?![\\p{L}\\p{N}_])","iu").test(sentence)) continue;
        hits.push({ entry, particleAt: at, end });
      }
    }
    const hit = hits.sort((a,b) => b.entry.particles.length - a.entry.particles.length ||
      Number(Boolean(b.order)) - Number(Boolean(a.order)) || a.particleAt - b.particleAt)[0];
    if (!hit) { result.push({ block: first }); continue; }
    const pieces: Piece[] = [];
    for (let n = 0; n < hit.end; n++) {
      const token = tokens[n], block = expanded[token.index];
      const role = n === 0 ? "verb" : hit.order ? (n === hit.order.objectAt ? "object" : "particle") :
        n < hit.particleAt ? "object" : "particle";
      const last = pieces.at(-1);
      if (last?.role === role && last.block === block) last.text += " " + token.text;
      else pieces.push({ block, text: token.text, role });
    }
    const consumed = tokens[hit.end - 1].index;
    const leftovers = tokens.slice(hit.end).filter(t => t.index === consumed);
    const text = tokens.slice(0, hit.end).map(t => t.text).join(" ");
    result.push({ block: { ...first, label: "[phrasal verb] · " + hit.entry.name,
      text, status: hit.order ? "error" : aggregate(pieces) },
      phrasal: { name: hit.entry.name, pieces, separated: hit.particleAt > 1,
        origins: hit.entry.origins ?? [], issue: hit.order?.issue } });
    if (leftovers.length) {
      expanded[consumed] = { ...expanded[consumed], text: leftovers.map(t => t.text).join(" ") };
      i = consumed - 1;
    } else i = consumed;
  }
  return result;
}
