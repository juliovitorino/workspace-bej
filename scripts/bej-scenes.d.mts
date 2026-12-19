export type Scene={offset:number;seconds:number;hold:boolean};
type Point={index:number;at:number;seconds:number};
type Range={start:number;end:number};
export function sceneFields(item:unknown):{scene?:Scene};
export function scenePlan(items?:{timelineEnabled?:boolean;startSeconds:number;scene?:Scene}[]):Point[];
export function sceneTime(t:number,removed:Range[],scenes:Point[]):number;
export function sceneMarks(marks:Range[],removed:Range[],scenes:Point[]):Range[];
