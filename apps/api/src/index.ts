import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { desc, eq } from 'drizzle-orm';
import { ALL_CATEGORIES, analyzeImport } from '@rezepte/shared';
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
  MEDIA_BUCKET?: R2Bucket;
};

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors());

function getDb(env: Env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL ist nicht konfiguriert.');
  }
  const sql = neon(env.DATABASE_URL);
  return drizzle(sql, { schema });
}

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'rezepte-api', timestamp: new Date().toISOString() });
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

app.post('/api/import/dry-run', async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return c.json({ error: 'Bitte eine XLSX-, CSV- oder JSON-Datei hochladen.' }, 400);
  }
  const db = getDb(c.env);
  const existingRows = await db.select().from(schema.recipes);
  const buf = await file.arrayBuffer();
  const report = analyzeImport(buf, file.name, existingRows as unknown as Recipe[]);
  return c.json({ report });
});

app.post('/api/import/commit', async (c) => {
  const body = await c.req.json<{
    fileName: string;
    fileHash: string;
    recipes: Recipe[];
    conflictDecisions?: Record<string, 'update' | 'skip' | 'duplicate'>;
  }>();

  const db = getDb(c.env);
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  for (const r of body.recipes) {
    const [existing] = r.externalId
      ? await db.select().from(schema.recipes).where(eq(schema.recipes.externalId, r.externalId))
      : [];

    if (!existing) {
      await db.insert(schema.recipes).values({
        ...(r as unknown as typeof schema.recipes.$inferInsert),
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      });
      inserted++;
    } else if (existing.contentHash !== r.contentHash) {
      const decision = body.conflictDecisions?.[r.id] ?? 'update';
      if (decision === 'skip') {
        skipped++;
        continue;
      }
      await db
        .update(schema.recipes)
        .set({
          title: r.title,
          categoryId: r.categoryId,
          ingredients: r.ingredients,
          steps: r.steps,
          notes: r.notes,
          contentHash: r.contentHash,
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(schema.recipes.id, existing.id));
      updated++;
    } else {
      skipped++;
    }
  }

  await db.insert(schema.importRuns).values({
    fileName: body.fileName,
    fileHash: body.fileHash,
    report: { inserted, updated, skipped, total: body.recipes.length },
  });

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

app.get('/api/images/search', async (c) => {
  const q = c.req.query('q')?.trim() || '';
  const limit = Math.min(15, Math.max(1, Number(c.req.query('limit')) || 3));
  if (!q) return c.json({ error: 'Suchbegriff fehlt', results: [] }, 400);
  try {
    const tokenRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
      signal: AbortSignal.timeout(5000),
    });
    const html = await tokenRes.text();
    const vqdMatch = html.match(/vqd=["']?([^"'&]+)/i);
    if (vqdMatch) {
      const imgRes = await fetch(
        `https://duckduckgo.com/i.js?l=de-de&o=json&q=${encodeURIComponent(q)}&vqd=${encodeURIComponent(
          vqdMatch[1]
        )}&f=,,,&p=1`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)',
            Referer: 'https://duckduckgo.com/',
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (imgRes.ok) {
        const data = (await imgRes.json()) as {
          results?: Array<{ title?: string; thumbnail?: string; image?: string; url?: string; source?: string }>;
        };
        const results = (data.results ?? []).slice(0, limit).map((r, idx) => ({
          id: `ddg-${idx}`,
          title: r.title || q,
          thumbUrl: r.thumbnail || r.image || '',
          fullUrl: r.image || r.thumbnail || '',
          sourceName: r.source || 'Websuche',
          sourceUrl: r.url,
        }));
        if (results.length > 0) return c.json({ results });
      }
    }
  } catch {
    // Fallback to Openverse
  }
  try {
    const ovRes = await fetch(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${Math.max(5, limit)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (ovRes.ok) {
      const data = (await ovRes.json()) as {
        results?: Array<{ id: string; title?: string; thumbnail?: string; url: string; source?: string; foreign_landing_url?: string }>;
      };
      const results = (data.results ?? []).slice(0, limit).map((r) => ({
        id: `ov-${r.id}`,
        title: r.title || q,
        thumbUrl: r.thumbnail || r.url,
        fullUrl: r.url,
        sourceName: r.source || 'Openverse',
        sourceUrl: r.foreign_landing_url,
      }));
      return c.json({ results });
    }
  } catch {
    // ignore
  }
  return c.json({ results: [] });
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
