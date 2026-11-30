# BEJ Video Studio — Remotion (experimental)
O vídeo original e a prévia permanecem na pasta raiz `videos/`, ignorada pelo Git.
1. No MacBook: `cd video-studio && npm install`.
2. Exporte o projeto JSON no BEJ e salve-o no MacBook.
3. Edite `highlights[].startSeconds` e `endSeconds` no JSON com os tempos **da prévia cortada**. Sem alinhamento automático nesta versão.
4. Ainda dentro de `video-studio`: `npm run render -- ../projeto.json ../videos/previa-bej.mp4`.
5. Saída: `../videos/<nome-da-intencao>.mp4`. Se já existir, a renderização é bloqueada para não sobrescrever.
O script copia temporariamente a prévia para `video-studio/public/source.mp4` (ignorado pelo Git) para uso pelo Remotion.
Não envia MP4 para GitHub ou Drive. A renderização requer FFprobe e Chrome/Chromium compatível com Remotion; no MacBook antigo pode ser necessário configurar o navegador.
