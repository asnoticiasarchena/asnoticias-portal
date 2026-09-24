import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import AutoImport from "unplugin-auto-import/vite";

type EnvValues = Record<string, string>;

function loadDotenvFile(filePath: string): EnvValues {
  if (!existsSync(filePath)) return {};

  const values: EnvValues = {};
  const content = readFileSync(filePath, 'utf8');

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;

    const key = match[1];
    let value = match[2] || '';
    const quoted = (value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"));
    if (quoted) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    }

    values[key] = value;
  }

  return values;
}

const localEnv = {
  ...loadDotenvFile('.env.local'),
  ...loadDotenvFile('.env'),
};
for (const [key, value] of Object.entries(localEnv)) {
  if (!(key in process.env) && value != null) process.env[key] = value;
}

const base = process.env.BASE_PATH || "/";
const isPreview = process.env.IS_PREVIEW ? true : false;

function formiLocalPostsApi(): Plugin {
  return {
    name: 'formi-local-posts-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/public-posts', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        try {
          if (!process.env.DATABASE_URL) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: 'DATABASE_URL ausente no servidor local' }));
            return;
          }
          // @ts-expect-error pg does not ship bundled TypeScript declarations in this project.
          const { default: pg } = await import('pg');
          const requestUrl = new URL(req.url || '/', 'http://localhost');
          const limit = Math.min(Math.max(Number(requestUrl.searchParams.get('limit') || 80), 1), 200);
          const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
          await client.connect();
          try {
            const { rows } = await client.query(`
              select
                id,
                title,
                subtitle,
                summary,
                content,
                category,
                image_url,
                image_alt,
                image_caption,
                published_at,
                created_at,
                author_name,
                author_id,
                source_kind,
                is_breaking,
                is_featured,
                tags,
                slug,
                status
              from public.posts
              where status = 'published'
              order by coalesce(published_at, created_at) desc
              limit $1
            `, [limit]);
            res.end(JSON.stringify({ posts: rows }));
          } finally {
            await client.end().catch(() => {});
          }
        } catch (error) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Falha ao carregar posts' }));
        }
      });
    },
  };
}

function mapLocalPortalRole(value: unknown) {
  const role = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/-/g, '_');

  if (role === 'admin' || role === 'administrator' || role === 'owner' || role === 'super_admin') return 'admin';
  if (['editor', 'editorial_editor', 'redactor', 'redator', 'periodista', 'jornalista', 'guest_editor', 'editor_convidado'].includes(role)) return 'editor';
  if (['creative_partner', 'parceiro_criativo', 'parceiro', 'partner', 'partner_editorial', 'parceiro_editorial'].includes(role)) return 'partner';
  if (['collaborator', 'creative_director', 'reader', 'user', 'cliente', 'client', 'ondemand', 'on_demand', 'on_demand_user', 'customer', 'consumer', 'investor'].includes(role)) return 'reader';
  return null;
}

function queryFromRequestUrl(rawUrl = '/') {
  const requestUrl = new URL(rawUrl, 'http://localhost');
  const query: Record<string, string | string[]> = {};
  requestUrl.searchParams.forEach((value, key) => {
    const current = query[key];
    if (Array.isArray(current)) {
      current.push(value);
    } else if (current != null) {
      query[key] = [current, value];
    } else {
      query[key] = value;
    }
  });
  return query;
}

function createLocalApiResponse(res: any) {
  const response = {
    setHeader(name: string, value: string) {
      res.setHeader(name, value);
      return response;
    },
    status(code: number) {
      res.statusCode = code;
      return response;
    },
    json(payload: unknown) {
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
      return response;
    },
    send(payload?: unknown) {
      res.end(payload);
      return response;
    },
    end(payload?: unknown) {
      res.end(payload);
      return response;
    },
  };
  return response;
}

