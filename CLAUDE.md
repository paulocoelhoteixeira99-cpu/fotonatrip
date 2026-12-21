@AGENTS.md

# fotonatrip.com

Plataforma onde fotografos fazem upload de fotos de eventos/viagens e clientes encontram suas fotos usando reconhecimento facial (busca por selfie).

## Stack

- **Frontend**: Next.js 16 + App Router + TypeScript + Tailwind CSS v4 + Framer Motion
- **Database/Auth**: Supabase (PostgreSQL + pgvector + Auth)
- **Photo Storage**: DigitalOcean Spaces (S3-compatible) + CDN
- **Photo Processing**: FastAPI + InsightFace (buffalo_l, 512d, CPU) em DO Droplet
- **Facial Recognition**: InsightFace server-side (512d embeddings, cosine similarity, threshold 0.4)
- **Watermarks**: Server-side (Pillow, 1200px max, blur 0.85px, JPEG 60%, texto 40%/35% opacidade, linhas 45%)
- **Payments**: Mercado Pago (Payment Brick card + custom Pix + Split Payment marketplace)
- **Icons**: Lucide React

## Infraestrutura

| Servico | Detalhes |
|---------|----------|
| **Vercel** | https://www.fotonatrip.com.br (auto-deploy on push to master) |
| **DO Droplet** | 2 vCPU / 4GB RAM / Ubuntu 24.04 / NYC1 / IP: 157.245.86.67 |
| **DO Spaces** | Bucket `fotonatrip-storage`, CDN: `fotonatrip-storage.nyc3.cdn.digitaloceanspaces.com` |
| **Supabase** | Project ID: uakfyqxsnhbvxpaedhqr (Sao Paulo) |
| **GitHub** | paulocoelhoteixeira99-cpu/fotonatrip (branch: master) |
| **API** | https://api.fotonatrip.com.br (FastAPI + uvicorn 2 workers, systemd `fotonatrip`) |

**IMPORTANTE**: Vercel redireciona `fotonatrip.com.br` -> `www.fotonatrip.com.br` (308). Todas URLs de webhook/callback DEVEM usar prefixo `www`.

## Estrutura do Projeto

