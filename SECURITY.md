# VMNews Security Notes

Este projeto trata o frontend como ambiente público. Qualquer regra de acesso sensível precisa existir no Supabase, em Edge Functions ou em serviços externos configurados por segredo.

## Segredos

- Nunca commitar `.env`, `.env.local`, `.env.production.local`, tokens, service role keys, SendGrid keys, Stripe keys, GitHub PATs ou tokens de bot.
- Variáveis públicas do Vite devem usar apenas chaves anon/publishable.
- Service role só deve ser usado em scripts administrativos, GitHub Actions, Vercel/Supabase Functions e ambientes controlados.
- Antes de commit/deploy, rode:

```bash
npm run security:secrets
```

## Qualidade Antes De Deploy

```bash
npm run quality
npm run build
```

O build normal escreve artefatos dinâmicos em `out/`. Para atualizar os sitemaps versionados em `public/`, rode o build com:

```bash
UPDATE_PUBLIC_SEO_ARTIFACTS=1 npm run build
```

## Acesso E Roles

- Leitor comum acessa conta, perfil, assinaturas, segurança e monitor.
- Editor/parceiro só enxerga o escopo permitido pela role.
- Admin é a única role que pode gerir usuários editoriais, aprovação e analytics.
- Alteração de role, status editorial e publicações deve ser validada no banco e nas Edge Functions, nunca só pela UI.

## Agendamento

Posts agendados são publicados por Supabase Cron chamando a Edge Function `publish-scheduled-posts` com segredo dedicado. Não exponha endpoint público de publicação agendada na Vercel.

## Auditoria

- `npm audit` deve ficar sem vulnerabilidades conhecidas.
- `npx supabase db lint --linked --project-ref <project-ref>` deve ficar sem erros de schema.
- Warnings do Supabase Advisor devem ser revisados caso alterem RLS, RPCs públicas ou funções `security definer`.
