# Rastreamento local de regiões

No painel **Elemento**, selecione uma pixelização ou cobertura opaca desbloqueada. O rastreamento usa OpenCV na CPU, sem enviar imagens a serviços externos.

1. Pause a gravação dentro do efeito e ajuste a região sobre o alvo na prévia.
2. Em **Rastreamento local**, escolha o algoritmo e a direção. Use **Ir ao início** para acompanhar o efeito inteiro adiante. Para começar no meio, rastreie uma direção e depois volte ao ponto inicial para rastrear a outra.
3. Clique em **Rastrear objeto**. **Interromper** cancela sem alterar o projeto. Editar a região ou trocar de efeito durante a análise também descarta o trabalho pendente.
4. Confira os tempos e escolha **Aplicar trajetória** ou **Descartar**. Somente o intervalo indicado terá seus pontos substituídos. Os losangos aparecem na fita de Efeitos ao aplicar.
5. Se perder o alvo, clique em **Aplicar trecho e corrigir**. A agulha vai para a perda. Encontre o objeto novamente, ajuste a região e clique em **Retomar rastreamento**. Verifique manualmente a cobertura no intervalo entre a perda e a retomada.
6. Confira com **Reproduzir efeito** e exporte o JSON. **Limpar trajetória** remove todos os pontos do efeito após confirmação e mantém a posição atual. Use **Desfazer** para recuperar a trajetória.

## Preparação no Windows

Execute na raiz do repositório, no PowerShell. O ambiente separado evita alterar as dependências do Whisper.

```powershell
py -3 -m venv .venv-tracking
.\.venv-tracking\Scripts\python.exe -m pip install -r scripts/requirements-tracking.txt
node --test scripts/test-bej-tracking.mjs
npm run studio
```

Depois da instalação, basta iniciar o servidor com `npm run studio`. A variável opcional `BEJ_TRACKING_PYTHON` tem prioridade sobre o ambiente detectado em `.venv-tracking`. Sem ambos, o Studio usa o Python já configurado. Apenas o rastreamento exige OpenCV. Os testes de integração também usam FFmpeg e FFprobe.

## Contrato local

Com a gravação original preparada, envie um POST JSON para `/track-object` pelo Studio. Reutilize `source` retornado por `/prepare-original-editor` e o objeto de efeito desbloqueado. Exemplo de corpo em JavaScript:

```js
const body = {intentionId, source, effect, algorithm: "CSRT", direction: "forward", from: 0};
```

CSRT é o padrão. KCF é a alternativa para movimentos com pouca variação de tamanho. O campo `from` é o tempo da agulha em segundos relativos ao efeito. A direção pode ser `forward` ou `backward`. A resposta contém os pontos em ordem crescente nos dois casos. Com `stream: true`, o servidor envia NDJSON com registros de progresso (`type`, `done`, `total`) e uma última linha com o resultado ou erro. Sem esse campo, a resposta continua sendo um objeto JSON. A seleção é percentual no quadro final com ajuste das barras de enquadramento. Use o original sem zoom, divisões, transições nem mídias sobrepostas. Esses elementos não estão gravados na prévia usada para análise.

A resposta contém `ok`, `algorithm`, `status`, `trackedFrames`, `totalFrames`, `lostAt`, `requiresReview` e `keyframes`. Os tempos estão em segundos relativos ao início do efeito. O motor mantém os extremos e simplifica os pontos com tolerância de 1 a 3 pixels na prévia. A tolerância mede apenas o erro de simplificação, sem garantir a precisão do rastreador.

- `complete` indica que o motor percorreu o trecho. Verifique a trajetória mesmo assim.
- `lost` indica uma sugestão parcial. `lostAt` marca o primeiro quadro suspeito. Não estenda o último ponto automaticamente sobre a parte restante.
- Cancelar a requisição interrompe o processo associado. Uma seleção inválida ou um erro de processamento retorna HTTP 422.

A API não grava alterações no projeto. Movimentos bruscos, desfoque e oclusões podem provocar perda ou troca de alvo. Para privacidade, use cobertura opaca com margem e confira o MP4 inteiro antes de publicar.

## Fase 2.3 — Cobertura e revisão

Ajuste a margem de 0 a 50% por lado. Ela amplia a cobertura na prévia e no MP4 sem alterar a seleção usada pelo OpenCV. As bordas do vídeo limitam a expansão, especialmente em máscaras elípticas.

Na linha do tempo, amarelo indica revisão pendente e vermelho destaca intervalos sem rastreamento confirmado. Use o botão de horário para ir ao início de uma lacuna. Corrija a posição e retome o rastreamento. Confira também o intervalo entre a perda e a retomada.

Depois de conferir toda a duração, clique em **Revisei todo o efeito**. Alterar a trajetória, a margem ou os tempos pode reabrir a revisão. O JSON guarda a margem e o estado de revisão. Projetos antigos com keyframes começam com revisão pendente e margem zero.

O editor permite gerar um MP4 para revisão mesmo com avisos. A comparação visual pode falhar com oclusões, alvos parecidos e mudanças de iluminação. Confira o arquivo final antes de publicar, inclusive nos cortes e nas entradas e saídas do alvo.