```
src/
  app/
    page.tsx                    # Landing page (server component)
    layout.tsx                  # Root layout (Geist fonts, CartProvider, CartBar)
    globals.css                 # Tailwind v4 theme (dark, green accent #0d9668)
    login/                      # Email/senha + Google OAuth
    cadastro/                   # Registro com selecao de role + LGPD consent
    esqueci-senha/              # Solicitar reset de senha
    redefinir-senha/            # Redefinir senha (link do email)
    auth/callback/              # OAuth callback (cria profile, trata role)
    buscar/                     # Busca 3 etapas (evento > selfie/numero > resultados) — suporta face, number ou both
    eventos/                    # Lista publica de eventos (paginado, filtros, ?fotografo=ID)
    eventos/[id]/               # Galeria publica do evento (tabs: Todas / Sem rosto)
    carrinho/                   # Carrinho de compras (agrupa por evento)
    checkout/                   # Pagamento (MP Payment Brick, dynamic import ssr:false)
    checkout/sucesso/           # Pos-pagamento com polling de status
    checkout/falha/             # Pagamento falhou (carrinho preservado)
    minhas-compras/             # Historico + download de fotos compradas
    dashboard/
      layout.tsx                # Sidebar nav (Inicio, Eventos, Vendas, Configuracoes)
      page.tsx                  # Overview do fotografo (stats + eventos recentes)
      eventos/                  # Lista de eventos do fotografo
      eventos/novo/             # Criar novo evento (com preco, pacote, agendamento)
      eventos/[id]/             # Gerenciar evento (upload, delete, reprocess, QR code, share link, invite link)
      upload/                   # Upload em lote (alternativo)
      vendas/                   # Relatorio de vendas (grafico 30 dias, eventos com vendas, tabela recentes)
      vendas/fotos/             # Fotos vendidas (filtro por evento)
      configuracoes/            # Perfil + conexao Mercado Pago OAuth (upsert)
    admin/                      # Dashboard admin (stats da plataforma, filtros por periodo)
    convite/[token]/            # Aceitar convite de evento compartilhado
    termos/                     # Termos de uso (server component, estatico)
    privacidade/                # Politica de privacidade LGPD (server component)
    ajuda/                      # FAQ / Central de ajuda (server component)
    api/
      checkout/                 # POST: criar order + MP Preference
      process-payment/          # POST: processar pagamento (card/Pix)
      check-payment/            # GET: verificar status do pagamento
      download/                 # GET: download foto original (sem watermark)
      webhook/mercadopago/      # POST: webhook MP (validacao HMAC-SHA256)
      mp/connect/               # GET: iniciar OAuth MP
      mp/callback/              # GET: callback OAuth MP (salvar tokens)
      mp/disconnect/            # POST: desconectar MP
      admin/stats/              # GET: metricas admin (role check)
      admin/payouts/            # GET/POST: lotes de pagamento (gerar, marcar pago)
  lib/
    supabase/client.ts          # Browser Supabase client (createBrowserClient)
    supabase/server.ts          # Server Supabase client (createServerClient + cookies)
    face-recognition.ts         # API calls ao servidor FastAPI (processPhoto, getEmbeddingFromFile)
    photos.ts                   # getPhotoUrl (CDN), deletePhotoFiles (DO server)
    cart.tsx                    # CartProvider context (localStorage, package vs individual logic)
  components/
    Header.tsx                  # Header fixo com menu desktop/mobile, auth, cart badge (cart fora do dropdown desktop)
    Hero.tsx                    # Hero section da landing page
    HowItWorks.tsx              # 4 etapas do processo
    Features.tsx                # 4 features da plataforma
    ForPhotographers.tsx        # Secao para fotografos (6 beneficios)
    CTA.tsx                     # Call-to-action
    Footer.tsx                  # Footer com links e contato
    CartBar.tsx                 # Barra flutuante mobile do carrinho
    CheckoutContent.tsx         # Formulario de pagamento (card + Pix + calculo de taxas)
    CopyEmailButton.tsx         # Botao copiar email (desktop) / mailto (mobile)
  middleware.ts                 # Protege /dashboard e /admin, exclui webhooks
supabase/
  migrations/                   # 28 migrations SQL (001-028)
```

## Banco de Dados (Supabase PostgreSQL + pgvector)

### Tabelas

| Tabela | Descricao |
|--------|-----------|
| `profiles` | Extensao de auth.users (full_name, role: client/photographer/admin) |
| `photographers` | Dados extras do fotografo (business_name, phone, city, state, mp_*) |
| `events` | Eventos com status (active/inactive/scheduled), preco, pacote, is_shared, invite_code, collaborator_commission_pct, event_date + event_date_end (range), search_type (face/number/both) |
| `event_collaborators` | Fotografos convidados para eventos compartilhados (event_id, photographer_id, accepted_at) |
| `photos` | Fotos com paths (storage, watermark), status (processing/ready/failed), preco em centavos |
| `face_embeddings` | Embeddings 512d (vector) com bounding box por face detectada |
| `photo_numbers` | Numeros detectados por OCR (detected_number, confidence, bbox) |
| `orders` | Pedidos (client_id, status, total_cents, platform_fee_cents, payment_id, payment_method, coupon_id/code/discount_cents) |
| `order_items` | Itens do pedido (photo_id, photographer_id, price_cents, downloaded_at) |
| `coupons` | Cupons de desconto (code, discount_type, discount_value, max_uses, expires_at) |
| `payouts` | Repasses individuais por venda (photographer_id, order_item_id, amount_cents, type, status) |
| `payout_batches` | Lotes de pagamento agrupados por fotografo (total_cents, pix_key, status) |
| `page_views` | Tracking de page views (path, event_id, session_id, user_agent, referrer) |
| `face_search_logs` | Log de buscas faciais (session_id, event_id, results_count) |
| `cart_events` | Log de acoes do carrinho (session_id, event_id, photo_id, action, price_cents) |

