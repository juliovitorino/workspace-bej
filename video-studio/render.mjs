import {readFile,copyFile,mkdir,stat} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {resolve,basename,join} from "node:path";
import {fileURLToPath} from "node:url";
const home=resolve(fileURLToPath(new URL(".",import.meta.url)));
const root=resolve(home,"..");
const [projectArg,videoArg]=process.argv.slice(2);
if(!projectArg||!videoArg){console.error("Uso: npm run render -- projeto.json videos/previa-bej.mp4");process.exit(1);}
const project=JSON.parse(await readFile(resolve(process.cwd(),projectArg),"utf8"));
const highlights=project.highlights || [];
if(!Array.isArray(highlights)||!highlights.length)throw Error("Nenhum destaque encontrado no projeto.");
for(const h of highlights){if(typeof h.text!=="string"||!Number.isFinite(h.startSeconds)||!Number.isFinite(h.endSeconds)||h.startSeconds<0||h.endSeconds<=h.startSeconds)throw Error("Defina startSeconds/endSeconds de todos os destaques no JSON (tempos da prévia já cortada).");}
const video=resolve(process.cwd(),videoArg);
await stat(video);
const probe=spawnSync("ffprobe",["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",video],{encoding:"utf8"});
if(probe.status!==0)throw Error("ffprobe não conseguiu ler o vídeo: "+probe.stderr);
const durationSeconds=Number(probe.stdout.trim());
if(!Number.isFinite(durationSeconds)||durationSeconds<=0)throw Error("Duração inválida.");
if(highlights.some(h=>h.endSeconds>durationSeconds))throw Error("Há legendas após o fim do vídeo.");
const slug=String(project.title||project.intentionId||"video").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,75)||"video";
const outputDir=join(root,"videos");
await mkdir(outputDir,{recursive:true});
const output=join(outputDir,slug+".mp4");
try{await stat(output);throw Error("Arquivo já existe: "+output+". Renomeie ou mova antes de renderizar.");}catch(e){if(e.code!=="ENOENT")throw e;}
await mkdir(join(home,"public"),{recursive:true});
await copyFile(video,join(home,"public","source.mp4"));
const props=JSON.stringify({durationSeconds,highlights});
const cli=resolve(home,"node_modules/.bin/remotion");
const result=spawnSync(cli,["render","src/index.tsx","BEJShort",output,"--props="+props,"--codec=h264","--audio-codec=aac"],{cwd:home,stdio:"inherit"});
if(result.status!==0)process.exit(result.status||1);
console.log("Vídeo final:",output);
