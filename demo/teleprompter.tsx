import {useState} from "react";
import {createRoot} from "react-dom/client";
import {TeleprompterReader} from "../src/features/teleprompter/TeleprompterReader";

const sample = `It feels like just yesterday I recorded my first video. | Parece que foi ontem que gravei meu primeiro vídeo.

I remember looking at the camera and forgetting what I wanted to say. | Lembro de olhar para a câmera e esquecer o que queria dizer.

So I took a deep breath and tried again. | Então respirei fundo e tentei de novo.

Back in the day, I used to write every word on a piece of paper. | Antigamente, eu costumava escrever cada palavra em uma folha de papel.

Now I can focus on the person on the other side of the screen. | Agora consigo me concentrar na pessoa do outro lado da tela.

What would you like to talk about today? | Sobre o que você gostaria de conversar hoje?`;

function Demo(){
  const [open,setOpen]=useState(true);
  const [text,setText]=useState(sample);
  const paragraphs=text.split(/\n+/).filter(line=>line.trim()).map((line,index)=>{
    const [original,translation]=line.split("|",2);
    return {id:String(index),text:original.trim(),translation:translation?.trim()};
  });
  return <main>
    <h1>BEJ · Teleprompter</h1>
    <label>Use uma linha por parágrafo. Para incluir a tradução, separe os idiomas com |.
      <textarea rows={9} value={text} onChange={e=>setText(e.target.value)}/>
    </label>
    <button disabled={!paragraphs.length} onClick={()=>setOpen(true)}>Abrir teleprompter</button>
    {open&&<TeleprompterReader paragraphs={paragraphs} onClose={()=>setOpen(false)}/>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<Demo/>);