### Funcoes e Triggers

- `handle_new_user()` — trigger on auth.users INSERT: cria profile + photographer se role=photographer
- `update_event_photo_count()` — trigger on photos INSERT/DELETE: atualiza events.photo_count
- `sync_event_photo_prices()` — trigger on events UPDATE price: sincroniza para todas as fotos
- `set_photo_price_from_event()` — trigger BEFORE INSERT on photos: herda preco do evento
- `search_faces_by_embedding()` — RPC: busca facial por similaridade coseno (512d, threshold 0.4)
- `search_photos_by_number()` — RPC: busca fotos por numero detectado (OCR) em evento
- `activate_scheduled_events()` — RPC: ativa eventos agendados cuja data ja passou
- `photographer_has_order_items()` — SECURITY DEFINER: verifica se fotografo tem itens no pedido
- `admin_overview_totals(p_from, p_to)` — RPC: totais financeiros agregados (1 row)
- `admin_photographer_breakdown(p_from, p_to)` — RPC: vendas agregadas por fotografo
- `admin_recent_orders(p_from, p_to, p_limit)` — RPC: pedidos recentes com photo_count e event_name
- `admin_sales_by_event(p_from, p_to)` — RPC: vendas agregadas por evento
- `admin_orders_by_event()` — RPC: contagem de pedidos por evento (conversao trafego)
- `admin_monthly_revenue(p_months)` — RPC: receita mensal agregada

### RLS (Row Level Security)

- Todas as tabelas tem RLS ativado
- profiles, photographers, events, photos, face_embeddings: SELECT publico
- orders/order_items: SELECT restrito a client_id ou photographer_id
- Photographers gerenciam seus proprios recursos (events, photos)
- Event owner pode deletar fotos de colaboradores no proprio evento (policy 019)
- Clients criam orders e order_items (INSERT com check de auth.uid)
- Payouts: INSERT via service role (sem policy para users), SELECT por photographer_id
- page_views: INSERT via service role (/api/track), SELECT via service role
- face_search_logs: INSERT publico, SELECT via service role
- cart_events: INSERT publico, SELECT via service role

## Regras de Negocio

### Precos e Comissao
- Preco por foto definido por evento pelo fotografo (padrao R$15)
- Pacote opcional (todas as fotos reconhecidas por preco fixo)
- Comissao da plataforma: **7%** | Repasse ao fotografo: **93%**
- Precos SEMPRE em centavos no banco/codigo (ex: 1500 = R$15,00)
- `formatPrice(cents)` para exibicao: 1500 -> "R$ 15,00"

### Reconhecimento Facial
- InsightFace buffalo_l, embeddings 512 dimensoes
- Index HNSW (vector_cosine_ops, m=32, ef_construction=200, ef_search=400) para busca rapida
- Threshold de similaridade: 0.4 (cosine)
- Similaridade normalizada para exibicao: 0.4-0.8 mapeado para 70-100%
- Maximo 50 resultados por busca
- Buscas logadas em `face_search_logs` para analytics
- Upload: INSERT individual de embeddings (nao batch) para evitar timeout no HNSW

### Reconhecimento por Numero (OCR)
- Eventos com `search_type` = `'face'` (default) | `'number'` | `'both'`
- Tesseract OCR no servidor FastAPI (pytesseract) — leve, sem PyTorch
- Preprocessing: adaptive threshold, OTSU, CLAHE + multiplos PSM modes
- Numeros detectados salvos na tabela `photo_numbers` (1-5 digitos, confidence >= 40%)
- Busca por numero: RPC `search_photos_by_number()` (match exato)
- `/buscar`: campo de numero grande quando evento tem search_type number/both; toggle face/numero quando both
- `/process-photo` e `/reprocess-photo` aceitam param `search_type` para rodar OCR condicionalmente

