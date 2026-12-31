import nlp from "compromise/two";
import {
  validateIntention,
  type IntentionValidationResult,
} from "../../services/intentionValidator.ts";
import type { MentalIntention } from "../../types/hashmap";
import { analyzeEnglish, fullBlocks, normalizeContractions, type Part } from "./english.ts";
import type { Analysis } from "./inspection.ts";

type Slot = {
  label: string;
  choices: string[];
  type: "literal" | "subject" | "possessive" | "base" | "ing" | "modal";
};
type Row = {
  expected: string;
  actual: string;
  state: "hit" | "missing" | "pending" | "wrong" | "unknown";
};
const normalize = (s: string) =>
  s.normalize("NFKC").replace(/[‘’]/g, "'").toLowerCase();
const words = (s: string) => s.match(/[\p{L}\d]+(?:['’‐-][\p{L}\d]+)*/gu) ?? [];
// Only compile a bounded, unambiguous subset of the descriptive notation.
// Unknown formats remain under the catalogue validator's authority.
function compile(pattern: string): Slot[] {
  const slots: Slot[] = [];
  if (!pattern || pattern.length > 180) return [];
  for (const segment of normalize(pattern)
    .split("+")
    .map((s) => s.trim())) {
    const type = (
      {
        subject: "subject",
        possessive: "possessive",
        modal: "modal",
        "base verb": "base",
        "verb-ing": "ing",
        "verb (base form)": "base",
      } as Record<string, Slot["type"]>
    )[segment];
    if (type && typeof type === "string") {
      slots.push({ label: segment, choices: [], type });
      continue;
    }
    if (segment === "verb" && slots.at(-1)?.choices.includes("to")) {
      slots.push({ label: "verb", choices: [], type: "base" });
      continue;
    }
    if (
      !/^[a-z'/( )-]+$/.test(segment) ||
      /\b(verb|object|noun|adjective|adverb|someone|something|optional|complement|clause|or|gerund|participle|pronoun|statement|question|infinitive|subject|be|phrase|action|sentence|sb|sth)\b/.test(
        segment,
      )
    )
      return [];
    for (const label of segment.split(/\s+/)) {
      if (!/^[a-z'-]+(?:\(s\))?(?:\/[a-z'-]+)*$/.test(label)) return [];
      const choices = label
        .split("/")
        .flatMap((c) =>
          c.endsWith("(s)") ? [c.slice(0, -3), c.slice(0, -3) + "s"] : [c],
        );
      slots.push({ label, choices, type: "literal" });
    }
  }
  return slots.length <= 24 && slots.some((s) => s.type === "literal")
    ? slots
    : [];
}
function matches(slot: Slot, w: string, subjects: Set<string>) {
  switch (slot.type) {
    case "subject":
      return subjects.has(w) || /^(i|you|we|they|he|she|it)$/.test(w);
    case "possessive":
      return /^(my|our|your|their|his|her|its)$/.test(w);
    case "modal":
      return /^(can|could|may|might|must|will|would|shall|should)$/.test(w);
    case "ing":
      return w.endsWith("ing");
    case "base":
      return nlp(w).has("#Infinitive");
    default:
      return slot.choices.includes(w);
  }
}

export function inspectIntention(
  text: string,
  intention: MentalIntention,
  analyses: Analysis[],
  validation?: IntentionValidationResult,
  catalog?: readonly MentalIntention[],
) {
  const rule = validation ?? validateIntention(text, intention, "en-US");
  const pattern =
    intention.pattern?.trim() || intention.structure?.trim() || "";
  const slots = compile(pattern);
  const subjects = new Set(
    analyses.flatMap((a) =>
      a.parts.filter((p) => p.role === "Subject").map((p) => normalize(p.text)),
    ),
  );
  const original = words(text),
    input = original.map(normalize);
  const closed = /[.!?]\s*$/.test(text);
  let best: Row[] = [],
    score = 0,
    at = 0,
    end = 0;
  // Never assemble a match out of fragments in different sentences.
  const boundaries = new Set<number>();
  let offset = 0;
  for (const s of text.split(/[.!?\n]+/)) {
    offset += words(s).length;
    boundaries.add(offset);
  }
  // A subject slot may correspond to several original tokens. Use the
  // parser's complete nominal span; never cross the sentence boundary.
  const subjectPhrases = [...subjects].map(s => words(s)).filter(s => s.length > 1)
    .sort((a, b) => b.length - a.length);
  function matchLength(slot: Slot, at: number, start: number) {
    if (slot.type === "subject") {
      const phrase = subjectPhrases.find(p => p.every((w, k) =>
        input[at + k] === w && (at + k === start || !boundaries.has(at + k))));
      if (phrase) return phrase.length;
    }
    return matches(slot, input[at], subjects) ? 1 : 0;
  }
  for (let start = 0; slots.length && start < input.length; start++) {
    if (!matchLength(slots[0], start, start)) continue;
    let j = start,
      skipped = false;
    const rows: Row[] = [];
    for (const [n, slot] of slots.entries()) {
      const value = j > start && boundaries.has(j) ? undefined : input[j];
      const expected = slot.label;
      if (!value) {
        rows.push({
          expected,
          actual: "",
          state: closed || j < input.length ? "missing" : "pending",
        });
        continue;
      }
      const length = matchLength(slot, j, start);
      if (length) {
        rows.push({ expected, actual: original.slice(j, j + length).join(" "), state: "hit" });
        j += length;
        continue;
      }
      if (
        !skipped &&
        slot.type === "literal" &&
        slots[n + 1]?.type === "literal" &&
        matches(slots[n + 1], value, subjects)
      ) {
        skipped = true;
        rows.push({ expected, actual: "", state: "missing" });
        continue;
      }
      const partial = !closed && j === input.length - 1;
      const state = partial
        ? "pending"
        : slot.type === "base"
          ? nlp(value).has("#Verb")
            ? "wrong"
            : "unknown"
          : "wrong";
      rows.push({ expected, actual: original[j++], state });
      break;
    }
    const hits = rows.filter((r) => r.state === "hit").length;
    if (
      hits > score ||
      (hits === score && rows.every((r) => r.state === "hit"))
    ) {
      best = rows;
      score = hits;
      at = start;
      end = j;
    }
    if (hits === slots.length) break;
  }
  const complete = score === slots.length && slots.length > 0;
  const aligned = score >= 2 || complete || (score === 1 && input.length === 1);
  // Explicit variants can differ from the displayed reference pattern.
  const reference =
    aligned &&
    (rule.status !== "found" ||
      complete ||
      (best.some((r) => r.expected.includes("verb")) &&
        score >= slots.length - 1));
  const rows = reference ? best : [];
  const issue = rows.find((r) => r.state !== "hit");
  const matched = complete
    ? original.slice(at, end).join(" ")
    : rule.matchedText || "";
  const state =
    issue?.state === "pending"
      ? "pending"
      : issue?.state === "unknown"
        ? "unknown"
        : issue
          ? "review"
          : rule.status === "found"
            ? "found"
            : rule.status === "unavailable"
              ? "unavailable"
              : !closed
                ? "pending"
                : "missing";
  const note =
    issue?.state === "missing"
      ? "Falta “" + issue.expected + "” no padrão."
      : issue?.state === "wrong"
        ? issue.expected.includes("verb")
          ? "Confira a forma do verbo “" + issue.actual + "”."
          : "O padrão pede “" + issue.expected + "” nesta posição."
        : issue?.state === "pending"
          ? "Próximo bloco esperado · " + issue.expected
          : "";
  const index = matched ? normalize(text).indexOf(normalize(matched)) : -1;
  const complement =
    index >= 0
      ? text
          .slice(index + matched.length)
          .split(/[.!?\n]/)[0]
          .trim()
      : "";
  // Correlate the candidate span with existing grammatical blocks by token
  // offset, even when a single parser block covers more than the pattern.
  const spanStart = complete
    ? at
    : index >= 0
      ? words(text.slice(0, index)).length
      : -1;
  const spanEnd = complete ? end : spanStart + words(matched).length;
  // The catalog and its validator still see the original tokens. Convert
  // their boundaries to the expanded grammar token coordinates.
  const grammarBoundaries = [0];
  for (const analysis of analyses) {
    const offset = grammarBoundaries.at(-1)!;
    grammarBoundaries.push(...analysis.wordBoundaries.slice(1).map(n => n + offset));
  }
  const grammarStart = grammarBoundaries[spanStart] ?? -1;
  const grammarEnd = grammarBoundaries[spanEnd] ?? -1;
  const grammarLength = grammarBoundaries.at(-1);
  const alignedGrammar = grammarBoundaries.length === input.length + 1;
  let cursor = 0;
  const overlap = analyses
    .flatMap((a) => a.parts)
    .filter((part) => {
      const from = cursor;
      cursor += words(part.text).length;
      return (
        grammarStart >= 0 &&
        from < grammarEnd &&
        cursor > grammarStart &&
        from !== cursor
      );
    });
  const relatedParts = alignedGrammar && cursor === grammarLength ? overlap : [];
  // Narrow only the aligned generic prepositional block. Never override
  // explicit grammatical diagnostics, unrelated phrases or another sentence.
  const last = rows.at(-1);
  const infinitive =
    slots.at(-1)?.type === "base" &&
    rows.length === slots.length &&
    rows.at(-2)?.actual.toLowerCase() === "to" &&
    rows.slice(0, -1).every((r) => r.state === "hit");
  let refined = analyses;
  if (
    infinitive &&
    last &&
    alignedGrammar && cursor === grammarLength &&
    (last.state === "wrong" || (complete && rule.status === "found"))
  ) {
    let offset = 0;
    refined = analyses.map((a) => ({
      ...a,
      parts: a.parts.flatMap((part): Part[] => {
        const start = offset;
        offset += words(part.text).length;
        if (
          start !== grammarBoundaries[end - 2] ||
          part.role !== "Prepositional phrase" ||
          part.status !== "valid"
        )
          return [part];
        const [to, verb, ...tail] = part.text.split(/\s+/);
        if (
          !verb ||
          normalize(to) !== "to" ||
          normalize(verb) !== normalize(last.actual)
        )
          return [part];
        const chunk: Part = complete
          ? {
              text: to + " " + verb,
              role: "Infinitive complement",
              status: "valid",
            }
          : {
              text: to + " " + verb,
              role: "Infinitive complement",
              status: "error",
              note: "Após to, use o verbo na forma base.",
            };
        const replacement: Part[] = [chunk];
        if (tail.length)
          replacement.push({
            text: tail.join(" "),
            role: "Complement",
            status: part.status,
          });
        const idx = relatedParts.indexOf(part);
        if (idx >= 0) relatedParts[idx] = chunk;
        return replacement;
      }),
    }));
  }
  return {
    refined: applyChunks(text, intention, refined, slots, catalog),
    pattern,
    rule,
    rows,
    relatedParts,
    state,
    note,
    matched,
    complement,
    required: reference ? slots.length : 0,
    hits: reference ? score : 0,
  } as const;
}

type Span = {
  start: number;
  end: number;
  base: boolean;
  origins: NonNullable<Part["chunkOrigins"]>;
};
type ChunkNode = {
  children: Map<string, ChunkNode>;
  owners?: Map<string, { item: MentalIntention; base: boolean }>;
};
// Share a token trie between all training fields. Replacing the catalog
// invalidates the cache without retaining previous language selections.
const indexes = new WeakMap<readonly MentalIntention[], ChunkNode>();
function catalogIndex(catalog: readonly MentalIntention[]) {
  const cached = indexes.get(catalog);
  if (cached) return cached;
  const root: ChunkNode = { children: new Map() };
  for (const item of catalog) {
    const base =
      compile(item.pattern?.trim() || item.structure?.trim() || "").at(-1)
        ?.type === "base";
    for (const example of item.examples ?? []) {
      const tokens = words(example.enIntent ?? "").map(normalize);
      if (!tokens.length) continue;
      let node = root;
      for (const token of tokens) {
        let child = node.children.get(token);
        if (!child) {
          child = { children: new Map() };
          node.children.set(token, child);
        }
        node = child;
      }
      node.owners ??= new Map();
      node.owners.set(item.id, { item, base });
    }
  }
  indexes.set(catalog, root);
  return root;
}
function origin(item: MentalIntention, active: boolean) {
  return { id: item.id, title: item.intention, active };
}

// Resolve roles in context, without a separate word list. A fixed expression
// can contain structural words, but a chain of operators such as "will not"
// must keep its individual slots unless it is the active exercise.
const structuralLabels = new Set([
  "[ WH ]",
  "[object:optional]",
  "[<Subject>]",
  "[will]",
  "[modal verb]",
  "[auxiliary verb]",
  "[to be]",
  "[been]",
  "[being]",
  "[not]",
  "[even]",
  "[frequency]",
  "[frequency_habit]",
  "[adverb_addition]",
  "[purpose marker]",
  "[infinitive marker]",
  "[frequency_window]",
  "[frequency_emphasis]",
]);
function structuralTokens(parts: Part[]) {
  const roles = new Map<Part, string>();
  for (const block of fullBlocks(parts)) {
    if (block.source.role === "Sentence modifier") continue;
    if (block.label !== "Ø" && block.text !== "Ø" && block.status !== "unknown")
      roles.set(block.source, block.label);
  }
  return parts.flatMap((part) => words(part.text).map(() => roles.get(part)));
}

// Only protect positively identified operator chains. A literal lexical
// "have" (e.g. have a car) or an ordinary active chunk remains eligible.
// Normalized word coordinates also cover one-token contractions.
function perfectOperatorWords(parts: Part[], boundaries: number[]) {
  const offsets = [0];
  for (const p of parts) offsets.push(offsets.at(-1)! + words(p.text).length);
  const protectedWords = new Set<number>();
  const protect = (from: number, to: number) => {
    for (let w = 0; w + 1 < boundaries.length; w++)
      if (boundaries[w] < offsets[to] && boundaries[w + 1] > offsets[from])
        protectedWords.add(w);
  };
  for (let i = 0; i < parts.length; i++) {
    // Inverted chains are split by a subject (and possibly adverbs).
    // Protect only their identified grammatical slots, not lexical chunks
    // such as "taken advantage of" following the operator chain.
    if (/^(?:Auxiliary|Modal)$/.test(parts[i].role) && parts[i + 1]?.role === "Subject") {
      let end = i + 2;
      while (/^(?:Auxiliary|Modal|Negation|Adverb)$/.test(parts[end]?.role ?? "") ||
        (parts[end]?.role === "Past participle" && parts[end].text.toLowerCase() === "been"))
        end++;
      // Do not disable ordinary complete conversational chunks (e.g. a
      // simple copular or lexical question). Require evidence of a perfect
      // chain, not merely an inverted auxiliary before a subject.
      const perfect = [parts[i], ...parts.slice(i + 2, end)].some(p =>
        p.role === "Auxiliary" && /^(?:have|has|had)(?:n't)?$/i.test(normalize(p.text))) &&
        (parts[end]?.role === "Past participle" ||
          parts.slice(i + 2, end).some(p => p.role === "Past participle" && p.text.toLowerCase() === "been"));
      if (perfect) {
        let from = i;
        while (/^(?:WH|object:optional)$/.test(parts[from - 1]?.role ?? "")) from--;
        protect(from, end);
      }
    }
    if (parts[i].role !== "Modal") continue;
    let j = i + 1;
    while (/^(?:Negation|Adverb)$/.test(parts[j]?.role ?? "")) j++;
    if (parts[j]?.role !== "Auxiliary" || parts[j].text.toLowerCase() !== "have") continue;
    let k = j + 1;
    while (/^(?:Negation|Adverb)$/.test(parts[k]?.role ?? "")) k++;
    if (parts[k]?.role !== "Past participle") continue;
    protect(i, j + 1);
  }
  return protectedWords;
}

function fillCatalogSpans(
  input: string[],
  spans: Span[],
  catalog: readonly MentalIntention[],
  current: MentalIntention,
  roles: ReturnType<typeof structuralTokens>,
  protectedWords: ReadonlySet<number>,
) {
  const root = catalogIndex(catalog);
  const taken = new Set<number>();
  const requiredVerbs = new Set<number>();
  function reserve(span: Span) {
    for (let i = span.start; i < span.end; i++) taken.add(i);
    if (span.base) requiredVerbs.add(span.end);
  }
  spans.forEach(reserve);
  const matches: Span[] = [];
  for (let start = 0; start < input.length; start++) {
    let node: ChunkNode | undefined = root;
    for (let i = start; i < input.length && !taken.has(i); i++) {
      node = node.children.get(input[i]);
      if (!node) break;
      if (!node.owners) continue;
      if (input.slice(start, i + 1).some((_, k) => protectedWords.has(start + k))) continue;
      if (start === i && roles[start]) continue;
      if (
        start !== i &&
        roles
          .slice(start, i + 1)
          .every((label) => label && structuralLabels.has(label))
      )
        continue;
      const entries = [...node.owners.values()].filter(
        ({ item }) =>
          item !== current && (!current.id || item.id !== current.id),
      );
      if (entries.length)
        matches.push({
          start,
          end: i + 1,
          base: input[i] === "to" && entries.every((entry) => entry.base),
          origins: entries.map(({ item }) => origin(item, false)),
        });
    }
  }
  matches.sort(
    (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  for (const hit of matches) {
    if (hit.end === hit.start + 1 && requiredVerbs.has(hit.start)) continue;
    if (
      input.slice(hit.start, hit.end).some((_, i) => taken.has(hit.start + i))
    )
      continue;
    reserve(hit);
    spans.push(hit);
  }
  spans.sort((a, b) => a.start - b.start);
}

// Only localized example spans are chunks. A regex alone can match a prefix,
// an entire exercise, or the verb the student is still expected to supply.
function applyChunks(
  text: string,
  intention: MentalIntention,
  analyses: Analysis[],
  slots: Slot[],
  catalog?: readonly MentalIntention[],
) {
  const examples = intention.examples ?? [];
  const candidates = examples
    .map((e) => words(e.enIntent ?? "").map(normalize))
    .filter((c) => c.length)
    .sort((a, b) => b.length - a.length);
  if (!candidates.length && !catalog?.length) return analyses;
  const sentences = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((s) =>
    s.trim(),
  );
  if (sentences.length !== analyses.length) return analyses;
  const expectsBase = slots.at(-1)?.type === "base";
  const prefix = expectsBase ? slots.slice(0, -1) : slots;
  const subjects = new Set<string>();
  const allowVariants =
    intention.validationPatterns?.length &&
    prefix.length &&
    candidates.some(
      (c) =>
        c.length === prefix.length &&
        c.every((w, k) => matches(prefix[k], w, subjects)),
    );
  return analyses.map((analysis, index) => {
    const sentence = sentences[index];
    const tokens = [...sentence.matchAll(/[\p{L}\d]+(?:['’‐-][\p{L}\d]+)*/gu)];
    const input = tokens.map((t) => normalize(t[0]));
    const spans: Span[] = [];
    const boundaries = analysis.wordBoundaries;
    const expandedWords = words(normalizeContractions(sentence).text);
    if (boundaries.length !== input.length + 1 || boundaries.at(-1) !== expandedWords.length) return analysis;
    // Project structural roles back onto each original word. A contracted
    // operator may occupy more than one grammatical slot.
    const expandedRoles = structuralTokens(analysis.parts);
    const protectedWords = perfectOperatorWords(analysis.parts, boundaries);
    const structural = input.map((_, i) => {
      const labels = expandedRoles.slice(boundaries[i], boundaries[i + 1]);
      if (labels.every(l => l === labels[0])) return labels[0];
      if (labels.every(l => l && structuralLabels.has(l))) return labels[0];
      return undefined;
    });
    for (let start = 0; start < input.length; start++) {
      let length = candidates.find((c) =>
        c.every((word, k) => input[start + k] === word),
      )?.length;
      // A structural alternative must match the same fixed boundaries as a
      // registered example and be explicitly authorized for this sentence.
      if (
        !length &&
        allowVariants &&
        prefix.every(
          (s, k) =>
            input[start + k] &&
            (matches(s, input[start + k], subjects) ||
              (s.type === "literal" &&
                s.choices.length === 1 &&
                k > 0 &&
                k < prefix.length - 1)),
        )
      ) {
        const sample = input.slice(start, start + slots.length);
        const match = validateIntention(
          sample.join(" "),
          intention,
        ).matchedText;
        const offset = prefix[0].type === "subject" ? 1 : 0;
        if (
          match &&
          normalize(match) === sample.slice(offset).join(" ") &&
          sample.length === slots.length
        )
          length = prefix.length;
      }
      if (!length) continue;
      const end = start + length;
      // Even an active entry that consists only of modal-perfect operators
      // must not hide their grammar. Lexical chunks can still be practiced.
      if (input.slice(start, end).every((_, k) => protectedWords.has(start + k))) continue;
      // Keep a complete perfect auxiliary chain visible even in its own
      // exercise. The catalog rule still validates the target independently.
      if (length > 1 && input[end - 1] === "been") {
        const labels = structural.slice(start, end);
        if (
          labels.at(-1) === "[been]" &&
          labels.includes("[auxiliary verb]") &&
          labels.every(
            (label) =>
              label && structuralLabels.has(label) && label !== "[<Subject>]",
          )
        )
          continue;
      }
      spans.push({
        start,
        end,
        origins: [origin(intention, true)],
        base: expectsBase && input[end - 1] === "to",
      });
      start = end - 1;
    }
    if (catalog?.length)
      fillCatalogSpans(input, spans, catalog, intention, structural, protectedWords);
    if (!spans.length) return analysis;
    const slice = (a: number, b: number) =>
      sentence.slice(
        tokens[a].index,
        tokens[b - 1].index + tokens[b - 1][0].length,
      );
    // A parenthetical must not separate a subject from its predicate.
    const first = spans[0];
    if (
      spans.length === 1 &&
      first.start > 0 &&
      first.end < input.length &&
      !first.base
    ) {
      const left = sentence.slice(0, tokens[first.start].index);
      const right = sentence.slice(
        tokens[first.end - 1].index + tokens[first.end - 1][0].length,
      );
      if (/[,—]\s*$/.test(left) && /^\s*[,—]/.test(right)) {
        const [outside] = analyzeEnglish(
          left.replace(/[,—]\s*$/, " ") + right.replace(/^\s*[,—]/, ""),
          analysis.framework,
        );
        let count = 0;
        const boundary = outside?.parts.findIndex((p) => {
          const before = count;
          count += words(p.text).length;
          return before === boundaries[first.start];
        });
        if (outside && boundary >= 0) {
          const parts = outside.parts.slice();
          parts.splice(boundary, 0, {
            role: "Chunk",
            chunkOrigins: first.origins,
            text: slice(first.start, first.end),
            status: "valid",
          });
          return { ...outside, parts, tree: undefined };
        }
      }
    }
    let cursor = 0;
    const ranges = analysis.parts.map((p) => {
      const start = cursor;
      cursor += words(p.text).length;
      return { start, end: cursor, p };
    });
    if (cursor !== expandedWords.length) return analysis;
    const parts: Part[] = [];
    function keep(a: number, b: number) {
      a = boundaries[a];
      b = boundaries[b];
      if (a >= b) return;
      for (const { start, end, p } of ranges) {
        if (start >= b || end <= a) continue;
        if (start >= a && end <= b) parts.push(p);
        else
          parts.push({
            ...p,
            text: expandedWords.slice(Math.max(a, start), Math.min(b, end)).join(" "),
          });
      }
    }
    cursor = 0;
    let info = analysis;
    for (const [n, span] of spans.entries()) {
      keep(cursor, span.start);
      // A single-word catalog entry cannot erase a local agreement error.
      const local =
        span.end === span.start + 1
          ? ranges.find(
              (r) =>
                r.start === boundaries[span.start] &&
                r.end === boundaries[span.end] &&
                r.p.status === "error",
            )?.p
          : undefined;
      const covered = ranges.filter(r => r.start < boundaries[span.end] && r.end > boundaries[span.start]);
      const structuralError = covered.find(r => r.p.status === "error" &&
        /^(Infinitive verb|Gerund complement|Infinitive marker|Obligation|Subject · infinitive)$/.test(r.p.role))?.p;
      const clauseStart = covered.find(r => r.start === boundaries[span.start])?.p.clauseStart;
      const previous = spans[n - 1];
      const needsBase = previous?.base && previous.end === span.start;
      const badBase = needsBase && !nlp(input[span.start]).has("#Infinitive");
      parts.push({
        role: "Chunk",
        chunkOrigins: span.origins,
        text: slice(span.start, span.end),
        ...(clauseStart ? {clauseStart} : {}),
        status: local || structuralError || badBase ? "error" : "valid",
        note:
          structuralError?.note ?? local?.note ??
          (badBase ? "Após to, use o verbo na forma base." : undefined),
      });
      cursor = span.end;
      const limit = spans[n + 1]?.start ?? input.length;
      if (span.base) {
        if (cursor === limit && spans[n + 1]) continue;
        if (cursor === limit) {
          parts.push({
            role: "Chunk continuation",
            text: "…",
            status: "pending",
          });
        } else {
          const parsed = ranges.find(r => r.start === boundaries[cursor] && r.end === boundaries[cursor+1] &&
            r.p.role === "Infinitive verb")?.p;
          const term = nlp(input[cursor]);
          const valid = term.has("#Infinitive");
          const unfinished =
            cursor + 1 === input.length && !/[.!?]$/.test(sentence);
          parts.push({
            role: "Chunk continuation",
            text: tokens[cursor][0],
            status: parsed?.status ?? (valid
              ? "valid"
              : unfinished
                ? "pending"
                : term.has("#Verb")
                  ? "error"
                  : "unknown"),
            note:
              parsed?.note ?? (valid || unfinished
                ? undefined
                : "Após to, use o verbo na forma base."),
          });
          cursor++;
        }
      } else if (
        span.start === 0 &&
        !analysis.parts.some(p => p.clauseStart === "purpose") &&
        cursor < limit &&
        (/[,;:—]/.test(
          sentence.slice(tokens[cursor - 1].index, tokens[cursor].index),
        ) ||
          /^(i|you|he|she|it|we|they)$/.test(input[cursor]))
      ) {
        const [rest] = analyzeEnglish(
          limit === input.length
            ? sentence.slice(tokens[cursor].index)
            : slice(cursor, limit) + ".",
          analysis.framework,
        );
        if (rest) {
          info = rest;
          parts.push(...rest.parts);
          cursor = limit;
        }
      }
    }
    keep(cursor, input.length);
    if (cursor < input.length && analysis.parts.at(-1)?.role === "Continuation")
      parts.push(analysis.parts.at(-1)!);
    const alone = parts.every((p) => p.role === "Chunk");
    return {
      ...info,
      wordBoundaries: analysis.wordBoundaries,
      parts,
      tree: undefined,
      ...(alone ? { tense: "", kind: "[chunk]", reason: undefined } : {}),
    };
  });
}
