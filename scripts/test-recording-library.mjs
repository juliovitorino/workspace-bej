import test from "node:test";
import assert from "node:assert/strict";
import {practiceScript,family,isPracticeShort,smallTalkScript,measure,searchable,serialize,parseScripts,validScript} from "../src/features/recording/scripts.ts";

const script={title:"Pílula",text:"Hello world!\n".repeat(1200),wpm:120};
test("long scripts survive backup without local database IDs",()=>{
 const backup=serialize([{...script,id:5,updated:123}]);
 assert.deepEqual(parseScripts("backup.JSON",backup),[script]);
 assert.deepEqual(measure(script.text,120),{characters:15600,words:2400,duration:"00:20:00"});
});
test("UTF-8 TXT import keeps line breaks and strips the BOM",()=>{
 assert.deepEqual(parseScripts("Pílula.txt","\uFEFFOlá\nBEJ"),[{title:"Pílula",text:"Olá\nBEJ",wpm:130}]);
 assert.equal(searchable("PÍLULA"),"pilula");
});
test("invalid or unrelated content is rejected as a whole",()=>{
 for(const input of ["{","{}",serialize([script,{...script,text:"  "}]),serialize([])])
  assert.throws(()=>parseScripts("arquivo.json",input));
 assert.throws(()=>parseScripts("vazio.txt","   "));
 for(const wpm of [0,29,401,130.5,"130"])assert.equal(validScript({...script,wpm}),false);
});
test("reading estimate and character counter include line breaks and emoji",()=>{
 assert.deepEqual(measure("💊\nHello",120),{characters:7,words:2,duration:"00:00:01"});
});

import {referenceFrom} from "../src/features/recording/scripts.ts";
const uuid="7a3e91c2-5b84-4f60-9d17-e2c685a0b439";
test("reference accepts standalone UUIDs and BEJ production IDs",()=>{
 for(const id of [uuid,"  "+uuid.toUpperCase()+" ","me-disseram-que-"+uuid,"video-"+uuid+"-me-disseram"])
  assert.equal(referenceFrom(id),uuid);
 for(const id of ["",uuid+"x","video-"+uuid+"-"+uuid,"teste"]) assert.equal(referenceFrom(id),undefined);
});
test("backup preserves optional references without replacing local IDs",()=>{
 const linked={...script,referenceUuid:uuid};
 assert.deepEqual(parseScripts("backup.json",serialize([linked,script])),[linked,script]);
 assert.throws(()=>parseScripts("bad.json",serialize([linked]).replace(uuid,"bad")));
});
test("full Short and landscape IDs survive JSON alongside the lookup UUID",()=>{
 const id="como-era-antigamente-like-it-used-to-be-6a9c2f17-4e83-4d50-9b26-1f7a8c3e9045";
 for(const referenceId of [id,"video-"+uuid+"-meu-video"]){
  const linked={...script,referenceId,referenceUuid:referenceFrom(referenceId)};
  assert.deepEqual(parseScripts("backup.json",serialize([linked])),[linked]);
  assert.equal(validScript({...linked,referenceUuid:"00000000-0000-0000-0000-000000000000"}),false);
 }
});

test("optional publishing date survives JSON and rejects invalid calendar dates",()=>{
 const planned={...script,scheduled:"2027-01-05"};
 assert.deepEqual(parseScripts("agenda.json",serialize([planned,script])),[planned,script]);
 assert.equal(validScript({...script,scheduled:"2027-02-29"}),false);
 assert.equal(validScript({...script,scheduled:"2028-02-29"}),true);
});

test("planned ideas survive JSON backup with or without a date",()=>{
 const idea={title:"Pílula",text:"",wpm:130};
 const items=[idea,{...idea,scheduled:"2026-12-26"}];
 assert.deepEqual(parseScripts("ideas.json",serialize(items)),items);
 assert.equal(validScript({...idea,title:"  "}),false);
 assert.equal(validScript({...idea,text:undefined}),false);
});

