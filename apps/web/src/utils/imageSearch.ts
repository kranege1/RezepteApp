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
  // Nur nach Dateinamen suchen (intitle:), damit keine zufälligen Personen/TV-Show-Beschreibungen (z. B. "Johannes B. Kerner") erscheinen
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    `intitle:${query}`
  )}&gsrlimit=8&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=600&format=json&origin=*`;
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
    if (/\b(award|portrait|logo|map|flag|wappen|icon|screenshot)\b/i.test(p.title)) continue;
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

async function fetchApiImages(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ results: WebImageCandidate[]; tried: string[]; provider?: string }> {
  try {
    const res = await fetch(`/api/images/search?q=${encodeURIComponent(query)}&limit=${limit}`, {
      signal: signal ?? AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const data = (await res.json()) as { results?: WebImageCandidate[]; tried?: string[]; provider?: string };
      return {
        results: (data.results ?? []).slice(0, limit),
        tried: data.tried ?? ['DuckDuckGo', 'Openverse'],
        provider: data.provider,
      };
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError' && signal?.aborted) throw err;
  }
  return { results: [], tried: ['DuckDuckGo', 'Openverse'] };
}

async function suggestWikipediaSpelling(query: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const url = `https://de.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&srinfo=suggestion&srlimit=1&format=json&origin=*`;
    const res = await fetch(url, { signal: signal ?? AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: { searchinfo?: { suggestion?: string }; search?: Array<{ title?: string }> };
    };
    return data.query?.searchinfo?.suggestion || data.query?.search?.[0]?.title || null;
  } catch {
    return null;
  }
}

const CULINARY_EN_FALLBACKS: Record<string, string> = {
  rehfilet: 'venison meat',
  rehrücken: 'venison roast',
  rehfleisch: 'venison meat',
  wildfleisch: 'venison meat',
  hirschfleisch: 'venison meat',
  schweinefilet: 'pork tenderloin',
  rinderfilet: 'beef tenderloin',
  hühnerfilet: 'chicken breast',
  putenfilet: 'turkey breast',
  lachsfilet: 'salmon fillet',
};

