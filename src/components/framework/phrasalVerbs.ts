// Presentation only: the structural analyzer, inspector and validation retain
// their original blocks. Only consecutive display ranges are grouped here.
import nlp from "compromise/two";
import type { FullBlock } from "./english.ts";
import type { MentalIntention } from "../../types/hashmap";

type Entry = { name: string; forms: string[]; particles: string[]; separable: boolean; origins?: string[] };
type Piece = { block: FullBlock; text: string; role: "verb" | "object" | "particle" };
export type DisplayBlock = { block: FullBlock; phrasal?: { name: string; pieces: Piece[]; separated: boolean; origins: string[]; embedded?: { before: string; after: string; match: string } } };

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
const pronouns = new Set("me you him her it us them".split(" "));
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
          separable: false, origins: [item.id] });
      }
    }
  }
  lexiconCache.set(catalog, result);
  return result;
}
const lower = (s: string) => s.toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
const verbBlock = (b: FullBlock) => /main verb|simple past|present participle|gerund|past participle|^verb\b|^irregular verb/i.test(b.source.role);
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
      const prefix = /^(?:i|you|he|she|it|we|they|did|do|does|will|would|can|could|may|might|must|have|has|had|not|never|already|just|to|didn't|don't|doesn't)$/i;
      const embedded = lexicon.flatMap(entry => start.flatMap((token, at) => {
        if (!entry.forms.includes(lower(token)) || !start.slice(0, at).every(t => prefix.test(t))) return [];
        const hits: { entry: Entry; at: number; particleAt: number; end: number; match: string }[] = [];
        for (let particleAt = at + 1; particleAt <= at + (entry.separable ? 7 : 1); particleAt++) {
          const end = particleAt + entry.particles.length;
          if (!at && end === start.length) continue;
          if (entry.particles.some((p,k) => lower(start[particleAt + k] ?? "") !== p)) continue;
          if (particleAt > at + 1 && !nominalObject(start.slice(at + 1, particleAt).map(lower))) continue;
          if (particleAt === at + 1 && entry.separable && pronouns.has(lower(start[end] ?? ""))) continue;
          const match = start.slice(at, end).join(" ");
          if (!new RegExp("(?<![\\p{L}\\p{N}_])" + start.slice(at, end).map(escape).join("\\s+") + "(?![\\p{L}\\p{N}_])", "iu").test(sentence)) continue;
          hits.push({ entry, at, particleAt, end, match });
        }
        return hits;
      })).sort((a,b) => b.entry.particles.length - a.entry.particles.length || a.particleAt - b.particleAt)[0];
      if (embedded) {
        const { entry, at, particleAt, end, match } = embedded;
        const pieces: Piece[] = [{ block: first, text: start[at], role: "verb" }];
        if (particleAt > at + 1) pieces.push({ block: first, text: start.slice(at + 1, particleAt).join(" "), role: "object" });
        pieces.push({ block: first, text: start.slice(particleAt, end).join(" "), role: "particle" });
        result.push({ block: { ...first, label: first.label + " · phrasal verb: " + entry.name },
          phrasal: { name: entry.name, separated: particleAt > at + 1, origins: entry.origins ?? [], pieces,
            embedded: { before: start.slice(0, at).join(" "), after: start.slice(end).join(" "), match } } });
        continue;
      }
    }
    const candidates = lexicon.filter(e => e.forms.includes(lower(start[0])));
    if (!candidates.length) { result.push({ block: first }); continue; }
    const tokens: { text: string; index: number }[] = [];
    for (let j = i; j < expanded.length && (j === i || tailBlock(expanded[j])); j++) {
      for (const token of expanded[j].text.trim().split(/\s+/)) tokens.push({ text: token, index: j });
      if (tokens.length > 12) break;
    }
    const normalized = tokens.map(t => lower(t.text));
    const hits: { entry: Entry; particleAt: number; end: number }[] = [];
    for (const entry of candidates) {
      for (let at = 1; at <= (entry.separable ? 7 : 1); at++) {
        const end = at + entry.particles.length;
        if (entry.particles.some((p, k) => normalized[at + k] !== p)) continue;
        if (at > 1 && !nominalObject(normalized.slice(1, at))) continue;
        if (at === 1 && entry.separable && pronouns.has(normalized[end])) continue;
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
      a.particleAt - b.particleAt)[0];
    if (!hit) { result.push({ block: first }); continue; }
    const pieces: Piece[] = [];
    for (let n = 0; n < hit.end; n++) {
      const token = tokens[n], block = expanded[token.index];
      const role = n === 0 ? "verb" : n < hit.particleAt ? "object" : "particle";
      const last = pieces.at(-1);
      if (last?.role === role && last.block === block) last.text += " " + token.text;
      else pieces.push({ block, text: token.text, role });
    }
    const consumed = tokens[hit.end - 1].index;
    const leftovers = tokens.slice(hit.end).filter(t => t.index === consumed);
    const text = tokens.slice(0, hit.end).map(t => t.text).join(" ");
    result.push({ block: { ...first, label: "[phrasal verb] · " + hit.entry.name,
      text, status: aggregate(pieces) },
      phrasal: { name: hit.entry.name, pieces, separated: hit.particleAt > 1,
        origins: hit.entry.origins ?? [] } });
    if (leftovers.length) {
      expanded[consumed] = { ...expanded[consumed], text: leftovers.map(t => t.text).join(" ") };
      i = consumed - 1;
    } else i = consumed;
  }
  return result;
}
