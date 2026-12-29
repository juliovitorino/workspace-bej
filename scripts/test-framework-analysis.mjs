import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish } from "../src/components/framework/english.ts";
const parse = (s, f = "Full") => analyzeEnglish(s, f)[0];
const sample = "I have been studying English for two years.";
for (const mode of ["Simplified", "Full"]) {
  test(mode + " progressive input", () => {
    for (let i = 1; i <= sample.length; i++)
      assert.ok(
        !parse(sample.slice(0, i), mode).parts.some(
          (p) => p.status === "error",
        ),
        sample.slice(0, i),
      );
    const r = parse(sample, mode);
    assert.equal(r.tense, "Present Perfect Continuous");
    assert.deepEqual(
      r.parts.map((p) => p.text),
      ["I", "have", "been", "studying", "English", "for two years"],
    );
    assert.ok(r.parts.every((p) => p.status === "valid"));
    for (const s of ["I", "I have", "I have been", "I have been stu"])
      assert.ok(
        parse(s, mode).parts.some((p) => p.status === "pending"),
        s,
      );
  });
}
for (const [s, fix] of [
  ["She don't like coffee.", "doesn't"],
  ["I didn’t went to the gym yesterday.", "go"],
  ["She have a car.", "has"],
  ["I can speaks English.", "speak"],
  ["They have went home.", "gone"],
  ["He work here.", "works"],
]) {
  test(s, () =>
    assert.ok(
      parse(s)
        .parts.find((p) => p.status === "error")
        ?.note.endsWith("→ " + fix),
    ),
  );
}
test("Full tags and reported speech", () => {
  assert.equal(
    parse("She has never been to London, has she?").parts.at(-1).role,
    "Tag question",
  );
  assert.equal(
    parse("She has never been to London, has she?").parts.at(-1).status,
    "valid",
  );
  assert.ok(
    parse("He said that I could go.").parts.some(
      (p) => p.role === "Reported speech",
    ),
  );
});
test("questions and combined clauses", () => {
  assert.equal(
    parse("How long have you been studying English?").kind,
    "Question",
  );
  assert.equal(
    parse("I study because she doesn't work.").parts.filter(
      (p) => p.role === "Subject",
    ).length,
    2,
  );
  assert.equal(analyzeEnglish("I work. I sleep.", "Full").length, 2);
  assert.deepEqual(analyzeEnglish("   ", "Full"), []);
  assert.ok(parse("I xyz.").parts.some((p) => p.status === "unknown"));
});

const bridge =
  "Had the architectural blueprints been scrutinized more thoroughly before construction commenced, the structural vulnerabilities that ultimately forced the premature closure of the bridge might well have been mitigated.";
