import type { ExportBundle, PlanEntry, Recipe } from '@rezepte/shared';
import { ALL_CATEGORIES } from '@rezepte/shared';

function toIsoDuration(minutes?: number): string | undefined {
  if (!minutes || minutes <= 0) return undefined;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `PT${h > 0 ? `${h}H` : ''}${m > 0 || h === 0 ? `${m}M` : ''}`;
}

export function exportRecipeAsJsonLd(recipe: Recipe, baseUrl = 'https://rezeptbuch.local'): Record<string, unknown> {
  const cat = ALL_CATEGORIES.find((c) => c.id === recipe.categoryId);
  return {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    identifier: recipe.externalId ? { '@type': 'PropertyValue', value: String(recipe.externalId) } : recipe.id,
    name: recipe.title,
    description: recipe.description || recipe.steps[0]?.text?.slice(0, 160),
    recipeCategory: cat?.name,
    recipeCuisine: recipe.cuisine,
    recipeYield: recipe.yieldText || (recipe.servings ? `${recipe.servings} Portionen` : undefined),
    prepTime: toIsoDuration(recipe.prepMinutes),
    cookTime: toIsoDuration(recipe.cookMinutes),
    totalTime: toIsoDuration(recipe.totalMinutes),
    recipeIngredient: recipe.ingredients.map((i) =>
      [i.displayQuantity, i.name, i.note ? `(${i.note})` : ''].filter(Boolean).join(' ')
    ),
    recipeInstructions: recipe.steps.map((s) => ({
      '@type': 'HowToStep',
      position: s.position + 1,
      text: s.text,
    })),
    keywords: recipe.tags.map((t) => t.name).join(', '),
    author: recipe.source?.author || recipe.source?.name ? { '@type': 'Person', name: recipe.source.author ?? recipe.source.name } : undefined,
    datePublished: recipe.createdAt.slice(0, 10),
    inLanguage: recipe.language,
    isBasedOn: recipe.source?.url,
    url: `${baseUrl}/rezept/${recipe.slug}`,
    aggregateRating:
      recipe.ratingAverage && recipe.ratingCount > 0
        ? { '@type': 'AggregateRating', ratingValue: recipe.ratingAverage, ratingCount: recipe.ratingCount }
        : undefined,
  };
}

export function exportRecipesAsCsv(recipes: Recipe[], delimiter = ';'): string {
  const esc = (val: unknown) => {
    const s = val === undefined || val === null ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const headers = [
    'external_id',
    'title',
    'category',
    'category_group',
    'ingredients',
    'instructions',
    'servings',
    'yield',
    'prep_minutes',
    'cook_minutes',
    'rest_minutes',
    'total_minutes',
    'difficulty',
    'cuisine',
    'tags',
    'source_name',
    'source_url',
    'rating',
    'language',
    'created_at',
    'updated_at',
    'status',
  ];
  const lines = [headers.join(delimiter)];
  for (const r of recipes) {
    const sub = ALL_CATEGORIES.find((c) => c.id === r.categoryId);
    const main = sub?.parentId ? ALL_CATEGORIES.find((c) => c.id === sub.parentId) : undefined;
    const row = [
      r.externalId ?? '',
      r.title,
      sub?.name ?? '',
      main?.name ?? '',
      r.ingredients.map((i) => [i.displayQuantity, i.name].filter(Boolean).join(' ')).join('\n'),
      r.steps.map((s) => s.text).join('\n\n'),
      r.servings ?? '',
      r.yieldText ?? '',
      r.prepMinutes ?? '',
      r.cookMinutes ?? '',
      r.restMinutes ?? '',
      r.totalMinutes ?? '',
      r.difficulty ?? '',
      r.cuisine ?? '',
      r.tags.map((t) => t.name).join('; '),
      r.source?.name ?? '',
      r.source?.url ?? '',
      r.rating ?? '',
      r.language,
      r.createdAt,
      r.updatedAt,
      r.status,
    ];
    lines.push(row.map(esc).join(delimiter));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function exportRecipeAsMarkdown(recipe: Recipe): string {
  const cat = ALL_CATEGORIES.find((c) => c.id === recipe.categoryId);
  const yaml = [
    '---',
    `title: "${recipe.title.replace(/"/g, '\\"')}"`,
    `date: ${recipe.createdAt.slice(0, 10)}`,
    `categories: [${cat ? `"${cat.name}"` : ''}]`,
    `tags: [${recipe.tags.map((t) => `"${t.name}"`).join(', ')}]`,
    recipe.servings ? `servings: ${recipe.servings}` : null,
    recipe.source?.url ? `source: "${recipe.source.url}"` : null,
    recipe.externalId ? `recipeId: ${recipe.externalId}` : null,
    `language: ${recipe.language}`,
    '---',
  ]
    .filter(Boolean)
    .join('\n');

  const ingLines = recipe.ingredients
    .map((i) => `- ${[i.displayQuantity, i.name].filter(Boolean).join(' ')}`)
    .join('\n');
  const stepLines = recipe.steps.map((s, idx) => `${idx + 1}. ${s.text}`).join('\n\n');

  return `${yaml}\n\n# ${recipe.title}\n\n## Zutaten\n\n${ingLines}\n\n## Zubereitung\n\n${stepLines}\n`;
}

export function exportBundleAsJson(recipes: Recipe[]): ExportBundle {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appName: 'Rezeptbuch',
    categories: ALL_CATEGORIES,
    recipes,
    media: [],
    planEntries: [],
    shoppingItems: [],
  };
}

export function exportPlanAsIcs(entries: PlanEntry[], recipesById: Map<string, Recipe>): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rezeptbuch//Essensplan//DE'];
  for (const e of entries) {
    const title = e.recipeId ? recipesById.get(e.recipeId)?.title ?? 'Rezept' : e.freeText ?? 'Mahlzeit';
    const dt = e.date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${e.id}@rezeptbuch.local`);
    lines.push(`DTSTART;VALUE=DATE:${dt}`);
    lines.push(`SUMMARY:${e.meal.toUpperCase()}: ${title}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
