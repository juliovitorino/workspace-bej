/** Transições compartilhadas pelas Pílulas do WhatsApp e do YouTube (pt-BR → en-US). */
export const PILL_INTENTION_TRANSITIONS = [
  "E sabe como expressar essa mesma intenção em inglês? Simples:",
  "Agora, como um americano diria isso?",
  "Quer saber como dizer isso naturalmente em inglês?",
  "Em inglês, essa mesma ideia fica assim:",
  "E qual seria a forma natural de dizer isso em inglês?",
  "Agora veja como essa intenção ganha vida em inglês:",
  "Quer expressar essa ideia em inglês? Olha só:",
  "E sabe qual expressão usamos em inglês?",
  "Em inglês americano, você pode dizer:",
  "Agora vem a parte interessante. Em inglês, dizemos:",
  "Quer falar isso sem traduzir palavra por palavra? Use:",
  "É assim que você expressa essa intenção em inglês:",
  "Agora imagine essa mesma situação em inglês:",
  "E como levar essa ideia para o inglês? Assim:",
  "Guarde esta maneira natural de dizer isso:",
  "Para transmitir essa mesma mensagem em inglês, diga:",
  "E sabe como essa ideia soa em inglês americano?",
  "Se você quiser dizer isso em inglês, experimente:",
  "Agora conecte essa intenção à expressão inglesa:",
  "Em vez de traduzir cada palavra, pense nesta expressão:",
  "Olha como essa mesma intenção funciona em inglês:",
  "Quer uma maneira simples de comunicar isso em inglês?",
  "E como transformar essa intenção em inglês falado?",
  "Agora aprenda uma expressão para essa situação:",
  "Se essa é a sua intenção, em inglês você pode usar:",
  "Essa ideia também existe em inglês. Veja como:",
  "Agora vem o segredo: pense na intenção e diga:",
  "E qual expressão transmite exatamente essa ideia?",
  "Quando essa situação acontecer, lembre-se desta expressão:",
  "Não pense nas palavras isoladas. Pense na intenção e diga:"
] as const;

let previousTransitionIndex: number | null = null;

/** Evita repetição consecutiva inclusive quando os botões são alternados. */
export function nextPillIntentionTransition(): string {
  const count = PILL_INTENTION_TRANSITIONS.length;
  const random = Math.floor(Math.random() * (count - (previousTransitionIndex === null ? 0 : 1)));
  const index = previousTransitionIndex !== null && random >= previousTransitionIndex ? random + 1 : random;
  previousTransitionIndex = index;
  return PILL_INTENTION_TRANSITIONS[index];
}