test("free-form references survive idea backups without a UUID",()=>{
 for(const referenceId of ["ainda-bem-que","Pílula 12 • ideia A"]){
  const idea={title:"Ainda bem que",text:"",wpm:130,scheduled:"2026-12-26",referenceId};
  assert.deepEqual(parseScripts("ideas.json",serialize([idea])),[idea]);
  assert.equal(validScript({...idea,referenceUuid:uuid}),false);
  assert.equal(validScript({...idea,referenceId:42}),false);
 }
});

test("manual production dates survive backup independently",()=>{
 for(const key of ["manualRecordedOn","manualEditedOn"]){
  const idea={...script,[key]:"2026-12-18"};
  assert.deepEqual(parseScripts("backup.json",serialize([idea])),[idea]);
  assert.equal(validScript({...idea,[key]:"2026-02-29"}),false);
 }
});

import {numberVersions} from "../src/features/recording/scripts.ts";
test("versions are grouped by intention UUID and survive a library backup",()=>{
 const group=numberVersions([{...script,referenceUuid:uuid},{...script,referenceId:"tema-"+uuid,revision:2},
  {...script,referenceId:"outro"}]);
 assert.deepEqual(group.map(row=>row.revision),[1,2,1]);
 assert.deepEqual(parseScripts("library.json",serialize(group)).map(row=>row.revision),[1,2,1]);
 for (const revision of [0,-1,1.2,"1"]) assert.equal(validScript({...script,revision}),false);
});
test("independent offline versions converge in either order without renumbering V3",()=>{
 const items=["b","a","c"].map(uid=>({...script,uid,created:2,referenceId:"tema",revision:uid==="c"?3:2}));
 for(const rows of [items,items.slice().reverse()]){
  const result=numberVersions(rows.map(row=>({...row})));
  assert.deepEqual(Object.fromEntries(result.map(row=>[row.uid,row.revision])),{a:2,b:4,c:3});
 }
});

test("manual A upload approval preserves exact date and time in JSON",()=>{
 const approvedAt=new Date("2026-12-21T14:32:15-03:00").getTime();
 const approved={...script,approvedAt};
 assert.deepEqual(parseScripts("aprovado.json",serialize([approved])),[approved]);
 for(const invalid of ["2026-12-21T14:32",NaN,-1,1.2,Infinity])
  assert.equal(validScript({...script,approvedAt:invalid}),false);
 assert.equal(validScript({...script,approvedAt}),true);
});

test("Y I T F publication timestamps survive export and reject invalid values",()=>{
 const published={...script,youtubePublishedAt:1797876000000,instagramPublishedAt:1797876300000,tiktokPublishedAt:1797876600000,facebookPublishedAt:1797876900123};
 assert.deepEqual(parseScripts("publicacoes.json",serialize([published])),[published]);
 for(const key of ["youtubePublishedAt","instagramPublishedAt","tiktokPublishedAt","facebookPublishedAt"]){
  assert.equal(validScript({...published,[key]:"2026-12-21"}),false);
  assert.equal(validScript({...published,[key]:-1}),false);
 }
});

test("G and E preserve exact date and time while legacy date-only records remain readable",()=>{
 const precise={...script,manualRecordedAt:1797876000123,manualEditedAt:1797876300456};
 assert.deepEqual(parseScripts("preciso.json",serialize([precise])),[precise]);
 const legacy={...script,manualRecordedOn:"2026-12-18",manualEditedOn:"2026-12-19"};
 assert.deepEqual(parseScripts("legado.json",serialize([legacy])),[legacy]);
 for(const field of ["manualRecordedAt","manualEditedAt"]){
  assert.equal(validScript({...precise,[field]:"2026-12-21"}),false);
  assert.equal(validScript({...precise,[field]:-1}),false);
 }
});

test("origin and custom color survive JSON export, legacy scripts keep their shape",()=>{
  const short={...script,modulo_origem:"Small Talk",modulo_origem_cor:"#3B82F6"};
  assert.deepEqual(parseScripts("backup.json",serialize([script,short])),[script,short]);
  assert.equal(validScript({...short,modulo_origem:" "}),false);
  assert.equal(validScript({...short,modulo_origem_cor:"red"}),false);
});

