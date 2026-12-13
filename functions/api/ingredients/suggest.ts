export async function onRequestGet(context: { request: Request }) {
  const reqUrl = new URL(context.request.url);
  const recipe = reqUrl.searchParams.get('recipe')?.trim() || '';
  const ingredient = reqUrl.searchParams.get('ingredient')?.trim() || '';

  if (!recipe || !ingredient) {
    return Response.json({ error: 'Rezept und Zutat erforderlich', suggestion: null, examples: [] }, { status: 400 });
  }

  try {
    const q = `${recipe} ${ingredient} Rezept`;
    const searchRes = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RezeptbuchApp/1.0)' },
      signal: AbortSignal.timeout(5000),
    });
    if (!searchRes.ok) return Response.json({ suggestion: null, examples: [] });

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
              // ignore invalid JSON-LD
            }
          }
        } catch {
          // ignore unreachable page
        }
      })
    );

    return Response.json({
      suggestion: examples[0] ?? null,
      examples: examples.slice(0, 3),
    });
  } catch {
    return Response.json({ suggestion: null, examples: [] });
  }
}
