import pg from 'pg';
import { pgPoolConfig } from '../server/api/_database.js';
import { readEnv } from '../server/api/_env.js';
import {
  demoArtalyPlacement,
  resolveContextualSponsorForPost,
  resolveFixedSponsorPlacements,
  trackAdvertisingEvent,
} from '../server/api/_advertising.js';

const { Pool } = pg;

const databaseUrl = readEnv('DATABASE_URL', 'SUPABASE_DATABASE_URL', 'SUPABASE_DB_URL');
const demoSponsor = readEnv('ASNOTICIAS_ADVERTISING_DEMO_SPONSOR', 'VITE_ASNOTICIAS_ADVERTISING_DEMO_SPONSOR');

const pool = databaseUrl
  ? new Pool({
      ...pgPoolConfig(databaseUrl),
      max: 2,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 8000,
      allowExitOnIdle: true,
    })
  : null;

function single(value: unknown) {
  return String(Array.isArray(value) ? value[0] : value || '').trim();
}

function json(response, status: number, body: Record<string, unknown>) {
  response.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.json(body);
}

function demoFixedPlacement(placement: 'home' | 'article') {
  const sponsor = demoArtalyPlacement();
  return sponsor ? { ...sponsor, placement } : null;
}

async function loadPost(client: pg.PoolClient, postId: string, slug: string) {
  const { rows } = await client.query(
    `
    select id, slug, title, summary, category::text as category, tags, editorial_meta, is_breaking
    from public.posts
    where deleted_at is null
      and status = 'published'::public.post_status
      and (published_at is null or published_at <= now())
      and (
        ($1 <> '' and id::text = $1)
        or ($2 <> '' and slug = $2)
      )
    limit 1
    `,
    [postId, slug],
  );
  return rows[0] || null;
}

export default async function handler(request, response) {
  const action = single(request.query?.action || request.body?.action);
  const demoRequested = ['artaly', 'artali', '1', 'true'].includes(String(demoSponsor).toLowerCase())
    || ['artaly', 'artali'].includes(single(request.query?.demo).toLowerCase());

  if (request.method === 'POST' && action === 'event') {
    if (!pool) {
      json(response, 200, { success: true, tracked: false });
      return;
    }
    const client = await pool.connect();
    try {
      await trackAdvertisingEvent(client, {
        assignmentId: single(request.body?.assignmentId || request.body?.assignment_id),
        campaignId: single(request.body?.campaignId || request.body?.campaign_id),
        postId: single(request.body?.postId || request.body?.post_id),
        eventType: single(request.body?.eventType || request.body?.event_type) === 'click' ? 'click' : 'impression',
        source: single(request.body?.source),
        href: single(request.body?.href),
        pagePath: single(request.body?.pagePath || request.body?.page_path),
        metadata: typeof request.body?.metadata === 'object' && request.body.metadata ? request.body.metadata : {},
      });
      json(response, 200, { success: true, tracked: true });
    } catch (error) {
      console.error('advertising event error', error);
      json(response, 200, { success: true, tracked: false });
    } finally {
      client.release();
    }
    return;
  }

  if (request.method !== 'GET') {
    json(response, 405, { success: false, error: 'Método no permitido.' });
    return;
  }

  const fixedPlacementRaw = single(request.query?.fixedPlacement || request.query?.fixed_placement || request.query?.premiumPlacement);
  const fixedPlacement = fixedPlacementRaw === 'home' || fixedPlacementRaw === 'article' ? fixedPlacementRaw : '';
  const postId = single(request.query?.post_id || request.query?.postId);
  const slug = single(request.query?.slug);
  if (fixedPlacement) {
    if (!pool) {
      const sponsor = demoRequested ? demoFixedPlacement(fixedPlacement) : null;
      json(response, 200, { success: true, sponsor, sponsors: sponsor ? [sponsor] : [], demo: demoRequested });
      return;
    }
    const client = await pool.connect();
    try {
      const demoPlacement = demoRequested ? demoFixedPlacement(fixedPlacement) : null;
      const sponsors = demoRequested
        ? (demoPlacement ? [demoPlacement] : [])
        : await resolveFixedSponsorPlacements(client, fixedPlacement);
      json(response, 200, { success: true, sponsor: sponsors[0] || null, sponsors, demo: demoRequested });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || '');
      if (demoRequested || /advertising_|does not exist|relation .* does not exist/i.test(message)) {
        const sponsor = demoFixedPlacement(fixedPlacement);
        json(response, 200, { success: true, sponsor, sponsors: sponsor ? [sponsor] : [], demo: true });
        return;
      }
      console.error('advertising fixed placement error', error);
      json(response, 500, { success: false, error: 'No se pudo cargar publicidad.' });
    } finally {
      client.release();
    }
    return;
  }

  if (!postId && !slug) {
    json(response, 400, { success: false, error: 'Post ausente.' });
    return;
  }

  if (!pool) {
    json(response, 200, { success: true, sponsor: demoRequested ? demoArtalyPlacement() : null, demo: demoRequested });
    return;
  }

  const client = await pool.connect();
  try {
    const post = await loadPost(client, postId, slug);
    if (!post) {
      json(response, 404, { success: false, error: 'Noticia no encontrada.' });
      return;
    }
    const sponsor = demoRequested ? demoArtalyPlacement(post) : await resolveContextualSponsorForPost(client, post, { assign: true });
    json(response, 200, { success: true, sponsor, demo: demoRequested });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error || '');
    if (demoRequested || /advertising_|does not exist|relation .* does not exist/i.test(message)) {
      json(response, 200, { success: true, sponsor: demoArtalyPlacement(), demo: true });
      return;
    }
    console.error('advertising placement error', error);
    json(response, 500, { success: false, error: 'No se pudo cargar patrocinio.' });
  } finally {
    client.release();
  }
}
