import type { Constituent } from "./constituents.ts";
import type { analyzeEnglish, Part } from "./english.ts";

export type Analysis = ReturnType<typeof analyzeEnglish>[number];
type Group = { parts: Part[]; tense?: string; title: string };
const catalog = [
  "Connector",
  "Purpose marker",
  "Infinitive marker",
  "Obligation",
  "Gerund complement",
  "Time adjunct",
  "If",
  "WH",
  "Subject",
  "Modal",
  "Negation",
  "Auxiliary",
  "Linking verb",
  "Going to",
  "adverb_habit",
  "adverb_window",
  "adverb_emphasis",
  "adverb_degree",
  "adverb_manner",
  "adverb_addition",
  "Past participle",
  "Main verb",
  "Infinitive",
  "Complement",
  "Duration",
];
function slots(p: Part): string[] {
  const role = p.role;
  const slots: string[] = [];
  if (p.slot) slots.push(p.slot);
  if (/connector|conjunction/i.test(role))
    slots.push(p.text.toLowerCase() === "if" ? "If" : "Connector");
  if (/subject/i.test(role) && !/complement/i.test(role)) slots.push("Subject");
  if (/auxiliary/i.test(role)) slots.push("Auxiliary");
  if (/infinitive/i.test(role)) slots.push("Infinitive");
  if (/complement|object|prepositional phrase/i.test(role))
    slots.push("Complement");
  if (/n't$|n’t$/i.test(p.text)) slots.push("Negation");
  if (/reported speech/i.test(role)) slots.push("Reported speech");
  return [...slots, role];
}
export function unusedSlots(parts: Part[], framework: Analysis["framework"]) {
  const used = new Set(parts.flatMap(slots));
  const all =
    framework === "Full"
      ? [
          ...catalog,
          "Emphasis",
          "Passive auxiliary",
          "Reported speech",
          "Relative pronoun",
          "Tag question",
        ]
      : catalog;
  return all.filter((s) => !used.has(s));
}

// Only use AST boundaries when the rendered parts are the actual leaves.
// Specialized parsers can emit different spans for the very same input.
function treeGroups(tree: Constituent, parts: Part[]) {
  const groups: Group[] = [];
  let cursor = 0,
    matches = true;
  function walk(node: Constituent, owner?: Group) {
    if (
      ["Finite clause", "Participial clause", "Infinitive clause"].includes(
        node.kind,
      )
    ) {
      owner = { title: node.kind, tense: node.tense, parts: [] };
      groups.push(owner);
    }
    if (node.children.length) {
      for (const child of node.children) walk(child, owner);
      return;
    }
    const part = parts[cursor++];
    if (!part || node.text !== part.text) {
      matches = false;
      return;
    }
    if (!owner || owner !== groups[groups.length - 1]) {
      if (node.kind === "Subordinating conjunction") {
        // Assign leading connectors to the clause immediately following them.
        pending.push(part);
        return;
      }
      matches = false;
      return;
    }
    if (node.kind === "Subordinating conjunction") {
      pending.push(part);
      return;
    }
    owner.parts.push(...pending.splice(0), part);
  }
  const pending: Part[] = [];
  walk(tree);
  return matches && cursor === parts.length && !pending.length && groups.length
    ? groups
    : undefined;
}
export function inspect(result: Analysis) {
  const ast = !result.parts.some(p => p.clauseStart === "purpose") && result.tree ? treeGroups(result.tree, result.parts) : undefined;
  const groups: Group[] = ast ?? [];
  if (!ast) {
    let predicate = false;
    for (const part of result.parts) {
      const boundary =
        /^(Connector|Degree construction|Reported speech|Subordinating conjunction|Relative pronoun|Temporal connector|Tag question)$/.test(
          part.role,
        );
      const subject =
        /Subject/.test(part.role) && !part.role.includes("complement");
      const inverted =
        subject &&
        !groups.at(-1)?.parts.some((p) => /^Subject/.test(p.role)) &&
        /Auxiliary|Modal|Conditional inversion/.test(
          groups.at(-1)?.parts.at(-1)?.role ?? "",
        );
      if (
        !groups.length ||
        part.clauseStart === "purpose" || part.clauseStart === "matrix" ||
        (predicate && (boundary || (subject && !inverted)))
      ) {
        groups.push({
          title:
            part.clauseStart === "purpose" ? "Oração de finalidade" : part.clauseStart === "matrix" ? "Oração principal" :
            part.role === "Degree construction" || part.clauseStart === "embedded" ? "Oração subordinada" : "",
          parts: [],
        });
        predicate = false;
      }
      if (part.clauseStart === "embedded") groups[groups.length - 1].title = "Oração subordinada";
      groups[groups.length - 1].parts.push(part);
      if (
        /Main verb|Infinitive verb|Gerund complement|Obligation|Linking verb|Past participle|Simple Past|Auxiliary|Tag question/.test(
          part.role,
        )
      )
        predicate = true;
    }
  }
  const counts = { valid: 0, unknown: 0, error: 0, hint: 0, pending: 0 };
  for (const part of result.parts) counts[part.status]++;
  return { groups, counts, fromTree: !!ast };
}
