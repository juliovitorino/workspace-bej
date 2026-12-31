import { resolveSubjects, type NominalSubject } from "./subjectResolver.ts";
import {
  buildConstituents,
  validateConstituents,
  type Term,
} from "./constituents.ts";
import nlp from "compromise/two";
import { createVerbMorphology } from "./verbMorphology.ts";
export type Framework = "Simplified" | "Full";
type Status = "valid" | "pending" | "unknown" | "error" | "hint";
export type Part = {
  text: string;
  role: string;
  status: Status;
  note?: string;
  slot?: AdverbSlot;
  clauseStart?: "embedded" | "purpose" | "matrix";
  chunkOrigins?: { id: string; title: string; active: boolean }[];
};
const words = (list: string) => new Set(list.split(" "));
const subjects = words("i you he she it we they this that everyone someone");
const addresses = words("baby honey darling dear sweetheart mom dad mum sir madam guys friends kids folks doctor");
const recipients = words("me you him her us them");
const articles = words("the a an");
const third = words("he she it this that everyone someone");
const modal = words("can could would should will may might must shall");
const be = words("am is are was were be been being");
const have = words("have has had");
const support = words("do does did");
const adverbGroups = {
  adverb_habit: words(
    "always usually normally frequently often sometimes occasionally rarely seldom never ever regularly repeatedly",
  ),
  adverb_window: words(
    "already just still recently lately previously originally formerly once finally eventually",
  ),
  adverb_emphasis: words(
    "really definitely absolutely certainly clearly actually indeed even surely truly",
  ),
  adverb_degree: words(
    "very extremely incredibly almost nearly quite too rather completely totally deeply particularly especially barely hardly",
  ),
  adverb_addition: words("also additionally furthermore moreover likewise"),
  adverb_manner: words(
    "carefully quickly slowly easily quietly deliberately politely calmly patiently happily successfully",
  ),
};
type AdverbSlot = keyof typeof adverbGroups;
const adverbLabels: Record<AdverbSlot, string> = {
  adverb_habit: "Frequency",
  adverb_window: "Time",
  adverb_emphasis: "Emphasis",
  adverb_degree: "Degree",
  adverb_manner: "Manner",
  adverb_addition: "Addition",
};
function adverbSlot(word: string, next?: string): AdverbSlot | undefined {
  if (
    word === "really" &&
    next &&
    !forms.has(next) &&
    !auxiliary(next) &&
    nlp(next.split(" ")[0]).has("#Adjective")
  )
    return "adverb_degree";
  return (Object.keys(adverbGroups) as AdverbSlot[]).find((key) =>
    adverbGroups[key].has(word),
  );
}
const durations =
  /^for (?:.+ )?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?|decades?)$/i;
