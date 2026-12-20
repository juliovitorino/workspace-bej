import {useId, type ReactNode} from "react";

// Approximate the exporter's pure-green key without reading cross-origin video pixels.
export function GreenKey({enabled,children}:{enabled?:boolean;children:ReactNode}){
  const id="bejKey"+useId().replace(/:/g,"");
  return <>
    {enabled&&<svg width="0" height="0" aria-hidden="true" style={{position:"absolute"}}>
      <defs><filter id={id} colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  3 -4 3 0 2.7"/>
        <feComposite in="SourceGraphic" operator="in"/>
      </filter></defs>
    </svg>}
    <div style={{position:"absolute",inset:0,filter:enabled?"url(#"+id+")":undefined}}>{children}</div>
  </>;
}
