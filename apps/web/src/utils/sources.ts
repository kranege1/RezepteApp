import type { Recipe } from '@rezepte/shared';

export interface SourceGroup {
  id: string;
  label: string;
  count: number;
}

const SOURCE_LABELS_KEY = 'rezepte_source_labels';

export function getCustomSourceLabels(): Record<string, string> {
  try {
    const raw = localStorage.getItem(SOURCE_LABELS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function setCustomSourceLabel(id: string, label: string) {
  const map = getCustomSourceLabels();
  const clean = label.trim();
  if (clean) map[id] = clean;
  else delete map[id];
  localStorage.setItem(SOURCE_LABELS_KEY, JSON.stringify(map));
}

/**
 * Bestimmt die logische Quellen-Gruppe eines Rezepts anhand von `source`, `notes` und `externalId`.
 */
export function getRecipeSourceGroup(recipe: Recipe): { id: string; label: string } {
  const customLabels = getCustomSourceLabels();
  const applyCustom = (id: string, defaultLabel: string) => ({
    id,
    label: customLabels[id] || defaultLabel,
  });

  const url = recipe.source?.url?.toLowerCase() ?? '';
  const notes = recipe.notes?.toLowerCase() ?? '';
  const sourceName = recipe.source?.name?.trim() ?? '';
  const lower = sourceName.toLowerCase();

  if (url.includes('wdr.de') || notes.includes('wdr herbstküche') || lower.startsWith('wdr')) {
    return applyCustom('src:wdr', 'WDR (Martina & Moritz)');
  }
  if (
    url.includes('kinderessengesund.at') ||
    notes.includes('kinderessengesund.at') ||
    notes.includes('in die küche, fertig, los') ||
    lower.includes('in die küche, fertig, los')
  ) {
    return applyCustom('src:kinderessengesund', 'In die Küche, fertig, los');
  }
  if (lower === 'tv' || lower === 'tv gusto') {
    return applyCustom('src:tv', 'TV / Sendungen');
  }
  if (lower === 'kochbuch') {
    return applyCustom('src:kochbuch', 'Kochbuch');
  }
  if (lower.startsWith('kochkurs')) {
    return applyCustom('src:kochkurs', 'Kochkurs');
  }
  if (
    recipe.source?.type === 'website' ||
    lower === 'internet' ||
    Boolean(url) ||
    /\.[a-z]{2,3}$/i.test(lower)
  ) {
    return applyCustom('src:web', 'Internet / Webseiten');
  }
  if (sourceName) {
    return applyCustom(`src:${lower}`, sourceName);
  }
  if (recipe.externalId && recipe.externalId <= 818) {
    return applyCustom('src:stamm', 'Rezeptsammlung (Stamm)');
  }
  return applyCustom('src:eigen', 'Eigene Rezepte');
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