function labelModifiers(parts: Part[]) {
  for (const [index, p] of parts.entries()) {
    if (p.role === "Prepositional phrase" && durations.test(p.text))
      p.role = "Duration";
    if (!["Adverb", "Frequency", "Emphasis"].includes(p.role)) continue;
    const slot = adverbSlot(
      p.text.toLowerCase(),
      parts[index + 1]?.text.toLowerCase(),
    );
    if (slot) p.slot = slot;
  }
}
export function describePart(p: Part) {
  return p.slot ? adverbLabels[p.slot] + " adverb · " + p.slot : p.role;
}
const connector = words(
  "if because but and or although when while so since unless",
);
const neg = new Map(
  Object.entries({
    "won't": "will",
    "can't": "can",
    "shan't": "shall",
    cannot: "can",
  }),
);
const positive = (s = "") => neg.get(s) ?? s.replace(/n't$/, "");
const auxiliary = (s: string) =>
  [modal, be, have, support].some((group) => group.has(positive(s)));
const forms = new Map<string, string[]>();
// Base, third person, simple past, participle, progressive.
for (const row of [
  "cost costs cost cost costing",
  "hold holds held held holding",
  "pause pauses paused paused pausing",
  "stop stops stopped stopped stopping",
  "reconsider reconsiders reconsidered reconsidered reconsidering",
  // Existing advanced-framework fixtures absent from Compromise’s lexicon.
  "scrutinize scrutinizes scrutinized scrutinized scrutinizing",
  "outweigh outweighs outweighed outweighed outweighing",
  "review reviews reviewed reviewed reviewing",
  "return returns returned returned returning",
  "choose chooses chose chosen choosing",
  "recommend recommends recommended recommended recommending",
  "go goes went gone going",
  "do does did done doing",
  "have has had had having",
  "see sees saw seen seeing",
  "eat eats ate eaten eating",
  "take takes took taken taking",
  "write writes wrote written writing",
  "speak speaks spoke spoken speaking",
  "get gets got gotten getting",
  "make makes made made making",
  "say says said said saying",
  "tell tells told told telling",
  "know knows knew known knowing",
  "come comes came come coming",
  "think thinks thought thought thinking",
  "read reads read read reading",
  "buy buys bought bought buying",
  "feel feels felt felt feeling",
  "find finds found found finding",
  "give gives gave given giving",
  "run runs ran run running",
  "drink drinks drank drunk drinking",
  "sleep sleeps slept slept sleeping",
  "leave leaves left left leaving",
  "meet meets met met meeting",
  "teach teaches taught taught teaching",
  "understand understands understood understood understanding",
  "forget forgets forgot forgotten forgetting",
  "drive drives drove driven driving",
  "begin begins began begun beginning",
  "send sends sent sent sending",
  "build builds built built building",
  "wake wakes woke woken waking",
  "be is was been being",
  ...Array.from(
    words(
      "agree study work learn play like love live want need practice walk watch listen talk travel cook visit call ask help wait use start finish enjoy try look open close improve prefer clean explain rain stay check change dance create move arrive show remember hate believe hope plan",
    ),
    (v) => {
      const y = /[^aeiou]y$/.test(v);
      const past =
        v === "plan"
          ? "planned"
          : y
            ? v.slice(0, -1) + "ied"
            : v.replace(/e$/, "") + "ed";
      return [
        v,
        y ? v.slice(0, -1) + "ies" : v + (/ch$/.test(v) ? "es" : "s"),
        past,
        past,
        (v === "plan" ? "plann" : v.replace(/e$/, "")) + "ing",
      ].join(" ");
    },
  ),
]) {
  const entries = row.split(" ");
  for (const entry of entries) forms.set(entry, entries);
}
const resolveVerb = createVerbMorphology(forms);

// Expand auxiliary contractions for both grammar passes. Keep a word-boundary
// map for consumers which still match the student's original text (chunks).
// Ordinary n't forms already have first-class support, including inversion.
export function normalizeContractions(sentence: string) {
  const tokens = [...sentence.matchAll(/[\p{L}\d]+(?:['’‐-][\p{L}\d]+)*/gu)];
  const boundaries = [0];
  let text = "", cursor = 0;
  for (const [index, token] of tokens.entries()) {
    const raw = token[0];
    const lower = raw.toLowerCase().replaceAll("’", "'");
    const pieces = lower.split("'");
    const head = pieces[0];
    let expanded = raw;
    const modalHave = /^(can|could|may|might|must|shall|should|will|would|couldn't|mightn't|mustn't|shouldn't|wouldn't|shan't|can't|won't)'ve$/i.exec(lower);
    if (modalHave) {
      const operator = modalHave[1];
      const stem = positive(operator);
      const surface = operator === stem ? raw.slice(0, -3) :
        raw[0] === raw[0].toUpperCase() ? stem[0].toUpperCase() + stem.slice(1) : stem;
      expanded = surface + (operator === stem ? " have" : " not have");
    } else if (/^(?:i|you|he|she|it|we|they|this|that)$/.test(head) && pieces.length > 1) {
      const suffix = pieces.slice(1).join("'");
      const fixed: Record<string, string> = {
        m: "am", re: "are", ve: "have", ll: "will",
        "d've": "would have", "ll've": "will have",
      };
      let aux = fixed[suffix];
      if ((suffix === "m" && head !== "i") ||
          (["re", "ve"].includes(suffix) && !["you", "we", "they", ...(suffix === "ve" ? ["i"] : [])].includes(head))) aux = "";
      // Resolve the ambiguous suffixes against the next non-adverb word,
      // without crossing a clause boundary. Ordinary words need no POS pass.
      const following = (suffix === "s" || suffix === "d")
        ? tokens.slice(index + 1, index + 5).filter(t => {
            const between = sentence.slice(token.index + raw.length, t.index);
            return !/[,;:.!?]/.test(between);
          }).filter(t => !adverbSlot(t[0].toLowerCase()))
        : [];
      const next = following[0]?.[0].toLowerCase() ?? "";
      const after = following[1]?.[0].toLowerCase() ?? "";
      const row = resolveVerb(next);
      const base = !!next && (row ? row[0] === next : nlp(next).has("#Infinitive"));
      const participle = !!next && (row ? row[3] === next :
        nlp(next).has("#Participle") || (nlp(next).has("#PastTense") && /ed$/.test(next)));
      // Do not expand possessive nouns or invent an auxiliary for unresolved 'd.
      if (suffix === "d") {
        if (next === "have" || (base && !participle)) aux = "would";
        else if (participle && !base) aux = "had";
        else if (next === "better") aux = "had";
        else if (next === "rather") aux = "would";
      }
      if (suffix === "s" && next && /^(?:he|she|it|this|that)$/.test(head)) {
        // The existing parser distinguishes the perfect from the copula;
        // clearly copular adjectives (including tired) must stay copular.
        aux = next === "been" || (participle && !base && next !== "tired" &&
          (!nlp(next).has("#Adjective") || articles.has(after) || recipients.has(after))) ? "has" : "is";
      }
      if (aux) expanded = raw.slice(0, head.length) + " " + aux;
    }
    text += sentence.slice(cursor, token.index) + expanded;
    cursor = token.index + raw.length;
    boundaries.push(boundaries.at(-1)! + expanded.split(/\s+/).length);
  }
  return { text: text + sentence.slice(cursor), boundaries };
}

const agreement: Record<string, string[]> = {
  do: ["do", "does"],
  have: ["have", "has"],
  is: ["are", "is"],
  was: ["were", "was"],
};
function agree(verb: string, subject: string) {
  const key =
    Object.keys(agreement).find((k) => agreement[k].includes(verb)) ??
    (verb === "am" ? "is" : "");
  if (!key) return verb;
  if (key === "is" && subject === "i") return "am";
  return agreement[key][
    Number(third.has(subject) || (subject === "i" && key === "was"))
  ];
}

export type FrameworkMode = Framework | "Auto";

const advancedPatterns = [
  [/^had\s+[^,]+\s+been\b[^,?]*$/i, "Possível inversão condicional"],
  [/^(?:had|were|should)\b[^,]+,\s*\S/i, "Inversão condicional"],
  [
    /^(?:never|rarely|seldom|hardly)\s+(?:do|does|did|have|has|had)\b/i,
    "Inversão com advérbio",
  ],
  [
    /,\s*(?:\w+n['’]t|is|are|was|were|do|does|did|can|could|will|would|have|has|had)\s+(?:he|she|they|it|you|we|i)\s*\??$/i,
    "Tag question",
  ],
  [
    /\b(?:(?:said|thought|reported|explained)\s+|(?:tell|tells|told)\s+(?:me|you|him|her|us|them)\s+)(?:that\s+)?(?:he|she|they|i|we|you|it)\s+\w+/i,
    "Discurso indireto",
  ],
  [
    /\b(?:might|must|would|should|could|may|will|can)(?:n['’]t)?\s+(?:(?:not|well|\w+ly)\s+)*have\b(?!\s+to\b)/i,
    "Modal + perfect",
  ],
  [
    /\b(?:being|going to (?:be|have)|not even)\b/i,
    "Estrutura verbal expandida",
  ],
  [/\S+\s+(?:who|which|that)\s+\w+\s+\w+/i, "Possível oração subordinada"],
  [/\bif\b.+\b(?:would|could|might)\b/i, "Condicional"],
  [
    /\b(?:usually|often|never|always|rarely|sometimes|ever|just|recently|already)\s+(?:usually|often|never|always|rarely|sometimes|ever|just|recently|already)\b/i,
    "Combinação de advérbios",
  ],
] as const;

function advancedStructure(sentence: string): string | undefined {
  if (
    /\b(?:know|knew|knows|think|thought|believe|believed|say|said)\s+(?:that\s+)?(?:that|this|these|those|the|my|your|our|their|he|she|it|they|we|you|i)\s+(?:\w+\s+){0,4}(?:is|are|am|was|were)\b/i.test(
      sentence,
    )
  ) {
    return "Oração subordinada substantiva";
  }
  if (
    !/^had\b[^,]+,/i.test(sentence.trim()) &&
    /\b(?:paused?|stopped|went|came|left|returned)\s+to\s+\w+|\b\w+\s+(?:i|he|she|we|they|you)\s+(?:had|has|have)\b/i.test(
      sentence,
    )
  ) {
    return "Possível oração encaixada";
  }
  const reason = advancedPatterns.find(([pattern]) =>
    pattern.test(sentence.trim()),
  )?.[1];
  return reason;
}

type ClauseResult = { parts: Part[]; kind: string; tense: string };
const relativeSubjects = words("i you he she it we they");
const contentVerbs = words(
  "know think believe say hope guess assume realize expect remember understand hear see notice imagine suspect mean agree doubt admit explain report promise suggest tell like",
);
const legacyCopulaVerbs = words("know think believe say");
const reportingVerbs = words("say tell report explain");
const nominalDeterminers = words("that this these those the a an my your our their his her");
const relativeMarkers = words("that which whom");
const purposeVerbs = words(
  "pause stop go come leave wait travel run walk return",
);
const perfectAdverbs = words(
  "previously recently originally formerly once finally carefully already just never always often actually repeatedly",
);

// A child consumes a strictly shorter suffix. Limit depth for pasted text.
// Return undefined when the ordinary complement parser should keep control.
function nestedTail(
  tokens: string[],
  w: string[],
  start: number,
  parent: string,
  depth: number,
  punctuation: string,
): ClauseResult | undefined {
  if (start >= w.length || w.indexOf(",", start) >= 0) return;
  const parts: Part[] = [];
  const result = { parts, kind: "", tense: "" };
  const span = (
    a: number,
    b: number,
    role: string,
    status: Status = "valid",
    note?: string,
  ) => {
    parts.push({ text: tokens.slice(a, b).join(" "), role, status, note });
  };
  if (depth >= 12) {
    span(start, w.length, "Nested clause", "unknown");
    return result;
  }
  if (w[start] === "to") {
    const verb = w[start + 1];
    const row = resolveVerb(verb);
    if (!row) {
      if (
        !punctuation &&
        start + 2 >= w.length &&
        (!verb || [...forms.keys()].some((f) => f.startsWith(verb)))
      ) {
        span(start, w.length, "Infinitive", "pending");
        return result;
      }
      return;
    }
    const purpose = purposeVerbs.has(resolveVerb(parent)?.[0] ?? parent);
    span(
      start,
      start + 2,
      purpose ? "Infinitive of purpose" : "To-infinitive",
      verb === row[0] ? "valid" : "error",
      verb === row[0] ? undefined : "Após to, use a forma base → " + row[0],
    );
    if (start + 2 === w.length) return result;
    const child = nestedTail(
      tokens,
      w,
      start + 2,
      verb,
      depth + 1,
      punctuation,
    );
    if (child) {
      parts.push(...child.parts);
      result.tense = child.tense;
    } else {
      const rest = w.slice(start + 2);
      const uncertain = rest.some(
        (word) =>
          auxiliary(word) ||
          connector.has(word) ||
          relativeSubjects.has(word) ||
          word === "to",
      );
      span(
        start + 2,
        w.length,
        "Direct object",
        uncertain ? "unknown" : "valid",
      );
    }
    return result;
  }
  // Object relatives can omit the marker: "the book (that) I read".
  let subject = start + 1;
  while (subject < w.length && !relativeSubjects.has(w[subject])) {
    if (connector.has(w[subject]) || auxiliary(w[subject])) return;
    subject++;
  }
  if (subject === w.length || connector.has(w[subject - 1])) return;
  const explicit = relativeMarkers.has(w[subject - 1]);
  const end = subject - Number(explicit);
  if (
    end <= start ||
    connector.has(w[start]) ||
    ["because", "if", "when", "and", "but", "so"].includes(w[start])
  )
    return;
  const next = w[subject + 1];
  if (!next && !explicit) return;
  if (
    next &&
    !auxiliary(next) &&
    !forms.has(next) &&
    !explicit &&
    !next.endsWith("ed")
  )
    return;
  span(start, end, "Direct object");
  if (explicit) span(end, subject, "Relative pronoun");
  const child = clause(
    tokens.slice(subject).join(" ") + punctuation,
    "Full",
    depth + 1,
  );
  const first = child.parts[0];
  if (first?.role === "Subject")
    first.role = explicit
      ? "Relative clause · Subject"
      : "Relative clause · Subject (omitted relative pronoun)";
  parts.push(...child.parts);
  result.tense = child.tense;
  return result;
}

// Parse the boundaries of an inverted perfect conditional before the
// question parser sees its leading auxiliary. Keep unsupported spans visible.
function invertedPerfect(
  sentence: string,
  tokens: string[],
  w: string[],
  depth: number,
) {
  const comma = w.indexOf(",");
  if (
    w[0] === "had" &&
    comma < 0 &&
    w.includes("been") &&
    !/[.?!]\s*$/.test(sentence)
  ) {
    return {
      parts: [
        {
          text: sentence.trim(),
          role: "Conditional or question",
          status: "pending",
        } as Part,
      ],
      kind: "Em análise",
      tense: "",
    };
  }
  if (w[0] !== "had" || comma < 3 || sentence.trim().endsWith("?")) return;
  const parts: Part[] = [];
  const add = (
    start: number,
    end: number,
    role: string,
    status: Status = "valid",
    note?: string,
  ) => {
    if (end > start)
      parts.push({
        text: tokens.slice(start, end).join(" "),
        role,
        status,
        note,
      });
  };
  const participle = (j: number) =>
    !!w[j] && resolveVerb(w[j])?.[3] === w[j];
  const pastVerb = (j: number) =>
    !!w[j] && resolveVerb(w[j])?.[2] === w[j];
  const passive = w.indexOf("been", 2);
  const first =
    passive > 1 && passive < comma
      ? passive
      : w.findIndex((_, j) => j >= 2 && j < comma && participle(j));
  if (first < 0) return;
  const verb = (j: number) => {
    const form = resolveVerb(w[j]);
    add(
      j,
      j + 1,
      "Past participle",
      participle(j) ? "valid" : form ? "error" : "unknown",
      form && !participle(j) ? "Use o particípio → " + form[3] : undefined,
    );
  };
  add(0, 1, "Conditional inversion");
  add(1, first, "Subject");
  let i = first;
  if (first === passive) {
    add(i, i + 1, "Passive auxiliary");
    i++;
  }
  if (i >= comma) return;
  verb(i++);
  const tenses = [first === passive ? "Past Perfect Passive" : "Past Perfect"];
  const temporal = w.findIndex(
    (s, j) => j >= i && j < comma && ["before", "after", "when"].includes(s),
  );
  const boundary = temporal < 0 ? comma : temporal;
  const adverb = w[boundary - 1].endsWith("ly");
  add(
    i,
    boundary,
    adverb ? "Adverbial phrase" : "Complement",
    adverb || first !== passive ? "valid" : "unknown",
  );
  if (temporal >= 0) {
    add(temporal, temporal + 1, "Temporal connector");
    if (temporal + 2 < comma && pastVerb(comma - 1)) {
      add(temporal + 1, comma - 1, "Subject");
      add(comma - 1, comma, "Simple Past");
      tenses.push("Simple Past");
    } else add(temporal + 1, comma, "Temporal clause", "unknown");
  }
  i = comma + 1;
  const m = w.findIndex((s, j) => j > i && modal.has(s));
  const incomplete = () => {
    add(
      i,
      w.length,
      "Main clause",
      /[.!]\s*$/.test(sentence) ? "unknown" : "pending",
    );
    if (i >= w.length)
      parts.push({ text: "…", role: "Continuation", status: "pending" });
    return { parts, kind: "Conditional inversion", tense: tenses.join(" · ") };
  };
  if (m < 0) return incomplete();
  const relative = w.findIndex(
    (s, j) => j > i && j < m && ["that", "which", "who"].includes(s),
  );
  add(i, relative < 0 ? m : relative, "Subject");
  if (relative >= 0) {
    add(relative, relative + 1, "Relative pronoun");
    i = relative + 1;
    while (i < m && w[i].endsWith("ly")) {
      add(i, i + 1, "Adverb");
      i++;
    }
    if (i >= m) return incomplete();
    if (pastVerb(i)) {
      add(i, i + 1, "Simple Past");
      add(i + 1, m, "Object");
      if (!tenses.includes("Simple Past")) tenses.push("Simple Past");
    } else add(i, m, "Relative clause", "unknown");
  }
  add(m, m + 1, "Modal");
  i = m + 1;
  while (w[i] === "well" || w[i] === "not" || w[i]?.endsWith("ly")) {
    add(i, i + 1, w[i] === "not" ? "Negation" : "Adverb");
    i++;
  }
  if (w[i] !== "have") return incomplete();
  add(i, i + 1, "Perfect auxiliary");
  i++;
  const isPassive = w[i] === "been";
  if (isPassive) {
    add(i, i + 1, "Passive auxiliary");
    i++;
  }
  if (i >= w.length) return incomplete();
  verb(i++);
  tenses.push(isPassive ? "Modal Perfect Passive" : "Modal Perfect");
  const tail = nestedTail(
    tokens,
    w,
    i,
    w[i - 1],
    depth,
    sentence.trim().match(/[.!?]$/)?.[0] ?? "",
  );
  if (tail) {
    parts.push(...tail.parts);
    if (tail.tense) tenses.push(tail.tense);
  } else add(i, w.length, "Complement", "unknown");
  return {
    parts,
    kind: "Third Conditional with Inversion",
    tense: tenses.join(" · "),
  };
}

// Pre-analysis of declarative clauses outside the hand-written verb
// table. Require a complete subject and predicate; POS tags alone do not
// establish agreement or the correctness of an arbitrary complement.
function classifyTerms(sentence: string): Term[] {
  if (sentence.length > 2400 || /[?]/.test(sentence)) return [];
  const tagged: { text: string; tags: string[]; post: string }[] = nlp(sentence)
    .terms()
    .json()
    .map(
      (entry: { terms: { text: string; tags: string[]; post: string }[] }) =>
        entry.terms[0],
    );
  return tagged;
}
function contextualAnalysis(
  sentence: string,
  tagged: Term[],
): ClauseResult | undefined {
  if (!tagged.length) return;
  const w = tagged.map((t) => t.text.toLowerCase());
  const has = (i: number, tag: string) =>
    tagged[i]?.tags.includes(tag) ?? false;
  const surface = (a: number, b: number) =>
    tagged
      .slice(a, b)
      .map(
        (t, j) =>
          t.text + (a + j + 1 < b && !t.post.includes(",") ? t.post : ""),
      )
      .join("")
      .trim();
  const parts: Part[] = [];
  const tenses: string[] = [];
  const emit = (
    a: number,
    b: number,
    role: string,
    status: Status = "valid",
    note?: string,
  ) => {
    if (b > a) parts.push({ text: surface(a, b), role, status, note });
  };
  // POS inference sometimes treats a past form in isolation as an adjective.
  const knownVerb = (i: number) =>
    !!resolveVerb(w[i]) ||
    (!/ed$/.test(w[i]) && nlp(w[i]).has("#Verb"));
  const subordinates = words(
    "though although because while since when once unless if whenever before after until",
  );
  const compoundConnectors = new Set([
    "even though",
    "even if",
    "as if",
    "as though",
    "now that",
    "so that",
  ]);
  const compoundPrepositions = new Set([
    "ahead of",
    "instead of",
    "because of",
    "out of",
    "apart from",
    "according to",
    "prior to",
  ]);
  const pair = (i: number) => w[i] + " " + w[i + 1];
  const noun = (i: number) => has(i, "Noun") || has(i, "Pronoun");
  const phrase = (a: number, b: number) =>
    b > a &&
    noun(b - 1) &&
    w.slice(a, b).every((_, j) => {
      const k = a + j;
      return (
        noun(k) ||
        [
          "Determiner",
          "Adjective",
          "Adverb",
          "Value",
          "Hyphenated",
          "Preposition",
          "Possessive",
        ].some((t) => has(k, t))
      );
    });
  const find = (a: number, b: number, test: (i: number) => boolean) => {
    for (let i = a; i < b; i++) if (test(i)) return i;
    return b;
  };
  const preposition = (i: number) =>
    compoundPrepositions.has(pair(i)) ||
    (has(i, "Preposition") && w[i] !== "that");
  const prepositional = (a: number, b: number) => {
    while (a < b) {
      if (!preposition(a)) return false;
      const object = a + (compoundPrepositions.has(pair(a)) ? 2 : 1);
      if (object >= b) return false;
      const next = find(object, b, preposition);
      const temporal =
        (w[a] === "at" &&
          (has(object, "Ordinal") ||
            ["last", "once", "night"].includes(w[object]))) ||
        pair(a) === "ahead of";
      if (!phrase(object, next) && !(temporal && next === object + 1))
        return false;
      emit(
        a,
        next,
        temporal ? "Adverbial phrase of time" : "Prepositional phrase",
      );
      a = next;
    }
    return true;
  };
  const parse = (a: number, b: number, depth: number): boolean => {
    if (depth >= 12 || a >= b) return false;
    // A separator belongs to the parent, not to the final word of its child.
    const comma = find(a, b - 1, (i) => tagged[i].post.includes(","));
    const width = compoundConnectors.has(pair(a))
      ? 2
      : subordinates.has(w[a])
        ? 1
        : 0;
    if (
      width &&
      comma < b - 1 &&
      find(a + width, comma + 1, (k) => has(k, "Verb")) <= comma
    ) {
      emit(a, a + width, "Subordinating conjunction");
      return (
        parse(a + width, comma + 1, depth + 1) && parse(comma + 1, b, depth + 1)
      );
    }
    if (comma < b - 1) {
      if (!preposition(a)) return false;
      const p = find(
        a + 1,
        comma + 1,
        (i) =>
          has(i, "Verb") &&
          (has(i, "Gerund") || has(i, "PastTense") || has(i, "Participle")),
      );
      if (!phrase(a + 1, p)) return false;
      emit(a, a + 1, "Preposition");
      emit(a + 1, p, "Object of preposition");
      if (p <= comma) {
        emit(p, p + 1, "Participial modifier");
        if (!prepositional(p + 1, comma + 1)) return false;
      }
      return parse(comma + 1, b, depth + 1);
    }
    const v = find(a, b, (i) => has(i, "Verb") && !has(i, "Gerund"));
    if (v === b || !phrase(a, v)) return false;
    emit(a, v, "Subject");
    let i = v;
    const isModal = modal.has(w[i]);
    if (isModal) {
      emit(i, i + 1, "Modal");
      i++;
      while (i < b && has(i, "Adverb")) {
        emit(i, i + 1, "Adverb");
        i++;
      }
      if (i >= b || !has(i, "Verb") || auxiliary(w[i])) return false;
      const base = resolveVerb(w[i])?.[0];
      const valid = base ? base === w[i] : has(i, "Infinitive") && knownVerb(i);
      emit(
        i,
        i + 1,
        "Main verb",
        valid ? "valid" : base ? "error" : "unknown",
        !valid && base ? "Use a forma base → " + base : undefined,
      );
      tenses.push("Modal + infinitive");
    } else {
      if (auxiliary(w[i]) && !be.has(w[i])) return false;
      const past = has(i, "PastTense") || ["was", "were"].includes(w[i]);
      if (!past && !has(i, "PresentTense") && !be.has(w[i])) return false;
      if (!knownVerb(i) && !be.has(w[i])) return false;
      const linking = has(i + 1, "Adjective") || be.has(w[i]);
      const plural = has(v - 1, "Plural");
      const singular = has(v - 1, "Singular") && !has(v - 1, "Pronoun");
      const simpleSubject = !w.slice(a, v).some((_, j) => preposition(a + j));
      const pronoun = has(v - 1, "Pronoun") ? w[v - 1] : "";
      const agreementSubject =
        pronoun ||
        (simpleSubject ? (plural ? "they" : singular ? "it" : "") : "");
      const row = resolveVerb(w[i]);
      const expected =
        !linking && past && row ? row[2] :
        be.has(w[i]) && agreementSubject
          ? agree(w[i], agreementSubject)
          : !past && agreementSubject
            ? (resolveVerb(w[i])?.[Number(third.has(agreementSubject))] ?? w[i])
            : w[i];
      emit(
        i,
        i + 1,
        linking ? "Linking verb" : "Main verb",
        expected === w[i] ? "valid" : "error",
        expected === w[i] ? undefined : (past && !linking ? "Confira a conjugação → " : "Concordância → ") + expected,
      );
      tenses.push(past ? "Past Simple" : "Present Simple");
    }
    i++;
    if (
      i < b &&
      w[i] === "to" &&
      !be.has(w[v]) &&
      (i + 1 === b || has(i + 1, "Verb") || forms.has(w[i + 1]))
    ) {
      if (i + 1 === b) {
        emit(i, b, "Infinitive complement", "pending");
        return true;
      }
      const base = resolveVerb(w[i + 1])?.[0];
      const valid = base
        ? base === w[i + 1]
        : has(i + 1, "Infinitive") && knownVerb(i + 1);
      if (valid)
        emit(
          i,
          i + 2,
          purposeVerbs.has(resolveVerb(w[v])?.[0] ?? w[v])
            ? "Infinitive of purpose"
            : "Infinitive complement",
        );
      else {
        emit(i, i + 1, "Infinitive marker");
        emit(
          i + 1,
          i + 2,
          "Infinitive complement",
          base ? "error" : "unknown",
          base ? "Após to, use a forma base → " + base : undefined,
        );
      }
      i += 2;
    }
    const unfinishedTail = (from: number) => {
      if (b !== w.length || /[.!?]\s*$/.test(sentence) || from >= b)
        return false;
      emit(from, b, "Continuation", "pending");
      return true;
    };
    const that = find(
      i,
      b,
      (j) => w[j] === "that" && find(j + 1, b, (k) => has(k, "Verb")) < b,
    );
    if (i < that && has(i, "Adjective") && !preposition(i)) {
      emit(i, i + 1, "Subject complement");
      i++;
    }
    while (i < that && has(i, "Adverb")) {
      emit(i, i + 1, "Adverb");
      i++;
    }
    if (i < that && !preposition(i)) {
      const end = find(i, that, preposition);
      if (!phrase(i, end)) return unfinishedTail(i);
      emit(i, end, "Direct object");
      i = end;
    }
    const beforePrep = parts.length;
    if (!prepositional(i, that)) {
      parts.length = beforePrep;
      return unfinishedTail(i);
    }
    if (that === b) return true;
    emit(that, that + 1, "Subordinating conjunction");
    return parse(that + 1, b, depth + 1);
  };
  if (!parse(0, w.length, 0)) return;
  if (w.some((word) => word === "not" || word.endsWith("n't"))) return;
  const normalize = (s: string) => s.replace(/[,\s.!]/g, "");
  if (normalize(parts.map((p) => p.text).join(" ")) !== normalize(sentence))
    return;
  return {
    parts,
    tense: tenses.join(" · "),
    kind:
      tenses.length > 1
        ? "Complex affirmative sentence"
        : "Affirmative sentence",
  };
}


// Non-finite complements have their own form constraints, but never add a
// tense. Only lexical governors with known valency enter this path.
const ingGovernors = words("start begin continue keep finish avoid enjoy practice practise consider suggest mind admit deny stop risk imagine miss postpone quit");
const toGovernors = words("start begin continue decide want need hope plan intend agree refuse promise offer try learn manage expect choose prefer afford attempt seem appear");
const strictlyIng = words("avoid keep enjoy practice practise consider mind admit deny risk postpone quit");
const tailPrepositions = words("at in on from with by about of after before for since into through over under near without to");
const objectPronouns = words("me you him her it us them");
const subjectPronouns = words("i he she we they");

// Bounded noun groups: determiners and adjectival modifiers belong to
// their head, even when Compromise gives a noun a second, verbal reading.
function nominalPhrase(tokens: string[]): boolean {
  if (!tokens.length || tokens.length > 24) return false;
  const tagged = classifyTerms(tokens.join(" "));
  const head = tagged.at(-1);
  if (!head || tagged.length !== tokens.length) return false;
  const w = tokens.map(t => t.toLowerCase());
  if (tokens.length === 1 && (objectPronouns.has(w[0]) || subjects.has(w[0]))) return true;
  if (!head.tags.includes("Noun") && !head.tags.includes("Pronoun") &&
      !(nominalDeterminers.has(w[0]) && nlp("the " + w.at(-1)).has("#Noun"))) return false;
  return tagged.slice(0, -1).every((t, i) =>
    nominalDeterminers.has(w[i]) || t.tags.some(tag =>
      ["Determiner", "Possessive", "Adjective", "Noun", "Value", "Ordinal", "Adverb"].includes(tag)) &&
      !connector.has(w[i]) && !auxiliary(w[i]) && !tailPrepositions.has(w[i]));
}

function nonfiniteTail(tokens: string[], start: number, parent: string, closed: boolean) {
  const parts: Part[] = [];
  const w = tokens.map(t => t.toLowerCase());
  let i = start;
  let governor = parent;
  let depth = 0;
  // The initial verb has already been consumed by the caller.
  while (i < w.length) {
    const base = resolveVerb(governor)?.[0] ?? governor;
    const wrongTo = w[i] === "to" && strictlyIng.has(base) && !!resolveVerb(w[i+1]);
    const to = w[i] === "to" && (toGovernors.has(base) || wrongTo);
    const next = resolveVerb(w[i + Number(to)]);
    const ing = !to && ingGovernors.has(base) &&
      (!!next && (w[i] === next[4] || (next.includes(w[i]) && w[i] !== next[0] && w[i] !== next[1])) ||
        /ing$/.test(w[i]) && nlp(w[i]).has("#Gerund"));
    if (!to && !ing) break;
    if (depth++ >= 12) {
      parts.push({text: tokens.slice(i).join(" "), role:"Nested clause", status:"unknown",note:"Limite de encaixamento verbal."});
      return {parts,end:tokens.length};
    }
    const at = i + Number(to);
    if (!w[at]) {
      parts.push({text: tokens[i], role:"Infinitive marker", status:closed ? "error" : "pending",
        note:"Aguardando verbo na forma base."});
      i++;
      break;
    }
    // "to the office" is a prepositional phrase, not a verbal complement.
    if (to && !next && (nominalDeterminers.has(w[at]) || objectPronouns.has(w[at]))) break;
    if (to) parts.push({text:tokens[i++],role:"Infinitive marker",status:wrongTo?"error":"valid",
      note:wrongTo?"Após "+base+", use a forma em -ing, sem to.":undefined});
    const expected = next?.[to && !wrongTo ? 0 : 4];
    parts.push({text:tokens[i],role:to && !wrongTo ? "Infinitive verb" : "Gerund complement",
      status:expected === w[i] ? "valid" : expected ? "error" : (closed ? "unknown" : "pending"),
      note:expected && expected !== w[i] ? (to && !wrongTo ? "Após to, use a forma base → " : "Use a forma em -ing → ") + expected : undefined});
    governor=w[i++];
  }
  return {parts,end:i};
}

// Preserve order and leave ambiguous spans as complements rather than
// inventing a finite predicate inside an infinitival purpose clause.
function nonfiniteObjects(tokens: string[], start: number): Part[] {
  const parts: Part[] = [];
  const w=tokens.map(t=>t.toLowerCase());
  for(let i=start;i<tokens.length;) {
    const prep=tailPrepositions.has(w[i]);
    let end=i+1;
    while(end<tokens.length && !tailPrepositions.has(w[end])) end++;
    const text=tokens.slice(i,end).join(" ");
    const time=prep && /^(?:at|on|in|before|after)\s+(?:\d+(?:\s+(?:am|pm))?|night|noon|midnight|the morning|the evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(text);
    parts.push({text,role:time ? "Time adjunct" : prep ? "Prepositional phrase" :
      nominalPhrase(tokens.slice(i,end)) ? "Direct object" : "Object / complement",
      status:prep && end===i+1 ? "pending" : "valid"});
    i=end;
  }
  return parts;
}

type PurposeMarker = {start:number; end:number; type:"infinitive"|"finite"|"for"};
function purposeMarker(w:string[], at:number):PurposeMarker | undefined {
  const match=(...tokens:string[])=>tokens.every((t,i)=>w[at+i]===t);
  for(const [key,type] of [
    ["in order not to","infinitive"], ["so as not to","infinitive"],
    ["in order to","infinitive"], ["so as to","infinitive"],
    ["in order for","for"], ["so that","finite"],
  ] as const) {
    const tokens=key.split(" ");
    if(match(...tokens)) return {start:at,end:at+tokens.length,type};
  }
  // Bare to is only unambiguously a purpose marker at the beginning of
  // a fronted clause; ordinary infinitive complements are handled above.
  if(at===0 && w[0]==="to" && w.includes(",") && resolveVerb(w[1])) return {start:0,end:1,type:"infinitive"};
}

function purposeAnalysis(sentence:string, framework:Framework, depth:number):ClauseResult | undefined {
  if(depth>=8) return;
  const tokens=sentence.match(/[\p{L}\d]+(?:['’-][\p{L}]+)*|,/gu)??[];
  const w=tokens.map(t=>t.toLowerCase());
  const closed=/[.!?]\s*$/.test(sentence);
  const markers=w.map((_,i)=>purposeMarker(w,i)).filter((m):m is PurposeMarker=>!!m);
  let marker=markers[0];
  if (!marker && depth === 0 && w.includes("to") && w.some(t => purposeVerbs.has(resolveVerb(t)?.[0] ?? ""))) {
    // Postposed bare purpose after motion/cessation, including intervening
    // complements: "She went to the shop to buy milk". Exclude likely
    // destinations and embedded clauses with more than one finite head.
    for(let at=2;at<Math.min(w.length-1,60);at++){
      if(w[at]!=="to" || !resolveVerb(w[at+1]) ||
         /^(?:work|school|home|bed|church|college|town|class)$/.test(w[at+1]) ||
         w.slice(0,at).some(t=>t===","||connector.has(t))) continue;
      const left=analyzeSentence(tokens.slice(0,at).join(" ")+".",framework,depth+1);
      const predicate=left.parts.filter(p=>/^(Main verb|Simple Past|Infinitive verb|Gerund complement|Infinitive complement|To-infinitive)$/.test(p.role));
      if(left.tense && predicate.length===1 && purposeVerbs.has(resolveVerb(predicate[0].text.toLowerCase())?.[0]??"") &&
          left.parts.every(p=>p.status==="valid")) {
        marker={start:at,end:at+1,type:"infinitive"};
        break;
      }
    }
  }
  if(!marker) return;
  const leading=marker.start===0;
  const comma=w.indexOf(",",marker.end);
  // A fronted infinitive without the matrix clause is still in progress.
  // Do not force a discourse marker (To be honest, ...) into purpose.
  if(leading && marker.end===1 && /^(?:to be (?:honest|fair|frank|clear)|to tell the truth)\b/i.test(sentence)) return;
  if(leading && marker.type==="finite" && comma<0) return;
  let clauseEnd=leading && comma>=0 ? comma : tokens.length;
  let continuation: ClauseResult | undefined;
  let continuationConnector: string | undefined;
  if (!leading && marker.type !== "finite") {
    for (let j=marker.end+1;j<tokens.length-1;j++) {
      const coordinated = /^(?:and|but|or|so)$/.test(w[j]);
      if (!coordinated && w[j] !== ",") continue;
      let next=j+1;
      if(w[j]==="," && /^(?:and|but|or|so)$/.test(w[next])) next++;
      const colon=next-1;
      const suffix=tokens.slice(next).join(" ");
      const child=analyzeSentence(suffix + (closed?".":""),framework,depth+1);
      if (!child.tense || !child.parts.some(p=>/^Subject/.test(p.role)) ||
          !child.parts.some(p=>/^(Main verb|Linking verb|Auxiliary|Modal|Obligation)/.test(p.role))) continue;
      clauseEnd=j;
      continuation=child;
      if (/^(?:and|but|or|so)$/.test(w[colon])) continuationConnector=tokens[colon];
      break;
    }
  }
  const matrixTokens=leading ? tokens.slice(clauseEnd+1) :
    tokens.slice(0,marker.start).filter((t,i,a)=>i!==a.length-1 || t!==",");
  const punctuation=sentence.trim().match(/[.!?]$/)?.[0]??"";
  const matrix=matrixTokens.length ? analyzeSentence(matrixTokens.join(" ")+
    (leading ? punctuation : "."),framework,depth+1) : undefined;
  // A trailing marker needs an independently recognized matrix predicate.
  if(!leading && (!matrix?.tense || !matrix.parts.some(p=>/^Subject/.test(p.role) || p.role==="Main verb"))) return;
  const parts:Part[]=[{text:tokens.slice(marker.start,marker.end).join(" "),role:"Purpose marker",
    clauseStart:"purpose",status:"valid"}];
  let purposeTense="";
  let at=marker.end;
  if(marker.type==="finite"){
    if(at>=clauseEnd) parts.push({text:"…",role:"Continuation",status:closed?"error":"pending",note:"Aguardando oração de finalidade."});
    else {
      const finite=analyzeSentence(tokens.slice(at,clauseEnd).join(" ")+(leading?"":punctuation),framework,depth+1);
      // A finite purpose needs a subject, not a guessed imperative.
      if(!finite.parts.some(p=>/^Subject/.test(p.role))) return;
      parts.push(...finite.parts);purposeTense=finite.tense;
    }
  } else {
    if(marker.type==="for"){
      const to=w.indexOf("to",at);
      if(to<at || to>=clauseEnd) {
        parts.push({text:tokens.slice(at,clauseEnd).join(" ")||"…",role:"Continuation",status:closed?"error":"pending",note:"Aguardando sujeito do infinitivo e to."});
        at=clauseEnd;
      } else {
        const subject=tokens.slice(at,to);
        const bad=subject.length===1 && subjectPronouns.has(w[at]);
        const correction:Record<string,string>={i:"me",he:"him",she:"her",we:"us",they:"them"};
        parts.push({text:subject.join(" ")||"…",role:"Subject · infinitive",status:bad?"error":nominalPhrase(subject)?"valid":"unknown",
          note:bad?"Após for, use a forma de objeto → "+correction[w[at]]:undefined});
        parts.push({text:tokens[to],role:"Infinitive marker",status:"valid"});
        at=to+1;
      }
    }
    if(w[at]==="not"){parts.push({text:tokens[at++],role:"Negation",status:"valid"});}
    if(at>=clauseEnd){
      if(parts.at(-1)?.role!=="Continuation")parts.push({text:"…",role:"Continuation",status:closed?"error":"pending",note:"Aguardando verbo na forma base."});
    } else {
      const row=resolveVerb(w[at]);
      parts.push({text:tokens[at],role:"Infinitive verb",status:row?.[0]===w[at]?"valid":row?"error":closed?"unknown":"pending",
        note:row && row[0]!==w[at]?"Após to, use a forma base → "+row[0]:undefined});
      const tail=tokens.slice(0,clauseEnd);
      const chain=nonfiniteTail(tail,at+1,w[at],closed);
      parts.push(...chain.parts,...nonfiniteObjects(tail,chain.end));
    }
  }
  if(!matrix){
    parts.push({text:"…",role:"Continuation",clauseStart:"matrix",status:closed?"error":"pending",note:"Aguardando oração principal."});
    return {parts,tense:purposeTense,kind:"Complex sentence · Purpose"};
  }
  const matrixParts=matrix.parts.map((p,i)=>i===0?{...p,clauseStart:"matrix" as const}:p);
  const tense=[...(leading?[purposeTense,matrix.tense]:[matrix.tense,purposeTense]),continuation?.tense].filter(Boolean).join(" · ");
  const all=leading?[...parts,...matrixParts]:[...matrixParts,...parts];
  if(continuation){
    if(continuationConnector) all.push({text:continuationConnector,role:"Connector",status:"valid",clauseStart:"matrix"});
    all.push(...continuation.parts);
  }
  return {parts:all,tense,
    kind:matrix.kind==="Question"?"Question":continuation?"Compound-complex sentence":matrix.kind==="Imperative"?"Complex imperative sentence":
      /negative/i.test(matrix.kind)?"Complex negative sentence":"Complex affirmative sentence"};
}

// Decide only after the Simplified parser has attempted the whole sentence.
// A catch-all complement may hide a clause even if every token was consumed.
function retryReason(
  sentence: string,
  first: ClauseResult,
): string | undefined {
  if (
    first.parts.some((p) => p.role === "Main verb") &&
    /\bhow\s+\w+\s+(?:it|they|we|you|he|she|i)\s+(?:is|was|are|were|am)\b/i.test(
      sentence,
    )
  )
    return "Oração de grau com how";
  if (first.parts.some(p => p.role === "Purpose marker")) return "Oração de finalidade";
  if (first.parts.some(p => p.role === "Vocative")) return "Vocativo";
  if (first.parts.some(p => p.clauseStart === "embedded"))
    return "Oração subordinada substantiva";
  const structure = advancedStructure(sentence);
  if (structure) return structure;
  if (first.parts.some((p) => p.status === "error" || p.status === "hint"))
    return "Revisão de concordância ou forma verbal";
  if (
    first.parts.some((p) => p.status === "unknown" || p.role === "Unclassified")
  )
    return "Análise parcial no Simplified";
  if (
    /[.!?]\s*$/.test(sentence) &&
    first.parts.some((p) => p.status === "pending")
  )
    return "Estrutura incompleta no Simplified";
  if (first.parts.some((p) => p.status === "pending" && p.role === "Main verb"))
    return "Verificação do verbo";
  const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, "");
  if (
    normalize(first.parts.map((p) => p.text).join("")) !== normalize(sentence)
  )
    return "Trechos sem classificação";
  return undefined;
}

function analyzeSentence(sentence: string, mode: FrameworkMode, purposeDepth = 0): ClauseResult & { framework: Framework; reason?: string; attempts: Framework[]; tree?: ReturnType<typeof buildConstituents> } {
  // Build the contextual candidate once, before either grammar pass.
  const terms = classifyTerms(sentence);
  const tokens = sentence.match(/[\p{L}\d]+(?:['’-][\p{L}]+)*|,/gu) ?? [];
  const nominal = resolveSubjects(
    tokens,
    sentence.includes("?")
      ? classifyTerms(sentence.replaceAll("?", "."))
      : terms,
  );
  const tree = buildConstituents(sentence, terms);
  const context = contextualAnalysis(sentence, terms);
  const nested = context?.parts.some(
    (p) =>
      p.role === "Subordinating conjunction" ||
      p.role === "Participial modifier",
  );
  const infinitive = context?.parts.some((p) =>
    p.role.startsWith("Infinitive"),
  );
  const attempts: Framework[] = [];
  let needsFull = false;
  const runRaw = (framework: Framework) => {
    attempts.push(framework);
    const purpose = purposeAnalysis(sentence, framework, purposeDepth);
    if (purpose) return purpose;
    const validation =
      tree && validateConstituents(tree, terms, framework, resolveVerb);
    if (tree && !validation) needsFull = true;
    // Only replace a structural tree if coordination is confined to the subject.
    const simpleCoordination =
      nominal.some((n) => n.coordinated) &&
      !validation?.parts.some((p) =>
        /correlative|adverbial|participial|subordinating/i.test(p.role),
      );
    let candidate: ClauseResult | undefined;
    if (nominal.length && (!validation?.structural || simpleCoordination)) {
      if (framework === "Simplified" && nominal.some((n) => n.length > 1))
        needsFull = true;
      candidate = clause(sentence, framework, 0, nominal);
      if (
        candidate.parts.some((p) => p.role === "Subject") &&
        // Once a nominal subject is independently resolved after the finite
        // operator, a pending or unknown predicate must not undo inversion.
        (candidate.kind === "Question" && candidate.parts.some((p, index, list) =>
          p.role === "Subject" && nominal.some(n => tokens.slice(n.start, n.start + n.length).join(" ") === p.text) &&
          /^(Auxiliary|Modal)$/.test(list[index - 1]?.role ?? "")) ||
        !candidate.parts.some(
          (p) =>
            p.status === "unknown" ||
            p.role === "Unclassified" ||
            (p.status === "pending" &&
              (p.role !== "Continuation" || /[.!?]\s*$/.test(sentence))),
        ))
      )
        return candidate;
    }
    if (validation?.structural) return validation;
    const original = clause(sentence, framework);
    const parsed =
      candidate &&
      candidate.parts.some((p) => p.role === "Subject") &&
      original.parts.some((p) => p.role === "Unclassified") &&
      candidate.parts.filter((p) => p.status === "unknown").length <=
        original.parts.filter((p) => p.status === "unknown").length
        ? candidate
        : original;
    // Retain specialized analyses for perfect forms, reported speech and
    // relatives. Simple trees can validate a known subject/verb directly.
    if (
      validation &&
      !validation.kind.startsWith("Complex") &&
      parsed.parts.every((p) => p.status === "valid") &&
      validation.parts.some((p) => p.status === "error")
    )
      return validation;
    if (!context) return parsed;
    const unresolved = parsed.parts.some(
      (p) =>
        p.status === "unknown" ||
        p.role === "Unclassified" ||
        (p.status === "pending" && p.role === "Main verb"),
    );
    // Complete clause boundaries outrank a verb guessed after an unparsed subject.
    const introductory = context.parts[0]?.role === "Subordinating conjunction";
    const specific = parsed.parts.some(
      (p) =>
        p.role === "Reported speech" ||
        p.role.includes("demonstrative") ||
        p.role.startsWith("Relative clause"),
    );
    if (
      framework === "Full" &&
      !specific &&
      (introductory || infinitive || unresolved)
    )
      return context;
    if (framework === "Simplified" && infinitive && !nested && !unresolved)
      return context;
    return parsed;
  };
  const run = (framework: Framework) => {
    const result = runRaw(framework);
    // Tree/context candidates may already represent a to-complement as a
    // single part. Apply the same lexical constraint regardless of path.
    for (let i=1;i<result.parts.length;i++) {
      const part=result.parts[i];
      const prior=resolveVerb(result.parts[i-1].text.toLowerCase())?.[0] ?? "";
      if (!strictlyIng.has(prior) || !/^(?:Infinitive complement|To-infinitive)$/.test(part.role)) continue;
      const match=/^to ([\p{L}]+)$/iu.exec(part.text);
      const row=match && resolveVerb(match[1].toLowerCase());
      if (match && row && row[0] === match[1].toLowerCase()) {
        result.parts.splice(i,1,{text:part.text.slice(0,2),role:"Infinitive marker",status:"error",
          note:"Após "+prior+", use a forma em -ing, sem to."},
          {text:match[1],role:"Gerund complement",status:"error",note:"Use a forma em -ing → "+row[4]});
        i++;
      }
    }
    return result;
  };
  const first = mode === "Full" ? undefined : run("Simplified");
  const reason =
    mode === "Auto" && first
      ? first.parts.some(p => p.role === "Purpose marker")
        ? "Oração de finalidade"
        : nested || needsFull
        ? "Estrutura de orações"
        : retryReason(sentence, first)
      : undefined;
  if (first && !reason)
    return {
      framework: "Simplified" as const,
      reason,
      attempts,
      tree: first.parts.some(p => p.clauseStart === "purpose") ? undefined : tree,
      ...first,
    };
  const result = run("Full");
  return { framework: "Full" as const, reason, attempts, tree: result.parts.some(p => p.clauseStart === "purpose") ? undefined : tree, ...result };
}

// Classify only when the two clauses have compatible tense and modal cues.
// Do not treat embedded questions ("I wonder if ...") as conditions.
function conditionalKind(sentence: string, result: ClauseResult) {
  const start = result.parts.findIndex(p => p.text.toLowerCase() === "if");
  if (start < 0 || result.parts.filter(p => /^Subject\b/.test(p.role)).length < 2)
    return;
  const text = sentence.trim().toLowerCase().replace(/^(?:maybe|perhaps)\s*,?\s+/, "");
  const leading = /^if\s+/.test(text);
  const clauses = leading
    ? /^if\s+(.+?),\s*(.+)$/.exec(text)
    : /^(.+?)\s+if\s+(.+)$/.exec(text);
  if (!clauses) return;
  const condition = clauses[leading ? 1 : 2];
  const consequent = clauses[leading ? 2 : 1];
  const tenses = result.tense.split(" · ");
  const tense = tenses[leading ? 0 : tenses.length - 1];
  if (/^Past Perfect/.test(tense) && /\b(?:would|could|might)\s+(?:not\s+)?have\s+\w+/.test(consequent))
    return "Third Conditional";
  if (/^Past (Simple|Continuous)/.test(tense) && /\b(?:would|could|might)\s+\w+/.test(consequent)) {
    const part = result.parts[start + 2];
    if (part?.text.toLowerCase() === "were" && part.status === "error" &&
        /^(?:i|he|she|it)\s+were\b/.test(condition)) {
      part.status = "valid";
      delete part.note;
    }
    return "Second Conditional";
  }
  if (/^Present/.test(tense) && /\bwill\s+\w+/.test(consequent)) return "First Conditional";
}

function contextualize(sentence: string, result: ClauseResult) {
  const first = result.parts[0];
  if (first && /^(maybe|perhaps)$/i.test(first.text) && result.parts[1]?.text.toLowerCase() === "if") {
    first.role = "Sentence modifier";
    first.status = "valid";
  }
  const kind = conditionalKind(sentence, result);
  if (kind) result.kind = kind;
  for (let i = 1; i < result.parts.length; i++) {
    const part = result.parts[i];
    if (!be.has(result.parts[i - 1].text.toLowerCase()) ||
        !/complement|object/i.test(part.role)) continue;
    const pair = /^(me|you|him|her|us|them) (mine|yours|his|hers|ours|theirs)$/i.exec(part.text);
    if (!pair) continue;
    result.parts.splice(i, 1,
      { text: pair[1], role: "Complement", status: "error",
        note: `Após o verbo to be, use apenas o pronome possessivo “${pair[2]}”.` },
      { text: pair[2], role: "Complement", status: "valid" });
  }
}

export function selectFramework(sentence: string) {
  const { framework, reason } = analyzeSentence(normalizeContractions(sentence).text, "Auto");
  return { framework, reason };
}

export function analyzeEnglish(text: string, mode: FrameworkMode = "Auto") {
  return (text.match(/[^.!?\n]+[.!?]*/g) ?? [])
    .filter((s) => s.trim())
    .map((sentence) => {
      const normalized = normalizeContractions(sentence);
      const result = analyzeSentence(normalized.text, mode);
      contextualize(normalized.text, result);
      labelModifiers(result.parts);
      return { ...result, wordBoundaries: normalized.boundaries };
    });
}
function clause(
  sentence: string,
  framework: Framework,
  depth = 0,
  nominal: NominalSubject[] = [],
): ClauseResult {
  const full = framework === "Full";
  const tokens = sentence.match(/[\p{L}\d]+(?:['’-][\p{L}]+)*|,/gu) ?? [];
  const w = tokens.map((t) => t.toLowerCase().replaceAll("’", "'"));
  const parts: Part[] = [];
  if (full) {
    const conditional = invertedPerfect(sentence, tokens, w, depth);
    if (conditional) return conditional;
  }
  // Reuse the existing pronoun agreement rules without replacing display text.
  const heads = new Map<string, string>();
  for (const { start, length, plural, head } of [...nominal].reverse()) {
    const phrase = tokens.slice(start, start + length).join(" ");
    heads.set(phrase, head);
    tokens.splice(start, length, phrase);
    w.splice(start, length, plural ? "they" : "it");
  }
  let contentClause = false;
  const tenses = new Set<string>();
  const tenseSequence: string[] = [];
  const recordTense = (value: string) => {
    tenses.add(value);
    tenseSequence.push(value);
  };
  let embeddedMatrixNegative: boolean | undefined;
  let pendingEmbeddedSubject = false;
  let matrixCoordinated = false;
  let i = 0,
    subject = "",
    finite = "",
    tense = "",
    negative = false,
    question = false,
    imperative = false;
  let complete = false;
  let habits = 0;
  const add = (
    role: string,
    status: Status = "valid",
    note?: string,
    length = 1,
  ) => {
    parts.push({
      text: tokens.slice(i, i + length).join(" "),
      role,
      status,
      note,
    });
    i += length;
  };
  const pending = (note: string) =>
    parts.push({ text: "…", role: "Continuation", status: "pending", note });
  const isSubject = (s: string) => subjects.has(s?.split("'")[0]);
  const lastOpen = () => i === w.length - 1 && !/[.!?]\s*$/.test(sentence);
  // A complement clause needs independent finite-predicate evidence. The
  // noun phrase itself is not enough (e.g. "I know Jane" / "I know that book").
  function embeddedSubject(start: number) {
    if (start >= w.length || w[start] === ",") return;
    let length = 1;
    let nominalSubject: NominalSubject | undefined;
    const predicateAt = (from: number) => {
      let k = from;
      while (k < w.length && adverbSlot(w[k], w[k + 1])) k++;
      return k;
    };
    // Expand previously grouped subjects in a temporary suffix only.
    // This keeps "John and Mary" intact even when Mary was already found
    // by the outer subject resolver after "and".
    let end = Math.min(start + 18, w.length);
    for (let k = start + 1; k < end; k++) {
      if (w[k] === ",") { end = k; break; }
    }
    const tail: string[] = [];
    const offsets = [0];
    for (const phrase of tokens.slice(start, end)) {
      tail.push(...phrase.split(/\s+/));
      offsets.push(tail.length);
    }
    const tagged = classifyTerms(tail.join(" ")).filter(t => t.text.trim());
    const has = (offset: number, tag: string) => tagged[offset]?.tags.includes(tag);
    const canBeDeterminer = nominalDeterminers.has(w[start]);
    const nextRow = resolveVerb(w[start + 1]);
    const demonstrativeFinite = /^(?:that|this)$/.test(w[start]) &&
      !!nextRow && nextRow[1] === w[start + 1] && nextRow[0] !== w[start + 1] &&
      (start + 2 === w.length || w[start + 2] === "," || connector.has(w[start + 2]));
    const determinerNoun = canBeDeterminer && !demonstrativeFinite &&
      (has(offsets[1], "Noun") || has(offsets[1], "Adjective")) &&
      !has(offsets[1], "Pronoun") && !has(offsets[1], "Verb");
    const pronoun = isSubject(w[start]) && !determinerNoun;
    let predicate = predicateAt(start + 1);
    if (!pronoun || (!auxiliary(w[predicate]) &&
        (!resolveVerb(w[predicate]) || (!has(offsets[predicate - start], "Verb") && !demonstrativeFinite)))) {
      const n = resolveSubjects(tail, tagged).find(n => n.start === 0);
      if (!n) return;
      length = offsets.indexOf(n.length);
      if (length < 1) return;
      nominalSubject = { ...n, length };
      predicate = predicateAt(start + length);
    }
    const word = w[predicate];
    if (!word || connector.has(word)) return;
    if (!auxiliary(word)) {
      const row = resolveVerb(word);
      if (!row || (!row.includes(word) && !nlp(word).has("#Verb"))) return;
      // A participle/gerund alone is not a finite predicate.
      if (word === row[4] && word !== row[0]) return;
      if (word === row[3] && word !== row[2] && word !== row[0]) return;
      if (!has(offsets[predicate - start], "Verb") && !demonstrativeFinite) return;
    }
    return { start, length, predicate, nominalSubject };
  }
  function contentBoundary(start: number) {
    const implicit = embeddedSubject(start);
    if (w[start] === "that") {
      const explicit = embeddedSubject(start + 1);
      // "that decision was..." begins with a demonstrative determiner.
      // "that Jane was..." or "that she was..." begins with a conjunction.
      if (explicit && (!implicit || implicit.length === 1 ||
          isSubject(w[start + 1]) || nominalDeterminers.has(w[start + 1]) ||
          explicit.nominalSubject?.plural ||
          nlp(tokens[start + 1] ?? "").has("#ProperNoun")))
        return { ...explicit, explicit: true };
    }
    return implicit && { ...implicit, explicit: false };
  }
  const readAdverbs = () => {
    while (i < w.length) {
      const word = w[i];
      if (word === "not") {
        negative = true;
        add("Negation");
        continue;
      }
      const slot = adverbSlot(word, w[i + 1]);
      if (
        !slot ||
        (word === "too" && w[i + 1] === ",") ||
        (word === "even" && ["though", "if"].includes(w[i + 1]))
      )
        break;
      if (word === "never") negative = true;
      const hint =
        slot === "adverb_habit" &&
        ++habits > 1 &&
        ["always", "never"].includes(word);
      add(
        "Adverb",
        hint ? "hint" : "valid",
        hint ? "Confira a combinação dos advérbios de frequência." : undefined,
      );
    }
  };
  const readAux = (sub: string) => {
    const raw = w[i],
      v = positive(raw);
    const expected = agree(v, sub);
    if (raw !== v) negative = true;
    const fix = expected + (raw !== v ? "n't" : "");
    add(
      modal.has(v) ? "Modal" : "Auxiliary",
      expected === v ? "valid" : "error",
      expected === v
        ? undefined
        : "Concordância com " +
            (heads.get(tokens[i + 1]) ?? heads.get(tokens[i - 1]) ?? sub) +
            " → " +
            (fix === "amn't" ? "am not" : fix),
    );
    return v;
  };
  if (!w.some((s) => s !== ",")) {
    pending("Aguardando texto.");
    return { parts, kind: "Em análise", tense: "" };
  }
  // Without a comma, require inversion to distinguish an address from a subject.
  const questionStart = w[1] === "," ? 2 : 1;
  const inverted = auxiliary(w[questionStart]) && isSubject(w[questionStart + 1]);
  if ((inverted || (questionStart === 2 && isSubject(w[2]))) &&
      (addresses.has(w[0]) || (questionStart === 2 && !isSubject(w[0]) &&
        nlp(tokens[0] ?? "").has("#Person")))) {
    add("Vocative", "valid", "Vocativo. Separe o chamamento com vírgula.");
    if (w[i] === ",") i++;
  }
  const whWord = w[i];
  const leadingWH = words("what where when why how which who whom").has(whWord);
  // Who can be the subject ("Who has arrived?") or the fronted object
  // ("Who have your friends invited?"). Require an independent subject
  // after the operator before interpreting who as an object.
  const whObject = whWord !== "who" ||
    (auxiliary(w[i + 1]) && isSubject(w[i + 2]));
  if (leadingWH && whObject && !(whWord === "when" && isSubject(w[i + 1]))) {
    question = true;
    add("WH");
    // Only how, what and which can introduce the optional WH extension.
    if (["how", "what", "which"].includes(whWord)) {
      const end = w.findIndex(
        (word, n) =>
          n >= i && (auxiliary(word) || isSubject(word) || word === ","),
      );
      if (end > i && auxiliary(w[end]) && isSubject(w[end + 1]))
        add("object:optional", "valid", undefined, end - i);
      else if (
        whWord === "how" &&
        ["long", "often", "much", "many", "far"].includes(w[i])
      )
        add("object:optional");
    }
  }
  while (i < w.length) {
    if (w[i] === ",") {
      i++;
      if (
        full &&
        finite &&
        auxiliary(w[i]) &&
        isSubject(w[i + 1]) &&
        i + 2 === w.length
      ) {
        question = true;
        const check =
          positive(w[i]) !== finite ||
          (positive(w[i]) !== w[i]) === negative ||
          subject !== w[i + 1];
        add(
          "Tag question",
          check ? "hint" : "valid",
          check
            ? "Confira o auxiliar, o pronome e a polaridade da tag."
            : undefined,
          2,
        );
        break;
      }
      continue;
    }
    if (
      connector.has(w[i]) ||
      (full && w[i] === "that" && isSubject(w[i + 1]))
    ) {
      if (/^(?:and|but|or|so)$/.test(w[i]) &&
          (embeddedMatrixNegative === undefined || w[i - 1] === ","))
        matrixCoordinated = true;
      add(w[i] === "that" ? "Reported speech" : "Connector");
      complete = false;
      if (i === w.length) pending("Aguardando a próxima oração.");
      continue;
    }
    imperative = false;
    habits = 0;
    negative = false;
    finite = "";
    subject = "";
    readAdverbs();
    let aux = "";
    if (auxiliary(w[i]) && i + 1 === w.length) {
      add("Auxiliary", "pending");
      break;
    }
    const inverted = auxiliary(w[i]) && isSubject(w[i + 1]);
    if (inverted) {
      question = true;
      aux = readAux(w[i + 1]);
    }
    if (isSubject(w[i]) || w[i] === "who") {
      const [s, suffix] = w[i].split("'");
      subject = s === "who" ? "he" : s;
      if (suffix) {
        const short: Record<string, string> = {
          m: "am",
          re: "are",
          ve: "have",
          ll: "will",
          s: resolveVerb(w[i + 1])?.[3] === w[i + 1] && w[i + 1] ? "has" : "is",
          d: "would",
        };
        aux = short[suffix] ?? "";
        add(
          "Subject + auxiliary",
          !aux || suffix === "d" ? "unknown" : "valid",
        );
      } else add("Subject");
      if (pendingEmbeddedSubject) {
        const part = parts.at(-1)!;
        part.clauseStart = "embedded";
        pendingEmbeddedSubject = false;
      }
    } else if (i < w.length && (forms.get(w[i])?.[0] === w[i] ||
      (i === 0 && resolveVerb(w[i])?.[0] === w[i]))) imperative = true;
    else {
      if (i < w.length) add("Unclassified", lastOpen() ? "pending" : "unknown");
      else pending("Aguardando sujeito ou verbo.");
      continue;
    }
    readAdverbs();
    if (!aux && auxiliary(w[i]) && !imperative) aux = readAux(subject);
    finite = aux;
    readAdverbs();
    const past = ["was", "were", "did", "had"].includes(aux);
    const time = past ? "Past" : aux === "will" ? "Future" : "Present";
    let need = aux ? "base" : "finite";
    tense =
      aux && modal.has(aux) && aux !== "will" ? "Modal" : time + " Simple";
    if (
      full &&
      modal.has(aux) &&
      (w[i] === "well" || w[i]?.endsWith("ly")) &&
      w[i + 1] === "have"
    )
      add("Adverb");
    if (modal.has(aux) && ["have", "be"].includes(w[i])) {
      aux = w[i];
      add("Auxiliary");
      readAdverbs();
    }
    if (have.has(aux) && w[i] === "to" && parts.at(-1)?.role === "Auxiliary" &&
        have.has(parts.at(-1)!.text.toLowerCase())) {
      const obligation = parts.pop()!;
      parts.push({ ...obligation, text: obligation.text + " " + tokens[i++], role: "Obligation" });
      aux = "obligation";
      need = "base";
      // The finite have/has/had—not the following infinitive—sets tense.
      tense = modal.has(finite) ? (finite === "will" ? "Future Simple" : "Modal") : time + " Simple";
    }
    if (have.has(aux)) {
      if (full) while (perfectAdverbs.has(w[i])) add("Adverb");
      need = "participle";
      tense = modal.has(finite) && finite !== "will" ? "Modal Perfect" : time + " Perfect";
      if (w[i] === "been") {
        add("Past participle");
        readAdverbs();
        aux = "been";
      } else if (
        w[i] &&
        !depth &&
        !modal.has(finite) &&
        !forms.has(w[i]) &&
        resolveVerb(w[i])?.[2] !== w[i] &&
        resolveVerb(w[i])?.[3] !== w[i] &&
        !/ed$/.test(w[i]) &&
        w[i] !== ","
      ) {
        need = "complement";
        tense = time + " Simple";
      }
    }
    if (be.has(aux)) {
      if (
        w[i] === "going" &&
        w[i + 1] === "to" &&
        (!w[i + 2] || resolveVerb(w[i + 2]))
      ) {
        add("Going to", "valid", undefined, 2);
        need = "base";
        tense = "Going to";
        if (full && (w[i] === "have" || w[i] === "be")) {
          const futureAux = w[i];
          add("Auxiliary");
          need = futureAux === "have" ? "participle" : "complement";
          if (futureAux === "have" && w[i] === "been") {
            add("Past participle");
            need = "complement";
          }
          if (need === "complement" && w[i]?.endsWith("ing")) need = "ing";
        }
      } else if (w[i] === "being" && w[i + 1] &&
        resolveVerb(w[i + 1])?.[3] === w[i + 1]) {
        add("Auxiliary");
        need = "participle";
        tense = aux === "been"
          ? (modal.has(finite) && finite !== "will" ? "Modal" : time) + " Perfect Continuous Passive"
          : (modal.has(finite) && finite !== "will" ? "Modal" : time) + " Continuous Passive";
        aux = "being";
      } else if (w[i]?.endsWith("ing")) {
        need = "ing";
        tense =
          aux === "been"
            ? (modal.has(finite) && finite !== "will" ? "Modal" : time) + " Perfect Continuous"
            : (modal.has(finite) && finite !== "will" ? "Modal" : time) + " Continuous";
      } else if (
        w[i] && w[i] !== "tired" &&
        (resolveVerb(w[i])?.[3] === w[i] ||
          (w[i].endsWith("ed") && (resolveVerb(w[i]) || !nlp(w[i]).has("#Adjective"))))
      ) {
        need = "participle";
        tense = / Perfect$/.test(tense) ? tense + " Passive" : tense + " · Passive";
      } else need = forms.has(w[i]) && w[i] !== "like" ? "ing" : "complement";
    }
    const v = w[i],
      row = resolveVerb(v);
    if (!v || v === ",") {
      const frontedComplement = inverted && be.has(aux) && need === "complement" &&
        /^(?:what|which|where|how|who|whom)$/.test(whWord) &&
        parts.some(p => p.role === "WH") && /\?\s*$/.test(sentence) && !v;
      if (frontedComplement) {
        recordTense(tense);
        complete = true;
        break;
      }
      pending("Aguardando continuação da frase.");
      continue;
    }
    if (need !== "complement" && articles.has(v)) {
      add("Determiner", lastOpen() ? "pending" : "error",
        "Um artigo inicia um grupo nominal. Confira o verbo da oração.");
      continue;
    }
    if (need !== "complement") {
      let fix = "";
      if (row) {
        if (need === "finite" && !imperative) {
          const isPast = row[2] === v || (/ed$/.test(v) && !row.includes(v));
          if (isPast) {
            tense = "Past Simple";
            if (v !== row[2]) fix = row[2];
          }
          const conjugated = row[Number(third.has(subject))];
          if (!isPast && v !== conjugated) fix = conjugated;
          finite = isPast ? "did" : third.has(subject) ? "does" : "do";
        } else {
          const target = row[need === "base" || imperative ? 0 : need === "ing" ? 4 : 3];
          if (target !== v && !(need === "participle" && v === "got"))
            fix = target;
        }
      }
      const rule =
        need === "base"
          ? "Use a forma base"
          : need === "participle"
            ? "Use o particípio"
            : need === "ing"
              ? "Confira a forma em -ing"
              : "Confira a conjugação";
      // A lost clause boundary must never make an infinitive agree with
      // an earlier subject or turn it into a past-tense imperative.
      if (need === "finite" && i > 0 && w[i - 1] === "to" && row) {
        fix = row[0] === v ? "" : row[0];
        add(
          "Infinitive",
          fix ? "error" : "valid",
          fix ? "Após to, use a forma base → " + fix : undefined,
        );
        continue;
      }
      const partial = lastOpen() && (!row || (fix && fix.startsWith(v)));
      const lexicalObligation = row?.[0] === "have" && need === "base" && w[i + 1] === "to";
      add(
        lexicalObligation ? "Obligation" : aux === "obligation" ? "Infinitive verb" : need === "participle" && (depth || modal.has(finite) || inverted) ? "Past participle" : "Main verb",
        partial ? "pending" : !row ? "unknown" : fix ? "error" : "valid",
        partial ? undefined : fix ? rule + " → " + fix : undefined,
        lexicalObligation ? 2 : 1,
      );
      if (lexicalObligation) {
        const target = resolveVerb(w[i]);
        if (w[i] && w[i] !== ",") {
          const valid = target?.[0] === w[i];
          const lexical = w[i];
          add("Infinitive verb", valid ? "valid" : target ? "error" : lastOpen() ? "pending" : "unknown",
            target && !valid ? "Após to, use a forma base → " + target[0] : undefined);
          const chain = nonfiniteTail(tokens, i, lexical, /[.!?]\s*$/.test(sentence));
          parts.push(...chain.parts);
          i = chain.end;
        } else pending("Aguardando verbo na forma base.");
        // The rest is a complement of the lexical verb, not another clause.
      }
    }
    if (
      need === "complement" &&
      lastOpen() &&
      !forms.has(v) &&
      [...forms.keys()].some((f) => f.startsWith(v))
    ) {
      add("Continuation", "pending");
      continue;
    }
    recordTense(tense);
    complete = true;
    if (need !== "complement" && row) {
      // Retain the existing relative/infinitive parser when it owns a nested
      // finite clause. Refine purely verbal chains without stealing objects.
      const chain = nonfiniteTail(tokens, i, v, /[.!?]\s*$/.test(sentence));
      const hasGerund = chain.parts.some(p => p.role === "Gerund complement");
      const nestedChain = chain.parts.filter(p => p.role === "Infinitive verb").length > 1;
      if (hasGerund || nestedChain || chain.parts.some(p => p.status === "error" && p.role === "Infinitive marker")) {
        parts.push(...chain.parts);
        i = chain.end;
      }
    }
    // In "tell someone something" the recipient belongs to the matrix
    // predicate, even when a separate content clause follows it.
    const recipient = row?.[0] === "tell" && need !== "complement" &&
      !be.has(aux) && recipients.has(w[i]);
    if (recipient) add("Indirect object");
    const reportedStart = i + Number(w[i] === "that");
    const report = recipient && relativeSubjects.has(w[reportedStart]) &&
      !!w[reportedStart + 1] && w[reportedStart + 1] !== "," &&
      !articles.has(w[reportedStart + 1]);
    if (report) {
      if (w[i] === "that") add("Reported speech");
      contentClause = true;
      complete = false;
      continue;
    }
    // Finite content clauses can follow a matrix verb with or without
    // "that": "I think Jane would have liked that". Re-enter the ordinary
    // clause parser so auxiliary order, agreement and morphology are shared.
    const boundary = need !== "complement" && contentVerbs.has(row?.[0] ?? "") &&
      (row?.[0] !== "tell" || recipient || be.has(aux)) ? contentBoundary(i) : undefined;
    if (boundary) {
      const head = w[boundary.start];
      const simpleCopula = ["am", "is", "are", "was", "were"].includes(w[boundary.predicate]);
      // Preserve the established specialized copula analysis (including
      // demonstrative subject labels and pending complements).
      const legacy = legacyCopulaVerbs.has(row?.[0] ?? "") && simpleCopula &&
        boundary.predicate === boundary.start + boundary.length &&
        ((boundary.length === 1 && isSubject(head)) ||
          (boundary.length > 1 && nominalDeterminers.has(head)));
      if (!legacy) {
        embeddedMatrixNegative ??= negative;
        contentClause = true;
        if (boundary.explicit) add(reportingVerbs.has(row?.[0] ?? "") ? "Reported speech" : "Subordinating conjunction");
        const n = boundary.nominalSubject;
        if (n) {
          const phrase = tokens.slice(i, i + n.length).join(" ");
          heads.set(phrase, n.head);
          tokens.splice(i, n.length, phrase);
          w.splice(i, n.length, n.plural ? "they" : "it");
        }
        pendingEmbeddedSubject = true;
        complete = false;
        continue;
      }
    }
    // Embedded degree clause: how + adjective + subject + linking verb.
    if (
      full &&
      w[i] === "how" &&
      isSubject(w[i + 2]) &&
      ["am", "is", "are", "was", "were"].includes(w[i + 3])
    ) {
      contentClause = true;
      add("Degree construction", "valid", undefined, 2);
      const embeddedSubject = w[i];
      add("Subject");
      const copula = w[i],
        expected = agree(copula, embeddedSubject);
      recordTense(
        ["was", "were"].includes(copula) ? "Past Simple" : "Present Simple",
      );
      add(
        "Linking verb",
        expected === copula ? "valid" : "error",
        expected === copula ? undefined : "Concordância → " + expected,
      );
      if (w[i] === "to") {
        if (!w[i + 1]) {
          add("Infinitive", "pending");
          continue;
        }
        const base = resolveVerb(w[i + 1])?.[0];
        const particle = [
          "around",
          "up",
          "out",
          "off",
          "away",
          "back",
        ].includes(w[i + 2]);
        const valid = base
          ? base === w[i + 1]
          : nlp(w[i + 1]).has("#Infinitive");
        add(
          particle ? "Phrasal verb · Infinitive" : "Infinitive",
          valid
            ? "valid"
            : base
              ? "error"
              : i + 2 === w.length && !/[.!?]\s*$/.test(sentence)
                ? "pending"
                : "unknown",
          !valid && base ? "Após to, use a forma base → " + base : undefined,
          particle ? 3 : 2,
        );
      }
    } else if (full && need !== "complement") {
      const tail = nestedTail(
        tokens,
        w,
        i,
        v,
        depth,
        sentence.trim().match(/[.!?]$/)?.[0] ?? "",
      );
      if (tail) {
        parts.push(...tail.parts);
        if (tail.tense) recordTense(tail.tense);
        break;
      }
    }
    // A leading "that" can belong to the NP ("that decision") or
    // introduce it ("that the decision", "that that decision").
    if (
      full &&
      ["know", "think", "believe", "say"].includes(row?.[0] ?? "") &&
      i < w.length
    ) {
      const determiners = words(
        "that this these those the a an my your our their his her",
      );
      const copula = w.findIndex(
        (word, j) =>
          j > i &&
          j <= i + 6 &&
          ["am", "is", "are", "was", "were"].includes(word),
      );
      const explicit =
        w[i] === "that" &&
        copula > i + 1 &&
        (determiners.has(w[i + 1]) || subjects.has(w[i + 1]));
      const start = i + Number(explicit);
      const size = copula - start;
      const det = determiners.has(w[start]);
      const nounPhrase =
        det &&
        size >= 2 &&
        w
          .slice(start + 1, copula)
          .every(
            (word) =>
              !connector.has(word) &&
              !auxiliary(word) &&
              word !== "," &&
              !subjects.has(word),
          );
      if (nounPhrase || (size === 1 && subjects.has(w[start]))) {
        contentClause = true;
        if (explicit) add("Subordinating conjunction");
        const head = w[start];
        add(
          nounPhrase && ["that", "this", "those", "these"].includes(head)
            ? "Subject · demonstrative + noun"
            : "Subject",
          "valid",
          undefined,
          size,
        );
        const form = w[i];
        const expected = nounPhrase
          ? ["this", "that", "a", "an"].includes(head)
            ? agree(form, "it")
            : ["these", "those"].includes(head)
              ? agree(form, "they")
              : form
          : agree(form, head);
        add(
          "Linking verb · to be",
          expected === form ? "valid" : "error",
          expected === form
            ? undefined
            : "Concordância com o sujeito → " + expected,
        );
        recordTense(
          ["was", "were"].includes(form) ? "Past Simple" : "Present Simple",
        );
        if (w[i] === "not") add("Negation");
        const begin = i;
        if (["so", "very", "really", "too", "quite"].includes(w[i])) i++;
        const degree = i > begin;
        while (
          i < w.length &&
          w[i] !== "," &&
          !connector.has(w[i]) &&
          !auxiliary(w[i])
        )
          i++;
        const length = i - begin;
        i = begin;
        if (length)
          add(
            "Subject complement",
            degree && length === 1 ? "pending" : "valid",
            undefined,
            length,
          );
        else pending("Aguardando complemento do sujeito.");
        continue;
      }
    }
    while (i < w.length && w[i] !== ",") {
      if (
        connector.has(w[i]) &&
        (isSubject(w[i + 1]) || i + 1 === w.length)
      )
        break;
      if (
        full &&
        ["said", "think", "thought"].includes(v) &&
        isSubject(w[i])
      )
        break;
      if (
        adverbSlot(w[i]) &&
        (i === w.length - 1 || w[i + 1] === "," || connector.has(w[i + 1]))
      ) {
        add("Adverb");
        continue;
      }
      const start = i;
      const prep = words(
        "for since at in on to from with by about of after before",
      );
      const isPrep = prep.has(w[i]);
      let end = i + 1;
      while (
        end < w.length &&
        w[end] !== "," &&
        !(end === w.length - 1 && adverbSlot(w[end])) &&
        !prep.has(w[end]) &&
        !connector.has(w[end])
      )
        end++;
      // In a WH question the complement of a stranded preposition can
      // appear at the front ("What have they been working on?").
      const stranded = inverted && end === w.length && /\?\s*$/.test(sentence) &&
        /^(?:what|which|who|whom|where|when)$/.test(whWord) &&
        parts.some(p => p.role === "WH") &&
        !(w[start] === "to" && toGovernors.has(resolveVerb(w[start - 1])?.[0] ?? ""));
      const unfinished = isPrep && end === start + 1 && !stranded;
      const timeAdjunct = parts.some(p => p.role === "Gerund complement" || p.role === "Obligation" || p.role === "Infinitive verb") &&
        /^(?:at|on|in|before|after)\s+(?:\d+(?:\s+(?:am|pm))?|night|noon|midnight|the morning|the evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i.test(tokens.slice(start,end).join(" "));
      const uncertain = w
        .slice(start, end)
        .some(
          (word, n) =>
            n > 0 &&
            !(isPrep && n === 1 && word === "you") &&
            (auxiliary(word) || isSubject(word)) &&
            word !== "it" &&
            word !== "that" &&
            word !== "this",
        );
      // Group complements for display without declaring embedded clauses correct.
      add(
        timeAdjunct ? "Time adjunct" : isPrep
          ? "Prepositional phrase"
          : be.has(aux) && need === "complement"
            ? "Complement"
            : (recipient && start === reportedStart) || (w[start] === "that" && end === start + 1) ? "Direct object" : "Object / complement",
        unfinished ? "pending" : uncertain ? "unknown" : "valid",
        unfinished ? "Aguardando complemento." : undefined,
        end - start,
      );
    }
  }
  const kind =
    question || sentence.trim().endsWith("?")
      ? "Question"
      : imperative
        ? "Imperative"
        : negative
          ? "Negative sentence"
          : "Affirmative sentence";
  const embedded = embeddedMatrixNegative !== undefined;
  const sentenceKind = embedded && !question && !sentence.trim().endsWith("?")
    ? matrixCoordinated ? "Compound-complex sentence" : embeddedMatrixNegative ? "Complex negative sentence" : "Complex affirmative sentence"
    : contentClause ? "Complex " + kind.toLowerCase() : kind;
  return {
    parts,
    kind: sentenceKind,
    tense: complete ? (embedded ? tenseSequence : [...tenses]).join(" · ") : "",
  };
}

// Canonical display layer. Preserve the parser's roles for intention matching.
const subjectBlock = "[<Subject>]";
const baseBlock = "[verb infinitive]";
const auxBlock = "[auxiliary verb]";
const tailBlock = "<complement | object>";
const frequencies = {
  adverb_habit: "[frequency_habit]",
  adverb_window: "[frequency_window]",
  adverb_emphasis: "[frequency_emphasis]",
};
export const fullSlots = [
  "[chunk]",
  "[vocative]",
  "[purpose marker]",
  "[infinitive marker]",
  "[have to]",
  "[time adjunct]",
  "[adverb]",
  "[connectors]",
  "[if]",
  "[frequency]",
  "[ WH ]",
  "[object:optional]",
  "[modal verb]",
  "[will]",
  subjectBlock,
  "[to be]",
  auxBlock,
  "[not]",
  "[even]",
  "[being]",
  "[going to]",
  ...Object.values(frequencies),
  "[adverb_addition]",
  "[been]",
  baseBlock,
  '[verb infinitive + "s"]',
  '[verb infinitive + "es"]',
  "[verb ING]",
  "[irregular verb]",
  "[verb past participle]",
  '[verb + "ED"]',
  "[report speech tag]",
  tailBlock,
  "[, tag question ?]",
];

export type FullBlock = {
  source: Part;
  label: string;
  text: string;
  status: Status | "missing";
  note?: string;
};

export function fullBlocks(parts: Part[]): FullBlock[] {
  const blocks: FullBlock[] = [];
  let aux = "",
    subject = false,
    verb = false,
    wh = false;
  let frequency: FullBlock[] = [];
  function reset() {
    aux = "";
    subject = verb = wh = false;
    frequency = [];
  }
  let source = parts[0];
  function gap(label: string, required = false) {
    blocks.push({
      source,
      label,
      text: "Ø",
      status: required ? "missing" : "pending",
    });
  }
  for (const [i, p] of parts.entries()) {
    source = p;
    const word = p.text.toLowerCase().replaceAll("’", "'");
    const role = p.role;
    const next = parts[i + 1];
    function emit(label: string, text = p.text, status = p.status) {
      const block: FullBlock = { source, label, text, status, note: p.note };
      blocks.push(block);
      return block;
    }
    function auxiliaryBlock(raw: string, text: string) {
      aux = positive(raw);
      const stem =
        aux === raw
          ? text
          : raw === "cannot"
            ? text.slice(0, 3)
            : neg.has(raw)
              ? (text[0] === text[0].toUpperCase() ? aux[0].toUpperCase() + aux.slice(1) : aux)
              : text.slice(0, -3);
      emit(
        be.has(aux)
          ? "[to be]"
          : aux === "will"
            ? "[will]"
            : modal.has(aux)
              ? "[modal verb]"
              : auxBlock,
        stem,
      );
      if (aux !== raw) emit("[not]", raw === "cannot" ? "not" : "n't");
    }
    if (p.clauseStart === "matrix") reset();
    if (role === "Purpose marker") { reset(); emit("[purpose marker]"); continue; }
    if (role === "Infinitive marker") { emit("[infinitive marker]"); continue; }
    // Keep the original compound part for intention matching/inspection;
    // display its marker and non-finite verb separately for known governors.
    if (/^(Infinitive complement|To-infinitive|Infinitive of purpose)$/.test(role) && /^to [\p{L}]+$/iu.test(p.text)) {
      const prior = resolveVerb(parts[i-1]?.text.toLowerCase() ?? "")?.[0] ?? "";
      if (toGovernors.has(prior) || purposeVerbs.has(prior)) {
        const [marker, lexical] = p.text.split(" ");
        emit(role === "Infinitive of purpose" ? "[purpose marker]" : "[infinitive marker]", marker);
        emit(baseBlock, lexical); verb = true; continue;
      }
    }
    if (role === "Obligation") { emit("[have to]"); verb = true; aux = ""; continue; }
    if (role === "Infinitive verb" || role === "Gerund complement") {
      emit(role === "Infinitive verb" ? baseBlock : "[verb ING]"); verb = true; continue;
    }
    if (role === "Time adjunct") { emit("[time adjunct]"); continue; }
    if (role === "Continuation") {
      if (p.status === "error") { emit(p.clauseStart === "matrix" ? subjectBlock : baseBlock, "Ø", "error"); continue; }
      if (parts[i-1]?.role === "Purpose marker" || parts[i-1]?.role === "Obligation" ||
          parts[i-1]?.role === "Infinitive marker") { gap(baseBlock, true); continue; }
      if (!subject && !verb) gap(subjectBlock);
      else if (support.has(aux) || modal.has(aux) || aux === "going to") {
        gap(baseBlock, true);
        gap(tailBlock);
      } else if (have.has(aux)) gap("[verb past participle]");
      else if (!aux && !verb) gap(baseBlock);
      else if (!(wh && be.has(aux)) || aux === "been") gap(tailBlock);
      continue;
    }
    if (role === "Vocative") {
      emit("[vocative]");
      continue;
    }
    if (role === "Chunk") {
      emit("[chunk]");
      continue;
    }
    if (role === "Chunk continuation") {
      if (p.text === "…") gap(baseBlock, true);
      else emit(baseBlock);
      verb = true;
      continue;
    }
    if (role === "WH") {
      reset();
      wh = true;
      emit("[ WH ]");
    } else if (role === "object:optional") emit("[object:optional]");
    else if (
      /connector|conjunction|reported speech|relative pronoun/i.test(role)
    ) {
      reset();
      emit(
        word === "if"
          ? "[if]"
          : word === "that" || role === "Reported speech"
            ? "[report speech tag]"
            : "[connectors]",
      );
    } else if (/\bSubject(?! complement)/i.test(role)) {
      if (subject || verb) reset();
      if (wh && !aux && next && next.role === "Main verb") gap(auxBlock, true);
      subject = true;
      const match =
        role.includes("auxiliary") &&
        p.text.match(/^(.+)(['’](?:m|re|ve|ll|s|d))$/i);
      if (match) {
        emit(subjectBlock, match[1]);
        const suffix = match[2].slice(1).toLowerCase();
        const participle =
          next && (next.text === "been" || next.role === "Past participle");
        const short: Record<string, string> = {
          m: "am",
          re: "are",
          ve: "have",
          ll: "will",
          s: participle ? "has" : "is",
          d: participle ? "had" : "would",
        };
        auxiliaryBlock(short[suffix], match[2]);
      } else emit(subjectBlock);
    } else if (
      /auxiliary|linking verb|^modal|conditional inversion/i.test(role)
    ) {
      if (word === "being" && be.has(aux)) {
        emit("[being]");
        aux = word;
      } else auxiliaryBlock(word, p.text);
    } else if (role === "Negation") emit("[not]");
    else if (role === "Going to") {
      aux = "going to";
      emit("[going to]");
    } else if (word === "even" && parts[i - 1]?.role === "Negation")
      emit("[even]");
    else if (p.slot === "adverb_addition") emit("[adverb_addition]");
    else if (
      p.slot &&
      !subject &&
      !verb &&
      next &&
      /^(do|does|did|have|has|had)$/i.test(next.text)
    ) {
      emit("[frequency]");
    } else if (
      p.slot &&
      p.slot !== "adverb_degree" &&
      p.slot !== "adverb_manner"
    ) {
      frequency.push(emit(frequencies[p.slot]));
      if (
        frequency.length > 2 ||
        (frequency.length > 1 &&
          frequency.some((b) => b.label === frequencies.adverb_emphasis))
      ) {
        for (const b of frequency) {
          b.status = "error";
          b.note =
            "Máximo de dois blocos de frequência. frequency_emphasis é exclusivo.";
        }
      }
    } else if (role === "Adverb" || role === "Frequency" || role === "Emphasis") emit("[adverb]");
    else if (role === "Tag question") emit("[, tag question ?]");
    else if (word === "been" && have.has(aux)) {
      // An inverted copular question can end at its lexical participle.
      // Retain the dedicated [been] slot when another predicate follows.
      const terminal = p.role === "Past participle" && wh && subject &&
        parts.slice(i + 1).every(part => /^(Adverb|Negation)$/.test(part.role));
      emit(terminal ? "[verb past participle]" : "[been]");
      if (terminal) verb = true;
      aux = word;
    } else if (word === "being" && be.has(aux)) {
      emit("[being]");
      aux = "being";
    } else if (
      (aux === "being" &&
        (forms.get(word)?.[3] === word || /ed$/.test(word))) ||
      /main verb|simple past|present participle|gerund|past participle|^verb\b|^irregular verb/i.test(
        role,
      )
    ) {
      const row = resolveVerb(word);
      let label = baseBlock;
      if (support.has(aux) || modal.has(aux) || aux === "going to")
        label = baseBlock;
      else if (role === "Past participle") label = "[verb past participle]";
      else if (word.endsWith("ing") && row?.[0] !== word) label = "[verb ING]";
      else if (have.has(aux) || be.has(aux)) label = "[verb past participle]";
      else if (row && row[1] === word)
        label =
          word === row[0] + "s"
            ? '[verb infinitive + "s"]'
            : word === row[0] + "es"
              ? '[verb infinitive + "es"]'
              : "[irregular verb]";
      else if (word.endsWith("ed") && row?.[0] !== word)
        label = '[verb + "ED"]';
      else if (row && row[2] === word && row[0] !== word)
        label = "[irregular verb]";
      emit(label);
      verb = true;
    } else if (
      /complement|object|infinitive|preposition|duration|modifier|adjunct|adjective|correlative opener|adverbial phrase|degree construction/i.test(
        role,
      )
    ) {
      const last = blocks.at(-1);
      if (last?.label === tailBlock && last.status === p.status && last.source.role !== "Indirect object")
        last.text += " " + p.text;
      else emit(tailBlock);
    } else if (role === "Determiner") emit(tailBlock);
    else emit("Ø", p.text, p.status === "valid" ? "unknown" : p.status);
  }
  if (!subject && !verb && aux && blocks.at(-1)?.label !== subjectBlock)
    gap(subjectBlock, true);
  else if (
    blocks.at(-1)?.label === "[ WH ]" ||
    blocks.at(-1)?.label === "[object:optional]"
  )
    gap("[to be | auxiliary verb]");
  return blocks;
}
