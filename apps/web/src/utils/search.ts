import { KITCHEN_SYNONYMS } from '@rezepte/shared';
import type { Recipe } from '@rezepte/shared';

export function foldText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function expandSynonyms(term: string): string[] {
  const folded = foldText(term.trim());
  if (!folded) return [];
  const results = new Set<string>([folded]);
  for (const [key, syns] of KITCHEN_SYNONYMS) {
    const fKey = foldText(key);
    const fSyns = syns.map(foldText);
    if (fKey === folded || fSyns.includes(folded)) {
      results.add(fKey);
      fSyns.forEach((s) => results.add(s));
    }
  }
  return Array.from(results);
}

function levenshtein(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[b.length];
}

export interface SearchHit {
  recipe: Recipe;
  matchedIngredients: string[];
  missingIngredients: string[];
  score: number;
}

export function searchRecipes(
  recipes: Recipe[],
  query: string,
  ingredientQueries: string[],
  filters: {
    mainCategoryId?: string;
    status?: string;
    maxMinutes?: number;
    minRating?: number;
    withPhotoIds?: Set<string>;
    onlyWithPhoto?: boolean;
  }
): SearchHit[] {
  const qVariants = expandSynonyms(query);
  const ingList = ingredientQueries.map((i) => i.trim()).filter(Boolean);

  const hits: SearchHit[] = [];
  for (const r of recipes) {
    if (filters.status && r.status !== filters.status) continue;
    if (!filters.status && r.status !== 'published') continue;
    if (filters.maxMinutes && r.totalMinutes && r.totalMinutes > filters.maxMinutes) continue;
    if (filters.minRating && (!r.rating || r.rating < filters.minRating)) continue;
    if (filters.onlyWithPhoto && filters.withPhotoIds && !filters.withPhotoIds.has(r.id)) continue;

    if (filters.mainCategoryId && !r.categoryId.includes(filters.mainCategoryId.replace('cat-main-', ''))) {
      // fallback check via category mapping handled by caller if needed
    }

    const haystack = foldText(
      [
        r.title,
        r.notes ?? '',
        r.tags.map((t) => t.name).join(' '),
        r.ingredients.map((i) => `${i.name} ${i.normalizedName ?? ''}`).join(' '),
        r.steps.map((s) => s.text).join(' '),
      ].join(' ')
    );

    if (qVariants.length > 0) {
      const words = haystack.split(/\s+/);
      const matched = qVariants.some(
        (v) => haystack.includes(v) || (v.length >= 4 && words.some((w) => levenshtein(w, v) <= 1))
      );
      if (!matched) continue;
    }

    const matchedIngredients: string[] = [];
    const missingIngredients: string[] = [];
    if (ingList.length > 0) {
      const ingHay = foldText(r.ingredients.map((i) => `${i.name} ${i.normalizedName ?? ''}`).join(' | '));
      for (const iq of ingList) {
        const variants = expandSynonyms(iq);
        if (variants.some((v) => ingHay.includes(v))) {
          matchedIngredients.push(iq);
        } else {
          missingIngredients.push(iq);
        }
      }
      if (matchedIngredients.length === 0) continue;
    }

    const score =
      (qVariants.some((v) => foldText(r.title).includes(v)) ? 100 : 10) +
      matchedIngredients.length * 50 -
      missingIngredients.length * 10 +
      (r.rating ?? 0);

    hits.push({ recipe: r, matchedIngredients, missingIngredients, score });
  }

  return hits.sort((a, b) => b.score - a.score);
}
