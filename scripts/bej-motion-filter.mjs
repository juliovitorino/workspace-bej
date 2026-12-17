import {fades} from "./bej-motion.mjs";

// Inverse mapping keeps the output rectangle and timestamps constant at any source FPS.
export function motionFilter(item,camera=false){
 const {effects:e,startSeconds:start,durationSeconds:d}=item;
 if(!e)return "";
 const end=start+d;
 const enabled="gte(t,"+start+")*lt(t,"+end+")";
 const mix=(a,b=a)=>a===b?String(a):"("+a+"+("+b+"-"+a+")*ld(0))";
 const z=mix(e.startScale??100,e.endScale);
 const x=mix(e.x??50,e.endX),y=mix(e.y??50,e.endY);
 let filter="";
 if(z!=="100"){
  const p="clip((T-"+start+")/"+d+",0,1)";
  const progress=e.smooth===false?p:"("+p+"*"+p+"*(3-2*"+p+"))";
  const setup="st(0,"+progress+");st(1,100/"+z+");"+
   "st(2,X*ld(1)+W*"+x+"/100*(1-ld(1)));st(3,Y*ld(1)+H*"+y+"/100*(1-ld(1)));";
  const channel=(name,bg)=>"'"+setup+"if(between(ld(2),0,W-1)*between(ld(3),0,H-1),"+name+"(ld(2),ld(3)),"+bg+")'";
  filter=",geq=lum="+channel("lum",16)+":cb="+channel("cb",128)+":cr="+channel("cr",128)+
   (camera?"":":a="+channel("alpha",0))+":enable='"+enabled+"'";
 }
 if(!camera){
  const [a,b]=fades(item);
  if(a)filter+=",fade=t=in:st="+start+":d="+a+":alpha=1";
  if(b)filter+=",fade=t=out:st="+(end-b)+":d="+b+":alpha=1";
 }
 return filter;
}
