import type { Framework, Part } from "./english.ts";

export type Term = { text: string; tags: string[]; post: string };
export type Constituent = {
  kind: string;
  start: number;
  end: number;
  children: Constituent[];
  tense?: string;
  text?: string;
};
type Candidate = Constituent | undefined;
const coordinators = new Set(["and", "or", "but"]);
const subordinate = new Set([
  "although",
  "though",
  "while",
  "because",
  "when",
  "unless",
  "if",
  "since",
  "whereas",
]);
const copulas = new Set([
  "is",
  "are",
  "was",
  "were",
  "am",
  "be",
  "seemed",
  "remained",
  "became",
  "looked",
]);
const textOf = (tokens: Term[], start: number, end: number) =>
  tokens
    .slice(start, end)
    .map((t, i) => t.text + (start + i + 1 < end ? t.post : ""))
    .join("")
    .trim();

// Half-open token ranges. A parent is accepted only when its children
// partition the entire range in source order, with no overlap or gaps.
export function buildConstituents(sentence: string, tokens: Term[]): Candidate {
  const n = tokens.length;
  if (
    tokens.some(
      (t) =>
        t.tags.includes("Negative") || /^(?:not|never)$|n[’']t$/i.test(t.text),
    ) ||
    !n ||
    n > 360 ||
    sentence.trim().endsWith("?")
  )
    return;
  const w = tokens.map((t) => t.text.toLowerCase());
  const has = (i: number, tag: string) =>
    tokens[i]?.tags.includes(tag) ?? false;
  const find = (a: number, b: number, f: (i: number) => boolean) => {
    for (let j = a; j < b; j++) if (f(j)) return j;
    return b;
  };
  const leaf = (kind: string, start: number, end = start + 1): Constituent => ({
    kind,
    start,
    end,
    children: [],
    text: textOf(tokens, start, end),
  });
  const group = (
    kind: string,
    start: number,
    end: number,
    items: Candidate[],
    tense?: string,
  ): Candidate => {
    let next = start;
    const children: Constituent[] = [];
    for (const c of items) {
      if (!c || c.start !== next || c.end <= next || c.end > end) return;
      next = c.end;
      children.push(c);
    }
    if (next === end && next > start)
      return { kind, start, end, children, tense };
  };
  const noun = (a: number, b: number, role: string, depth = 0): Candidate => {
    if (a >= b || depth > 12) return;
    const and = find(a, b, (i) => coordinators.has(w[i]));
    if (and < b)
      return group("Coordinated " + role, a, b, [
        noun(a, and, role, depth + 1),
        leaf("Coordinating conjunction", and),
        noun(and + 1, b, role, depth + 1),
      ]);
    if (!has(b - 1, "Noun") && !has(b - 1, "Pronoun")) return;
    for (let i = a; i < b; i++) {
      if (w[i] === "to" || has(i, "Preposition")) {
        if (i === a || !has(i - 1, "Noun")) return;
        return group(role, a, b, [
          noun(a, i, role, depth + 1),
          group("Prepositional modifier", i, b, [
            leaf("Preposition", i),
            noun(i + 1, b, "Object of preposition", depth + 1),
          ]),
        ]);
      }
      if (
        ![
          "Noun",
          "Determiner",
          "Adjective",
          "Possessive",
          "Adverb",
          "Value",
          "Hyphenated",
        ].some((t) => has(i, t))
      )
        return;
    }
    return leaf(role, a, b);
  };
  const adjective = (a: number, b: number, depth = 0): Candidate => {
    if (a >= b || depth >= 12) return;
    const both = w[a] === "both";
    const split = find(a + Number(both), b, (i) => coordinators.has(w[i]));
    if (split < b) {
      return group("Coordinated adjective phrases", a, b, [
        ...(both ? [leaf("Correlative opener", a)] : []),
        adjective(a + Number(both), split, depth + 1),
        leaf(
          both ? "Correlative conjunction" : "Coordinating conjunction",
          split,
        ),
        adjective(split + 1, b, depth + 1),
      ]);
    }
    if (
      both ||
      !(
        has(b - 1, "Adjective") ||
        has(b - 1, "Gerund") ||
        has(b - 1, "Participle")
      )
    )
      return;
    const nodes: Candidate[] = [];
    for (let i = a; i < b - 1; i++) {
      if (!has(i, "Adverb")) return;
      nodes.push(leaf("Adverb", i));
    }
    nodes.push(leaf("Adjective", b - 1));
    return group("Adjective phrase", a, b, nodes);
  };
  const complements = (a: number, b: number, depth: number): Candidate[] => {
    if (depth >= 12) return [undefined];
    if (a < b && has(b - 1, "Adverb"))
      return [...complements(a, b - 1, depth + 1), leaf("Adverb", b - 1)];
    const to = find(
      a,
      b,
      (i) => w[i] === "to" && i + 1 < b && has(i + 1, "Verb"),
    );
    const items: Candidate[] = [];
    if (a < to) items.push(noun(a, to, "Direct object"));
    if (to < b)
      items.push(
        group("Infinitive clause", to, b, [
          leaf("Infinitive marker", to),
          leaf("Infinitive", to + 1),
          ...complements(to + 2, b, depth + 1),
        ]),
      );
    return items;
  };
  const participial = (a: number, b: number): Candidate => {
    if (!has(a, "Gerund")) return;
    const items: Candidate[] = [leaf("Present participle", a)];
    let i = a + 1;
    while (i < b && has(i, "Adverb")) items.push(leaf("Adverb", i++));
    return group("Participial clause", a, b, [
      ...items,
      ...complements(i, b, 0),
    ]);
  };
  const finite = (a: number, b: number, depth: number): Candidate => {
    if (a >= b || depth >= 12) return;
    const v = find(a, b, (i) => has(i, "Verb") && !has(i, "Gerund"));
    if (v === b || v === a) return;
    let end = v;
    while (end > a && has(end - 1, "Adverb")) end--;
    const subject = noun(a, end, "Subject");
    if (!subject) return;
    const predicate: Candidate[] = [];
    for (let j = end; j < v; j++) predicate.push(leaf("Adverb", j));
    let i = v;
    const modal = has(v, "Modal");
    if (modal) {
      predicate.push(leaf("Modal", i++));
      while (i < b && has(i, "Adverb")) predicate.push(leaf("Adverb", i++));
    }
    if (i >= b || !has(i, "Verb")) return;
    if (["have", "has", "had", "do", "does", "did"].includes(w[i])) return;
    const link = copulas.has(w[i]);
    if (!modal && !has(i, "PastTense") && !has(i, "PresentTense") && !link)
      return;
    const tense = modal
      ? "Modal + infinitive"
      : has(i, "PastTense")
        ? "Past Simple"
        : "Present Simple";
    predicate.push(leaf(link ? "Linking verb" : "Main verb", i++));
    if (link) predicate.push(adjective(i, b));
    else if (w[i] === "that" && i < b) {
      if (
        has(i + 1, "Singular") &&
        !has(i + 1, "ProperNoun") &&
        !has(i + 1, "Pronoun")
      )
        return;
      predicate.push(
        group("Content clause", i, b, [
          leaf("Subordinating conjunction", i),
          finite(i + 1, b, depth + 1),
        ]),
      );
    } else predicate.push(...complements(i, b, 0));
    return group(
      "Finite clause",
      a,
      b,
      [subject, group("Predicate", end, b, predicate)],
      tense,
    );
  };
  const segment = (a: number, b: number): Candidate => {
    const marker = find(a, b, (i) => subordinate.has(w[i]));
    if (marker === b) return finite(a, b, 0);
    const dependent = group("Adverbial clause", marker, b, [
      leaf("Subordinating conjunction", marker),
      finite(marker + 1, b, 0),
    ]);
    if (marker === a) return dependent;
    return group("Complex clause", a, b, [finite(a, marker, 0), dependent]);
  };
  const segments: Candidate[] = [];
  let start = 0,
    main = 0;
  for (let j = 0; j < n; j++) {
    if (j !== n - 1 && !tokens[j].post.includes(",")) continue;
    const node =
      start > 0 && has(start, "Gerund")
        ? participial(start, j + 1)
        : segment(start, j + 1);
    if (!node) return;
    if (node.kind === "Finite clause" || node.kind === "Complex clause") main++;
    segments.push(node);
    start = j + 1;
  }
  if (main !== 1) return;
  const root = group("Sentence", 0, n, segments);
  if (!root) return;
  const compact = (s: string) => s.replace(/[\s,.!]/g, "");
  if (compact(textOf(tokens, 0, n)) !== compact(sentence)) return;
  return root;
}

export function validateConstituents(
  root: Constituent,
  tokens: Term[],
  framework: Framework,
  resolveVerb: (word: string) => string[] | undefined,
) {
  const parts: Part[] = [];
  const tenses: string[] = [];
  const word = (i: number) => tokens[i].text.toLowerCase();
  const has = (i: number, tag: string) => tokens[i].tags.includes(tag);
  let complex = false,
    requiresFull = false,
    structural = false;
  const agreement = new Map<number, string>();
  const baseBe = new Set(["am", "is", "are", "was", "were", "be"]);
  function visit(node: Constituent, parent?: Constituent) {
    if (node.tense) tenses.push(node.tense);
    if (
      node.kind.startsWith("Coordinated") ||
      ["Adverbial clause", "Participial clause"].includes(node.kind)
    )
      structural = true;
    if (node.kind === "Finite clause") {
      const [subject, predicate] = node.children;
      const verb = predicate.children.find(
        (p) => p.kind === "Main verb" || p.kind === "Linking verb",
      );
      if (verb && !predicate.children.some((p) => p.kind === "Modal")) {
        const head = subject.children[0] ?? subject;
        const plural =
          subject.kind === "Coordinated Subject"
            ? subject.children.every(
                (c) =>
                  c.kind !== "Coordinating conjunction" ||
                  word(c.start) === "and",
              )
            : has(head.end - 1, "Plural");
        const singular =
          subject.kind === "Subject" &&
          has(head.end - 1, "Singular") &&
          !has(head.end - 1, "Pronoun");
        const value = word(verb.start);
        if (plural || singular) {
          const expected = baseBe.has(value)
            ? ["was", "were"].includes(value)
              ? plural
                ? "were"
                : "was"
              : plural
                ? "are"
                : "is"
            : node.tense === "Present Simple"
              ? resolveVerb(value)?.[plural ? 0 : 1]
              : undefined;
          if (expected && expected !== value)
            agreement.set(verb.start, expected);
        }
      }
    }
    if (
      [
        "Content clause",
        "Adverbial clause",
        "Participial clause",
        "Infinitive clause",
      ].includes(node.kind)
    )
      complex = true;
    if (node.kind.startsWith("Coordinated") || complex) requiresFull = true;
    if (node.children.length) {
      for (const child of node.children) visit(child, node);
      return;
    }
    const i = node.start;
    const part: Part = {
      text: textOf(tokens, i, node.end),
      role: node.kind,
      status: "valid",
    };
    const correction = (note: string) => {
      part.status = "error";
      part.note = note;
    };
    if (
      node.kind === "Infinitive" ||
      (parent?.kind === "Predicate" &&
        parent.children.some((c) => c.kind === "Modal") &&
        ["Linking verb", "Main verb"].includes(node.kind))
    ) {
      const base = baseBe.has(word(i)) ? "be" : resolveVerb(word(i))?.[0];
      if (base && base !== word(i)) correction("Use a forma base → " + base);
      else if (!base && !has(i, "Infinitive")) part.status = "unknown";
    }
    if (node.kind === "Main verb" && /ed$/.test(word(i)) &&
        !(parent?.kind === "Predicate" && parent.children.some(c => c.kind === "Modal"))) {
      const row = resolveVerb(word(i));
      if (!row) part.status = "unknown";
      else if (row[2] !== word(i)) correction("Confira a conjugação → " + row[2]);
    }
    if (agreement.has(i)) correction("Concordância → " + agreement.get(i));
    if (node.kind === "Correlative conjunction" && word(i) !== "and")
      correction("Use both … and");
    parts.push(part);
  }
  visit(root);
  if (requiresFull && framework === "Simplified") return;
  return {
    structural,
    parts,
    tense: tenses.join(" · "),
    kind: complex ? "Complex affirmative sentence" : "Affirmative sentence",
  };
}