### Carrinho
- Persistido em localStorage (chave: `fotonatrip_cart`)
- Flag `hydrated` previne mismatch SSR
- Logica pacote vs individual: pacote remove individuais do mesmo evento
- Login so e exigido no checkout, nao para adicionar ao carrinho
- Acoes logadas em `cart_events` (add, remove, add_package, clear) para analytics

### Pagamento (Mercado Pago)
- Checkout cria order (pending) + MP Preference
- **Pix** (default, tab esquerda): QR code gerado, polling /api/check-payment a cada 3s, taxa 0.99%
- **Cartao** (tab direita): Payment Brick, taxa processamento 4.99%
- `orders.payment_method` salva "pix" ou "card" ao processar/webhook
- `calcAdjusted()` arredonda para CIMA para cobrir taxa
- Webhook MP valida assinatura HMAC-SHA256 (MP_WEBHOOK_SECRET)
- Webhook nao faz downgrade de status (paid nunca volta para pending)
- Webhook sempre retorna 200 (mesmo com erro, para parar retries do MP)
- Download via `/api/download` verifica `orders.client_id` + status=paid
- Marketplace: se fotografo tem MP conectado via OAuth, split payment automatico (apenas eventos NAO compartilhados)
- **Eventos compartilhados SEMPRE vao pela plataforma** (mesmo que so tenha fotos do host) — garante payout tracking correto
- Tanto checkout quanto process-payment verificam: `photographerIds.length === 1 && !hasSharedEvent`

### Mercado Pago OAuth (Marketplace)
- `/api/mp/connect` -> redireciona para auth.mercadopago.com.br
- `/api/mp/callback` -> troca code por access_token, salva em photographers
- `/api/mp/disconnect` -> limpa tokens do fotografo
- TODO: Travar criacao de evento sem conta MP conectada

### Upload de Fotos
- 3 uploads concorrentes + botao cancelar (AbortController)
- Resize client-side antes do upload (max 2400px, JPEG 0.85)
- Servidor processa: watermark + embeddings via `/process-photo`
- Watermark: resize 1200px max, blur 0.85px, JPEG 60%, texto "FOTONATRIP" rotacionado 30° (fonte 6.5%, opacidade 67%), subtitulo "#NOCOPY - Valorize o fotografo" (fonte 3%, opacidade 47%), copyright "DO NOT REMOVE WATERMARK — COPYRIGHT PROTECTED" a cada 2 linhas (fonte 1.8%, opacidade 41%), linhas diagonais cruzadas (espacamento 20%, opacidade 75%), espacamento vertical adaptativo (4.5x horizontal, ate 6x+ vertical)
- Deteccao de duplicatas por original_filename
- Fotos/eventos deletados tambem removem arquivos do DO Spaces via /delete-files
- "Reprocessar fotos" usa `/reprocess-photo` — regenera watermarks E atualiza embeddings (gera novo path com timestamp para bust de cache CDN)

### Autenticacao e Roles
- Roles: `client`, `photographer`, `admin`
- Middleware protege /dashboard (photographer/admin) e /admin (admin)
- Google OAuth com cookie `oauth_role` para definir role no signup
- Cadastro exige consentimento LGPD (termos + reconhecimento facial)