export async function searchWebImagesForDish(
  query: string,
  options?: { signal?: AbortSignal; limit?: number; onStage?: (stage: string, pct: number) => void }
): Promise<WebImageCandidate[]> {
  const cleanQuery = query.trim().replace(/[´`’‘]/g, "'").replace(/\s+/g, ' ');
  if (!cleanQuery) return [];
  const limit = options?.limit ?? 3;

  options?.onStage?.(
    `Suche „${cleanQuery}“ (DuckDuckGo, Openverse, Wikipedia, TheMealDB, Open Food Facts)…`,
    25
  );
  const direct = await fetchApiImages(cleanQuery, limit, options?.signal);
  if (direct.results.length > 0) {
    options?.onStage?.(`Gefunden bei ${direct.provider ?? 'Web-Suche'}`, 100);
    return direct.results;
  }

  // Bei Markennamen/Zusätzen (z. B. "Gordon's Dry Martini") auch ohne das erste Wort suchen
  const queryWords = cleanQuery.split(' ').filter((w) => w.length >= 2);
  if (queryWords.length >= 3) {
    const shortQuery = queryWords.slice(1).join(' ');
    options?.onStage?.(`Suche allgemeiner: „${shortQuery}“…`, 40);
    const shortHit = await fetchApiImages(shortQuery, limit, options?.signal);
    if (shortHit.results.length > 0) {
      options?.onStage?.(`Gefunden bei ${shortHit.provider ?? 'Web-Suche'}`, 100);
      return shortHit.results;
    }
  }

  // Tippfehler-Korrektur: 3+ gleiche Buchstaben hintereinander auf 2 reduzieren (z. B. "Vanilleeeis" -> "Vanilleeis")
  const collapsed = cleanQuery.replace(/([a-zäöüß])\1{2,}/gi, '$1$1');
  if (collapsed !== cleanQuery) {
    options?.onStage?.(`Tippfehler-Korrektur „${collapsed}“ (Web-Bildquellen)…`, 45);
    const collapsedHits = await fetchApiImages(collapsed, limit, options?.signal);
    if (collapsedHits.results.length > 0) {
      options?.onStage?.(`Gefunden bei ${collapsedHits.provider ?? 'Web-Suche'}`, 100);
      return collapsedHits.results;
    }
  }

  // Englischer Küchen-Fallback für spezielle deutsche Begriffe (z. B. Rehfilet -> venison meat)
  const enFallback = CULINARY_EN_FALLBACKS[collapsed.toLowerCase()];
  if (enFallback) {
    options?.onStage?.(`Englischer Küchen-Fallback „${enFallback}“ (Openverse / Pixabay / Pexels)…`, 60);
    const enHits = await fetchApiImages(enFallback, limit, options?.signal);
    if (enHits.results.length > 0) {
      options?.onStage?.(`Gefunden bei ${enHits.provider ?? 'Web-Suche'}`, 100);
      return enHits.results;
    }
  }

  const words = collapsed.split(/\s+/).filter(Boolean);

  // Mehrwort-Fallback: die 2 längsten sinntragenden Wörter (ohne Füllwörter wie "aus", "dem", "und")
  if (words.length >= 3) {
    const stop = new Set(['aus', 'dem', 'der', 'die', 'das', 'und', 'mit', 'im', 'in', 'vom', 'von', 'für', 'auf', 'an', 'am', 'zum', 'zur', 'nach', 'oder']);
    const keywords = words.filter((w) => w.length >= 3 && !stop.has(w.toLowerCase()));
    const topTwo = (keywords.length >= 2 ? keywords.slice(0, 2) : words.slice(0, 2)).join(' ');
    if (topTwo && topTwo.toLowerCase() !== collapsed.toLowerCase()) {
      options?.onStage?.(`Kernbegriffe „${topTwo}“ (DuckDuckGo → Pixabay → Pexels → Openverse)…`, 72);
      const shorterHits = await fetchApiImages(topTwo, limit, options?.signal);
      if (shorterHits.results.length > 0) {
        options?.onStage?.(`Gefunden bei ${shorterHits.provider ?? 'Web-Suche'}`, 100);
        return shorterHits.results;
      }
    }
    if (words[0].length >= 8) {
      options?.onStage?.(`Hauptwort „${words[0]}“ (DuckDuckGo → Pixabay → Pexels → Openverse)…`, 82);
      const singleHits = await fetchApiImages(words[0], limit, options?.signal);
      if (singleHits.results.length > 0) {
        options?.onStage?.(`Gefunden bei ${singleHits.provider ?? 'Web-Suche'}`, 100);
        return singleHits.results;
      }
    }
  } else {
    // Wikipedia-Rechtschreibvorschlag nur bei kurzen Suchbegriffen (1-2 Wörter)
    options?.onStage?.(`Prüfe Wikipedia-Schreibweise für „${collapsed}“…`, 70);
    const suggestion = await suggestWikipediaSpelling(collapsed, options?.signal);
    if (suggestion && suggestion.toLowerCase() !== cleanQuery.toLowerCase()) {
      options?.onStage?.(`Vorschlag „${suggestion}“ (DuckDuckGo → Pixabay → Pexels → Openverse)…`, 82);
      const suggestedHits = await fetchApiImages(suggestion, limit, options?.signal);
      if (suggestedHits.results.length > 0) {
        options?.onStage?.(`Gefunden bei ${suggestedHits.provider ?? 'Web-Suche'}`, 100);
        return suggestedHits.results;
      }
    }
  }

  options?.onStage?.(`Suche bei Wikimedia Commons („intitle:${collapsed}“)…`, 92);
  const fallback = await searchWikimediaFallback(collapsed, options?.signal);
  options?.onStage?.(`Abgeschlossen (${[...direct.tried, 'Wikimedia Commons'].join(', ')})`, 100);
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