test("Small Talk repeats the title after the invitation and counts the complete ending",()=>{
  const question="How was your year?";
  const answer="It was great!\n\nI made new friends.";
  const text=smallTalkScript(question,answer);
  const ending=text.slice((question+"\n\n"+answer+"\n\n").length).split("\n\n");
  assert.ok(text.startsWith(question+"\n\n"+answer+"\n\n"));
  assert.equal(ending.length,5);
  assert.equal(ending[0],"E aí, agora é sua vez de responder esse Small Talk!");
  assert.equal(ending[1],question);
  assert.match(ending[2],/comentários/);
  assert.match(ending[3],/YouTube, Instagram e TikTok.*Brazilian English Journey/);
  assert.match(ending[4],/like.*vamos evoluir juntos no inglês!/);
  assert.equal(measure(text,60).words,text.split(/\s+/).length);
});

test("Would You Rather keeps both options independent and reads the unmodified question twice",()=>{
  const input={referenceId:"7b04d826-1913-58d8-a077-af586024baf9",title:"Would you rather walk or run?",text:"I'd walk."};
  const a=practiceScript({...input,option:"A"});
  const b=practiceScript({...input,option:"B",text:"I'd run."});
  assert.notEqual(family(a),family(b));
  assert.deepEqual(parseScripts("wrg.json",serialize([a,b])),[a,b]);
  for(const [item,key,answer] of [[a,"A",input.text],[b,"B","I'd run."]]){
    assert.equal(item.title,input.title+" — Opção "+key);
    assert.equal(item.modulo_origem_cor,"#A855F7");
    assert.equal(isPracticeShort(item.modulo_origem),true);
    const lines=item.text.split("\n\n");
    assert.deepEqual([lines[0],lines[1],lines[3]],[input.title,answer,input.title]);
    assert.match(lines[4],/A ou B/);
    assert.deepEqual(lines.slice(-2),practiceScript(input).text.split("\n\n").slice(-2));
  }
  assert.throws(()=>practiceScript({...input,option:"A",text:" "}));
});

import {order, linkedMilestones, editConflict, missingPrerequisite, matchesStages, hasPublication, isManualStage, manualMilestonePatch, publicationStages} from "../src/features/recording/scriptWorkflow.ts";

const today="2026-12-26";
const draft={id:4,created:123,updated:456,title:"Ensaio",wpm:130,text:""};
const written={...draft,text:"Let's get started."};
const planned={...written,scheduled:"2027-01-02"};

test("C → R → P and removal of the planned date before recording",()=>{
  assert.deepEqual(order,["C","R","P","G","E","A","Y","I","T","F"]);
  for(const [row,stage] of [[draft,"C"],[written,"R"],[planned,"P"]]){
    const marks=linkedMilestones(row,[],today);
    assert(matchesStages(marks,[stage]));
    assert.deepEqual(Object.keys(marks),order.slice(0,order.indexOf(stage)+1));
  }
  assert.equal(linkedMilestones(planned,[],today).P,"02/01/2027");
  assert.match(editConflict(draft,{...draft,scheduled:today},[],today),/R — Roteiro/);
  assert.equal(editConflict(planned,written,[],today),undefined);
  assert.match(editConflict(planned,{...planned,scheduled:"2026-12-25"},[],today),/futura/);
  assert.equal(editConflict(written,planned,[],today),undefined);
});
test("Recording, editing, approval and publication enforce their prerequisites",()=>{
  const recorded={...planned,manualRecordedAt:1};
  const edited={...recorded,manualEditedAt:2};
  const approved={...edited,approvedAt:3};
  for(const [code,row,expected] of [["P",draft,"R"],["G",written,"P"],["E",planned,"G"],["A",recorded,"E"],["Y",edited,"A"],["I",edited,"A"],["T",edited,"A"],["F",edited,"A"]])
    assert.equal(missingPrerequisite(code,row,[])[0],expected);
  for(const code of ["G","E","A","Y","I","T","F"])assert.equal(missingPrerequisite(code,approved,[]),undefined);
  assert.equal(missingPrerequisite("A",planned,[{started:1,editedAt:2}]),undefined);
  assert(editConflict(recorded,written,[],today));
  assert(editConflict(planned,written,[{started:1}],today));
  const live={...approved,youtubePublishedAt:4,tiktokPublishedAt:5};
  const marks=linkedMilestones(live,[],today);
  assert(matchesStages(marks,["Y"]) && matchesStages(marks,["T"]) && matchesStages(marks,["A"]));
  assert(editConflict(live,{...live,scheduled:"2027-03-12"},[],today));
  assert(editConflict(live,{...live,approvedAt:undefined},[],today));
});
test("Legacy history remains visible without inventing publication dates",()=>{
  const legacy=Object.freeze({...written,manualRecordedOn:"2026-09-01",manualEditedOn:"2026-10-01"});
  const marks=linkedMilestones(legacy,[],today);
  assert.deepEqual(Object.keys(marks),["C","R","G","E"]);
  assert.equal(editConflict(legacy,{...legacy,title:"Outro título"},[],today),undefined);
  assert.equal(missingPrerequisite("A",legacy,[])[0],"P");
  assert.equal(missingPrerequisite("A",{...legacy,scheduled:today},[]),undefined);
});

