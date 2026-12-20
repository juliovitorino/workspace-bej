import {existsSync,readFileSync,statSync} from "node:fs";
import {join} from "node:path";

// Read-only recovery: the review player and its proxy are not required.
export function editorCaptions(paths,info){
 const read=file=>JSON.parse(readFileSync(file,"utf8"));
 let invalid=false;
 if(existsSync(paths.reviewState)){
  try{
   const state=read(paths.reviewState);
   const input=statSync(paths.input);
   if(state.sourceHash?state.sourceHash!==info.source:
     (state.inputSize!==undefined&&state.inputSize!==input.size)||(state.inputMtime!==undefined&&state.inputMtime!==input.mtimeMs))
    return {warning:"A revisão pertence a outra gravação. As legendas no disco foram preservadas."};
  }catch{return {warning:"Não foi possível confirmar a gravação da revisão. Confira as legendas no disco."};}
 }
 for(const [file,label] of [[paths.draftFile,"rascunho"],[paths.correctionsFile,"correções"],
   [paths.cuesFile,"revisão"],[join(paths.work,".bej-original-cues.json"),"transcrição original"],[join(paths.work,".bej-transcricao-original.json"),"transcrição original"]]){
  if(!existsSync(file))continue;
  try{
   const data=read(file);
   if(data?.sourceHash&&data.sourceHash!==info.source){invalid=true;continue;}
   const cues=Array.isArray(data)?data:data?.cues;
   if(Array.isArray(cues)&&!cues.length)continue;
   if(Array.isArray(cues)&&cues.length<=10000&&cues.every(c=>c&&Number.isFinite(c.start)&&c.start>=0&&
     Number.isFinite(c.end)&&c.end>c.start&&c.end<=info.duration+.15&&typeof c.text==="string"&&c.text.trim()))
     return {cues,label};
  }catch{/* Try the next saved source without touching any files. */}
  invalid=true;
 }
 return invalid?{warning:"Legendas locais inválidas ou fora da duração da gravação. Arquivos preservados."}:undefined;
}

