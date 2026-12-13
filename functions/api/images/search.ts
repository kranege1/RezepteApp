export async function onRequestGet(context: { request: Request }) {
  const url = new URL(context.request.url);
  const q = url.searchParams.get('q')?.trim() || '';
  const limit = Math.min(15, Math.max(1, Number(url.searchParams.get('limit')) || 3));

  if (!q) {
    return Response.json({ error: 'Suchbegriff fehlt', results: [] }, { status: 400 });
  }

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
        if (results.length > 0) {
          return Response.json({ results });
        }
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
      return Response.json({ results });
    }
  } catch {
    // ignore
  }

  return Response.json({ results: [] });
}
