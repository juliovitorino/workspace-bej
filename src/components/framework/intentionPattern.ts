import nlp from "compromise/two";
import {
  validateIntention,
  type IntentionValidationResult,
} from "../../services/intentionValidator.ts";
import type { MentalIntention } from "../../types/hashmap";
import type { Part } from "./english.ts";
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
  for (let start = 0; slots.length && start < input.length; start++) {
    if (!matches(slots[0], input[start], subjects)) continue;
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
      if (matches(slot, value, subjects)) {
        rows.push({ expected, actual: original[j++], state: "hit" });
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
  let cursor = 0;
  const overlap = analyses
    .flatMap((a) => a.parts)
    .filter((part) => {
      const from = cursor;
      cursor += words(part.text).length;
      return (
        spanStart >= 0 &&
        from < spanEnd &&
        cursor > spanStart &&
        from !== cursor
      );
    });
  const relatedParts = cursor === input.length ? overlap : [];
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
    cursor === input.length &&
    (last.state === "wrong" || (complete && rule.status === "found"))
  ) {
    let offset = 0;
    refined = analyses.map((a) => ({
      ...a,
      parts: a.parts.flatMap((part): Part[] => {
        const start = offset;
        offset += words(part.text).length;
        if (
          start !== end - 2 ||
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
    refined,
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