### Eventos
- Status: `active` (visivel), `inactive` (oculto), `scheduled` (ativa automaticamente)
- Agendamento: `scheduled_at` + RPC `activate_scheduled_events()` chamado nas paginas publicas
- Campo `is_active` legado (migrado para `status` na migration 011)
- Cidades carregadas via API do IBGE por estado selecionado
- Data range: `event_date` (inicio) + `event_date_end` (fim, opcional). Exibido como "dd/mm a dd/mm" quando ambos preenchidos
- Filtro publico `/eventos`: dateFrom checa `event_date_end >= dateFrom` (ou `event_date` se end é null), dateTo checa `event_date <= dateTo`
- Pagina `/eventos` aceita `?fotografo=ID` para filtrar eventos de um fotografo especifico (titulo muda para "Eventos de [Nome]")
- Dashboard `/dashboard/eventos` tem secao "Compartilhar seus eventos" com copiar link + QR Code (aponta para `/eventos?fotografo=ID`)

### Eventos Compartilhados
- Dono do evento pode convidar colaboradores via link (`/convite/[token]`)
- `events.is_shared` = true quando tem colaboradores
- `events.collaborator_commission_pct` = % do dono sobre vendas do colaborador
- Split financeiro: plataforma 7% + comissao anfitriao X% + restante para colaborador
- Checkout cria payouts via service role (type: host_own_photos, host_commission, collaborator_payout)
- Admin gera lotes de pagamento (`payout_batches`) agrupados por fotografo (minimo R$1)
- Email automatico ao fotografo quando repasse e marcado como pago (`notifyPayout` em lib/email.ts)
- Pagina do evento: convite (amarelo) vs compartilhar (verde) diferenciados visualmente
- Colaborador ve condicoes financeiras mas nao edita preco/status/comissao do evento
- Dono pode deletar fotos de qualquer colaborador; colaborador so deleta as proprias

### Analytics (Admin)
- Trafego: page_views com filtro de bots (isBot no admin stats + BOT_PATTERNS no /api/track)
- Buscas faciais: face_search_logs (logado no /buscar apos cada busca)
- Carrinho: cart_events (add, remove, add_package, clear)
- Conversao por evento: views vs compras (humanos only)
- Admin stats sections: overview, sales, growth, traffic

### Retencao de Dados
- Cron no DO Droplet a cada 6 horas para limpeza de dados antigos

## Variaveis de Ambiente

### Publicas (NEXT_PUBLIC_*)
- `NEXT_PUBLIC_SUPABASE_URL` — URL do projeto Supabase
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Chave publica Supabase
- `NEXT_PUBLIC_API_URL` — https://api.fotonatrip.com.br
- `NEXT_PUBLIC_API_KEY` — Chave de autenticacao da API FastAPI
- `NEXT_PUBLIC_CDN_URL` — https://fotonatrip-storage.nyc3.cdn.digitaloceanspaces.com
- `NEXT_PUBLIC_APP_URL` — https://www.fotonatrip.com.br (DEVE ter www)
- `NEXT_PUBLIC_MP_PUBLIC_KEY` — Chave publica Mercado Pago

### Sensiveis (apenas Vercel, nunca no client)
- `SUPABASE_SERVICE_ROLE_KEY`
- `MERCADOPAGO_ACCESS_TOKEN`
- `MERCADOPAGO_CLIENT_ID`
- `MERCADOPAGO_CLIENT_SECRET`
- `MP_WEBHOOK_SECRET`

## Convencoes de Codigo

