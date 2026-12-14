import { execSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import { searchCaloriesOnline } from '../../packages/shared/src/calorieSearch.ts';

function resolveAppVersion(): string {
  const envSha = (
    process.env.WORKERS_CI_COMMIT_SHA ||
    process.env.CF_PAGES_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    ''
  ).slice(0, 7);
  let sha = envSha;
  try {
    if (!sha) {
      sha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    }
  } catch {
    // ignore
  }
  try {
    const count = Number(execSync('git rev-list --count HEAD', { encoding: 'utf8' }).trim());
    if (Number.isFinite(count) && count > 1) {
      return `V1.${count}${sha ? ` (${sha})` : ''}`;
    }
  } catch {
    // ignore shallow or missing git
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${String(now.getFullYear()).slice(-2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}.${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  return `V1.${stamp}${sha ? ` (${sha})` : ''}`;
}

const APP_VERSION = resolveAppVersion();
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

async function searchDuckDuckGoImages(query: string, limit = 3) {
  const tokenRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
    signal: AbortSignal.timeout(5000),
  });
  const html = await tokenRes.text();
  const vqdMatch = html.match(/vqd=["']?([^"'&]+)/i);
  if (!vqdMatch) return [];

  const imgRes = await fetch(
    `https://duckduckgo.com/i.js?l=de-de&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(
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
  if (!imgRes.ok) return [];
  const data = (await imgRes.json()) as {
    results?: Array<{ title?: string; thumbnail?: string; image?: string; url?: string; source?: string }>;
  };
  return (data.results ?? []).slice(0, limit).map((r, idx) => ({
    id: `ddg-${idx}`,
    title: r.title || query,
    thumbUrl: r.thumbnail || r.image || '',
    fullUrl: r.image || r.thumbnail || '',
    sourceName: r.source || 'Websuche',
    sourceUrl: r.url,
  }));
}

async function searchOpenverseImages(query: string, limit = 3) {
  const res = await fetch(
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.max(5, limit)}`,
    { signal: AbortSignal.timeout(5000) }
  );
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{ id: string; title?: string; thumbnail?: string; url: string; source?: string; foreign_landing_url?: string }>;
  };
  return (data.results ?? []).slice(0, limit).map((r) => ({
    id: `ov-${r.id}`,
    title: r.title || query,
    thumbUrl: r.thumbnail || r.url,
    fullUrl: r.url,
    sourceName: r.source || 'Openverse',
    sourceUrl: r.foreign_landing_url,
  }));
}

async function suggestIngredientQuantity(recipeTitle: string, ingredientName: string) {
  const q = `${recipeTitle} ${ingredientName} Rezept`;
  const searchRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
    signal: AbortSignal.timeout(5000),
  });
  if (!searchRes.ok) return { suggestion: null, examples: [] };
  const html = await searchRes.text();
  const urlMatches = Array.from(html.matchAll(/uddg=([^"&]+)/g))
    .map((m) => decodeURIComponent(m[1]))
    .filter((u) => /^https?:\/\//i.test(u) && !u.includes('duckduckgo.com'))
    .slice(0, 4);

  const examples: Array<{ quantity: string; unit: string; line: string; source: string }> = [];
  const ingLower = ingredientName.toLowerCase().split(/\s+/)[0] || ingredientName.toLowerCase();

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
              if (item && (item['@type'] === 'Recipe' || (Array.isArray(item['@type']) && item['@type'].includes('Recipe')))) {
                const list: string[] = Array.isArray(item.recipeIngredient) ? item.recipeIngredient : [];
                for (const line of list) {
                  if (typeof line === 'string' && line.toLowerCase().includes(ingLower)) {
                    const qm = line.trim().match(/^(\d+(?:[.,]\d+)?)\s*(dag|kg|ml|el|tl|stk|stück|prise|g|l)?\.?\s+/i);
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
            // ignore invalid JSON-LD block
          }
        }
      } catch {
        // ignore unreachable page
      }
    })
  );

  return {
    suggestion: examples[0] ?? null,
    examples: examples.slice(0, 3),
  };
}

function localImageSearchPlugin(): Plugin {
  return {
    name: 'local-image-search',
    configureServer(server) {
      server.middlewares.use('/api/calories/search', async (req, res) => {
        try {
          const url = new URL(req.url || '', 'http://localhost');
          const q = url.searchParams.get('q')?.trim() || '';
          if (!q) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Suchbegriff fehlt', results: [] }));
            return;
          }
          const results = await searchCaloriesOnline(q);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ query: q, results }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (err as Error).message, results: [] }));
        }
      });
      server.middlewares.use('/api/images/search', async (req, res) => {
        try {
          const url = new URL(req.url || '', 'http://localhost');
          const q = url.searchParams.get('q')?.trim() || '';
          const limit = Math.min(15, Math.max(1, Number(url.searchParams.get('limit')) || 3));
          if (!q) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Suchbegriff fehlt' }));
            return;
          }
          let results = await searchDuckDuckGoImages(q, limit).catch(() => []);
          if (results.length === 0) {
            results = await searchOpenverseImages(q, limit).catch(() => []);
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ results }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (err as Error).message, results: [] }));
        }
      });

      server.middlewares.use('/api/ingredients/suggest', async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '', 'http://localhost');
          const recipe = reqUrl.searchParams.get('recipe')?.trim() || '';
          const ingredient = reqUrl.searchParams.get('ingredient')?.trim() || '';
          if (!recipe || !ingredient) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Rezept und Zutat erforderlich' }));
            return;
          }
          const data = await suggestIngredientQuantity(recipe, ingredient);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(data));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: (err as Error).message, suggestion: null, examples: [] }));
        }
      });

      server.middlewares.use('/api/images/proxy', async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '', 'http://localhost');
          const target = reqUrl.searchParams.get('url');
          if (!target || !/^https?:\/\//i.test(target)) {
            res.statusCode = 400;
            res.end('Ungültige Bild-URL');
            return;
          }
          const upstream = await fetch(target, {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
              Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            },
            signal: AbortSignal.timeout(8000),
          });
          if (!upstream.ok) {
            res.statusCode = upstream.status;
            res.end('Bild konnte nicht geladen werden');
            return;
          }
          const ct = upstream.headers.get('content-type') || 'image/jpeg';
          if (!ct.startsWith('image/')) {
            res.statusCode = 400;
            res.end('Kein Bildinhalt');
            return;
          }
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (buf.byteLength > 10 * 1024 * 1024) {
            res.statusCode = 413;
            res.end('Bild zu groß (> 10 MB)');
            return;
          }
          res.setHeader('Content-Type', ct);
          res.setHeader('Cache-Control', 'public, max-age=3600');
          res.end(buf);
        } catch (err) {
          res.statusCode = 500;
          res.end((err as Error).message);
        }
      });
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    {
      name: 'inject-app-version-html',
      transformIndexHtml(html) {
        return html.replace(/%APP_VERSION%/g, APP_VERSION);
      },
    },
    localImageSearchPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Rezeptbuch – Koch- und Rezepte-App',
        short_name: 'Rezeptbuch',
        description: 'Persönliche Koch- und Rezeptesammlung mit Kochmodus, Eieruhr und Offline-Zugriff',
        theme_color: '#1F4235',
        background_color: '#F7F8F6',
        display: 'standalone',
        lang: 'de-AT',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,svg,png,webp}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  server: {
    port: 5173,
  },
});
