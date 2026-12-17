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
.bej-final .fc-strip small{border-left:1px solid #647990;padding-left:5px;font:11px/22px monospace;color:#adc1dd}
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
`;