### Geral
- Idioma do app: Portugues (BR), sem acentos no codigo
- Dark theme com verde accent (#0d9668 primary)
- Tailwind v4 (config via CSS @theme, nao tailwind.config)
- CSS utilitarios customizados: `.glass`, `.gradient-text`, `.glow-green`
- Framer Motion para animacoes de entrada e transicoes
- Lucide React para todos os icones
- Path alias: `@/*` -> `./src/*`

### Componentes
- "use client" para paginas interativas (forms, dashboard, busca)
- Server components para paginas estaticas (termos, privacidade, ajuda)
- `dynamic()` com `ssr: false` para componentes que dependem do browser (MP Brick)
- Suspense wrapper para paginas com useSearchParams

### Paginas Pareadas (manter sincronizadas)
- **`/buscar` e `/eventos/[id]`**: compartilham padroes de grid de fotos (card com preco/botao visivel abaixo da imagem) e lightbox (flex-col, 100dvh, object-contain). Ao alterar layout de cards, lightbox ou interacao com carrinho em uma, DEVE aplicar a mesma mudanca na outra.

### Estilo de Inputs
- Classes padrao: `bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary`
- Dark scheme para date/select: `[color-scheme:dark]`
- Botao primario: `bg-primary hover:bg-primary-dark text-white rounded-xl`
- Glass cards: classe `.glass` + `rounded-2xl p-5/p-6`

## Seguranca do Servidor (DO Droplet)

- UFW firewall: apenas portas 22, 80, 443
- fail2ban: protecao contra brute force SSH
- SSH: login root apenas via chave (senha desabilitada)
- nginx: rate limiting 10 req/s por IP (burst 20)
- nginx: apenas rotas validas da API, resto retorna 444
- nginx: acesso direto por IP bloqueado (apenas dominio)
- nginx: security headers + server_tokens off
- FastAPI: CORS restrito a fotonatrip.com.br + vercel.app
- FastAPI: docs/redoc/openapi desabilitados
- `/delete-files`: protecao contra path traversal (bloqueia `..` e paths absolutos)

---

# Regras de Desenvolvimento

## Politica de Deploy

**NUNCA fazer push/deploy sem testar antes**, a menos que o usuario peca explicitamente para subir direto.

### Checklist Pre-Deploy (OBRIGATORIO)

1. **Build local**: Rodar `npm run build` e verificar que compila sem erros
2. **Lint**: Rodar `npm run lint` e corrigir warnings/errors
3. **Testar manualmente** as paginas/fluxos afetados pela mudanca
4. **Verificar**: Nenhum `console.log` de debug esquecido no codigo
5. **Verificar**: Nenhuma chave/secret exposta no client-side
6. **Verificar**: Nenhum import nao utilizado
7. **Verificar**: Tipagem TypeScript correta (sem `any` desnecessario)
8. **Verificar**: Middleware nao bloqueia rotas que precisam ser publicas

### Antes de Commitar

- Revisar todas as mudancas com `git diff`
- Commit com mensagem descritiva seguindo o padrao: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`
- NAO fazer push automatico — perguntar ao usuario primeiro

## Code Review

Antes de considerar qualquer mudanca como pronta:

### Seguranca
- [ ] Sem SQL injection (usar parametrized queries / Supabase SDK)
- [ ] Sem XSS (nao usar dangerouslySetInnerHTML sem sanitizar)
- [ ] API routes validam autenticacao onde necessario
- [ ] Dados sensiveis nao expostos no client (service_role_key, access_tokens)
- [ ] RLS policies cobrem o acesso necessario
- [ ] Webhook valida assinatura antes de processar

### Qualidade
- [ ] Sem logica duplicada (reusar funcoes existentes em lib/)
- [ ] Tratamento de erro adequado (try/catch, estados de loading/error)
- [ ] Responsivo (testar mobile e desktop)
- [ ] Acessibilidade basica (labels em forms, alt em imagens)
- [ ] Performance (evitar re-renders desnecessarios, lazy loading onde apropriado)

### Consistencia
- [ ] Segue o padrao visual existente (glass, cores, espacamento)
- [ ] Usa componentes/utils ja existentes (formatPrice, getPhotoUrl, etc.)
- [ ] Precos sempre em centavos no banco e logica, formatPrice() para exibicao
- [ ] Mensagens de erro em portugues

## Testes

O projeto atualmente NAO possui testes automatizados. Para novas features e correcoes:

### Testes Manuais Obrigatorios
- Testar o fluxo completo afetado pela mudanca
- Testar em mobile e desktop
- Testar estados: loading, erro, vazio, sucesso
- Testar com usuario logado e deslogado (onde aplicavel)
- Testar roles diferentes (client, photographer, admin)

### Testes Automatizados (implementar gradualmente)
- Priorizar testes para API routes (checkout, payment, webhook, download)
- Testes unitarios para funcoes de lib/ (cart logic, formatPrice, URL builders)
- Validar que webhook rejeita assinaturas invalidas
- Validar que download so funciona com order paga

## Manutencao do Contexto

**Apos QUALQUER mudanca significativa no projeto, DEVO atualizar este CLAUDE.md e/ou o arquivo de memoria.**

Mudancas significativas incluem:
- Nova pagina/rota adicionada
- Nova tabela ou coluna no banco (nova migration)
- Nova API route
- Mudanca em regra de negocio (precos, comissoes, fluxos)
- Novo componente reutilizavel
- Mudanca em infraestrutura
- Nova dependencia adicionada
- Correcao de bug importante (adicionar em Licoes Aprendidas)

## Licoes Aprendidas

- InsightFace cosine similarity (0.4-0.8) e mais baixo que face-api.js — normalizar para display
- HTTPS site nao pode chamar HTTP server — precisa SSL/subdominio
- Upload paralelo (3 concurrent) + 2 workers = ~2.8s/foto vs ~4.1s sequencial
- Bot scanners atacam servidores expostos — bloquear com nginx whitelist + 444
- Vercel 308: `fotonatrip.com.br` -> `www.fotonatrip.com.br` — URLs externas devem usar www
- MP webhook retornava 502: supabase client fora do try/catch + tipo paymentId errado
- Download API tinha nome de coluna errado (user_id vs client_id) — causava 403
- MP Payment Brick `onReady` limpa erros — so limpar no primeiro ready
- Mobile download: blob URL + a.click() nao funciona — usar URL direta com Content-Disposition
- MP anti-fraud rejeita cards sem `items.description` na Preference
- MP card rejection "high_risk" comum em integracoes novas — melhora com historico
- Comprar da propria conta (payer=seller) aciona anti-fraud do MP
- Circular RLS entre orders/order_items causa 500 — usar SECURITY DEFINER function
- Lightbox mobile cortando fotos: causa real era overflow horizontal na pagina (tabs excedendo viewport) que alterava o zoom do browser — fix com `overflow-x-hidden` no wrapper
- /buscar e /eventos/[id] compartilham UX de grid e lightbox — sempre sincronizar mudancas entre as duas
- Payouts INSERT falhava silenciosamente: tabela sem INSERT RLS policy, checkout usava client do usuario em vez de service role
- Admin payouts endpoint nao conseguia ler/escrever: SELECT policy era `photographer_id = auth.uid()` — admin nao e fotografo, precisa service role
- Configuracoes nao salvava para fotografo sem row: `UPDATE` afeta 0 rows silenciosamente — usar `upsert` em vez de `update`
- Pedidos pendentes abandonados (>1h) ficavam para sempre em "minhas compras" — filtrar client-side
- process-payment verificava apenas orderItems[0] para decidir marketplace — pedidos mistos iam pro fotografo errado. Checkout e process-payment DEVEM ter a mesma logica de roteamento
- Eventos compartilhados NUNCA devem usar marketplace (mesmo so fotos do host) — necessario para payout tracking correto
- Supabase tem limite de 1000 rows no nivel do projeto (API settings) — `.limit(10000)` NAO ultrapassa. Solucao: usar RPCs SQL com agregacao ou `.range()` para paginar
- Admin stats: queries pesadas substituidas por 6 RPCs SQL (migration 023) — agrega no PostgreSQL, retorna dezenas de rows em vez de milhares

## TODO

- [ ] Travar criacao de evento sem conta MP conectada
- [ ] Limpar bucket antigo do Supabase Storage (618 files, 936MB, nao referenciado)
- [ ] Implementar testes automatizados para API routes
- [ ] Google SSO login (adiado)

## Contato

- Email: fotonatrip2026@gmail.com
- Instagram: @fotonatrip_oficial
