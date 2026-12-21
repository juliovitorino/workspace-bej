import { createHash } from "node:crypto";
import { createReadStream, readFileSync, renameSync, rmSync, statSync, writeFileSync, readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";

const manifestName = ".pilula-build-manifest.json";
const disposable = [
  ".pilula-before-scenes.mp4",
  ...Array.from({length:20},(_,i)=>[".scene-"+i+"-start.png",".scene-"+i+"-end.png"]).flat(),
  ".pilula-original-silences.json",
  ".pilula-original-proxy.mp4", ".pilula-original-timeline.json",
  ".pilula-final-proxy.mp4", ".pilula-final-timeline.json",
  ".pilula-whisper.json", ".pilula-cache.ass", ".pilula-plano-cortes.json",
  ".pilula-amostra-cache.mp4", "pilula-intermediario-01.mp4", "pilula-intermediario-02.mp4"
];

// Only fixed paths. Never delete based on a filename read from a manifest.
export function clearRenderCache(work) {
  for (const name of [manifestName, ...disposable]) rmSync(join(work,name),{force:true});
  for (const name of readdirSync(work)) {
    if (/^\.pilula-composition-segment-\d{3}\.mp4$/.test(name)) rmSync(join(work,name),{force:true});
  }
}

function fingerprint(value) {
  const json = JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])) : item);
  return createHash("sha256").update(json).digest("hex");
}

export class RenderCache {
  #files = new Map();
  #entries = {};
  constructor(work, force, log) {
    this.path = join(work,manifestName);
    this.force = force === true;
    this.log = log;
    this.stages = [];
    try {
      const saved = JSON.parse(readFileSync(this.path,"utf8"));
      if (saved.version === 1 && saved.entries && typeof saved.entries === "object" && !Array.isArray(saved.entries))
        this.#entries = saved.entries;
    } catch { /* First build or unreadable metadata: rebuild from source. */ }
  }

  // Memoization lasts one request only. A replacement under the same filename
  // is detected even if its length and modification date match the old file.
  async hash(file) {
    const stat = statSync(file,{bigint:true});
    const key = [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(":");
    if (!this.#files.has(key)) {
      const sha = createHash("sha256");
      for await (const block of createReadStream(file)) sha.update(block);
      this.#files.set(key,sha.digest("hex"));
    }
    return this.#files.get(key);
  }

  async stage(id, label, inputs, file, produce, validate) {
    this.progress = undefined;
    this.currentStage = label;
    const start = Date.now();
    const signature = fingerprint({inputs,recipe:String(produce),validation:String(validate)});
    const old = this.#entries[id];
    let reused = false;
    if (!this.force && old?.signature === signature && old.file === basename(file)) {
      try { reused = old.sha256 === await this.hash(file); } catch { /* Missing output. */ }
    }
    if (!reused) {
      if (id.startsWith("composition-segment-")) this.log("🔎 Cache "+label+": "+(this.force?"reprocessamento forçado":!old?"sem entrada anterior":old.file!==basename(file)?"caminho alterado":old.signature!==signature?"assinatura de entrada alterada":"arquivo ausente ou hash diferente"));
      const tmp = file + ".building" + extname(file);
      const pending = this.path + ".tmp";
      try {
        rmSync(tmp,{force:true});
        await produce(tmp);
        if (!statSync(tmp).size) throw Error(label+" gerou um arquivo vazio.");
        await validate(tmp,label);
        const sha256 = await this.hash(tmp);
        const entry = {signature,sha256,file:basename(file),ms:Date.now()-start,completedAt:new Date().toISOString()};
        const entries = {...this.#entries,[id]:entry};
        writeFileSync(pending,JSON.stringify({version:1,entries},null,2));
        // Commit after each successful step. If interrupted between renames,
        // the previous manifest cannot match a different output hash.
        renameSync(tmp,file);
        renameSync(pending,this.path);
        this.#entries = entries;
      } finally {
        rmSync(tmp,{force:true});
        rmSync(pending,{force:true});
      }
    }
    const ms = Date.now()-start;
    const status = reused ? "♻️ Reutilizado" : "✅ Gerado";
    this.log(status+" · "+label+" ("+ms+" ms)");
    this.progress = undefined;
    this.currentStage = null;
    this.stages.push({label:status+" · "+label,ms,reused});
    return this.#entries[id].sha256;
  }

  summary() {
    const hits = this.stages.filter(s=>s.reused).length;
    const text = hits+" etapa(s) reutilizada(s) e "+(this.stages.length-hits)+" executada(s).";
    this.log("📊 "+text);
    return text;
  }
}
