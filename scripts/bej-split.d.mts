import type {VideoImageOverlay} from "../src/services/videoProject";
type Panel={left:number;top:number;width:number;height:number};
type Pair={back:number;front:number;half:number;first:boolean;rear:Panel;face:Panel;mask?:string};
export function splitPair(items:VideoImageOverlay[],horizontal:boolean,time:number):Pair|undefined;
export function splitWindows(items:VideoImageOverlay[],horizontal:boolean):(Pair & {start:number;end:number})[];
export function splitFilter(panel:Panel,horizontal:boolean,fx:string,pair?:Pair):string;