test("Inclusive filters require every selected badge",()=>{
  const cards=[
    linkedMilestones({...draft,created:undefined},[],today),
    linkedMilestones(written,[],today),
    linkedMilestones({...planned,manualRecordedOn:"2026-12-01",manualEditedAt:2},[],today),
    linkedMilestones({...planned,approvedAt:3,youtubePublishedAt:4},[{started:1,editedAt:2}],today),
    linkedMilestones({...written,approvedAt:3},[],today)
  ];
  const results=(...codes)=>cards.flatMap((marks,i)=>matchesStages(marks,codes)?[i]:[]);
  assert.deepEqual(results(),[0,1,2,3,4]);
  assert.deepEqual(results("C"),[0,1,2,3,4]);
  assert.deepEqual(results("R"),[1,2,3,4]);
  assert.deepEqual(results("G"),[2,3]);
  assert.deepEqual(results("A"),[3,4]);
  assert.deepEqual(results("G","A"),[3]);
  assert.deepEqual(results("C","G","A"),[3]);
  assert.deepEqual(results("Y","T"),[]);
  assert.deepEqual(results("I"),[]);
});

test("Hashmap pills start at C until explicit review unlocks scheduling",()=>{
  const pill={...written,modulo_origem:"Pílulas de Inglês",reviewedAt:null};
  const reviewed={...pill,reviewedAt:1760000000000};
  assert.deepEqual(Object.keys(linkedMilestones(pill,[],today)),["C"]);
  assert.equal(missingPrerequisite("R",pill,[]),undefined);
  assert.match(missingPrerequisite("R",draft,[]),/preencha/);
  assert.match(missingPrerequisite("P",pill,[]),/revisado/);
  assert.match(editConflict(pill,{...pill,scheduled:today},[],today),/revisão/);
  assert.deepEqual(Object.keys(linkedMilestones(reviewed,[],today)),["C","R"]);
  assert.equal(missingPrerequisite("P",reviewed,[]),undefined);
  assert.equal(editConflict(reviewed,{...reviewed,scheduled:today},[],today),undefined);
  assert.equal(missingPrerequisite("G",{...reviewed,scheduled:today},[]),undefined);
  assert.deepEqual(parseScripts("pills.json",serialize([pill,reviewed])).map(x=>x.reviewedAt),[null,reviewed.reviewedAt]);
  assert(!validScript({...pill,reviewedAt:"invalid"}));
});

test("Todos permits extra badges without relaxing required ones",()=>{
  const cards=["C","CR","CP","CRP","CRPG","CRPGEA","CRPGEAYIT"];
  const filter=(selected,inclusive)=>cards.filter(card=>matchesStages(
    Object.fromEntries([...card].map(code=>[code,""])),[...selected],inclusive));
  assert.deepEqual(filter("",true),cards);
  assert.deepEqual(filter("",false),[]);
  assert.deepEqual(filter("CR",true),["CR","CRP","CRPG","CRPGEA","CRPGEAYIT"]);
  assert.deepEqual(filter("CR",false),["CR"]);
  assert.deepEqual(filter("CP",false),["CP"]);
  assert.deepEqual(filter("CRP",false),["CRP"]);
  assert.deepEqual(filter("CRPGEAY",false),[]);
});

