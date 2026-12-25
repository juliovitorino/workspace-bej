export const editorStyles=`
dialog.bej-final{width:100vw;height:100dvh;max-width:none;max-height:none;box-sizing:border-box;border:0;background:#101722;color:#eaf1ff;font:14px/1.4 system-ui;padding:14px 20px;margin:0;color-scheme:dark}
.bej-final[open]{display:flex;flex-direction:column;gap:10px;overflow:auto}
.bej-final *{box-sizing:border-box}
.bej-final header,.bej-final footer,.bej-final .fc-bar,.bej-final .fc-item{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.bej-final header,.bej-final footer{gap:12px}
.bej-final strong{font-size:16px}
.bej-final span{flex:1;color:#b9cae1;font-size:13px;overflow-wrap:anywhere}
.bej-final button{padding:7px 11px;background:#213049;border:1px solid #354861;border-radius:7px;color:#eaf1ff;font:600 13px system-ui;cursor:pointer;white-space:nowrap}
.bej-final button:hover{border-color:#71d5d2}
.bej-final button:disabled{opacity:.45;cursor:default}
.bej-final button[aria-pressed=true],.bej-final .fc-primary{background:#62ded0;color:#062e32}
.bej-final .fc-delete{color:#ffadb4}
.bej-final output{font:14px monospace;color:#80e8d6;margin:0 8px}
.bej-final .fc-view{flex:1;display:grid;grid-template-columns:1fr 300px;grid-template-rows:100%;min-height:180px;background:#070c14;border-radius:12px;overflow:hidden}
.bej-final video{width:100%;height:100%;object-fit:contain;min-width:0;cursor:pointer}
.bej-final aside{padding:14px;background:#192537;overflow:auto}
.bej-final aside p{color:#b9cae1;font-size:13px}
.bej-final .fc-item{margin:5px 0}
.bej-final .fc-item button{font:12px monospace;padding:6px}
.bej-final .fc-scroll{flex:none;overflow-x:auto;background:#192537;border-radius:6px}
.bej-final .fc-strip{position:relative;height:150px;overflow:hidden;touch-action:none;user-select:none;cursor:crosshair}
.bej-final .fc-strip>*{position:absolute;pointer-events:none}
.bej-final .fc-strip small,.bej-final .fc-ruler small{border-left:1px solid #647990;padding-left:5px;font:11px/22px monospace;color:#adc1dd}
.bej-final .fc-strip img{width:84px;height:64px;top:24px;object-fit:cover;background:#080e18}
.bej-final canvas{bottom:0}
.bej-final .fc-strip i,.bej-final .fc-selection,.bej-final .fc-cut{top:24px;bottom:0}
.bej-final .fc-selection{border:2px solid #ffcf67;background:#ffc63b26}
.bej-final .fc-strip i{width:2px;background:#e8efff}
.bej-final .fc-cut{background:repeating-linear-gradient(130deg,#872941aa 0 6px,#661831aa 6px 12px);border-block:2px solid #ff6177}
.bej-final .fc-cut button{position:absolute;pointer-events:auto;top:0;bottom:0;padding:0;width:10px;min-width:0;cursor:ew-resize;background:#ff6177;border:0;touch-action:none}
.bej-final .fc-cut button:first-child{left:-5px}
.bej-final .fc-cut button:last-child{right:-5px}
.bej-final .fc-strip .fc-head{top:0;background:#79fff1;box-shadow:0 0 3px #011}
.bej-final .fc-head:before{content:"";position:absolute;left:-6px;border:7px solid transparent;border-top:12px solid #79fff1}
@media(max-width:760px){.bej-final .fc-view{grid-template-columns:1fr 35%}.bej-final aside{padding:6px}.bej-final button{padding:5px}}
.bej-final .fc-view.fc-project{grid-template-columns:minmax(200px,23%) minmax(0,1fr) minmax(200px,21%);min-height:240px}
.bej-final .fc-project aside{overflow-wrap:anywhere;scrollbar-width:thin}
.bej-final .fc-project input,.bej-final .fc-project select{display:block;width:100%;background:#101722;color:#eaf1ff;padding:7px;border:1px solid #435470;border-radius:6px;margin:7px 0}
.bej-final .fc-entry-row[data-off] .fc-entry{border:1px dashed #71829a}
.bej-final .fc-entry-row[data-off] small{color:#66dfcf}
.bej-final .fc-entry-row{display:flex;align-items:center;gap:5px}
.bej-final .fc-entry{display:block;min-width:0;width:100%;white-space:normal;text-align:left;border-left:4px solid;margin:5px 0;overflow-wrap:anywhere}
.bej-final .fc-entry small{display:block;color:#b9cae1;margin-bottom:3px}
.bej-final .fc-entry[aria-current=true]{background:#344d68;outline:1px solid #80e8d6}
.bej-final .fc-picture img{width:100%;max-height:140px;object-fit:contain}
.bej-final .fc-picture[data-missing]:after{content:"Imagem local indisponível";color:#ffadad}
.bej-final .fc-stack{display:grid;grid-template-columns:100px minmax(0,1fr);flex:none;max-height:40dvh;overflow-y:auto;align-items:start}
.bej-final .fc-stack>.fc-scroll,.bej-final .fc-ruler{grid-area:1/2;min-width:0}
.bej-final .fc-ruler{position:sticky;top:0;z-index:10;overflow:hidden;background:#192537;box-shadow:inset 0 -1px #647990;cursor:crosshair;touch-action:none;user-select:none}
.bej-final .fc-ruler>*{position:absolute;top:0;pointer-events:none;white-space:nowrap}
.bej-final .fc-ruler .fc-head{bottom:0;width:2px;background:#79fff1}
.bej-final .fc-ruler-corner{display:block;position:sticky;top:0;z-index:1;background:#101722}
.bej-final .fc-labels{position:relative;background:#101722}
.bej-final .fc-labels div{position:absolute;font:600 12px/29px system-ui}
.bej-final .fc-labels button{display:inline-grid;place-items:center;vertical-align:middle;padding:2px;margin-left:6px;color:#ffaaaa}
.bej-final .fc-strip .fc-draw{pointer-events:auto;background:#ff696929;border:1px dashed #ff8787;cursor:crosshair;left:0;right:0;z-index:2}
.bej-final .fc-strip .fc-mark{height:25px;background:#fa555588;border-inline:2px solid #ffcece;z-index:3}
.bej-final .fc-labels button[aria-pressed=false]{color:inherit}
.bej-final .fc-strip .fc-draw[data-kind=cue]{background:#f4cf7229;border-color:#f4cf72}
.bej-final .fc-strip .fc-mark[data-kind=cue]{background:#f4cf7299;border-color:#ffedb7}
.bej-final .fc-strip .fc-block[data-final]{border-inline:2px solid #ffd6d6}
.bej-final .fc-wave{top:90px;height:58px;width:100%}
.bej-final .fc-wave canvas{position:absolute}
.bej-final .fc-line{width:100%;border-top:1px solid #31435a}
.bej-final .fc-strip .fc-block{display:flex;align-items:center;gap:4px;pointer-events:auto;height:25px;min-width:0;overflow:hidden;color:#0d1c2e;border:0;border-right:1px solid #192537;border-radius:4px;padding:0;font:600 12px/25px system-ui;text-indent:3px}
.bej-final .fc-strip .fc-block img{position:static;width:38px;height:25px;flex:none;object-fit:contain}
.bej-final .fc-block:hover,.bej-final .fc-block[aria-current=true]{outline:2px solid white;z-index:1;filter:brightness(1.12)}
.bej-final .fc-stack .fc-head{z-index:2}
@media(max-width:760px){.bej-final .fc-view.fc-project{grid-template-columns:1fr 1fr;grid-template-rows:220px 175px;min-height:395px}.bej-final .fc-project .fc-screen{grid-area:1/1/2/3}.bej-final .fc-stack{grid-template-columns:96px 1fr}}
@media(min-width:761px) and (max-height:800px){.bej-final .fc-stack{max-height:46dvh}.bej-final .fc-view.fc-project{min-height:185px}.bej-final:has(.fc-stack)[open]{gap:6px;padding-block:8px}}

.bej-final .fc-modes{display:flex;gap:5px;margin-left:auto}
.bej-final .fc-screen{min-width:0;min-height:0;outline:none}
.bej-final .fc-screen .fc-monitor{height:100%}
.bej-final .fc-screen[data-expanded=true]{position:fixed;inset:0;z-index:10;width:100vw;height:100dvh;background:#000;grid-area:auto}
.bej-final .fc-floating{position:absolute;bottom:max(20px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:14px;padding:10px 14px;background:#080f1dea;border:1px solid #46546a;border-radius:14px;color:white;font:14px/1.5 monospace;white-space:nowrap;transition:opacity .18s}
.bej-final .fc-floating div div+div{color:#80e8d6}
.bej-final .fc-floating[data-visible=false]{opacity:0;pointer-events:none}
@media(max-width:530px){.bej-final .fc-floating{gap:5px;padding:6px;font-size:11px;flex-wrap:wrap;justify-content:center;width:95%}}
.bej-final .fc-monitor{position:relative;min-width:0;min-height:0;overflow:hidden;cursor:pointer}
.bej-final .fc-stage{position:absolute;left:50%;top:50%;background:black;overflow:hidden;pointer-events:none;font:bold 52px/1.15 Arial,sans-serif;color:white;text-align:center;white-space:pre}
.bej-final .fc-presenter,.bej-final .fc-stage .fc-overlay{position:absolute;max-width:none;max-height:none;border-radius:0}
.bej-final .fc-presenter video{display:block;max-height:none;border-radius:0}
.bej-final .fc-presenter[data-split=true] video{object-fit:cover}
.bej-final .fc-ass{position:absolute;left:0;top:0;width:1080px;height:1920px;transform-origin:0 0}
.bej-final .fc-caption,.bej-final .fc-pattern,.bej-final .fc-banner{position:absolute;left:50%;width:max-content;paint-order:stroke fill}
.bej-final .fc-caption > span{font:inherit;color:inherit;overflow-wrap:normal}
.bej-final .fc-pattern{top:160px;transform:translateX(-50%);background:#1b1b1b;font-size:48px;padding:3px}
.bej-final .fc-banner{padding:12px;transform:translate(-50%,-50%);line-height:1.35}
.bej-final .fc-guides{position:absolute;inset:12% 12% auto 10%;border:5px dashed #67ffdc;box-shadow:0 0 0 2000px #00101c44}
.bej-final .fc-media-error{position:absolute;top:2%;left:4%;right:4%;white-space:normal;overflow-wrap:anywhere;background:#752938;font-size:45px;z-index:2}
.bej-final .fc-strip .fc-block:is([data-broll],[data-cue],[data-final],[data-pattern],[data-phrase]){cursor:grab;touch-action:none;container-type:inline-size}
.bej-final .fc-block[data-broll] img{pointer-events:none}
.bej-final .fc-block:is([data-broll],[data-cue],[data-final],[data-pattern],[data-phrase]):active{cursor:grabbing}
.bej-final .fc-block [data-grip]{position:absolute;top:0;bottom:0;width:min(9px,25%);cursor:ew-resize;background:#10385a77;border-inline:1px solid #e4f5ff}
.bej-final .fc-block [data-grip=start]{left:0}
.bej-final .fc-block [data-grip=end]{right:0}
.bej-final .fc-asset{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:12px;color:#b9cae1}
.bej-final .fc-asset img{width:55px;height:40px;object-fit:contain}
.bej-final .fc-properties{display:grid;gap:8px;margin-bottom:12px}
.bej-final .fc-properties label{display:block;font-size:13px;color:#d2def0}
.bej-final .fc-properties input,.bej-final .fc-properties select{margin:3px 0 0;accent-color:#62ded0}
.bej-final .fc-properties input[type=text]{font:14px monospace}
.bej-final .fc-properties input[type=checkbox]{display:inline-block;width:auto}
.bej-final .fc-properties input[type=range]{padding:0;cursor:ew-resize}
.bej-final .fc-properties input:focus-visible,.bej-final .fc-properties select:focus-visible{outline:2px solid #62ded0}
.bej-final .fc-cue{margin-top:8px;grid-template-columns:minmax(0,1fr)}
.bej-final .fc-cue textarea{width:100%;display:block;font:14px/1.4 system-ui;resize:vertical;background:#101722;color:#fff;padding:6px;border:1px solid #435470;border-radius:6px}
.bej-final .fc-cue input[type=color]{padding:2px;height:34px}
.bej-final .fc-cue small{color:#f4cf72}
.bej-final .fc-tools{display:flex;gap:4px;flex-wrap:wrap}
.bej-final .fc-cue button{font-size:12px;padding:6px;white-space:normal;overflow-wrap:anywhere}
.bej-final .fc-tools button{flex:auto}
.bej-final .fc-options:has(.fc-media-option){max-height:min(42vh,330px);grid-template-columns:minmax(0,1fr)}
.bej-final .fc-media-option{display:grid;grid-template-columns:68px minmax(0,1fr);gap:8px;align-items:center;text-align:left}
.bej-final .fc-media-option small{display:block;color:#c6d6e9;margin-top:3px;font-size:11px}
.bej-final .fc-media-option strong{color:#66dfcf}
.bej-final .fc-thumb{display:grid;place-items:center;width:68px;height:62px;background:#080f19;border-radius:5px;text-align:center}
.bej-final .fc-thumb :is(img,video){width:68px;height:62px;object-fit:contain;pointer-events:none}
@media (hover:hover) and (min-width:800px){
  .bej-final .fc-thumb:hover :is(img,video){position:fixed;z-index:100;left:50%;top:50%;transform:translate(-50%,-50%);width:min(38vw,420px);height:min(70vh,480px);background:#080f19;border:1px solid #71829a;border-radius:10px;box-shadow:0 12px 40px #0009}
}
.bej-final .fc-options{display:grid;gap:5px;font-size:12px;max-height:175px;overflow:auto}

.bej-final .fc-cue-summary{font-size:12px;line-height:1.55;color:#d2def0}
.bej-final .fc-cue-summary strong{font-size:13px;color:#f4cf72}
.bej-final .fc-cue-summary b{display:inline-block;margin-left:5px;border:1px solid #fff;border-radius:3px;width:12px;height:12px}
.bej-final .fc-project aside[aria-label="Propriedades"]{padding:8px;scroll-padding-top:50px}
.bej-final .fc-property-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;position:sticky;top:-8px;z-index:3;background:#192537;padding:8px 0;margin:-8px 0 6px;border-bottom:1px solid #364761}
.bej-final .fc-property-tabs button[aria-pressed=true]{background:#63ded0;color:#102537;border-color:#63ded0}
.bej-final .fc-project .fc-cue{margin-top:0}
.bej-final .fc-cue .fc-tools button{padding:5px;font-size:12px}

.bej-final .fc-silences{font-size:13px;line-height:1.5}
.bej-final .fc-silences strong{display:block;font-size:14px}
.bej-final .fc-silences strong:last-of-type{color:#80e8d6}
.bej-final .fc-simulation{display:flex;flex-wrap:wrap;gap:6px}
.bej-final .fc-simulation button[aria-pressed=true]::before{content:"✓ "}
.bej-final .fc-sim-time{font-variant-numeric:tabular-nums;min-width:210px}
.bej-final .fc-generate{display:inline-flex;gap:7px;align-items:center;background:#86efad}
.bej-final .fc-render{box-sizing:border-box;width:min(500px,94vw);max-height:90dvh;overflow:auto;padding:22px;border:1px solid #465873;border-radius:14px;background:#121d2d;color:#eaf1ff;font:14px/1.5 system-ui}
.bej-final .fc-render::backdrop{background:#030814bc}
.bej-final .fc-render h2{font-size:20px;margin:0 0 14px}
.bej-final .fc-render strong{color:#80e8d6}
.bej-final .fc-render code{display:block;overflow-wrap:anywhere;background:#08101b;padding:10px;border-radius:6px}
.bej-final .fc-render progress{width:100%;accent-color:#62ded0}
.bej-final .fc-render footer{margin-top:20px;justify-content:flex-end}
.bej-final .fc-render [role=alert]{color:#ffbaba}
.bej-final .fc-asset .fc-lock{margin-left:auto}
.bej-final .fc-strip .fc-block[data-locked=true]{cursor:pointer}
.bej-final .fc-block[data-locked=true] svg{flex:none;margin-left:3px;pointer-events:none}
.bej-final .fc-properties input:disabled{opacity:.65;cursor:not-allowed}

.bej-final .fc-sidebar-toggle{display:none}
@media(min-width:761px){
  .bej-final .fc-property-tabs{grid-template-columns:1fr 1fr auto}
  .bej-final .fc-property-tabs button{padding-inline:4px}
  .bej-final .fc-project .fc-properties,.bej-final .fc-project .fc-properties fieldset{min-width:0}
  .bej-final .fc-project .fc-properties{grid-template-columns:minmax(0,1fr)}
  .bej-final .fc-project .fc-properties button{white-space:normal}
  .bej-final .fc-sidebar-toggle{display:grid;place-items:center;min-width:30px}
  .bej-final .fc-sidebar-toggle[aria-expanded=true]{color:#80e8d6;border-color:#63ded0}
  /* Keep the same mounted player, inspector and tracks when changing layout. */
  .bej-final[open]:has(> .fc-view[data-sidebar=expanded]){
    display:grid;grid-template-columns:minmax(160px,23%) minmax(0,1fr) minmax(200px,21%);
    grid-template-rows:auto minmax(150px,1fr) auto auto minmax(135px,40dvh) auto;
    column-gap:0;
  }
  .bej-final > .fc-view[data-sidebar=expanded]{display:contents}
  .bej-final:has(> .fc-view[data-sidebar=expanded]) > header{grid-area:1/1/2/4}
  .bej-final .fc-view[data-sidebar=expanded] > aside:first-child{grid-area:2/1/3/2}
  .bej-final .fc-view[data-sidebar=expanded] > .fc-screen:not([data-expanded=true]){grid-area:2/2/3/3;background:#070c14}
  .bej-final .fc-view[data-sidebar=expanded] > aside[aria-label="Propriedades"]{
    grid-area:2/3/-1/4;min-height:0;overscroll-behavior:contain;border-left:1px solid #364761
  }
  .bej-final .fc-view[data-sidebar=expanded] ~ :is(.fc-bar,.fc-stack,footer){
    grid-column:1/3;min-width:0;margin-right:8px
  }
  .bej-final .fc-view[data-sidebar=expanded] ~ .fc-stack{min-height:0}
}
@media(min-width:761px) and (max-width:1100px){
  .bej-final .fc-view[data-sidebar=expanded] ~ :is(.fc-bar,footer){gap:4px}
  .bej-final .fc-view[data-sidebar=expanded] ~ :is(.fc-bar,footer) button{padding:5px 6px}
  .bej-final .fc-view[data-sidebar=expanded] ~ footer [role=status]{flex-basis:100%;order:1}
}

.bej-final .fc-strip[data-crosshair] :is([data-cue],[data-cue] *){cursor:crosshair}
.bej-final .fc-strip .fc-block[data-batch],.bej-final .fc-entry[data-batch]{outline:2px solid #52ffdf;outline-offset:-2px;box-shadow:inset 0 0 0 30px #00af9c66}
.bej-final .fc-marquee{position:absolute;z-index:6;pointer-events:none;background:#55efce40;border:1px solid #52ffdf}
`;
