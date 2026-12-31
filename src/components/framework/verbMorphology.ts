import nlp from "compromise/three";

// Keep the framework's explicit paradigms authoritative. The secondary
// resolver accepts a generated inflection only when its lemma is supported
// independently by Compromise's lexicon, not just an inferred POS tag.
type Paradigm = string[];
type Conjugation = {
  Infinitive?: string;
  PresentTense?: string;
  PastTense?: string;
  Participle?: string;
  Gerund?: string;
};

const lexicalEntry = (word: string): boolean => {
  // Compromise exposes this lexicon through world(); fail closed if a
  // future library version changes that representation.
  const model = nlp.world().model.one as { lexicon?: Record<string, unknown> };
  return !!model?.lexicon && Object.hasOwn(model.lexicon, word);
};
const alpha = /^[a-z]+$/;

// Common US/UK alternatives explicitly admitted in both dialects. Do not
// derive arbitrary single/double-l spellings (e.g. filled ≠ filed).
const alternatives = new Map<string, { base: string; slots: number[] }>();
for (const base of ["cancel", "travel", "model", "label", "signal", "fuel", "level", "counsel"]) {
  for (const spelling of [base, base + "l"]) {
    alternatives.set(spelling + "ed", { base, slots: [2, 3] });
    alternatives.set(spelling + "ing", { base, slots: [4] });
  }
}
for (const [base, ...past] of [
  ["learn", "learned", "learnt"], ["dream", "dreamed", "dreamt"],
  ["burn", "burned", "burnt"], ["spell", "spelled", "spelt"],
  ["spill", "spilled", "spilt"],
  ["spoil", "spoiled", "spoilt"], ["leap", "leaped", "leapt"],
]) for (const spelling of past)
  alternatives.set(spelling, { base, slots: [2, 3] });

function conjugation(word: string): Conjugation | undefined {
  return nlp(word).verbs().conjugate()[0];
}

function candidateStems(word: string) {
  const candidates = new Set([word]);
  // Try both silent-e and consonant-doubling reversals; the forward
  // conjugation must confirm the spelling, including y → i and ie → y.
  if (word.endsWith("ed")) {
    const stem = word.slice(0, -2);
    candidates.add(stem);
    candidates.add(word.slice(0, -1));
    if (/(.)\1$/.test(stem)) candidates.add(stem.slice(0, -1));
    if (word.endsWith("ied")) candidates.add(word.slice(0, -3) + "y");
  }
  if (word.endsWith("ing")) {
    const stem = word.slice(0, -3);
    candidates.add(stem);
    candidates.add(stem + "e");
    if (/(.)\1$/.test(stem)) candidates.add(stem.slice(0, -1));
    if (stem.endsWith("y")) candidates.add(stem.slice(0, -1) + "ie");
  }
  if (word.endsWith("s")) {
    candidates.add(word.slice(0, -1));
    if (word.endsWith("es")) candidates.add(word.slice(0, -2));
    if (word.endsWith("ies")) candidates.add(word.slice(0, -3) + "y");
  }
  return [...candidates].filter(s => s.length >= 2);
}

export function createVerbMorphology(manual: ReadonlyMap<string, Paradigm>) {
  const cache = new Map<string, Paradigm | undefined>();
  const lemmas = new Map<string, Paradigm | undefined>();
  const remember = (map: Map<string, Paradigm | undefined>, key: string, value: Paradigm | undefined) => {
    if (map.size >= 2048) map.delete(map.keys().next().value!);
    map.set(key, value);
    return value;
  };
  function fromLemma(base: string): Paradigm | undefined {
    const explicit = manual.get(base);
    if (explicit?.[0] === base) return explicit;
    if (lemmas.has(base)) return lemmas.get(base);
    if (!alpha.test(base) || !lexicalEntry(base)) return remember(lemmas, base, undefined);
    // Some independently registered lemmas are tagged adjective/noun in
    // isolation (e.g. complete). A contextual infinitive may disambiguate them.
    const c = conjugation(base) ?? conjugation("to " + base);
    if (!c || c.Infinitive !== base || !c.PresentTense || !c.PastTense || !c.Gerund ||
        ![c.PresentTense, c.PastTense, c.Participle ?? c.PastTense, c.Gerund].every(v => alpha.test(v)))
      return remember(lemmas, base, undefined);
    return remember(lemmas, base, [
      base, c.PresentTense, c.PastTense, c.Participle ?? c.PastTense, c.Gerund,
    ]);
  }

  return function resolveVerb(word = ""): Paradigm | undefined {
    if (!alpha.test(word) || word.length > 48) return;
    const explicit = manual.get(word);
    if (explicit) return explicit;
    if (cache.has(word)) return cache.get(word);
    const alternative = alternatives.get(word);
    if (alternative) {
      const canonical = fromLemma(alternative.base);
      if (canonical) return remember(cache, word,
        canonical.map((form, i) => alternative.slots.includes(i) ? word : form));
    }
    const candidates = new Map<string, Paradigm>();
    const add = (row: Paradigm | undefined) => {
      if (row) candidates.set(row[0], row);
    };
    // A direct reverse lookup finds irregulars, but its proposed lemma
    // must itself be known. Guessed nonsense such as "florped" stays unknown.
    const direct = conjugation(word)?.Infinitive;
    if (direct) add(fromLemma(direct));
    for (const stem of candidateStems(word)) {
      add(fromLemma(stem));
      // Recognize accidental double suffixes such as addeded. Only look
      // through a real inflection, not recursively through guessed stems.
      if (stem !== word) {
        const known = manual.get(stem);
        if (known) add(known);
        else if (lexicalEntry(stem)) {
          const base = conjugation(stem)?.Infinitive;
          if (base) {
            const row = fromLemma(base);
            if (row?.includes(stem)) add(row);
          }
        }
      }
    }
    const exact = [...candidates.values()].filter(row => row.includes(word));
    // Prefer an exact round-trip, then a single plausible correction. If
    // multiple lemmas disagree, keep the diagnostic inconclusive.
    const result = exact.find(row => row[0] === direct) ??
      (exact.length === 1 ? exact[0] : exact.length === 0 && candidates.size === 1
        ? candidates.values().next().value : undefined);
    return remember(cache, word, result);
  };
}
