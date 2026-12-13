import type { Recipe } from '@rezepte/shared';

export interface SourceGroup {
  id: string;
  label: string;
  count: number;
}

/**
 * Bestimmt die logische Quellen-Gruppe eines Rezepts anhand von `source`, `notes` und `externalId`.
 */
export function getRecipeSourceGroup(recipe: Recipe): { id: string; label: string } {
  const url = recipe.source?.url?.toLowerCase() ?? '';
  const notes = recipe.notes?.toLowerCase() ?? '';
  const sourceName = recipe.source?.name?.trim() ?? '';
  const lower = sourceName.toLowerCase();

  if (url.includes('wdr.de') || notes.includes('wdr herbstküche') || lower.startsWith('wdr')) {
    return { id: 'src:wdr', label: 'WDR (Martina & Moritz)' };
  }
  if (
    url.includes('kinderessengesund.at') ||
    notes.includes('kinderessengesund.at') ||
    notes.includes('in die küche, fertig, los') ||
    lower.includes('in die küche, fertig, los')
  ) {
    return { id: 'src:kinderessengesund', label: 'In die Küche, fertig, los' };
  }
  if (lower === 'tv' || lower === 'tv gusto') {
    return { id: 'src:tv', label: 'TV / Sendungen' };
  }
  if (lower === 'kochbuch') {
    return { id: 'src:kochbuch', label: 'Kochbuch' };
  }
  if (lower.startsWith('kochkurs')) {
    return { id: 'src:kochkurs', label: 'Kochkurs' };
  }
  if (
    recipe.source?.type === 'website' ||
    lower === 'internet' ||
    Boolean(url) ||
    /\.[a-z]{2,3}$/i.test(lower)
  ) {
    return { id: 'src:web', label: 'Internet / Webseiten' };
  }
  if (sourceName) {
    return { id: `src:${lower}`, label: sourceName };
  }
  if (recipe.externalId && recipe.externalId <= 818) {
    return { id: 'src:stamm', label: 'Rezeptsammlung (Stamm)' };
  }
  return { id: 'src:eigen', label: 'Eigene Rezepte' };
}

/**
 * Sammelt alle vorhandenen Quellen-Gruppen für die aktuelle Rezeptliste (nach Häufigkeit sortiert).
 */
export function collectSourceGroups(recipes: Recipe[], status?: string): SourceGroup[] {
  const map = new Map<string, SourceGroup>();
  for (const r of recipes) {
    if (status && r.status !== status) continue;
    const grp = getRecipeSourceGroup(r);
    const existing = map.get(grp.id);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(grp.id, { ...grp, count: 1 });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'de'));
}