test("F is a separate publication shortcut, with every prerequisite enforced",()=>{
  const recorded={...planned,manualRecordedAt:1};
  const edited={...recorded,manualEditedAt:2};
  const approved={...edited,approvedAt:3};
  for(const [row,required] of [[draft,"R"],[{...written,reviewedAt:null},"R"],[written,"P"],[planned,"G"],[recorded,"E"],[edited,"A"]]){
    assert.equal(missingPrerequisite("F",row,[])[0],required);
  }
  assert.equal(missingPrerequisite("F",approved,[]),undefined);
  assert.deepEqual(publicationStages,["Y","I","T","F"]);
  assert.equal(isManualStage("F"),true);
  for(const key of ["C","P","X","Enter"])assert.equal(isManualStage(key),false);
  const now=1798658400123;
  for(const [code,field] of [["R","reviewedAt"],["G","manualRecordedAt"],["E","manualEditedAt"],["A","approvedAt"],
    ["Y","youtubePublishedAt"],["I","instagramPublishedAt"],["T","tiktokPublishedAt"],["F","facebookPublishedAt"]])
    assert.deepEqual(manualMilestonePatch(code,now),{[field]:now});
  const facebook={...approved,...manualMilestonePatch("F",now)};
  const marks=linkedMilestones(facebook,[],today);
  assert.equal(marks.F,new Date(now).toLocaleString("pt-BR"));
  assert.deepEqual(Object.keys(marks),["C","R","P","G","E","A","F"]);
  assert.equal(hasPublication(marks),true);
  assert.equal(hasPublication(linkedMilestones(approved,[],today)),false);
  assert.equal(missingPrerequisite("Y",facebook,[]),undefined);
  for(const change of [{scheduled:"2027-03-12"},{scheduled:undefined},{approvedAt:undefined},{text:""}])
    assert.ok(editConflict(facebook,{...facebook,...change},[],today));
  assert.equal(editConflict(facebook,{...facebook,title:"Novo título"},[],today),undefined);
  assert.ok(matchesStages(marks,["F"]));
  assert.ok(matchesStages(marks,["C","R","P","G","E","A","F"],false));
  assert.equal(matchesStages(marks,["C","R","P","G","E","A"],false),false);
  assert.equal(matchesStages(marks,["Y","F"]),false);
  const all=linkedMilestones({...facebook,youtubePublishedAt:now+1,instagramPublishedAt:now+2,tiktokPublishedAt:now+3},[],today);
  assert.ok(matchesStages(all,["Y","I","T","F"]));
  assert.ok(matchesStages(all,order,false));
});

import {changedClocks,emptyRecording,mergeRecording,scriptFields,validateRecording} from "../src/features/recording/recordingSync.ts";

test("Facebook timestamp survives sync validation and merges independently from other platforms and edits",()=>{
  const original={uid:"43000c5c-4017-48ab-981f-c22ecbc9fd85",title:"Pílula",text:"Hello",wpm:130,created:10,updated:10,clocks:{}};
  const base={...emptyRecording(),scripts:[original]};
  const facebookPublishedAt=1798658400123;
  const facebook={...original,facebookPublishedAt,updated:facebookPublishedAt,
    clocks:changedClocks(original,{...original,facebookPublishedAt},scriptFields,{},facebookPublishedAt)};
  const remote={...original,title:"Roteiro atualizado",youtubePublishedAt:facebookPublishedAt+1,updated:facebookPublishedAt+1,
    clocks:{title:facebookPublishedAt+1,youtubePublishedAt:facebookPublishedAt+1}};
  const a={...base,scripts:[facebook]};
  const b={...base,scripts:[remote]};
  assert.deepEqual(facebook.clocks,{facebookPublishedAt});
  assert.equal(validateRecording(a).scripts[0].facebookPublishedAt,facebookPublishedAt);
  assert.equal(validateRecording(base).scripts[0].facebookPublishedAt,undefined);
  assert.throws(()=>validateRecording({...base,scripts:[{...facebook,facebookPublishedAt:"2026-12-30"}]}));
  assert.throws(()=>validateRecording({...base,scripts:[{...facebook,clocks:{facebookPublishedAt:-1}}]}));
  const merged=mergeRecording(a,b);
  assert.deepEqual(merged,mergeRecording(b,a));
  assert.deepEqual(merged,mergeRecording(merged,merged));
  assert.equal(merged.scripts[0].title,remote.title);
  assert.equal(merged.scripts[0].facebookPublishedAt,facebookPublishedAt);
  assert.equal(merged.scripts[0].youtubePublishedAt,remote.youtubePublishedAt);
  assert.equal(merged.scripts[0].clocks.facebookPublishedAt,facebookPublishedAt);
  assert.equal(mergeRecording(merged,base).scripts[0].facebookPublishedAt,facebookPublishedAt);
  assert.deepEqual(validateRecording(JSON.parse(JSON.stringify(merged))),merged);
});

