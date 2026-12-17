import type {SubtitleSafeArea,VideoProject} from "../src/services/videoProject";
export function safeMargins(area?:SubtitleSafeArea):Required<Omit<SubtitleSafeArea,"preset">>;
export function captionRows(cue:NonNullable<VideoProject["correctedSubtitles"]>[number],area:SubtitleSafeArea):
  {parts:[number,string][];x:number;y:number;size:number;secondary:boolean}[];
