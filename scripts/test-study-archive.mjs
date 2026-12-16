import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';
const require = createRequire(import.meta.url), cache = new Map();
function load(file) {
  file = path.resolve(file); if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} }; cache.set(file, module);
  const source = fs.readFileSync(file,'utf8').replaceAll('import.meta.url','"file:///reset-test.js"');
  const js = transpileModule(source,{compilerOptions:{module:ModuleKind.CommonJS,target:ScriptTarget.ES2022}}).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`,{filename:file})(name=>name.startsWith('.')?load(path.resolve(path.dirname(file),name)+'.ts'):require(name),module,module.exports);
  return module.exports;
}
const values = new Map(), held = new Map(); let failAt = -1, removals = 0, changes = 0;
globalThis.localStorage = {
  get length(){return values.size}, key:i=>[...values.keys()][i]??null, getItem:k=>values.get(k)??null,
  setItem:(k,v)=>values.set(k,v), removeItem(k){if(++removals===failAt)throw Error('disk failure');values.delete(k)}
};
globalThis.window = {dispatchEvent(){changes++;return true}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{request(name,options,fn){
  if(typeof options==='function'){fn=options;options={}};
  if(held.has(name)&&options.ifAvailable)return Promise.resolve().then(()=>fn(null));
  const prior=held.get(name)??Promise.resolve();
  const result=prior.catch(()=>{}).then(()=>fn({name}));held.set(name,result);
  const release=()=>{if(held.get(name)===result)held.delete(name)};void result.then(release,release);return result;
}}}});
const s=load('src/features/study/studyStorage.ts');
const K=s.STUDY_KEY, en={scope:'language',language:'en-US'}, all={scope:'all'};
const code=expected=>error=>error instanceof s.StudyError&&error.code===expected;
const session=(id,language='en-US',module='hashmap')=>({id,language,module,mode:'manual',startedAt:'2026-10-18T10:00:00.000Z',endedAt:'2026-10-18T11:00:00.000Z',activeSeconds:3600,...(module==='extra-activities'?{category:'reading'}:{})});
const now = new Date('2026-12-16T11:56:34Z');
const old = {...session('legacy'), note:'Olá 🇧🇷', category:'other', subcategory:'misc'};
const cross = {...session(crypto.randomUUID()), startedAt:'2026-10-18T23:55:00.010Z', endedAt:'2026-10-19T00:05:00.020Z', dailySeconds:{'2026-10-18':250,'2026-10-19':275}, activeSeconds:525};
const data = s.emptyStore();
data.studyData.sessions = [old,cross,session('pt','pt-BR')];
const original = process.argv[2] ? s.parseStudyBackup(fs.readFileSync(process.argv[2],'utf8')) : s.backupOf(data,now);
const history = original.studyData.sessions;
const sorted = items => items.slice().sort((a,b)=>a.id.localeCompare(b.id));
const bytes = () => [...values].reduce((n,[k,v])=>n+2*(k.length+v.length),0);
for(const row of history) values.set(K+'session:'+encodeURIComponent(row.id),JSON.stringify(row));
const before = bytes(), baseline = s.readStudyStore();
const compact = s.serializeStudyBackup(original);
const parsed = s.parseStudyBackup(compact);
assert.deepEqual(sorted(parsed.studyData.sessions),sorted(history));
assert.deepEqual({...parsed.studyData,sessions:[]},{...original.studyData,sessions:[]});
assert.equal(s.totalSeconds(parsed.studyData),s.totalSeconds(original.studyData));
assert.equal(s.mergeStudyData(parsed.studyData, original.studyData).newSessions,0);
const broken = JSON.parse(compact);
broken.studyData.hourly.seconds++;
assert.throws(()=>s.parseStudyBackup(JSON.stringify(broken)),code('invalid'));
const save = localStorage.setItem;
localStorage.setItem=()=>{throw Error('quota')};
await assert.rejects(s.compactStudyHistory(now));
assert.deepEqual(s.readStudyStore(),baseline);
localStorage.setItem=save;
failAt=1;
await assert.rejects(s.compactStudyHistory(now));
assert.deepEqual(s.readStudyStore(),baseline);
failAt=-1;
await s.compactStudyHistory(now);
const after = bytes();
assert.deepEqual(s.readStudyStore(),baseline);
await s.compactStudyHistory(now);
assert.equal(bytes(),after);
assert.equal([...values.keys()].some(k=>k.startsWith(K+'session:')),false);
console.log({sessions:history.length, seconds:s.totalSeconds(original.studyData),before,after,backupBytes:Buffer.byteLength(compact)});
await s.restoreStudyBackup(parsed,JSON.stringify(s.readStudyStore()));
assert.deepEqual(sorted(s.readStudyStore().studyData.sessions),sorted(history));
await s.updateStudyStore(store=>s.consolidateStudyBackup(store,original,JSON.stringify(store)));
assert.deepEqual(sorted(s.readStudyStore().studyData.sessions),sorted(history));
const late = {...history[0],id:crypto.randomUUID()};
await s.updateStudyStore(store=>s.consolidateStudyBackup(store,{...original,studyData:{...original.studyData,sessions:[late]}},JSON.stringify(store)));
assert.deepEqual(sorted(s.readStudyStore().studyData.sessions),sorted([...history,late]));
await s.resetStudyData(en);
assert.deepEqual(sorted(s.readStudyStore().studyData.sessions),sorted([...history,late].filter(row=>row.language!=='en-US')));
await s.resetStudyData(all);
assert.equal(s.readStudyStore().studyData.sessions.length,0);
console.log('PASS hourly archive, v1/v2, interrupted cleanup, quota, restore, offline merge and resets');

// A live checkpoint and today's completed work must never be swept up.
const today = {...old,id:'today',startedAt:'2026-12-16T11:00:00Z',endedAt:'2026-12-16T11:30:00Z',activeSeconds:1800};
values.set(K+'session:today',JSON.stringify(today));
values.set(K+'active:hashmap',JSON.stringify({...today,id:'draft'}));
await s.compactStudyHistory(now);
assert.ok(values.has(K+'session:today'));
await s.compactStudyHistory(new Date('2026-12-18T12:00:00Z'));
assert.ok(!values.has(K+'session:today'));
assert.equal(s.readStudyCheckpoints()[0].id,'draft');
const archiveKey = [...values.keys()].find(key => key.startsWith(K+'hourly:'));
const invalidBlock = JSON.parse(values.get(archiveKey));
invalidBlock.hours += 'X';
values.set(archiveKey, JSON.stringify(invalidBlock));
assert.throws(() => s.readStudyStore(),code('invalid'));
console.log('PASS day boundary, active checkpoint and damaged storage detection');

values.clear();
let writes = 0;
localStorage.setItem = (key,value) => {
  if (++writes === 2) throw Error('quota');
  save(key,value);
};
await assert.rejects(s.updateStudyStore(store => s.consolidateStudyBackup(store,s.backupOf(data,now),JSON.stringify(store))),code('storage'));
localStorage.setItem = save;
assert.equal(s.readStudyStore().studyData.sessions.length,0);
console.log('PASS failed batch import rolls back prior blocks');
