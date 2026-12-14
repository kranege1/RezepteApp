export interface OnlineCalorieCandidate {
  id: string;
  label: string;
  kcalPer100: number;
  gramsPerPiece?: number;
  unitHint?: string;
  source: string;
}

/**
 * Sucht Kalorienwerte (kcal pro 100 g/ml + optionales Stückgewicht) über freie,
 * schlüssellose Quellen (Deutsche Wikipedia + Open Food Facts).
 */
export async function searchCaloriesOnline(rawQuery: string): Promise<OnlineCalorieCandidate[]> {
  const q = rawQuery.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();
  const results: OnlineCalorieCandidate[] = [];

  // 1. Deutsche Wikipedia (Infobox / Text) + 2. Open Food Facts parallel abfragen
  const wikiPromise = (async () => {
    try {
      const wikiUrl =
        `https://de.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(q)}` +
        `&redirects=1&prop=revisions&rvprop=content&rvslots=main&format=json`;
      const wRes = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'RezeptbuchApp/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (!wRes.ok) return;
      const wData = (await wRes.json()) as {
        query?: {
          pages?: Record<
            string,
            { title?: string; missing?: string; revisions?: Array<{ slots?: { main?: { '*'?: string } } }> }
          >;
        };
      };
      const pages = Object.values(wData.query?.pages ?? {});
      const page = pages.find((p) => p && !('missing' in p) && p.revisions?.[0]?.slots?.main?.['*']);
      const wikitext = page?.revisions?.[0]?.slots?.main?.['*'];
      if (!wikitext) return;
      const kcalMatch =
        wikitext.match(/kcal\s*=\s*(\d+(?:[.,]\d+)?)/i) ??
        wikitext.match(/(\d+(?:[.,]\d+)?)\s*(?:kcal|Kilokalorien)\b/i);
      if (kcalMatch) {
        const val = Number.parseFloat(kcalMatch[1].replace(',', '.'));
        if (Number.isFinite(val) && val >= 0 && val <= 950) {
          results.push({
            id: `wiki-${q}`,
            label: page?.title || q,
            kcalPer100: Math.round(val),
            unitHint: 'pro 100 g/ml',
            source: 'Wikipedia (DE)',
          });
        }
      }
    } catch {
      // ignore
    }
  })();

  const offPromise = (async () => {
    try {
      const offUrl =
        `https://de.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}` +
        `&search_simple=1&action=process&json=1&page_size=12` +
        `&fields=code,product_name,product_name_de,nutriments,serving_size,serving_quantity`;
      const oRes = await fetch(offUrl, {
        headers: { 'User-Agent': 'RezeptbuchApp/1.0 (https://rezepteapp.pages.dev)' },
        signal: AbortSignal.timeout(9000),
      });
      if (!oRes.ok) return;
      const oData = (await oRes.json()) as {
        products?: Array<{
          code?: string;
          product_name?: string;
          product_name_de?: string;
          serving_size?: string;
          serving_quantity?: number | string;
          nutriments?: Record<string, number | string | undefined>;
        }>;
      };

      const offItems: Array<{ score: number; item: OnlineCalorieCandidate }> = [];
      for (const p of oData.products ?? []) {
        const name = (p.product_name_de || p.product_name || '').trim();
        if (!name) continue;
        const rawKcal = p.nutriments?.['energy-kcal_100g'] ?? p.nutriments?.['energy-kcal_value'];
        const kcal = typeof rawKcal === 'number' ? rawKcal : Number.parseFloat(String(rawKcal ?? ''));
        if (!Number.isFinite(kcal) || kcal < 0 || kcal > 950) continue;

        let gramsPerPiece: number | undefined;
        let unitHint = 'pro 100 g/ml';
        const servingQty =
          typeof p.serving_quantity === 'number'
            ? p.serving_quantity
            : Number.parseFloat(String(p.serving_quantity ?? ''));
        const servingStr = (p.serving_size || '').trim();
        if (
          Number.isFinite(servingQty) &&
          servingQty >= 3 &&
          servingQty <= 500 &&
          /stück|stk|scheibe|ei|portion|becher|pack|röllchen|fladen|waffel/i.test(servingStr)
        ) {
          gramsPerPiece = Math.round(servingQty);
          unitHint = servingStr;
        }

        const nLower = name.toLowerCase();
        let score = 0;
        if (nLower === qLower) score += 100;
        else if (nLower.startsWith(qLower)) score += 60;
        else if (nLower.includes(qLower)) score += 30;
        score -= Math.min(30, name.length / 3);
        if (gramsPerPiece) score += 10;

        offItems.push({
          score,
          item: {
            id: `off-${p.code || offItems.length}`,
            label: name,
            kcalPer100: Math.round(kcal),
            ...(gramsPerPiece ? { gramsPerPiece } : {}),
            unitHint,
            source: 'Open Food Facts',
          },
        });
      }

      offItems.sort((a, b) => b.score - a.score);
      const seenKcal = new Set<string>();
      for (const { item } of offItems) {
        const dedup = `${item.label.toLowerCase()}-${item.kcalPer100}`;
        if (seenKcal.has(dedup)) continue;
        seenKcal.add(dedup);
        results.push(item);
        if (results.length >= 6) break;
      }
    } catch {
      // ignore
    }
  })();

  await Promise.all([wikiPromise, offPromise]);
  return results.slice(0, 6);
}