test("Auto: bridge conditional and embedded clauses", () => {
  const [r] = analyzeEnglish(bridge);
  assert.equal(r.framework, "Full");
  assert.equal(r.kind, "Third Conditional with Inversion");
  assert.equal(
    r.tense,
    "Past Perfect Passive · Simple Past · Modal Perfect Passive",
  );
  assert.deepEqual(
    r.parts.map((p) => p.text),
    [
      "Had",
      "the architectural blueprints",
      "been",
      "scrutinized",
      "more thoroughly",
      "before",
      "construction",
      "commenced",
      "the structural vulnerabilities",
      "that",
      "ultimately",
      "forced",
      "the premature closure of the bridge",
      "might",
      "well",
      "have",
      "been",
      "mitigated",
    ],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.equal(r.parts.find((p) => p.text === "that").role, "Relative pronoun");
  assert.equal(r.parts.find((p) => p.text === "well").role, "Adverb");
});
test("Auto: per sentence, reversible, explicit modes preserved", () => {
  assert.deepEqual(
    analyzeEnglish(sample + " " + bridge + " I work.").map((r) => r.framework),
    ["Simplified", "Full", "Simplified"],
  );
  assert.equal(parse(bridge, "Simplified").framework, "Simplified");
  assert.equal(parse("I work.", "Full").framework, "Full");
  assert.equal(analyzeEnglish("Had you seen it?")[0].framework, "Simplified");
  assert.equal(
    analyzeEnglish("I might well have been seen.")[0].framework,
    "Full",
  );
  assert.equal(
    analyzeEnglish("She has never been to London, has she?")[0].framework,
    "Full",
  );
});
test("Auto: another inverted conditional and incomplete input", () => {
  assert.equal(
    analyzeEnglish("Had we known, we would have stayed.")[0].kind,
    "Third Conditional with Inversion",
  );
  assert.equal(
    analyzeEnglish("Had we known, we would have")[0].parts.at(-1).status,
    "pending",
  );
  assert.equal(
    analyzeEnglish("Had we known, we would have went.")[0].parts.at(-1).status,
    "error",
  );
  for (let i = 1; i <= bridge.length; i++) analyzeEnglish(bridge.slice(0, i));
});

test("Full: omitted conjunction and demonstrative subject", () => {
  const sentence = "I didn't know that decision was so important.";
  const [r] = analyzeEnglish(sentence);
  assert.equal(r.framework, "Full");
  assert.equal(r.kind, "Complex negative sentence");
  assert.equal(r.tense, "Past Simple");
  assert.deepEqual(
    r.parts.map((p) => p.text),
    ["I", "didn't", "know", "that decision", "was", "so important"],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.match(r.parts[3].role, /demonstrative/);
  assert.match(r.parts[4].role, /Linking verb/);
  assert.equal(r.parts[5].role, "Subject complement");
});
test("Full: explicit that, agreement and unfinished complements", () => {
  const parts = (s) => analyzeEnglish(s)[0].parts;
  assert.deepEqual(
    parts("I knew that that decision was important.")
      .slice(2, 5)
      .map((p) => p.text),
    ["that", "that decision", "was"],
  );
  assert.equal(
    parts("I think that she is right.")[2].role,
    "Subordinating conjunction",
  );
  assert.equal(
    parts("I knew those decisions were important.")[2].text,
    "those decisions",
  );
  assert.equal(
    parts("I knew that decision were important.")[3].status,
    "error",
  );
  for (const s of ["I knew that decision was", "I knew that decision was so"])
    assert.equal(parts(s).at(-1).status, "pending");
  assert.equal(parts("I know that decision.").at(-1).text, "that decision");
});

const assumptions =
  "Had I known the profound implications of that seemingly innocuous decision, I would have paused to reconsider every assumption I had previously held.";
test("Recursive Full: infinitive of purpose and object relative with or without marker", () => {
  for (const marker of ["", "that ", "which "]) {
    const sentence = assumptions.replace(
      "assumption I",
      "assumption " + marker + "I",
    );
    const [r] = analyzeEnglish(sentence);
    assert.equal(r.framework, "Full");
    assert.equal(r.reason, "Inversão condicional");
    assert.equal(r.tense, "Past Perfect · Modal Perfect · Past Perfect");
    assert.deepEqual(
      r.parts.slice(8).map((p) => p.text),
      [
        "to reconsider",
        "every assumption",
        ...(marker ? [marker.trim()] : []),
        "I",
        "had",
        "previously",
        "held",
      ],
    );
    assert.equal(r.parts[8].role, "Infinitive of purpose");
    assert.equal(r.parts[9].role, "Direct object");
    assert.equal(r.parts.at(-4).role.includes("omitted"), !marker);
    assert.equal(r.parts.at(-2).role, "Adverb");
    assert.equal(r.parts.at(-1).role, "Past participle");
    assert.ok(r.parts.every((p) => p.status === "valid"));
  }
});
test("Recursive Full: errors are local to the nested predicate", () => {
  const [r] = analyzeEnglish(assumptions.replace("held.", "hold."));
  assert.deepEqual(
    r.parts.filter((p) => p.status === "error").map((p) => p.text),
    ["hold"],
  );
  assert.match(r.parts.at(-1).note, /held/);
  assert.equal(
    analyzeEnglish(assumptions.replace("held.", "xyz."))[0].parts.at(-1).status,
    "unknown",
  );
});
test("Recursive Full: an embedded clause can contain another relative", () => {
  const [r] = analyzeEnglish(
    "I reviewed the book she had written about the story we had read.",
  );
  assert.equal(
    r.parts.filter((p) => p.role.startsWith("Relative clause")).length,
    2,
  );
  assert.equal(r.parts.at(-1).text, "read");
  assert.ok(r.parts.every((p) => p.status === "valid"));
});
test("Recursive Full: typing, editing and depth limit", () => {
  const prefix = assumptions.slice(0, -5);
  assert.equal(analyzeEnglish(prefix)[0].parts.at(-1).status, "pending");
  for (let i = 1; i <= assumptions.length; i++)
    analyzeEnglish(assumptions.slice(0, i));
  const [r] = analyzeEnglish(
    "I want " + "to try ".repeat(40) + "to read.",
    "Full",
  );
  assert.equal(r.parts.at(-1).status, "unknown");
  assert.equal(
    r.parts.map((p) => p.text).join(" "),
    "I want " + "to try ".repeat(40) + "to read",
  );
});

const evidence =
  "Despite the overwhelming evidence pointing to an imminent failure, the committee remained steadfast in its conviction that a last-minute breakthrough would inevitably materialize.";
test("Context: participial phrase, linking verb and embedded modal", () => {
  const [r] = analyzeEnglish(evidence);
  assert.equal(r.framework, "Full");
  assert.equal(r.tense, "Past Simple · Modal + infinitive");
  assert.equal(r.kind, "Complex affirmative sentence");
  assert.deepEqual(
    r.parts.map((p) => p.text),
    [
      "Despite",
      "the overwhelming evidence",
      "pointing",
      "to an imminent failure",
      "the committee",
      "remained",
      "steadfast",
      "in its conviction",
      "that",
      "a last-minute breakthrough",
      "would",
      "inevitably",
      "materialize",
    ],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.equal(r.parts[2].role, "Participial modifier");
  assert.equal(r.parts[5].role, "Linking verb");
  assert.equal(r.parts[8].role, "Subordinating conjunction");
});
test("Context: different lexical choices and noun subjects", () => {
  for (const s of [
    "The scientists believed that the new treatment could eventually succeed.",
    "Despite the warnings issued by experts, the board insisted that the project would fail.",
    "The children near the river watched the birds.",
    "The new device works well.",
  ]) {
    const [r] = analyzeEnglish(s);
    assert.ok(
      r.parts.every((p) => p.status === "valid"),
      s,
    );
    assert.ok(
      r.parts.some((p) => p.role === "Subject"),
      s,
    );
  }
});
test("Context: retain uncertainty and diagnose agreement", () => {
  assert.ok(
    analyzeEnglish("The engineer work here.")[0].parts.some(
      (p) => p.status === "error",
    ),
  );
  assert.ok(
    analyzeEnglish(
      evidence.replace("materialize.", "materialized."),
    )[0].parts.some((p) => p.status !== "valid"),
  );
  assert.ok(
    analyzeEnglish("I xyz.")[0].parts.some((p) => p.status === "unknown"),
  );
});

test("Auto: run Simplified first and retry on incomplete coverage without trigger words", () => {
  const results = analyzeEnglish(
    "I work. The new device works well. I found the book she wrote. I like that book.",
  );
  assert.deepEqual(
    results.map((r) => r.attempts),
    [
      ["Simplified"],
      ["Simplified", "Full"],
      ["Simplified", "Full"],
      ["Simplified"],
    ],
  );
  assert.ok(results.every((r) => r.framework === r.attempts.at(-1)));
  assert.ok(results.every((r) => r.parts.every((p) => p.status === "valid")));
  assert.equal(results[2].parts.at(-1).text, "wrote");
});
test("Auto: retry keeps corrections and uncertainty visible", () => {
  for (const s of ["She don't like coffee.", "I didn't went home.", "I xyz."]) {
    const [r] = analyzeEnglish(s);
    assert.deepEqual(r.attempts, ["Simplified", "Full"]);
    assert.ok(
      r.parts.some((p) => p.status === (s === "I xyz." ? "unknown" : "error")),
    );
  }
});
test("Auto: wait for continuation, retry unknown verbs even before punctuation", () => {
  assert.deepEqual(analyzeEnglish("I have been")[0].attempts, ["Simplified"]);
  const [r] = analyzeEnglish("I swim");
  assert.deepEqual(r.attempts, ["Simplified"]);
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.deepEqual(analyzeEnglish("I xyz")[0].attempts, ["Simplified", "Full"]);
  assert.deepEqual(analyzeEnglish("I have been.")[0].attempts, [
    "Simplified",
    "Full",
  ]);
});
test("Auto: both passes on complex inputs, manual modes run only once", () => {
  for (const s of [bridge, assumptions, evidence]) {
    assert.deepEqual(analyzeEnglish(s)[0].attempts, ["Simplified", "Full"]);
    for (const mode of ["Simplified", "Full"])
      assert.deepEqual(analyzeEnglish(s, mode)[0].attempts, [mode]);
  }
});

const project =
  "Even though the project seemed challenging at first, our team managed to finish it ahead of schedule.";
test("Context before validation: concessive clause and infinitive", () => {
  const [r] = analyzeEnglish(project);
  assert.deepEqual(r.attempts, ["Simplified", "Full"]);
  assert.equal(r.tense, "Past Simple · Past Simple");
  assert.equal(r.kind, "Complex affirmative sentence");
  assert.deepEqual(
    r.parts.map((p) => p.text),
    [
      "Even though",
      "the project",
      "seemed",
      "challenging",
      "at first",
      "our team",
      "managed",
      "to finish",
      "it",
      "ahead of schedule",
    ],
  );
  assert.equal(r.parts[0].role, "Subordinating conjunction");
  assert.equal(r.parts[7].role, "Infinitive complement");
  assert.ok(r.parts.every((p) => p.status === "valid" && !p.note));
});
test("Context: reverse the false correction only when warranted", () => {
  const [r] = analyzeEnglish(project.replace("to finish", "to finished"));
  assert.deepEqual(
    r.parts.filter((p) => p.status === "error").map((p) => p.text),
    ["finished"],
  );
  assert.match(r.parts.find((p) => p.status === "error").note, /→ finish$/);
  assert.equal(
    analyzeEnglish("She managed to")[0].parts.at(-1).status,
    "pending",
  );
});
test("Context: subordinate clauses with different subjects and predicates", () => {
  for (const s of [
    "Although the task looked difficult, the students decided to try again.",
    "Because the weather was cold, we chose to stay home.",
    "While the rain continued, they managed to finish it.",
  ]) {
    const [r] = analyzeEnglish(s);
    assert.equal(r.parts.filter((p) => p.role === "Subject").length, 2);
    assert.ok(
      r.parts.every((p) => p.status === "valid"),
      s,
    );
  }
});
test("No false past-tense correction while typing after an infinitive", () => {
  for (let end = project.indexOf("finish") + 6; end <= project.length; end++) {
    const prefix = project.slice(0, end);
    assert.ok(
      !analyzeEnglish(prefix)[0].parts.some(
        (p) => p.status === "error" && p.text === "finish",
      ),
      prefix,
    );
  }
});

const renewable =
  "Although the initial projections suggested that the transition to renewable energy would be both financially burdensome and logistically challenging, the long-term economic benefits and environmental sustainability eventually outweighed the upfront costs, persuading even the most skeptical stakeholders to endorse the initiative.";
function checkPartition(node) {
  if (!node.children.length) {
    assert.ok(node.text);
    return [node];
  }
  let cursor = node.start;
  const leaves = [];
  for (const child of node.children) {
    assert.equal(child.start, cursor);
    assert.ok(child.end > cursor);
    cursor = child.end;
    leaves.push(...checkPartition(child));
  }
  assert.equal(cursor, node.end);
  return leaves;
}
test("AST: nested content, adjective coordination, compound subject and result clause", () => {
  const [r] = analyzeEnglish(renewable);
  assert.deepEqual(r.attempts, ["Simplified", "Full"]);
  assert.deepEqual(
    r.tree.children.map((c) => c.kind),
    ["Adverbial clause", "Finite clause", "Participial clause"],
  );
  const leaves = checkPartition(r.tree);
  assert.deepEqual(
    leaves.map((l) => l.text),
    r.parts.map((p) => p.text),
  );
  assert.equal(r.parts.length, 27);
  assert.equal(
    r.parts.map((p) => p.text).join(" "),
    renewable.replace(/[,.]/g, ""),
  );
  assert.equal(r.tense, "Past Simple · Modal + infinitive · Past Simple");
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.equal(r.tree.children[1].children[0].kind, "Coordinated Subject");
  assert.equal(r.parts.find((p) => p.text === "challenging").role, "Adjective");
  assert.equal(r.parts.find((p) => p.text === "endorse").role, "Infinitive");
  assert.equal(
    r.parts.find((p) => p.text === "that").role,
    "Subordinating conjunction",
  );
});
test("AST: independent and recombined structures", () => {
  for (const s of [
    "The engineers and the designers work together.",
    "The children and their parents play outside.",
    "The engineers and the designers eventually approved the plan, encouraging the team to begin the work.",
    "Although the analysts predicted that the change would be both costly and difficult, the results surprised the board.",
    "The results surprised the board although the analysts expected delays.",
    "The researchers and the teachers agreed that the solution would be both efficient and reliable.",
  ]) {
    const [r] = analyzeEnglish(s);
    assert.ok(r.tree, s);
    checkPartition(r.tree);
    assert.equal(r.framework, "Full");
    assert.ok(
      r.parts.every((p) => p.status === "valid"),
      s,
    );
  }
});
test("AST: flag agreement, base form and correlative errors locally", () => {
  for (const [s, word, fix] of [
    [
      "The scientists and the engineers was both calm and confident.",
      "was",
      "were",
    ],
    [
      "The scientists and the engineers were both calm or confident.",
      "or",
      "and",
    ],
    [
      "The engineers approved the plan, encouraging the team to began the work.",
      "began",
      "begin",
    ],
  ]) {
    const [r] = analyzeEnglish(s);
    assert.ok(r.tree, s);
    const errors = r.parts.filter((p) => p.status === "error");
    assert.deepEqual(
      errors.map((p) => p.text),
      [word],
    );
    assert.ok(errors[0].note.endsWith(fix));
  }
});
const city =
  "I have lived in this city for three years, and I really enjoy how easy it is to get around by bus.";
test("Adverbs: duration, emphasis and embedded degree clause", () => {
  const [r] = analyzeEnglish(city);
  assert.equal(r.tense, "Present Perfect · Present Simple");
  assert.equal(r.framework, "Full");
  assert.deepEqual(
    r.parts.map((p) => p.text),
    [
      "I",
      "have",
      "lived",
      "in this city",
      "for three years",
      "and",
      "I",
      "really",
      "enjoy",
      "how easy",
      "it",
      "is",
      "to get around",
      "by bus",
    ],
  );
  assert.ok(r.parts.every((p) => p.status === "valid"));
  assert.equal(r.parts[4].role, "Duration");
  assert.equal(r.parts[7].slot, "adverb_emphasis");
  assert.equal(r.parts[8].role, "Main verb");
  assert.equal(r.parts[9].role, "Degree construction");
});
test("Adverbs: distinct semantic slots, no false frequency warning", () => {
  for (const [sentence, slots] of [
    [
      "I usually really enjoy studying English.",
      ["adverb_habit", "adverb_emphasis"],
    ],
    ["I recently started learning French.", ["adverb_window"]],
    ["I definitely agree with you.", ["adverb_emphasis"]],
    ["I absolutely love this place.", ["adverb_emphasis"]],
    ["I almost forgot about it.", ["adverb_degree"]],
    ["I am really happy.", ["adverb_degree"]],
    ["I carefully reviewed the document.", ["adverb_manner"]],
    ["I reviewed the document carefully.", ["adverb_manner"]],
  ]) {
    const [r] = analyzeEnglish(sentence);
    assert.deepEqual(
      r.parts.filter((p) => p.slot).map((p) => p.slot),
      slots,
      sentence,
    );
    assert.ok(
      r.parts.every((p) => p.status === "valid"),
      sentence,
    );
  }
});
test("Degree clause: retain local diagnostics", () => {
  assert.equal(
    analyzeEnglish(city.replace("it is", "it are"))[0].parts.find(
      (p) => p.status === "error",
    )?.text,
    "are",
  );
  assert.ok(
    analyzeEnglish(city.replace("to get", "to got"))[0].parts.some((p) =>
      p.note?.endsWith("→ get"),
    ),
  );
});
