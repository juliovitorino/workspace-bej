import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEnglish, fullBlocks } from "../src/components/framework/english.ts";
import { groupPhrasalVerbs } from "../src/components/framework/phrasalVerbs.ts";
import { inspectIntention } from "../src/components/framework/intentionPattern.ts";
import { inspect } from "../src/components/framework/inspection.ts";

const sentence = "In order to take advantage of this chance, I had to start waking up at 7.";
const normalized = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
for (const mode of ["Auto","Full","Simplified"]) {
  const analyze = text => analyzeEnglish(text,mode)[0];
  test(mode + ": fronted purpose, nominal object, obligation and phrasal gerund", () => {
    const a=analyze(sentence);
    assert.equal(a.tense,"Past Simple");
    assert.equal(a.kind,"Complex affirmative sentence");
    assert.deepEqual(a.parts.filter(p=>p.role==="Subject").map(p=>p.text),["I"]);
    assert(a.parts.every(p=>p.status==="valid"));
    assert.equal(a.parts.find(p=>p.text==="of this chance").role,"Prepositional phrase");
    assert.equal(a.parts.find(p=>p.text==="had to").role,"Obligation");
    assert.equal(a.parts.find(p=>p.text==="waking").role,"Gerund complement");
    assert.equal(normalized(a.parts.map(p=>p.text).join(" ")),normalized(sentence));
    const blocks=groupPhrasalVerbs(fullBlocks(a.parts),sentence);
    assert(blocks.every(b=>b.block.status==="valid"));
    assert.equal(blocks.find(b=>b.phrasal?.name==="wake up").block.text,"waking up");
    assert.equal(blocks.at(-1).block.label,"[time adjunct]");
    assert.deepEqual(inspect(a).groups.map(g=>g.title),["Oração de finalidade","Oração principal"]);
    if(mode==="Auto") {
      assert.equal(a.reason,"Oração de finalidade");
      assert.deepEqual(a.attempts,["Simplified","Full"]);
    } else assert.deepEqual(a.attempts,[mode]);
  });
  test(mode + ": explicit, bare, negative and finite purpose variants", () => {
    for(const [s,marker,tense] of [
      ["In order to succeed, you need to practice.","In order to","Present Simple"],
      ["He left early so as to avoid traffic.","so as to","Past Simple"],
      ["To improve my English, I practice every day.","To","Present Simple"],
      ["I left early in order not to be late.","in order not to","Past Simple"],
      ["She whispered so as not to wake him up.","so as not to","Past Simple"],
      ["I speak slowly so that you can understand me.","so that","Present Simple · Modal"],
      ["In order for you to succeed, you need to practice.","In order for","Present Simple"],
      ["In order for the new team to succeed, we must practice.","In order for","Modal"],
      ["She went to the shop to buy milk.","to","Past Simple"],
      ["I left early in order to buy milk, but I forgot my wallet.","in order to","Past Simple · Past Simple"],
      ["I left early in order to buy milk and bread.","in order to","Past Simple"],
    ]) {
      const a=analyze(s);
      assert.equal(a.parts.find(p=>p.role==="Purpose marker")?.text,marker,s);
      assert.equal(a.tense,tense,s);
      assert(a.parts.every(p=>p.status==="valid"),s);
      assert.equal(normalized(a.parts.map(p=>p.text).join(" ")),normalized(s),s);
    }
    assert.equal(analyze("In order for the new team to succeed, we must practice.").parts.find(p=>p.role==="Subject · infinitive").text,"the new team");
  });
  test(mode + ": nonfinite chains never fabricate tenses", () => {
    for(const [s,tense,gerund] of [
      ["I started learning French.","Past Simple","learning"],
      ["I keep checking my phone.","Present Simple","checking"],
      ["I finished reading the book.","Past Simple","reading"],
      ["I avoid talking to him.","Present Simple","talking"],
      ["I decided to start waking up at 7.","Past Simple","waking"],
      ["I wanted to start working.","Past Simple","working"],
      ["I had to start waking up at 7.","Past Simple","waking"],
    ]) {
      const a=analyze(s);assert.equal(a.tense,tense,s);
      assert.equal(a.parts.find(p=>p.role==="Gerund complement")?.text,gerund,s);
      assert(a.parts.every(p=>p.status==="valid"),s);
    }
    for(const [s,tense] of [["I have to go.","Present Simple"],["I will have to go.","Future Simple"],["I don't have to go.","Present Simple"]]) {
      const a=analyze(s);assert.equal(a.tense,tense,s);assert(a.parts.some(p=>p.role==="Obligation"),s);
      assert(a.parts.every(p=>p.status==="valid"),s);
    }
    const want=fullBlocks(analyze("I want to learn English.").parts);
    assert(want.some(b=>b.text==="learn"&&b.label==="[verb infinitive]"));
  });
  test(mode + ": incorrect forms and ambiguity remain visible", () => {
    for(const [s,word,fix] of [
      ["In order to went home, I left early.","went","go"],
      ["In order for he to win, we helped him.","he","him"],
      ["I started woke up early.","woke","waking"],
      ["I avoid to talk to him.","talk","talking"],
      ["She have to go.","have to","has"],
    ]) {
      const p=analyze(s).parts.find(p=>p.text===word);
      assert.equal(p?.status,"error",s);assert(p?.note?.includes(fix),s);
    }
    for(const s of ["I want to learn English.","I spoke to Jane.","To the office, I went.","I went to work.","To be honest, I disagree.","I have a book.","I have been studying.","I think that Jane likes it."]) {
      assert(!analyze(s).parts.some(p=>p.role==="Purpose marker"),s);
    }
    assert(analyze("In order to").parts.some(p=>p.status==="pending"));
    assert(analyze("In order to go,").parts.some(p=>p.status==="pending"));
  });
}

