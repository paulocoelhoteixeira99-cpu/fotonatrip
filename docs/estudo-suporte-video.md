# Estudo: Suporte a Video no Fotonatrip

**Data:** 26/11/2026
**Atualizado:** 01/12/2026
**Status:** Decisoes fechadas, pronto para planejar implementacao

---

## Fluxo atual (fotos)

1. **Frontend**: aceita `image/*`, resize para 2400px, envia FormData para FastAPI (3 uploads simultaneos)
2. **FastAPI**: recebe imagem -> salva original no DO Spaces -> gera watermark (Pillow) -> extrai embeddings faciais (InsightFace 512d) -> retorna paths + embeddings
3. **DB**: tabela `photos` (storage_path, watermark_path, file_size, status) + `face_embeddings` (vector 512d por face)
4. **Exibicao**: CDN do DO Spaces, watermark para publico, original so via `/api/download` para compradores
5. **Busca facial**: selfie -> embedding -> HNSW index -> fotos com faces similares

---

## Abordagem escolhida: Video simples (sem reconhecimento facial)

- Fotografo sobe video, cliente compra pelo evento (sem busca por selfie)
- Watermark via FFmpeg (texto overlay)
- Video aparece na galeria do evento em secao propria, mas NAO aparece nos resultados de busca facial
- Reconhecimento facial em video pode vir depois como upgrade futuro

---

## Decisoes fechadas

### Upload

- **Formatos aceitos**: MP4 e MOV (MOV convertido para MP4 no servidor via FFmpeg)
- **Limite**: 5 minutos de duracao
- **Dashboard**: aba separada de "Videos" (distinta da aba de fotos)
- **Sem resize client-side** — video sobe na qualidade original

### Processamento (FastAPI)

- **Watermark**: FFmpeg texto overlay (mesmo estilo das fotos)
- **Versao watermarked**: qualidade reduzida (720p, bitrate baixo, ~20-50MB pra 5min)
- **Thumbnail**: gerada automaticamente pelo servidor (primeiro frame via FFmpeg)
- **Processamento async via Celery + Redis** — video nao pode ser sincrono como foto
- **Celery worker com concurrency=1** — processa 1 video por vez para nao estourar CPU do Droplet
- **Redis** como broker de fila (~5-10MB RAM ociosa)
- **Celery worker** como servico permanente no Droplet (~30-50MB RAM ociosa)
- **Sem extracao facial** — video nao gera embeddings

### Exibicao na galeria (pre-compra)

- **Secao separada** "Videos" na pagina do evento (nao mistura com fotos)
- **Grid**: thumbnails com icone de play por cima
- **Player inline**: toca o video watermarked em 720p na galeria
- **NAO aparece** na busca facial nem na tab "Sem rosto"

### Compra e download (pos-compra)

- **Preco unico** por evento — campo `video_price_cents` no evento (todos os videos do evento custam o mesmo)
- **Pacote de fotos NAO inclui videos** — video e adicionado ao carrinho separadamente
- **Sem player em "Minhas Compras"** — somente download direto
- **Download com barra de progresso** mostrando % (arquivo grande)
- **Aviso de "Download concluido"** ao finalizar
- **Qualidade 100%** — cliente recebe o arquivo original, zero perda

---

## Impacto na infraestrutura

### Droplet (2 vCPU / 4GB RAM)

- FFmpeg encoding consome CPU intensivamente
- Processar watermark de video de 5min pode levar 3-5min
- Com 2 workers uvicorn, **bloqueia o servidor** se for sincrono
- **Solucao**: Celery + Redis (worker separado, concurrency=1)
- Redis + Celery worker ociosos: ~40-60MB RAM extra (irrelevante nos 4GB)
- Pode precisar de upgrade no Droplet dependendo do volume

### DO Spaces (storage + CDN)

- Original: 300-800MB por video de 5min em 1080p
- Watermarked (720p): ~20-50MB por video de 5min
- Thumbnail: ~100-200KB por video
- **Monitorar custo** de storage e bandwidth de perto

### Supabase

- Estender tabela `photos` ou criar tabela `videos`
- Adicionar `video_price_cents` na tabela `events`
- Sem impacto significativo

---

## Mudancas no codigo (estimativa)

| Componente | Mudanca |
|------------|---------|
| `face-recognition.ts` | Nova funcao `uploadVideo()`, sem resize client-side |
| FastAPI `/process-video` | Novo endpoint: MOV->MP4, FFmpeg watermark 720p, thumbnail, async |
| `events` table | Novo campo `video_price_cents` |
| `photos` table (ou nova `videos`) | `media_type`, `duration_ms`, `thumbnail_path` |
| Dashboard eventos/[id] | Nova aba "Videos" para upload e gerenciamento |
| Dashboard eventos/novo | Campo de preco de video na criacao do evento |
| Galeria do evento | Secao "Videos" com grid de thumbnails + player inline watermarked |
| Minhas Compras | Download com barra de progresso para videos |
| `/api/download` | Suportar arquivos grandes (Content-Length para tracking de progresso) |
| Cart | Adicionar video ao carrinho (separado do pacote de fotos) |
| Checkout | Nenhuma mudanca significativa (ja e media-agnostic) |

---

## Pontos em aberto

- [x] Processamento async: Celery + Redis (concurrency=1)
- [ ] Precisa de upgrade no Droplet para FFmpeg? (testar com volume real)
- [x] Tabela separada `videos` (nao estender `photos`)
- [x] Limite de quantidade de videos por evento: sem limite por enquanto