function readLocalRequestBody(req: any) {
  return new Promise<unknown>((resolve) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(req.method || 'GET').toUpperCase())) {
      resolve(undefined);
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(raw);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

function formiLocalAdvertisingApi(): Plugin {
  const routes = new Map([
    ['/api/ad-click', '/api/ad-click.ts'],
    ['/api/advertising-campaigns', '/api/advertising-campaigns.ts'],
    ['/api/advertising-contract', '/api/advertising-contract.ts'],
    ['/api/advertising-invoice', '/api/advertising-invoice.ts'],
    ['/api/advertising-placement', '/api/advertising-placement.ts'],
    ['/api/advertising-stripe-webhook', '/api/advertising-stripe-webhook.ts'],
  ]);
  return {
    name: 'formi-local-advertising-api',
    apply: 'serve',
    configureServer(server) {
      for (const [route, modulePath] of routes) {
        server.middlewares.use(route, async (req, res) => {
          try {
            const module = await server.ssrLoadModule(modulePath) as { default: (request: unknown, response: unknown) => Promise<void> };
            const body = await readLocalRequestBody(req);
            const request = Object.assign(req, {
              query: queryFromRequestUrl(req.url || '/'),
              method: req.method || 'GET',
              body,
            });
            await module.default(request, createLocalApiResponse(res));
          } catch (error) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ success: false, error: error instanceof Error ? error.message : 'Falha na API local de publicidade' }));
          }
        });
      }
      server.middlewares.use('/api/short-link', async (req, res) => {
        try {
          const module = await server.ssrLoadModule('/api/index.ts') as { default: (request: unknown, response: unknown) => Promise<void> };
          const body = await readLocalRequestBody(req);
          const request = Object.assign(req, {
            query: { ...queryFromRequestUrl(req.url || '/'), apiRoute: 'short-link' },
            method: req.method || 'GET',
            body,
          });
          await module.default(request, createLocalApiResponse(res));
        } catch (error) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Falha na API local de link curto' }));
        }
      });
    },
  };
}

function formiLocalAnalyticsApi(): Plugin {
  return {
    name: 'formi-local-analytics-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/asnoticias-editorial-analytics', async (req, res) => {
        try {
          const module = await server.ssrLoadModule('/api/asnoticias-editorial-analytics.ts') as { default: (request: unknown, response: unknown) => Promise<void> };
          const request = Object.assign(req, {
            query: queryFromRequestUrl(req.url || '/'),
            method: req.method || 'GET',
          });
          await module.default(request, createLocalApiResponse(res));
        } catch (error) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Falha ao carregar analytics local' }));
        }
      });
    },
  };
}

function formiLocalAccountApi(): Plugin {
  return {
    name: 'formi-local-account-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/formi-account-profile', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        try {
          const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
          const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
          const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
          const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

          if (!databaseUrl || !supabaseUrl || !supabaseKey) {
            res.statusCode = 503;
            res.end(JSON.stringify({ error: 'Configuração de autenticação ausente no servidor local' }));
            return;
          }
          if (!token) {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: 'Sessão ausente' }));
            return;
          }

          const [{ createClient }, { default: pg }] = await Promise.all([
            import('@supabase/supabase-js'),
            // @ts-expect-error pg does not ship bundled TypeScript declarations in this project.
            import('pg'),
          ]);
          const supabase = createClient(supabaseUrl, supabaseKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: authData, error: authError } = await supabase.auth.getUser(token);
          const authUser = authData.user;
          if (authError || !authUser) {
            res.statusCode = 401;
            res.end(JSON.stringify({ error: 'Sessão inválida' }));
            return;
          }

          const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
          await client.connect();
          try {
            const { rows } = await client.query(`
              select
                uid,
                email,
                name,
                username,
                role,
                avatar_url,
                profession,
                bio,
                website_url,
                linkedin_url,
                instagram_url,
                x_url,
                youtube_url,
                public_email,
                supabase_auth_id
              from public.users
              where supabase_auth_id = $1
                 or lower(coalesce(email, '')) = $2
              order by case when supabase_auth_id = $1 then 0 else 1 end
              limit 1
            `, [authUser.id, String(authUser.email || '').toLowerCase()]);
            const profile = rows[0] || null;
            res.end(JSON.stringify({
              profile,
              role: mapLocalPortalRole(profile?.role),
              formi_role: profile?.role || null,
            }));
          } finally {
            await client.end().catch(() => {});
          }
        } catch (error) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Falha ao carregar conta Formi' }));
        }
      });
    },
  };
}

