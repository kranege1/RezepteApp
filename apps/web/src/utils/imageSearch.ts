export interface WebImageCandidate {
  id: string;
  title: string;
  thumbUrl: string;
  fullUrl: string;
  sourceName: string;
  sourceUrl?: string;
  license?: string;
}

async function searchWikimediaFallback(query: string, signal?: AbortSignal): Promise<WebImageCandidate[]> {
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=600&format=json&origin=*`;
  const res = await fetch(endpoint, { signal: signal ?? AbortSignal.timeout(6000) });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title: string;
          imageinfo?: Array<{
            thumburl?: string;
            url: string;
            mime?: string;
            descriptionurl?: string;
            extmetadata?: { LicenseShortName?: { value?: string } };
          }>;
        }
      >;
    };
  };
  const pages = Object.values(data.query?.pages ?? {});
  const results: WebImageCandidate[] = [];
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info || !info.mime?.startsWith('image/')) continue;
    if (info.mime.includes('svg')) continue;
    results.push({
      id: String(p.pageid),
      title: p.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''),
      thumbUrl: info.thumburl || info.url,
      fullUrl: info.url,
      sourceName: 'Wikimedia Commons',
      sourceUrl: info.descriptionurl,
      license: info.extmetadata?.LicenseShortName?.value ?? 'CC / Public Domain',
    });
    if (results.length >= 3) break;
  }
  return results;
}

export async function searchWikipediaIngredientImage(
  term: string,
  signal?: AbortSignal
): Promise<WebImageCandidate | null> {
  try {
    const endpoint = `https://de.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      term
    )}&redirects=1&prop=pageimages&pithumbsize=300&format=json&origin=*`;
    const res = await fetch(endpoint, { signal: signal ?? AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { pages?: Record<string, { pageid?: number; title?: string; thumbnail?: { source?: string } }> };
    };
    const pages = Object.values(data.query?.pages ?? {});
    for (const p of pages) {
      if (p.thumbnail?.source && !p.thumbnail.source.endsWith('.svg')) {
        return {
          id: `wiki-${p.pageid ?? term}`,
          title: p.title || term,
          thumbUrl: p.thumbnail.source,
          fullUrl: p.thumbnail.source,
          sourceName: 'Wikipedia',
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function searchWebImagesForDish(
  query: string,
  options?: { signal?: AbortSignal; limit?: number; onStage?: (stage: string, pct: number) => void }
): Promise<WebImageCandidate[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const limit = options?.limit ?? 3;

  options?.onStage?.('Durchsuche Web-Bildquellen…', 30);
  try {
    const res = await fetch(`/api/images/search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`, {
      signal: options?.signal ?? AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as { results?: WebImageCandidate[] };
      if (data.results && data.results.length > 0) {
        options?.onStage?.('Bilder gefunden', 100);
        return data.results.slice(0, limit);
      }
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError' && options?.signal?.aborted) throw err;
    // Fallback below if API route is unavailable or timed out
  }

  options?.onStage?.('Suche bei Wikimedia Commons…', 65);
  const fallback = await searchWikimediaFallback(cleanQuery, options?.signal);
  options?.onStage?.('Abgeschlossen', 100);
  return fallback;
}

export async function fetchImageAsBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const proxyUrl = `/api/images/proxy?url=${encodeURIComponent(url)}`;
  const res = await fetch(proxyUrl, { signal: signal ?? AbortSignal.timeout(10000) });
  if (!res.ok) {
    throw new Error('Bild konnte nicht über den Proxy geladen werden.');
  }
  const blob = await res.blob();
  if (blob.size > 10 * 1024 * 1024) {
    throw new Error('Bild überschreitet das Limit von 10 MB.');
  }
  if (!blob.type.startsWith('image/')) {
    throw new Error('Die geladene Datei ist kein gültiges Bild.');
  }
  return blob;
}
