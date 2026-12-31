import nlp from "compromise/two";
import type { Term } from "./constituents.ts";

export type NominalSubject = {
  start: number;
  length: number;
  head: string;
  plural: boolean;
  coordinated: boolean;
};

const auxiliary =
  /^(?:am|is|are|was|were|do|does|did|has|have|had|will|would|shall|should|can|could|may|might|must|wo|ca)(?:n't)?$/i;
const connector =
  /^(?:and|but|or|so|because|although|when|while|if|unless|since)$/i;
const modifier =
  /^(?:the|a|an|my|your|his|her|its|our|their|this|that|these|those|many|much|some|few|several|every|each|all|any|no)$/i;

// Consume a subject only at a clause boundary. Keep the head of the first
// noun phrase when extending it with a prepositional or relative modifier.
export function resolveSubjects(
  tokens: string[],
  terms: Term[],
): NominalSubject[] {
  const tags = terms.filter((t) => t.text.trim());
  const words = tokens.map((t) => t.toLowerCase().replaceAll("’", "'"));
  const lexical = words.filter((w) => w !== ",");
  if (
    lexical.length !== tags.length ||
    tags.some(
      (t, i) => t.text.toLowerCase().replaceAll("’", "'") !== lexical[i],
    )
  )
    return [];
  let k = 0;
  const mapped = words.map((w) => (w === "," ? [] : tags[k++].tags));
  const has = (i: number, tag: string) => mapped[i]?.includes(tag);
  const finite = (i: number) =>
    auxiliary.test(words[i]) ||
    (has(i, "Verb") && !has(i, "Gerund") && !has(i, "Infinitive"));
  function noun(start: number) {
    let i = start;
    while (
      modifier.test(words[i]) ||
      has(i, "Possessive") ||
      has(i, "Adjective")
    )
      i++;
    if (!has(i, "Noun") || has(i, "Pronoun")) return;
    while (has(i + 1, "Noun") && !has(i + 1, "Pronoun") && !has(i + 1, "Verb"))
      i++;
    return i;
  }
  const found: NominalSubject[] = [];
  const pronoun = (i: number) => /^(?:i|you|he|she|it|we|they|this|that|everyone|someone)$/.test(words[i]);
  const independentSubject = (i: number) =>
    pronoun(i) || (noun(i) !== undefined && !has(i, "Verb"));

  for (let pos = 0; pos < words.length; pos++) {
    if (pos && !connector.test(words[pos - 1]) && words[pos - 1] !== ",")
      continue;
    let start = pos;
    if (/^(?:why|where|when|how|what|which|who|whom)$/.test(words[start])) {
      // WH objects can contain nominal/degree modifiers before the finite
      // operator. Stop at a boundary or a genuine predicate, not at a noun.
      const wh = words[start];
      let operator = start + 1;
      if (/^(?:how|what|which)$/.test(wh)) {
        while (operator < words.length && !auxiliary.test(words[operator]) &&
          words[operator] !== "," && !connector.test(words[operator]) &&
          !has(operator, "Verb") && (!has(operator, "Pronoun") || has(operator, "Possessive")))
          operator++;
      }
      if (auxiliary.test(words[operator])) {
        if (independentSubject(operator + 1)) start = operator;
        else if (/^(?:what|which|how)$/.test(wh)) {
          // A WH nominal can itself be the subject: "Which students have
          // arrived?" Unlike an object question, there is no second subject.
          const head = operator === pos + 1 && wh !== "how" ? pos :
            noun(pos + (words[pos + 1] === "of" ? 2 : 1));
          if (head !== undefined && head === operator - 1 &&
              (wh !== "how" || /^(?:many|much)$/.test(words[pos + 1]))) {
            found.push({ start: pos, length: operator - pos, head: tokens[head],
              plural: head !== pos && nlp("the " + words[head]).has("#Plural"),
              coordinated: false });
            pos = operator - 1;
            continue;
          }
        }
      }
    }
    const inverted = auxiliary.test(words[start]);
    if (inverted) start++;
    const gerund = has(start, "Gerund");
    const head = gerund ? start : noun(start);
    if (head === undefined) continue;
    let end = head + 1;
    let coordinated = false;
    // The following verb can bias the tagger ("salary were" gets Plural).
    // Determine number independently of the verb being validated.
    let plural = !gerund && nlp("the " + words[head]).has("#Plural");
    if (gerund) {
      while (
        end < words.length &&
        !finite(end) &&
        words[end] !== "," &&
        !connector.test(words[end])
      )
        end++;
    } else {
      while (/^(?:of|in|on|at|with|near|from|for|by|about)$/.test(words[end])) {
        const tail =
          noun(end + 1) ??
          (has(end + 1, "Gerund") || has(end + 1, "Adjective")
            ? end + 1
            : undefined);
        if (tail === undefined) break;
        end = tail + 1;
      }
      while (words[end] === "and") {
        const other = /^(?:i|we|you|he|she|it|they)$/.test(words[end + 1])
          ? end + 1
          : noun(end + 1);
        if (other === undefined) break;
        end = other + 1;
        coordinated = true;
        plural = true;
      }
      if (/^(?:who|that|which)$/.test(words[end])) {
        const relativeVerb = words.findIndex((_, i) => i > end && finite(i));
        if (relativeVerb < 0) continue;
        let main = relativeVerb + 1;
        while (main < words.length && !finite(main) && words[main] !== ",")
          main++;
        if (!finite(main)) continue;
        end = main;
      }
    }
    if (
      !inverted &&
      end < words.length &&
      !finite(end) &&
      !has(end, "Verb") &&
      !has(end, "Adverb")
    )
      continue;
    found.push({
      start,
      length: end - start,
      head: coordinated ? tokens.slice(start, end).join(" ") : tokens[head],
      plural,
      coordinated,
    });
    pos = end - 1;
  }
  return found;
}
