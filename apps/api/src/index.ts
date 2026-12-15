import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { desc, eq } from 'drizzle-orm';
import { ALL_CATEGORIES, analyzeImport, searchCaloriesOnline } from '@rezepte/shared';
import type { Recipe } from '@rezepte/shared';
import * as schema from './db/schema.ts';
import {
  exportBundleAsJson,
  exportRecipeAsJsonLd,
  exportRecipeAsMarkdown,
  exportRecipesAsCsv,
} from './exporters.ts';

type Env = {
  DATABASE_URL?: string;
  HOUSEHOLD_PIN?: string;
  PIXABAY_API_KEY?: string;
  PEXELS_API_KEY?: string;
  CLOUD_STORAGE_LIMIT_MB?: string;
  MEDIA_BUCKET?: R2Bucket;
};

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors());

let schemaInitialized = false;

async function ensureSchema(databaseUrl: string) {
  if (schemaInitialized) return;
  const sql = neon(databaseUrl);
  await sql`
    CREATE TABLE IF NOT EXISTS recipes (
      id UUID PRIMARY KEY,
      external_id INTEGER UNIQUE,
      legacy_id TEXT,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT,
      status TEXT NOT NULL DEFAULT 'published',
      category_id TEXT NOT NULL,
      legacy_category TEXT,
      description TEXT,
      servings DOUBLE PRECISION,
      yield_text TEXT,
      prep_minutes INTEGER,
      cook_minutes INTEGER,
      rest_minutes INTEGER,
      total_minutes INTEGER,
      difficulty TEXT,
      cuisine TEXT,
      diets JSONB NOT NULL DEFAULT '[]'::jsonb,
      allergens JSONB NOT NULL DEFAULT '[]'::jsonb,
      equipment JSONB NOT NULL DEFAULT '[]'::jsonb,
      oven_temperature JSONB,
      source JSONB,
      source_date TEXT,
      rating INTEGER,
      rating_average DOUBLE PRECISION,
      rating_count INTEGER NOT NULL DEFAULT 0,
      cooked_count INTEGER NOT NULL DEFAULT 0,
      last_cooked_at TIMESTAMPTZ,
      image_id UUID,
      language TEXT NOT NULL DEFAULT 'de',
      notes TEXT,
      legacy_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
      original_ingredients TEXT NOT NULL,
      original_instructions TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      derived_from_id UUID,
      similar_to_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      duplicate_candidate_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
      ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
      steps JSONB NOT NULL DEFAULT '[]'::jsonb,
      tags JSONB NOT NULL DEFAULT '[]'::jsonb,
      version INTEGER NOT NULL DEFAULT 1,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_by UUID,
      updated_by UUID
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS cloud_photos (
      id UUID PRIMARY KEY,
      recipe_id UUID NOT NULL,
      thumb_data_url TEXT NOT NULL,
      detail_data_url TEXT NOT NULL,
      source_origin TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS cloud_ingredient_icons (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      data_url TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS cloud_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS import_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      file_name TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      report JSONB NOT NULL,
      rolled_back BOOLEAN NOT NULL DEFAULT FALSE,
      executed_by UUID,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  schemaInitialized = true;
}

function getDb(env: Env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL ist nicht konfiguriert.');
  }
  const sql = neon(env.DATABASE_URL);
  return drizzle(sql, { schema });
}

function checkPin(c: { env: Env; req: { header: (name: string) => string | undefined } }): boolean {
  const required = c.env.HOUSEHOLD_PIN?.trim();
  if (!required) return true;
  const provided = c.req.header('X-Household-Pin')?.trim();
  return provided === required;
}

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'rezepte-api', timestamp: new Date().toISOString() });
});

app.get('/api/sync/status', async (c) => {
  const cloudEnabled = Boolean(c.env?.DATABASE_URL);
  const pinRequired = Boolean(c.env?.HOUSEHOLD_PIN?.trim());
  const pinValid = checkPin(c);
  if (!cloudEnabled) {
    return c.json({
      cloudEnabled: false,
      pinRequired,
      pinValid,
      envKeys: Object.keys((c.env as Record<string, unknown>) ?? {}),
    });
  }
  try {
    await ensureSchema(c.env.DATABASE_URL!);
    const sql = neon(c.env.DATABASE_URL!);
    const [rCount] = await sql`SELECT COUNT(*)::int AS count FROM recipes`;
    const [pCount] = await sql`SELECT COUNT(*)::int AS count FROM cloud_photos`;
    const [iCount] = await sql`SELECT COUNT(*)::int AS count FROM cloud_ingredient_icons`;
    const [dbSize] = await sql`SELECT pg_database_size(current_database())::bigint AS bytes`;
    const storageUsedBytes = Number(dbSize?.bytes ?? 0);
    const limitMb = Number(c.env.CLOUD_STORAGE_LIMIT_MB || 512) || 512;
    const storageLimitBytes = limitMb * 1024 * 1024;
    return c.json({
      cloudEnabled: true,
      pinRequired,
      pinValid,
      recipeCount: rCount?.count ?? 0,
      photoCount: pCount?.count ?? 0,
      iconCount: iCount?.count ?? 0,
      storageUsedBytes,
      storageLimitBytes,
    });
  } catch (err) {
    return c.json({ cloudEnabled: false, pinRequired, pinValid, error: (err as Error).message });
  }
});

app.get('/api/sync/pull', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const db = getDb(c.env);
  const sql = neon(c.env.DATABASE_URL);

  const recipeRows = await db.select().from(schema.recipes).orderBy(desc(schema.recipes.updatedAt));
  const photoRows = await sql`SELECT id, recipe_id, thumb_data_url, detail_data_url, source_origin, created_at FROM cloud_photos`;
  const iconRows = await sql`SELECT key, label, data_url, created_at FROM cloud_ingredient_icons`;

  return c.json({
    recipes: recipeRows,
    photos: photoRows.map((p) => ({
      id: p.id,
      recipeId: p.recipe_id,
      thumbDataUrl: p.thumb_data_url,
      detailDataUrl: p.detail_data_url,
      sourceOrigin: p.source_origin ?? undefined,
      createdAt: p.created_at,
      synced: true,
    })),
    ingredientIcons: iconRows.map((i) => ({
      key: i.key,
      label: i.label,
      dataUrl: i.data_url,
      createdAt: i.created_at,
    })),
  });
});

app.get('/api/sync/pull-recipes', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const db = getDb(c.env);
  const sql = neon(c.env.DATABASE_URL);

  const recipeRows = await db.select().from(schema.recipes).orderBy(desc(schema.recipes.updatedAt));
  const iconRows = await sql`SELECT key, label, data_url, created_at FROM cloud_ingredient_icons`;
  const settingRows = await sql`SELECT key, value FROM cloud_settings`;
  const photoIdRows = await sql`SELECT id FROM cloud_photos ORDER BY created_at ASC`;

  return c.json({
    recipes: recipeRows,
    ingredientIcons: iconRows.map((i) => ({
      key: i.key,
      label: i.label,
      dataUrl: i.data_url,
      createdAt: i.created_at,
    })),
    settings: settingRows.map((s) => ({
      key: s.key,
      value: s.value,
    })),
    photoIds: photoIdRows.map((p) => String(p.id)),
  });
});

app.post('/api/sync/pull-photos-batch', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  const body = (await c.req.json().catch(() => ({}))) as { ids?: string[] };
  const ids = Array.isArray(body.ids) ? body.ids.slice(0, 30) : [];
  if (ids.length === 0) return c.json({ photos: [] });

  await ensureSchema(c.env.DATABASE_URL);
  const sql = neon(c.env.DATABASE_URL);
  const photoRows = await sql`
    SELECT id, recipe_id, thumb_data_url, detail_data_url, source_origin, created_at
    FROM cloud_photos
    WHERE id = ANY(${ids})
  `;

  return c.json({
    photos: photoRows.map((p) => ({
      id: p.id,
      recipeId: p.recipe_id,
      thumbDataUrl: p.thumb_data_url,
      detailDataUrl: p.detail_data_url,
      sourceOrigin: p.source_origin ?? undefined,
      createdAt: p.created_at,
      synced: true,
    })),
  });
});

app.get('/api/categories', (c) => {
  return c.json({ categories: ALL_CATEGORIES });
});

app.get('/api/recipes', async (c) => {
  const db = getDb(c.env);
  const status = c.req.query('status') || 'published';
  const rows = await db
    .select()
    .from(schema.recipes)
    .where(eq(schema.recipes.status, status))
    .orderBy(desc(schema.recipes.updatedAt));
  return c.json({ recipes: rows });
});

app.get('/api/recipes/:id', async (c) => {
  const db = getDb(c.env);
  const id = c.req.param('id');
  const [row] = await db.select().from(schema.recipes).where(eq(schema.recipes.id, id));
  if (!row) return c.json({ error: 'Rezept nicht gefunden.' }, 404);
  return c.json({ recipe: row });
});

app.put('/api/recipes/:id', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const db = getDb(c.env);
  const r = await c.req.json<Recipe>();

  const [existing] = await db.select().from(schema.recipes).where(eq(schema.recipes.id, r.id));
  if (!existing) {
    await db.insert(schema.recipes).values({
      ...(r as unknown as typeof schema.recipes.$inferInsert),
      createdAt: new Date(r.createdAt),
      updatedAt: new Date(r.updatedAt),
    });
  } else {
    await db
      .update(schema.recipes)
      .set({
        title: r.title,
        subtitle: r.subtitle ?? null,
        status: r.status,
        categoryId: r.categoryId,
        servings: r.servings ?? null,
        yieldText: r.yieldText ?? null,
        rating: r.rating ?? null,
        ratingAverage: r.ratingAverage ?? null,
        ratingCount: r.ratingCount ?? 0,
        cookedCount: r.cookedCount ?? 0,
        lastCookedAt: r.lastCookedAt ? new Date(r.lastCookedAt) : null,
        notes: r.notes ?? null,
        ingredients: r.ingredients,
        steps: r.steps,
        tags: r.tags,
        contentHash: r.contentHash,
        version: r.version,
        updatedAt: new Date(r.updatedAt),
      })
      .where(eq(schema.recipes.id, r.id));
  }
  return c.json({ ok: true });
});

app.put('/api/photos', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const sql = neon(c.env.DATABASE_URL);
  const p = await c.req.json<{
    id: string;
    recipeId: string;
    thumbDataUrl: string;
    detailDataUrl: string;
    sourceOrigin?: string;
    createdAt: string;
  }>();

  await sql`DELETE FROM cloud_photos WHERE recipe_id = ${p.recipeId} AND id <> ${p.id}`;
  await sql`
    INSERT INTO cloud_photos (id, recipe_id, thumb_data_url, detail_data_url, source_origin, created_at)
    VALUES (${p.id}, ${p.recipeId}, ${p.thumbDataUrl}, ${p.detailDataUrl}, ${p.sourceOrigin ?? null}, ${p.createdAt})
    ON CONFLICT (id) DO UPDATE SET
      thumb_data_url = EXCLUDED.thumb_data_url,
      detail_data_url = EXCLUDED.detail_data_url,
      source_origin = EXCLUDED.source_origin
  `;
  return c.json({ ok: true });
});

app.put('/api/ingredient-icons', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const sql = neon(c.env.DATABASE_URL);
  const icon = await c.req.json<{ key: string; label: string; dataUrl: string; createdAt: string }>();

  await sql`
    INSERT INTO cloud_ingredient_icons (key, label, data_url, created_at)
    VALUES (${icon.key}, ${icon.label}, ${icon.dataUrl}, ${icon.createdAt})
    ON CONFLICT (key) DO UPDATE SET
      label = EXCLUDED.label,
      data_url = EXCLUDED.data_url
  `;
  return c.json({ ok: true });
});

app.delete('/api/ingredient-icons/:key', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const sql = neon(c.env.DATABASE_URL);
  const key = decodeURIComponent(c.req.param('key'));
  await sql`DELETE FROM cloud_ingredient_icons WHERE key = ${key}`;
  return c.json({ ok: true });
});

app.put('/api/settings/:key', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const sql = neon(c.env.DATABASE_URL);
  const key = decodeURIComponent(c.req.param('key'));
  const body = await c.req.json<{ value: unknown }>();
  await sql`
    INSERT INTO cloud_settings (key, value, updated_at)
    VALUES (${key}, ${JSON.stringify(body.value)}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET
      value = EXCLUDED.value,
      updated_at = NOW()
  `;
  return c.json({ ok: true });
});

app.post('/api/import/dry-run', async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return c.json({ error: 'Bitte eine XLSX-, CSV- oder JSON-Datei hochladen.' }, 400);
  }
  await ensureSchema(c.env.DATABASE_URL!);
  const db = getDb(c.env);
  const existingRows = await db.select().from(schema.recipes);
  const buf = await file.arrayBuffer();
  const report = analyzeImport(buf, file.name, existingRows as unknown as Recipe[]);
  return c.json({ report });
});

app.post('/api/import/commit', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ error: 'Cloud-Datenbank nicht konfiguriert.' }, 503);
  if (!checkPin(c)) return c.json({ error: 'Haushalts-PIN erforderlich.' }, 401);

  await ensureSchema(c.env.DATABASE_URL);
  const body = await c.req.json<{
    fileName?: string;
    fileHash?: string;
    recipes: Recipe[];
    conflictDecisions?: Record<string, 'update' | 'skip' | 'duplicate'>;
  }>();

  const db = getDb(c.env);
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

    for (const r of body.recipes) {
      const safeCreated = Number.isNaN(Date.parse(r.createdAt)) ? new Date() : new Date(r.createdAt);
      const safeUpdated = Number.isNaN(Date.parse(r.updatedAt)) ? new Date() : new Date(r.updatedAt);
      await db
        .insert(schema.recipes)
        .values({
          ...(r as unknown as typeof schema.recipes.$inferInsert),
          createdAt: safeCreated,
          updatedAt: safeUpdated,
        })
        .onConflictDoUpdate({
          target: schema.recipes.id,
          set: {
            title: r.title,
            categoryId: r.categoryId,
            status: r.status,
            servings: r.servings ?? null,
            yieldText: r.yieldText ?? null,
            ingredients: r.ingredients,
            steps: r.steps,
            notes: r.notes ?? null,
            rating: r.rating ?? null,
            contentHash: r.contentHash,
            version: r.version ?? 1,
            updatedAt: safeUpdated,
          },
        });
      inserted++;
    }

  if (body.fileName && body.fileHash) {
    await db.insert(schema.importRuns).values({
      fileName: body.fileName,
      fileHash: body.fileHash,
      report: { inserted, updated, skipped, total: body.recipes.length },
    });
  }

  return c.json({ ok: true, inserted, updated, skipped });
});

app.get('/api/export/:format', async (c) => {
  const format = c.req.param('format');
  const db = getDb(c.env);
  const rows = (await db.select().from(schema.recipes)) as unknown as Recipe[];

  if (format === 'json') {
    return c.json(exportBundleAsJson(rows));
  }
  if (format === 'jsonld') {
    return c.json(rows.map((r) => exportRecipeAsJsonLd(r)));
  }
  if (format === 'csv') {
    const csv = exportRecipesAsCsv(rows);
    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="rezepte-export.csv"',
      },
    });
  }
  if (format === 'markdown') {
    const md = rows.map((r) => exportRecipeAsMarkdown(r)).join('\n\n---\n\n');
    return new Response(md, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': 'attachment; filename="rezepte-export.md"',
      },
    });
  }
  return c.json({ error: 'Unbekanntes Exportformat.' }, 400);
});

app.get('/api/calories/search', async (c) => {
  const q = c.req.query('q')?.trim() || '';
  if (!q) return c.json({ error: 'Suchbegriff fehlt', results: [] }, 400);
  try {
    const results = await searchCaloriesOnline(q);
    return c.json({ query: q, results });
  } catch (err) {
    return c.json({ error: (err as Error).message, results: [] }, 500);
  }
});

app.get('/api/images/search', async (c) => {
  const rawQ = c.req.query('q')?.trim() || '';
  const q = rawQ.replace(/[´`’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const limit = Math.min(15, Math.max(1, Number(c.req.query('limit')) || 3));
  if (!q) return c.json({ error: 'Suchbegriff fehlt', results: [] }, 400);

  interface ImageHit {
    id: string;
    title: string;
    thumbUrl: string;
    fullUrl: string;
    sourceName: string;
    sourceUrl?: string;
  }

  const tried: string[] = [];

  const runDdg = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    tried.push('DuckDuckGo');
    try {
      const tokenRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
        signal: AbortSignal.timeout(4000),
      });
      const html = await tokenRes.text();
      const vqdMatch = html.match(/vqd=["']?([^"'&]+)/i);
      if (!vqdMatch) return { provider: 'DuckDuckGo', items: [] };
      const imgRes = await fetch(
        `https://duckduckgo.com/i.js?l=de-de&o=json&q=${encodeURIComponent(q)}&vqd=${encodeURIComponent(
          vqdMatch[1]
        )}&f=,,,&p=1`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)',
            Referer: 'https://duckduckgo.com/',
          },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!imgRes.ok) return { provider: 'DuckDuckGo', items: [] };
      const data = (await imgRes.json()) as {
        results?: Array<{ title?: string; thumbnail?: string; image?: string; url?: string; source?: string }>;
      };
      return {
        provider: 'DuckDuckGo',
        items: (data.results ?? []).slice(0, limit).map((r, idx) => ({
          id: `ddg-${idx}`,
          title: r.title || q,
          thumbUrl: r.thumbnail || r.image || '',
          fullUrl: r.image || r.thumbnail || '',
          sourceName: r.source || 'Websuche',
          sourceUrl: r.url,
        })),
      };
    } catch {
      return { provider: 'DuckDuckGo', items: [] };
    }
  };

  const runPixabay = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    if (!c.env.PIXABAY_API_KEY) {
      tried.push('Pixabay (kein Key)');
      return { provider: 'Pixabay', items: [] };
    }
    tried.push('Pixabay');
    try {
      const pxRes = await fetch(
        `https://pixabay.com/api/?key=${encodeURIComponent(c.env.PIXABAY_API_KEY)}&q=${encodeURIComponent(
          q
        )}&image_type=photo&lang=de&per_page=${Math.max(5, limit)}&safesearch=true`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (!pxRes.ok) return { provider: 'Pixabay', items: [] };
      const data = (await pxRes.json()) as {
        hits?: Array<{ id: number; tags?: string; webformatURL?: string; largeImageURL?: string; pageURL?: string }>;
      };
      return {
        provider: 'Pixabay',
        items: (data.hits ?? []).slice(0, limit).map((r) => ({
          id: `px-${r.id}`,
          title: r.tags || q,
          thumbUrl: r.webformatURL || r.largeImageURL || '',
          fullUrl: r.largeImageURL || r.webformatURL || '',
          sourceName: 'Pixabay',
          sourceUrl: r.pageURL,
        })),
      };
    } catch {
      return { provider: 'Pixabay', items: [] };
    }
  };

  const runPexels = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    if (!c.env.PEXELS_API_KEY) {
      tried.push('Pexels (kein Key)');
      return { provider: 'Pexels', items: [] };
    }
    tried.push('Pexels');
    try {
      const peRes = await fetch(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${Math.max(5, limit)}&locale=de-DE`,
        {
          headers: { Authorization: c.env.PEXELS_API_KEY },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (!peRes.ok) return { provider: 'Pexels', items: [] };
      const data = (await peRes.json()) as {
        photos?: Array<{
          id: number;
          alt?: string;
          url?: string;
          src?: { medium?: string; large?: string; original?: string };
        }>;
      };
      return {
        provider: 'Pexels',
        items: (data.photos ?? []).slice(0, limit).map((r) => ({
          id: `pe-${r.id}`,
          title: r.alt || q,
          thumbUrl: r.src?.medium || r.src?.large || '',
          fullUrl: r.src?.large || r.src?.original || r.src?.medium || '',
          sourceName: 'Pexels',
          sourceUrl: r.url,
        })),
      };
    } catch {
      return { provider: 'Pexels', items: [] };
    }
  };

  const runOpenverse = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    tried.push('Openverse');
    try {
      const ovRes = await fetch(
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${Math.max(5, limit)}`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (!ovRes.ok) return { provider: 'Openverse', items: [] };
      const data = (await ovRes.json()) as {
        results?: Array<{ id: string; title?: string; thumbnail?: string; url: string; source?: string; foreign_landing_url?: string }>;
      };
      return {
        provider: 'Openverse',
        items: (data.results ?? []).slice(0, limit).map((r) => ({
          id: `ov-${r.id}`,
          title: r.title || q,
          thumbUrl: r.thumbnail || r.url,
          fullUrl: r.url,
          sourceName: r.source || 'Openverse',
          sourceUrl: r.foreign_landing_url,
        })),
      };
    } catch {
      return { provider: 'Openverse', items: [] };
    }
  };

  const runWikipedia = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    tried.push('Wikipedia (DE)');
    try {
      const wikiRes = await fetch(
        `https://de.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
          q
        )}&redirects=1&prop=pageimages&pithumbsize=600&format=json`,
        {
          headers: { 'User-Agent': 'RezeptbuchApp/1.0' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!wikiRes.ok) return { provider: 'Wikipedia (DE)', items: [] };
      const data = (await wikiRes.json()) as {
        query?: { pages?: Record<string, { pageid?: number; title?: string; thumbnail?: { source?: string } }> };
      };
      return {
        provider: 'Wikipedia (DE)',
        items: Object.values(data.query?.pages ?? {})
          .filter((p) => p.thumbnail?.source && !p.thumbnail.source.endsWith('.svg'))
          .slice(0, limit)
          .map((p) => ({
            id: `wiki-${p.pageid ?? q}`,
            title: p.title || q,
            thumbUrl: p.thumbnail!.source!,
            fullUrl: p.thumbnail!.source!,
            sourceName: 'Wikipedia (DE)',
            sourceUrl: p.title ? `https://de.wikipedia.org/wiki/${encodeURIComponent(p.title)}` : undefined,
          })),
      };
    } catch {
      return { provider: 'Wikipedia (DE)', items: [] };
    }
  };

  const runTheMealDb = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    tried.push('TheMealDB');
    try {
      const mealRes = await fetch(
        `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(q)}`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (!mealRes.ok) return { provider: 'TheMealDB', items: [] };
      const data = (await mealRes.json()) as {
        meals?: Array<{ idMeal: string; strMeal: string; strMealThumb?: string; strSource?: string }> | null;
      };
      return {
        provider: 'TheMealDB',
        items: (data.meals ?? [])
          .filter((m) => Boolean(m.strMealThumb))
          .slice(0, limit)
          .map((m) => ({
            id: `meal-${m.idMeal}`,
            title: m.strMeal || q,
            thumbUrl: m.strMealThumb!,
            fullUrl: m.strMealThumb!,
            sourceName: 'TheMealDB',
            sourceUrl: m.strSource || undefined,
          })),
      };
    } catch {
      return { provider: 'TheMealDB', items: [] };
    }
  };

  const runOpenFoodFacts = async (): Promise<{ provider: string; items: ImageHit[] }> => {
    tried.push('Open Food Facts');
    try {
      const offRes = await fetch(
        `https://de.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
          q
        )}&search_simple=1&action=process&json=1&page_size=${Math.max(
          5,
          limit
        )}&fields=code,product_name,image_front_url,image_front_small_url,url`,
        {
          headers: { 'User-Agent': 'RezeptbuchApp/1.0' },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (!offRes.ok) return { provider: 'Open Food Facts', items: [] };
      const data = (await offRes.json()) as {
        products?: Array<{
          code?: string;
          product_name?: string;
          image_front_url?: string;
          image_front_small_url?: string;
          url?: string;
        }>;
      };
      return {
        provider: 'Open Food Facts',
        items: (data.products ?? [])
          .filter((p) => Boolean(p.image_front_url || p.image_front_small_url))
          .slice(0, limit)
          .map((p, idx) => ({
            id: `off-${p.code || idx}`,
            title: p.product_name || q,
            thumbUrl: p.image_front_small_url || p.image_front_url || '',
            fullUrl: p.image_front_url || p.image_front_small_url || '',
            sourceName: 'Open Food Facts',
            sourceUrl: p.url,
          })),
      };
    } catch {
      return { provider: 'Open Food Facts', items: [] };
    }
  };

  const batches = await Promise.all([
    runDdg(),
    runPixabay(),
    runPexels(),
    runOpenverse(),
    runWikipedia(),
    runTheMealDb(),
    runOpenFoodFacts(),
  ]);

  const combined: ImageHit[] = [];
  const seenUrls = new Set<string>();
  const activeProviders: string[] = [];

  for (const batch of batches) {
    if (batch.items.length > 0) {
      let addedFromBatch = false;
      for (const item of batch.items) {
        if (!item.fullUrl || seenUrls.has(item.fullUrl)) continue;
        seenUrls.add(item.fullUrl);
        combined.push(item);
        addedFromBatch = true;
        if (combined.length >= limit) break;
      }
      if (addedFromBatch) activeProviders.push(batch.provider);
    }
    if (combined.length >= limit) break;
  }

  return c.json({
    results: combined,
    provider: activeProviders.join(' + ') || undefined,
    tried,
  });
});

app.get('/api/ingredients/suggest', async (c) => {
  const recipe = c.req.query('recipe')?.trim() || '';
  const ingredient = c.req.query('ingredient')?.trim() || '';
  if (!recipe || !ingredient) {
    return c.json({ error: 'Rezept und Zutat erforderlich', suggestion: null, examples: [] }, 400);
  }
  try {
    const q = `${recipe} ${ingredient} Rezept`;
    const searchRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
      signal: AbortSignal.timeout(5000),
    });
    if (!searchRes.ok) return c.json({ suggestion: null, examples: [] });
    const html = await searchRes.text();
    const urlMatches = Array.from(html.matchAll(/uddg=([^"&]+)/g))
      .map((m) => decodeURIComponent(m[1]))
      .filter((u) => /^https?:\/\//i.test(u) && !u.includes('duckduckgo.com'))
      .slice(0, 4);

    const examples: Array<{ quantity: string; unit: string; line: string; source: string }> = [];
    const ingLower = ingredient.toLowerCase().split(/\s+/)[0] || ingredient.toLowerCase();

    await Promise.all(
      urlMatches.map(async (targetUrl) => {
        try {
          const pageRes = await fetch(targetUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
            signal: AbortSignal.timeout(4000),
          });
          if (!pageRes.ok) return;
          const pageHtml = await pageRes.text();
          const ldMatches = Array.from(
            pageHtml.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
          );
          for (const m of ldMatches) {
            try {
              const parsed = JSON.parse(m[1]);
              const items = Array.isArray(parsed) ? parsed : parsed['@graph'] ? parsed['@graph'] : [parsed];
              for (const item of items) {
                if (
                  item &&
                  (item['@type'] === 'Recipe' || (Array.isArray(item['@type']) && item['@type'].includes('Recipe')))
                ) {
                  const list: string[] = Array.isArray(item.recipeIngredient) ? item.recipeIngredient : [];
                  for (const line of list) {
                    if (typeof line === 'string' && line.toLowerCase().includes(ingLower)) {
                      const qm = line
                        .trim()
                        .match(/^(\d+(?:[.,]\d+)?)\s*(dag|kg|ml|el|tl|stk|stück|prise|g|l)?\.?\s+/i);
                      if (qm) {
                        const host = new URL(targetUrl).hostname.replace(/^www\./, '');
                        examples.push({
                          quantity: qm[1].replace(',', '.'),
                          unit: qm[2] || '',
                          line: line.trim(),
                          source: host,
                        });
                      }
                    }
                  }
                }
              }
            } catch {
              // ignore
            }
          }
        } catch {
          // ignore
        }
      })
    );
    return c.json({ suggestion: examples[0] ?? null, examples: examples.slice(0, 3) });
  } catch {
    return c.json({ suggestion: null, examples: [] });
  }
});

app.get('/api/images/proxy', async (c) => {
  const target = c.req.query('url');
  if (!target || !/^https?:\/\//i.test(target)) {
    return c.text('Ungültige Bild-URL', 400);
  }
  const upstream = await fetch(target, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
  });
  if (!upstream.ok) return c.text('Bild konnte nicht geladen werden', 502);
  const ct = upstream.headers.get('content-type') || 'image/jpeg';
  if (!ct.startsWith('image/')) return c.text('Kein Bildinhalt', 400);
  const buf = await upstream.arrayBuffer();
  if (buf.byteLength > 10 * 1024 * 1024) return c.text('Bild zu groß (> 10 MB)', 413);
  return new Response(buf, {
    headers: {
      'Content-Type': ct,
      'Cache-Control': 'public, max-age=3600',
    },
  });
});

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env) {
    if (!env.DATABASE_URL || !env.MEDIA_BUCKET) return;
    const db = getDb(env);
    const rows = (await db.select().from(schema.recipes)) as unknown as Recipe[];
    const bundle = exportBundleAsJson(rows);
    const key = `backups/daily-${new Date().toISOString().slice(0, 10)}.json`;
    await env.MEDIA_BUCKET.put(key, JSON.stringify(bundle));
  },
};