import {trackingRows} from "../src/features/recording/scriptTracking.ts";

test("expanded tracking shows all stages in workflow order, with the same recorded dates as the badges",()=>{
  const row={...planned,created:1798650000123,reviewedAt:1798650100123};
  const marks=linkedMilestones(row,[],today);
  const track=trackingRows(marks);
  assert.deepEqual(track.map(x=>x.code),order);
  assert.deepEqual(track.filter(x=>x.status==="completed").map(x=>x.code),["C","R","P"]);
  assert.equal(track.find(x=>x.code==="C").detail,new Date(row.created).toLocaleString("pt-BR"));
  assert.equal(track.find(x=>x.code==="R").detail,new Date(row.reviewedAt).toLocaleString("pt-BR"));
  assert.equal(track.find(x=>x.code==="P").detail,"02/01/2027");
  assert.equal(track.find(x=>x.code==="F").label,"Facebook");
  for(const step of track.slice(3)) {
    assert.equal(step.status,"pending");
    assert.equal(step.detail,"Pendente");
  }
});

test("expanded tracking preserves exact manual times, legacy take dates and independent Facebook publication",()=>{
  const recordedAt=1798650200123;
  const editedAt=1798650300123;
  const facebookPublishedAt=1798650400123;
  const row={...planned,manualRecordedAt:recordedAt,manualEditedAt:editedAt,approvedAt:editedAt+1000,facebookPublishedAt};
  const marks=linkedMilestones(row,[{started:recordedAt-1000,editedAt:editedAt-1000,dates:{youtube:"2026-12-20",instagram:"2027-01-01"}}],today);
  const steps=Object.fromEntries(trackingRows(marks).map(x=>[x.code,x]));
  for(const [code,time] of [["G",recordedAt],["E",editedAt],["A",row.approvedAt],["F",facebookPublishedAt]]) {
    assert.equal(steps[code].status,"completed");
    assert.equal(steps[code].detail,new Date(time).toLocaleString("pt-BR"));
  }
  assert.deepEqual([steps.Y.status,steps.Y.detail],["completed","20/12/2026"]);
  assert.equal(steps.I.status,"pending"); // A future take date is not a completed publication.
  assert.equal(steps.T.status,"pending");
});

test("expanded tracking distinguishes legacy completion without a date from pending and unavailable history",()=>{
  const legacy=linkedMilestones({...written,created:undefined},[],today);
  for(const status of ["loading","unavailable","ready"]){
    const steps=Object.fromEntries(trackingRows({...legacy,F:"30/12/2026, 12:00:00"},status).map(x=>[x.code,x]));
    for(const code of ["C","R"]) {
      assert.deepEqual([steps[code].status,steps[code].detail],["completed","Data não registrada"]);
    }
    for(const code of ["P","A"])assert.equal(steps[code].status,"pending");
    assert.deepEqual([steps.F.status,steps.F.detail],["completed","30/12/2026, 12:00:00"]);
    for(const code of ["G","E","Y","I","T"]){
      assert.equal(steps[code].status,status==="ready"?"pending":"unknown");
      assert.equal(steps[code].detail,status==="ready"?"Pendente":status==="loading"?"Carregando histórico…":"Histórico indisponível");
    }
  }
});
