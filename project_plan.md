# AS Noticias

## Objetivo
Portal editorial do Formi para notícias, análises e conteúdos sobre marketing, branding, design, criatividade, tecnologia, publicidade, IA e cultura digital.

## Estrutura
- `/` - Home editorial com hero, últimas notícias, destaques, mais lidas, newsletter, AdSense, chamada institucional do Formi e rodapé Formi.
- `/noticia/:slug` - Página de notícia com SEO, JSON-LD, imagem editorial e conteúdo vindo do Supabase.
- `/noticias` - Listagem de notícias publicadas.
- `/categoria/:slug` - Categorias editoriais Formi mapeadas sobre o enum existente do banco.
- `/conta` - Área de conta compartilhada com o ecossistema Formi, com navegação de acordo com o papel do usuário.
- `/login` - Ponte para o login único em `app.oformi.com.br`, respeitando o redirect de volta ao portal.

## Conteúdo
- Conteúdos publicados ficam no Supabase, não no código.
- Conteúdos principais do WordPress antigo (`blog.oformi.com.br`) são importados como `source_kind = import`.
- Conteúdos gerados pela automação entram primeiro como `draft`.
- A publicação automática só acontece depois de validar imagem pública, única e hospedada no Supabase Storage.

## Automação
- Supabase Cron roda a cada 30 minutos.
- A Edge Function `dispatch-formi-portal-editorial` dispara o workflow `formi-portal-editorial-half-hourly.yml`.
- O GitHub Action pesquisa fontes, gera texto, gera imagem, sobe a imagem no Supabase Storage e salva a notícia como rascunho.
- O script `publish-generated-news.mjs` valida a imagem e publica.
- O workflow também possui cron `*/30 * * * *` como redundância.
- `AUTOMATION_MIN_INTERVAL_MINUTES=28` evita duplicidade quando Supabase Cron e GitHub Action tentam rodar próximos.

## Identidade
- Fonte: Montserrat.
- Cores: `#087ea4` e `#087ea4`.
- Logos e elementos visuais vêm dos assets reais do Formi.
- Não há conteúdo, navegação ou componentes de outro vertical editorial.
