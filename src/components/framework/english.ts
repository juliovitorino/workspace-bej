export type Framework = "Simplified" | "Full";
type Status = "valid" | "pending" | "unknown" | "error" | "hint";
export type Part = {
  text: string;
  role: string;
  status: Status;
  note?: string;
};
const words = (list: string) => new Set(list.split(" "));
const subjects = words("i you he she it we they this that everyone someone");
const third = words("he she it this that everyone someone");
const modal = words("can could would should will may might must shall");
const be = words("am is are was were be been being");
const have = words("have has had");
const support = words("do does did");
const frequency = words(
  "usually often always sometimes rarely never seldom ever already just still normally frequently recently occasionally",
);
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
      "study work learn play like love live want need practice walk watch listen talk travel cook visit call ask help wait use start finish enjoy try look open close improve prefer clean explain rain stay check change dance create move arrive show remember hate believe hope plan",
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

export function analyzeEnglish(text: string, framework: Framework) {
  return (text.match(/[^.!?\n]+[.!?]*/g) ?? [])
    .filter((s) => s.trim())
    .map((sentence) => clause(sentence, framework));
}

function clause(sentence: string, framework: Framework) {
  const full = framework === "Full";
  const tokens = sentence.match(/[\p{L}\d]+(?:['’][\p{L}]+)*|,/gu) ?? [];
  const w = tokens.map((t) => t.toLowerCase().replaceAll("’", "'"));
  const parts: Part[] = [];
  const tenses = new Set<string>();
  let i = 0,
    subject = "",
    finite = "",
    tense = "",
    negative = false,
    question = false,
    imperative = false;
  let complete = false,
    count = 0;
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
  const readFrequency = () => {
    while (frequency.has(w[i]) || w[i] === "not" || (full && w[i] === "even")) {
      const s = w[i];
      if (s === "never" || s === "not") negative = true;
      if (!frequency.has(s)) add(s === "not" ? "Negation" : "Emphasis");
      else {
        count++;
        const hint =
          full && (count > 2 || (count > 1 && ["always", "never"].includes(s)));
        add(
          "Frequency",
          hint ? "hint" : "valid",
          hint ? "Revise a combinação de advérbios de frequência." : undefined,
        );
      }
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
            sub +
            " → " +
            (fix === "amn't" ? "am not" : fix),
    );
    return v;
  };
  if (!w.some((s) => s !== ",")) {
    pending("Aguardando texto.");
    return { parts, kind: "Em análise", tense: "" };
  }
  const leadingWH = words("what where when why how which who").has(w[i]);
  if (leadingWH && w[0] !== "who" && !(w[0] === "when" && isSubject(w[1]))) {
    question = true;
    add(
      "WH",
      "valid",
      undefined,
      w[0] === "how" && ["long", "often", "much", "many", "far"].includes(w[1])
        ? 2
        : 1,
    );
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
      add(w[i] === "that" ? "Reported speech" : "Connector");
      complete = false;
      if (i === w.length) pending("Aguardando a próxima oração.");
      continue;
    }
    imperative = false;
    count = 0;
    negative = false;
    finite = "";
    subject = "";
    readFrequency();
    let aux = "";
    if (auxiliary(w[i]) && i + 1 === w.length) {
      add("Auxiliary", "pending");
      break;
    }
    if (auxiliary(w[i]) && isSubject(w[i + 1])) {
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
          s: forms.get(w[i + 1])?.[3] === w[i + 1] && w[i + 1] ? "has" : "is",
          d: "would",
        };
        aux = short[suffix] ?? "";
        add(
          "Subject + auxiliary",
          !aux || suffix === "d" ? "unknown" : "valid",
        );
      } else add("Subject");
    } else if (i < w.length && forms.get(w[i])?.[0] === w[i]) imperative = true;
    else {
      if (i < w.length) add("Unclassified", lastOpen() ? "pending" : "unknown");
      else pending("Aguardando sujeito ou verbo.");
      continue;
    }
    readFrequency();
    if (!aux && auxiliary(w[i]) && !imperative) aux = readAux(subject);
    finite = aux;
    readFrequency();
    const past = ["was", "were", "did", "had"].includes(aux);
    const time = past ? "Past" : aux === "will" ? "Future" : "Present";
    let need = aux ? "base" : "finite";
    tense =
      aux && modal.has(aux) && aux !== "will" ? "Modal" : time + " Simple";
    if (modal.has(aux) && ["have", "be"].includes(w[i])) {
      aux = w[i];
      add("Auxiliary");
      readFrequency();
    }
    if (have.has(aux)) {
      need = "participle";
      tense = time + " Perfect";
      if (w[i] === "been") {
        add("Past participle");
        readFrequency();
        aux = "been";
      } else if (
        w[i] &&
        !forms.has(w[i]) &&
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
        (!w[i + 2] || forms.has(w[i + 2]))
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
      } else if (w[i]?.endsWith("ing")) {
        need = "ing";
        tense =
          aux === "been" ? time + " Perfect Continuous" : time + " Continuous";
      } else if (
        w[i] &&
        (forms.get(w[i])?.[3] === w[i] || w[i].endsWith("ed"))
      ) {
        need = "participle";
        tense += " · Passive";
      } else need = forms.has(w[i]) && w[i] !== "like" ? "ing" : "complement";
    }
    const v = w[i],
      row = forms.get(v);
    if (!v || v === ",") {
      pending("Aguardando continuação da frase.");
      continue;
    }
    if (need !== "complement") {
      let fix = "";
      if (row) {
        if (need === "finite" && !imperative) {
          const isPast = row[2] === v;
          if (isPast) tense = "Past Simple";
          const conjugated = row[Number(third.has(subject))];
          if (!isPast && v !== conjugated) fix = conjugated;
          finite = isPast ? "did" : third.has(subject) ? "does" : "do";
        } else {
          const target = row[need === "base" ? 0 : need === "ing" ? 4 : 3];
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
      const partial = lastOpen() && (!row || (fix && fix.startsWith(v)));
      add(
        "Main verb",
        partial ? "pending" : !row ? "unknown" : fix ? "error" : "valid",
        partial ? undefined : fix ? rule + " → " + fix : undefined,
      );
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
    tenses.add(tense);
    complete = true;
    while (i < w.length && w[i] !== ",") {
      if (
        (connector.has(w[i]) || (full && w[i] === "that")) &&
        (isSubject(w[i + 1]) || i + 1 === w.length)
      )
        break;
      if (
        full &&
        ["said", "told", "think", "thought"].includes(v) &&
        isSubject(w[i])
      )
        break;
      const start = i;
      const prep = words(
        "for since at in on to from with by about of after before",
      );
      const isPrep = prep.has(w[i]);
      let end = i + 1;
      while (
        end < w.length &&
        w[end] !== "," &&
        !prep.has(w[end]) &&
        !connector.has(w[end]) &&
        !(full && w[end] === "that")
      )
        end++;
      const unfinished = isPrep && end === start + 1;
      const uncertain = w
        .slice(start, end)
        .some(
          (word, n) =>
            n > 0 &&
            (auxiliary(word) || isSubject(word)) &&
            word !== "it" &&
            word !== "that" &&
            word !== "this",
        );
      // Group complements for display without declaring embedded clauses correct.
      add(
        isPrep
          ? "Prepositional phrase"
          : be.has(aux) && need === "complement"
            ? "Complement"
            : "Object / complement",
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
  return { parts, kind, tense: complete ? [...tenses].join(" · ") : "" };
}
