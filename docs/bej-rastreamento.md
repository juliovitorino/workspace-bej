# Rastreamento local de regiões

A fase 2.1 fornece uma API para sugerir Keyframes de uma região de pixelização ou cobertura opaca na gravação original. O motor usa CPU e não envia imagens para serviços externos. A integração com o painel do Studio fica para a fase 2.2.

## Preparação no Windows

Execute na raiz do repositório, no PowerShell. O ambiente separado evita alterar as dependências do Whisper.

```powershell
py -3 -m venv .venv-tracking
.\.venv-tracking\Scripts\python.exe -m pip install -r scripts/requirements-tracking.txt
$env:BEJ_TRACKING_PYTHON = (Resolve-Path .\.venv-tracking\Scripts\python.exe).Path
node --test scripts/test-bej-tracking.mjs
npm run studio
```

A variável vale para o terminal atual. Em outros sistemas, use o caminho absoluto de `.venv-tracking/bin/python`. Sem essa variável, o Studio usa o Python já configurado. Apenas o rastreamento exige OpenCV. Os testes de integração também usam FFmpeg e FFprobe.

## Contrato local

Com a gravação original preparada, envie um POST JSON para `/track-object` pelo Studio. Reutilize `source` retornado por `/prepare-original-editor` e o objeto de efeito desbloqueado. Exemplo de corpo em JavaScript:

```js
const body = {intentionId, source, effect, algorithm: "CSRT"};
```

CSRT é o padrão. KCF é a alternativa para movimentos com pouca variação de tamanho. O rastreamento percorre o efeito do início ao fim, usando a posição inicial da trajetória existente, se houver. A seleção é percentual no quadro final com ajuste das barras de enquadramento. Use o original sem zoom, divisões, transições nem mídias sobrepostas. Esses elementos não estão gravados na prévia usada para análise.

A resposta contém `ok`, `algorithm`, `status`, `trackedFrames`, `totalFrames`, `lostAt`, `requiresReview` e `keyframes`. Os tempos estão em segundos relativos ao início do efeito. O motor mantém os extremos e simplifica os pontos com tolerância de 1 a 3 pixels na prévia. A tolerância mede apenas o erro de simplificação, sem garantir a precisão do rastreador.

- `complete` indica que o motor percorreu o trecho. Verifique a trajetória mesmo assim.
- `lost` indica uma sugestão parcial. `lostAt` marca o primeiro quadro suspeito. Não estenda o último ponto automaticamente sobre a parte restante.
- Cancelar a requisição interrompe o processo associado. Uma seleção inválida ou um erro de processamento retorna HTTP 422.

A API não grava alterações no projeto. Movimentos bruscos, desfoque e oclusões podem provocar perda ou troca de alvo. Para privacidade, use cobertura opaca com margem e confira o MP4 inteiro antes de publicar.
