// Shared question-box contract for the BEJ Video Studio (9:16 and 16:9).
// Presets are defaults, never a restriction on subsequent customization.
export const QUESTION_BOX_PRESETS = Object.freeze({
 instagram: Object.freeze({label:"Instagram",backgroundColor:"#FFFFFF",titleColor:"#7952B3",textColor:"#292436",borderColor:"#FFFFFF",borderWidth:0,radius:22,opacity:100,titleSize:38,textSize:50,padding:28,align:"center"}),
 bej: Object.freeze({label:"BEJ",backgroundColor:"#14243B",titleColor:"#4EC8F0",textColor:"#FFFFFF",borderColor:"#4EC8F0",borderWidth:3,radius:16,opacity:100,titleSize:32,textSize:48,padding:26,align:"center"}),
 minimal: Object.freeze({label:"Minimalista",backgroundColor:"#F4F2ED",titleColor:"#777777",textColor:"#242424",borderColor:"#F4F2ED",borderWidth:0,radius:8,opacity:100,titleSize:30,textSize:44,padding:24,align:"left"}),
 highlight: Object.freeze({label:"Destaque",backgroundColor:"#181818",titleColor:"#F6CE52",textColor:"#FFFFFF",borderColor:"#F6CE52",borderWidth:2,radius:12,opacity:100,titleSize:34,textSize:52,padding:28,align:"left"}),
 titleBand: Object.freeze({label:"Título em Faixa",backgroundColor:"#152238",titleColor:"#172033",textColor:"#FFFFFF",borderColor:"#152238",borderWidth:0,radius:14,opacity:100,titleSize:38,textSize:48,padding:24,align:"center",titleBackgroundColor:"#F5C842",titleVerticalAlign:"top",titleBandHeightPercent:25})
});
const color=/^#[0-9a-fA-F]{6}$/;
const range=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
export function createQuestionBox(preset="bej",overrides={}){
 const base=QUESTION_BOX_PRESETS[preset];
 if(!base)throw Error("Preset de caixinha desconhecido.");
 return {id:overrides.id??crypto.randomUUID(),preset,title:"PERGUNTA DO DIA",text:"",startSeconds:0,endSeconds:5,xPercent:50,yPercent:50,widthPercent:70,heightPercent:25,fadeMs:200,locked:false,...base,titleBackgroundColor:base.titleBackgroundColor??base.backgroundColor,titleVerticalAlign:base.titleVerticalAlign??"top",titleBandHeightPercent:base.titleBandHeightPercent??25,...overrides};
}
export function validateQuestionBoxes(items){
 if(!Array.isArray(items)||items.length>50)throw Error("Máximo de 50 caixinhas.");
 return items.map((v,i)=>{
  const fail=()=>{throw Error("Caixinha inválida na posição "+(i+1));};
  if(!v||!QUESTION_BOX_PRESETS[v.preset]||typeof v.id!=="string"||!v.id||
   typeof v.title!=="string"||v.title.length>160||typeof v.text!=="string"||v.text.length>2000||
   !range(v.startSeconds,0,86400)||!range(v.endSeconds,v.startSeconds+0.01,86400)||
   !range(v.xPercent,0,100)||!range(v.yPercent,0,100)||
   !range(v.widthPercent,10,100)||!range(v.heightPercent,5,100)||
   !range(v.opacity,0,100)||!range(v.radius,0,100)||!range(v.borderWidth,0,20)||
   !range(v.padding,0,100)||!range(v.titleSize,12,120)||!range(v.textSize,12,160)||
   !range(v.titleBandHeightPercent??25,10,80)||!["top","middle","bottom"].includes(v.titleVerticalAlign??"top")||!color.test(v.titleBackgroundColor??v.backgroundColor)||
   !range(v.fadeMs,0,1500)||!["left","center","right"].includes(v.align)||
   ![v.backgroundColor,v.titleColor,v.textColor,v.borderColor].every(c=>typeof c==="string"&&color.test(c))||
   typeof v.locked!=="boolean")fail();
  return {...v,titleBackgroundColor:v.titleBackgroundColor??v.backgroundColor,titleVerticalAlign:v.titleVerticalAlign??"top",titleBandHeightPercent:v.titleBandHeightPercent??25,title:v.title.trim(),text:v.text.trim()};
 });
}
export function questionBoxCanvasRect(box,width,height){
 const w=width*box.widthPercent/100,h=height*box.heightPercent/100;
 return {x:Math.max(0,Math.min(width-w,width*box.xPercent/100-w/2)),
 y:Math.max(0,Math.min(height-h,height*box.yPercent/100-h/2)),width:w,height:h};
}