function formiLocalEditorialPostsApi(): Plugin {
  return {
    name: 'formi-local-editorial-posts-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/editorial-posts', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        try {
          const databaseUrl = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
          const supabaseUrl = process.env.VITE_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
          const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
          const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');

          if (!databaseUrl || !supabaseUrl || !supabaseKey) {
            res.statusCode = 503;
            res.end(JSON.stringify({ posts: [], error: 'Configuração editorial ausente no servidor local' }));
            return;
          }
          if (!token) {
            res.statusCode = 401;
            res.end(JSON.stringify({ posts: [], error: 'Sessão ausente' }));
            return;
          }

          const [{ createClient }, { default: pg }] = await Promise.all([
            import('@supabase/supabase-js'),
            // @ts-expect-error pg does not ship bundled TypeScript declarations in this project.
            import('pg'),
          ]);
          const supabase = createClient(supabaseUrl, supabaseKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: authData, error: authError } = await supabase.auth.getUser(token);
          const authUser = authData.user;
          if (authError || !authUser) {
            res.statusCode = 401;
            res.end(JSON.stringify({ posts: [], error: 'Sessão inválida' }));
            return;
          }

          const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
          await client.connect();
          try {
            const { rows: userRows } = await client.query(`
              select uid, email, name, role, supabase_auth_id
              from public.users
              where supabase_auth_id = $1
                 or lower(coalesce(email, '')) = $2
              order by case when supabase_auth_id = $1 then 0 else 1 end
              limit 1
            `, [authUser.id, String(authUser.email || '').toLowerCase()]);
            const appUser = userRows[0] || null;
            const role = mapLocalPortalRole(appUser?.role || authUser.app_metadata?.formi_role || authUser.app_metadata?.portal_role);

            if (!role || role === 'reader') {
              res.statusCode = 403;
              res.end(JSON.stringify({ posts: [], error: 'Sem acesso editorial' }));
              return;
            }

            const requestUrl = new URL(req.url || '/', 'http://localhost');
            const limit = Math.min(Math.max(Number(requestUrl.searchParams.get('limit') || 200), 1), 500);
            const params: unknown[] = [limit];
            let scopeWhere = '';
            if (role !== 'admin') {
              params.push(authUser.id);
              scopeWhere = `and author_id = $${params.length}`;
            }

            const { rows } = await client.query(`
              select
                id,
                legacy_id,
                slug,
                title,
                subtitle,
                summary,
                content,
                category,
                tags,
                image_url,
                image_alt,
                image_caption,
                author_name,
                author_id,
                source_kind,
                status,
                is_breaking,
                is_featured,
                published_at,
                created_at,
                updated_at,
                deleted_at,
                editorial_meta
              from public.posts
              where deleted_at is null
              ${scopeWhere}
              order by coalesce(published_at, created_at) desc nulls last, created_at desc
              limit $1
            `, params);
            res.end(JSON.stringify({ posts: rows, role }));
          } finally {
            await client.end().catch(() => {});
          }
        } catch (error) {
          res.statusCode = 500;
          res.end(JSON.stringify({ posts: [], error: error instanceof Error ? error.message : 'Falha ao carregar acervo editorial' }));
        }
      });
    },
  };
}

export default defineConfig({
  define: {
    __BASE_PATH__: JSON.stringify(base),
    __IS_PREVIEW__: JSON.stringify(isPreview),
    __READDY_PROJECT_ID__: JSON.stringify(process.env.PROJECT_ID || ""),
    __READDY_VERSION_ID__: JSON.stringify(process.env.VERSION_ID || ""),
    __READDY_AI_DOMAIN__: JSON.stringify(process.env.READDY_AI_DOMAIN || ""),
  },
  plugins: [
    formiLocalPostsApi(),
    formiLocalAccountApi(),
    formiLocalEditorialPostsApi(),
    formiLocalAnalyticsApi(),
    formiLocalAdvertisingApi(),
    react(),
    AutoImport({
      imports: [
        {
          react: [
            ["default", "React"],
            "useState",
            "useEffect",
            "useContext",
            "useReducer",
            "useCallback",
            "useMemo",
            "useRef",
            "useImperativeHandle",
            "useLayoutEffect",
            "useDebugValue",
            "useDeferredValue",
            "useId",
            "useInsertionEffect",
            "useSyncExternalStore",
            "useTransition",
            "startTransition",
            "lazy",
            "memo",
            "forwardRef",
            "createContext",
            "createElement",
            "cloneElement",
            "isValidElement",
          ],
        },
        {
          "react-router-dom": [
            "useNavigate",
            "useLocation",
            "useParams",
            "useSearchParams",
            "Link",
            "NavLink",
            "Navigate",
            "Outlet",
          ],
        },
        // React i18n
        {
          "react-i18next": ["useTranslation", "Trans"],
        },
      ],
      dts: true,
    }),
  ],
  base,
  build: {
    sourcemap: isPreview,
    outDir: 'out',
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 3000,
    host: "0.0.0.0",
  },
});
