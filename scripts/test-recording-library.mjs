import test from "node:test";
import assert from "node:assert/strict";
import {measure,searchable,serialize,parseScripts,validScript} from "../src/features/recording/scripts.ts";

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