test("Catalog: purpose boundary, active intention, obligation chunk, phrasal and time remain independent", () => {
  const active={id:"advantage",examples:[{enIntent:"take advantage of"}]};
  const catalog=[{id:"had",examples:[{enIntent:"had to"}]}];
  const a=inspectIntention(sentence,active,analyzeEnglish(sentence),undefined,catalog).refined[0];
  assert.equal(a.tense,"Past Simple");
  const blocks=groupPhrasalVerbs(fullBlocks(a.parts),sentence);
  assert.deepEqual(blocks.map(b=>b.block.text),["In order to","take advantage of","this chance","I","had to","start","waking up","at 7"]);
  assert(blocks.every(b=>b.block.status==="valid"));
  assert.equal(a.parts.find(p=>p.text==="take advantage of").role,"Chunk");
  assert.equal(a.parts.find(p=>p.text==="had to").role,"Chunk");
  assert.equal(blocks.find(b=>b.phrasal?.name==="wake up").block.text,"waking up");
});
test("Purpose marker itself can be an active chunk without losing the matrix tense", () => {
  const active={id:"purpose",examples:[{enIntent:"In order to"}]};
  const a=inspectIntention(sentence,active,analyzeEnglish(sentence)).refined[0];
  assert.equal(a.tense,"Past Simple");
  assert.equal(a.parts[0].clauseStart,"purpose");
  assert.equal(a.parts[0].role,"Chunk");
  assert.equal(normalized(a.parts.map(p=>p.text).join(" ")),normalized(sentence));
});
test("A catalog chunk cannot erase a purpose-infinitive form error", () => {
  const s="In order to went home, I left early.";
  const a=inspectIntention(s,{id:"wrong",examples:[{enIntent:"went home"}]},analyzeEnglish(s)).refined[0];
  assert.equal(a.parts.find(p=>p.text==="went home")?.status,"error");
});
test("Phrasal pronoun order stays validated within a purpose clause", () => {
  for (const [s,status] of [["In order to turn it off, I came back.","valid"],["In order to turn off it, I came back.","error"]]) {
    const b=groupPhrasalVerbs(fullBlocks(analyzeEnglish(s)[0].parts),s).find(b=>b.phrasal?.name==="turn off");
    assert.equal(b?.block.status,status,s);
  }
});
test("Typing purpose and chains does not throw or lose completed source words", () => {
  for(let i=1;i<=sentence.length;i++)assert.doesNotThrow(()=>analyzeEnglish(sentence.slice(0,i)));
});
