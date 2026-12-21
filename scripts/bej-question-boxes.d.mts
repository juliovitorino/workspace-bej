export type QuestionBoxPreset = "instagram" | "bej" | "minimal" | "highlight" | "titleBand";
export interface QuestionBoxPresetStyle {
  label:string;
  backgroundColor:string;
  titleColor:string;
  textColor:string;
  borderColor:string;
  borderWidth:number;
  radius:number;
  opacity:number;
  titleSize:number;
  textSize:number;
  padding:number;
  align:"left"|"center"|"right";
  titleBackgroundColor?:string;
  titleVerticalAlign?:"top"|"middle"|"bottom";
  titleBandHeightPercent?:number;
}
export const QUESTION_BOX_PRESETS: Readonly<Record<QuestionBoxPreset,Readonly<QuestionBoxPresetStyle>>>;
export interface QuestionBox extends QuestionBoxPresetStyle {
  id:string;
  preset:QuestionBoxPreset;
  title:string;
  text:string;
  startSeconds:number;
  endSeconds:number;
  xPercent:number;
  yPercent:number;
  widthPercent:number;
  heightPercent:number;
  fadeMs:number;
  locked:boolean;
}
export function createQuestionBox(preset?:QuestionBoxPreset,overrides?:Partial<QuestionBox>):QuestionBox;
export function validateQuestionBoxes(items:unknown):QuestionBox[];
export function questionBoxCanvasRect(box:QuestionBox,width:number,height:number):{x:number;y:number;width:number;height:number};
