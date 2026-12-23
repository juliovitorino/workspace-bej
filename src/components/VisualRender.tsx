import {pendingReview,effectWarning} from "../../scripts/bej-mask-review.mjs";
import {scenePlan,sceneMarks,sceneTime} from "../../scripts/bej-scenes.mjs";
import {useEditingTake} from "../features/recording/useEditingTake";
import {useEffect,useRef,useState} from "react";
import {transitionPlan} from "../../scripts/bej-transitions.mjs";
import {projectFinalMarks,union} from "../../scripts/bej-silence-plan.mjs";
import {simulationPlan,type buildTracks,type TrackProject} from "./projectTracks";

type Props={
  project:TrackProject;model:ReturnType<typeof buildTracks>;duration:number;source:string;
  intentionId:string;studio:string;clock:(seconds:number)=>string;
  checking:boolean;checkError:string;close:()=>void;
};
type Result={
  youtube:{file:string;seconds:number;cutCount:number};summary:string;
  timings:{total:string;stages:{label:string;duration:string}[]};
};
type Progress={current?:string;stages:string[];
  media?:{pass?:string;seconds:number;total:number;percent:number;speed:string}};

export function VisualRender({project,model,duration,source,intentionId,studio,clock,checking,checkError,close}:Props){
  const editingTake=useEditingTake(intentionId);
  const dialog=useRef<HTMLDialogElement>(null);
  const [job,setJob]=useState("");
  const [seconds,setSeconds]=useState(0);
  const [progress,setProgress]=useState<Progress>({stages:[]});
  const [result,setResult]=useState<Result>();
  const [error,setError]=useState("");
  const running=checking||!!job;
  const media=job?progress.media:undefined;
  useEffect(()=>{
    const node=dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  useEffect(()=>{
    if(!job)return;
    const started=Date.now();
    const controller=new AbortController();
    let polling=false;
    const timer=window.setInterval(async()=>{
      setSeconds((Date.now()-started)/1000);
      if(polling)return;
      polling=true;
      try{
        const response=await fetch(studio+"/visual-progress?job="+job,{signal:controller.signal,cache:"no-store"});
        const data=await response.json();
        if(data.active&&!controller.signal.aborted)setProgress(data);
      }catch{ /* A missed status update does not interrupt the render request. */ }
      finally{polling=false;}
    },800);
    return ()=>{window.clearInterval(timer);controller.abort();};
  },[job,studio]);

  const {correctedSubtitles:cues=[],finalManualCuts:legacy=[],approved,finalMarks}=project;
  // First project the recording marks, then merge with cuts already in edited time.
  const before=simulationPlan(model,duration,true,!project.skipSilenceCuts);
  const scenes=scenePlan(project.imageOverlays);
  const length=before.remaining+scenes.reduce((sum,s)=>sum+s.seconds,0);
  const projected=scenes.length?sceneMarks(finalMarks?.intervals??[],before.ranges,scenes):projectFinalMarks(finalMarks?.intervals??[],before.ranges,duration);
  const cuts=union([...projected,...legacy.map(c=>({start:c.startSeconds,end:c.endSeconds}))],length);
  const anchors=model.items.flatMap(b=>b.pause&&b.decision?.transition?
    (b.parts??[]).map(p=>({start:p.start,transition:b.decision?.transition})):[]);
  const plan=transitionPlan(length,[],cuts,[...anchors,...(finalMarks?.intervals??[])].map(a=>({...a,start:sceneTime(a.start,before.ranges,scenes)})),project.edgeFades);
  const estimate=plan.length;
  const shown=cues.filter(c=>c.visible!==false);
  const highlighted=shown.filter(c=>c.wordHighlight==="proportional").length;
  const chunks=shown.filter(c=>c.wordHighlight&&c.chunkBreaks).length;
  const invalid=cues.findIndex(c=>!c.text.trim()||c.end>duration+.15);
  const problem=checkError||
    (scenes.some((s,i)=>i>0&&s.at===scenes[i-1].at)?"Escolha pontos diferentes para inserir as cenas comentadas.":"")||
    (plan.effects.length>100?"Máximo de 100 transições por produção.":"")||
    (invalid>=0?"Confira o texto e o intervalo da legenda "+(invalid+1)+".":"")||
    (finalMarks&&finalMarks.source!==source?"As marcas de corte final pertencem a outra gravação.":"")||
    (!project.skipSilenceCuts&&model.stats?.pending.length?"Resolva as decisões de silêncio incompatíveis no rolo.":"")||
    (estimate<.001?"Os cortes removeriam o vídeo inteiro. Revise os intervalos.":"");
  const warnings=(project.visualEffects??[]).flatMap((clip,index)=>{
    const issues=effectWarning(clip);
    if(!issues.length)return [];
    const gaps=pendingReview(clip)?clip.review?.gaps??[]:[];
    return [{index,clip,issues,gaps}];
  });
  async function generate(){
    if(running||problem)return;
    const id=crypto.randomUUID();
    setJob(id);setError("");setProgress({stages:[]});setSeconds(0);
    try{
      const response=await fetch(studio+"/render-visual",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({job:id,intentionId,editorSource:source,cues,approved,edgeFades:project.edgeFades,finalMarks,finalManualCuts:legacy,
          script:project.script??"",timelineCuts:project.timelineCuts,usagePattern:project.usagePattern,
          usagePatternStart:project.usagePatternStart,usagePatternDuration:project.usagePatternDuration,
          visualEffects:project.visualEffects,transitionClips:project.transitionClips,zoomClips:project.zoomClips,imageOverlays:project.imageOverlays?.filter(i=>i.timelineEnabled!==false),textOverlays:project.textOverlays,questionBoxes:project.questionBoxes??[],subtitleSafeArea:project.subtitleSafeArea,
          silenceSettings:project.silenceSettings,silenceReview:project.silenceReview,skipSilenceCuts:!!project.skipSilenceCuts})});
      if(response.status===413)throw Error("A configuração supera o limite de 1 MB do Studio.");
      const data=await response.json();
      if(!response.ok||!data.ok||!data.youtube?.file)throw Error(data.error||"Reinicie o servidor local do Studio e tente novamente.");
      editingTake.recordEdit();
      setResult(data);
    }catch(cause){
      setError(cause instanceof TypeError?"Sem conexão com o Studio local. Confira o terminal antes de tentar novamente.":
        cause instanceof Error?cause.message:"Falha ao gerar o vídeo.");
    }finally{setJob("");}
  }
  return <dialog ref={dialog} className="fc-render" aria-label="Geração do vídeo final"
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!running)close();}}>
    <h2>{result?"Vídeo final gerado":checking?"Analisando silêncios…":job?"Gerando vídeo final…":"Gerar vídeo final"}</h2>
    {!running&&!result&&editingTake.picker}
    {editingTake.warning&&<p role="alert">{editingTake.warning}</p>}
    {result?<div role="status">
      <p>Duração do vídeo <strong>{clock(result.youtube.seconds)}</strong></p>
      <p>Tempo de processamento · {result.timings.total}</p>
      <p>{warnings.length?"Confira as regiões sinalizadas no MP4 antes de publicar.":"Arquivo gerado."}</p>
      <code>{result.youtube.file}</code>
      <p>{result.summary}</p>
      <details><summary>Etapas concluídas</summary>
        {result.timings.stages.map((s,i)=><p key={i}>{s.label} · {s.duration}</p>)}
      </details>
    </div>:running?<div role="status">
      <progress aria-label="Progresso da etapa atual" max={100} value={media?.percent}/>
      {job&&<><p>{progress.current||"Verificando a produção"} · {clock(seconds).slice(0,8)}</p>
        {media&&<p>{media.pass&&<>{media.pass} · </>}Vídeo processado {clock(media.seconds)} de {clock(media.total)} <strong>({media.percent.toFixed(1).replace(".",",")}%)</strong>
          {media.speed&&<> · Velocidade {media.speed}</>}</p>}
        {progress.stages.map((label,i)=><div key={i}>{label}</div>)}</>}
      <p>Mantenha o Studio e esta janela abertos.</p>
    </div>:<>
      {problem?<p role="alert">{problem}</p>:<>
        {!!warnings.length&&<section role="alert" style={{background:"#381d20",color:"#ffe1cb",border:"2px solid #ed9959",padding:10,borderRadius:8}}>
          <strong>Confira a cobertura antes de publicar</strong>
          {warnings.map(({index,clip,issues,gaps})=><div key={index} style={{marginTop:6}}>
            <b>Efeito {index+1} · {clock(clip.startSeconds)} – {clock(clip.startSeconds+clip.durationSeconds)}</b>
            <div>{issues.join(" · ")}</div>
            {gaps.map(g=><div key={g.start}>Sem acompanhamento confirmado · {clock(clip.startSeconds+g.start)} – {clock(clip.startSeconds+g.end)}</div>)}
          </div>)}
          <small>Volte ao editor para conferir os trechos ou gere uma cópia para revisão. A geração não marca os efeitos como revisados.</small>
        </section>}
        {!!project.visualEffects?.length&&<p>Efeitos visuais · {project.visualEffects.length} · Incluídos mesmo com a simulação desligada.</p>}
        {!!project.transitionClips?.length&&<p>Transições livres · {project.transitionClips.length} · Incluídas mesmo com a simulação desligada.</p>}
        {!!plan.effects.length&&<p>Transições na cópia final · {plan.effects.length} · Duração limitada pelo espaço entre emendas.</p>}
        {!!scenes.length&&<p>Cenas comentadas · {scenes.length} · +{clock(scenes.reduce((n,s)=>n+s.seconds,0))}</p>}
        <p>Duração estimada <strong>{clock(estimate)}</strong></p>
        <p>{shown.length} legendas{shown.length<cues.length&&" visíveis · "+(cues.length-shown.length)+" ocultas"} · {project.imageOverlays?.filter(i=>i.timelineEnabled!==false).length??0} B-rolls · {project.zoomClips?.length??0} zooms · {project.textOverlays?.length??0} frases</p>
        {highlighted>0&&<p>Legendas com destaque sincronizado no MP4 · {highlighted} de {shown.length} · {highlighted-chunks} por palavra · {chunks} por chunks · Tempos proporcionais</p>}
        <p>Cortes manuais · {(project.timelineCuts?.length??0)+approved.length}　 Marcas finais · {finalMarks?.intervals.length??0}</p>
        <p>Supressão de silêncios · {project.skipSilenceCuts?"desativada":clock(model.stats?.saved??0)}</p>
        {!!legacy.length&&<p>Inclui {legacy.length} corte(s) do MP4 editado, fora da simulação do rolo original.</p>}
        {model.notes.some(n=>n.startsWith("Corte sem aprovação"))&&<p>Os cortes personalizados sem aprovação nesta sessão ficam de fora.</p>}
        <p>O MP4 usa as edições atuais, mesmo sem exportar o JSON. Os botões de simulação, as guias e o modo de prévia não alteram a geração.</p>
        <code>videos/{intentionId}/output/pilula-liberada-youtube.mp4</code>
        {error&&<p role="alert">{error}</p>}
      </>}
    </>}
    {!running&&<footer>
      <button onClick={close}>Voltar ao editor</button>
      {!result&&!problem&&<button className="fc-primary" onClick={generate}>{error?"Tentar novamente":warnings.length?"Gerar para revisão":"Confirmar geração"}</button>}
    </footer>}
  </dialog>;
}
