import { KITCHEN_SYNONYMS, type Ingredient, type Recipe } from '@rezepte/shared';

const NON_INGREDIENT_PATTERN =
  /^(schwierigkeitsgrad|zubereitungszeit|ruhezeit|backzeit|kochzeit|gesamtzeit|brennwert|kalorien|nährwerte|verfasser|quelle|autor|kategorie|bewertung|wertung|zutaten|zubereitung|hinweis|anmerkung|bemerkung|tipp|achtung|merke|statt\s+|alternativ|nicht\s+im\s+access|mit\s+\w+|für\s+\d+|ergibt\s+\d+|ca\.?\s*\d+\s*min|portion|personen|http|www\.|gestr\s*tl|von$|und$|oder$|mit$|für$)/i;

export function isNonIngredientMetadata(rawName: string): boolean {
  const trimmed = rawName.trim();
  if (trimmed.length < 2) return true;
  if (NON_INGREDIENT_PATTERN.test(trimmed)) return true;
  if (/^\d/.test(trimmed)) return true;
  if (/->|=>/.test(trimmed)) return true;
  if (trimmed.length > 55 && /[.,;!?]/.test(trimmed)) return true;
  return false;
}

const CANONICAL_SINGULAR: Record<string, string> = {
  sz: 'salz',
  zu: 'zucker',
  vz: 'vanillezucker',
  eier: 'ei',
  kartoffeln: 'kartoffel',
  erdäpfel: 'kartoffel',
  karotten: 'karotte',
  zwiebeln: 'zwiebel',
  tomaten: 'tomate',
  paradeiser: 'tomate',
  äpfel: 'apfel',
  zitronen: 'zitrone',
  orangen: 'orange',
  bananen: 'banane',
  erdbeeren: 'erdbeere',
  himbeeren: 'himbeere',
  marillen: 'aprikose',
  weichseln: 'sauerkirsche',
  walnüsse: 'walnuss',
  haselnüsse: 'haselnuss',
  mandeln: 'mandel',
  champignons: 'champignon',
  paprikaschoten: 'paprika',
  knoblauchzehen: 'knoblauch',
  knoblauchzehe: 'knoblauch',
  majonaise: 'mayonnaise',
  mozarella: 'mozzarella',
  obers: 'sahne',
  schlagobers: 'sahne',
  schlagrahm: 'sahne',
  germ: 'hefe',
  topfen: 'quark',
  staubzucker: 'puderzucker',
  brösel: 'semmelbrösel',
};

/**
 * Normalisiert einen Zutatennamen auf seinen Kernbegriff (für Deduplizierung & Icon-Zuordnung).
 */
export function normalizeIngredientKey(rawName: string): string {
  let s = rawName
    .replace(/\([^)]*\)/g, ' ')
    .split(/[,;:/]/)[0]
    .replace(/^(?:~|ca\.?\s*)?(?:\d+(?:[.,/]\d+)?|[¼½¾⅓⅔⅛])\s*/i, '')
    .replace(
      /^(?:dag|kg|ml|el|tl|stk|stück|pck|pkg|packung|prise|pr\.?|msp\.?|messerspitze|tasse|tassen|würfel|becher|dose|dosen|liter|l|g|p|zehe|zehen|scheibe|scheiben|bund|zweig|zweige|gestr\.?\s*tl|gestr\.?\s*el)\.?\s+/i,
      ''
    )
    .replace(/\b(?:ca\.?|etwa|circa)\s*\d+(?:[.,/]\d+)?/gi, ' ')
    .replace(/\b\d+(?:[.,/]\d+)?\b/g, ' ')
    .replace(
      /\b(für die form|für das blech|nach geschmack|zum bestreuen|zum garnieren|zum braten|zum backen|zum wälzen|zum|zur|in scheiben|in würfel|in ringe|in streifen|in|frisch|frische|frischer|frisches|fein|grob|gehackt|gehackte|gerieben|geriebene|gesiebt|gesiebte|lauwarm|lauwarme|lauwarmes|warm|warme|warmes|kalt|kalte|kaltes|weich|weiche|weiches|geschmolzen|zerlassen|zerlassene|erweicht|erweichte|passiert|passierten|tk|tiefgekühlt|etwas|optional|klein|kleine|kleiner|kleines|groß|große|großer|großes|mittelgroß|mittelgroße|glatt|glattes|griffig|griffiges|universal|gestrichen|gehäuft|dunkel|dunkle|dunkler|dunkles|hell|helle|heller|helles|gemischt|gemischte|bunt|bunte|rot|rote|roter|rotes|weiß|weiße|weißer|weißes|grün|grüne|grüner|grünes|gelb|gelbe|gelber|gelbes|schwarz|schwarze|schwarzer|schwarzes)\b/gi,
      ' '
    )
    .replace(/\s+(?:in|zum|zur|mit|von|für|und|oder)$/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const words = s.split(' ').filter((w) => w.length >= 2);
  if (words.length > 2) {
    s = words.slice(0, 2).join(' ');
  } else {
    s = words.join(' ');
  }

  const mapped = CANONICAL_SINGULAR[s];
  if (mapped) return mapped;

  return s || rawName.trim().toLowerCase();
}

const PRECISE_INGREDIENT_TERMS: Record<string, string> = {
  dotter: 'Eigelb',
  eigelb: 'Eigelb',
  eiklar: 'Eiweiß',
  eiweiss: 'Eiweiß',
  ei: 'Hühnerei',
  rehfilet: 'Rehfleisch',
  rehfleisch: 'Rehfleisch',
  wildfleisch: 'Rehfleisch',
  hefe: 'Backhefe',
  salz: 'Speisesalz',
  zucker: 'Zucker',
  vanillezucker: 'Vanillezucker',
  sahne: 'Schlagsahne',
  quark: 'Speisequark',
  puderzucker: 'Puderzucker',
  kartoffel: 'Kartoffel',
  tomate: 'Tomate',
  melanzani: 'Aubergine',
  karfiol: 'Blumenkohl',
  fisolen: 'Gartenbohne',
  kren: 'Meerrettich',
  ribisel: 'Johannisbeere',
  aprikose: 'Aprikose',
  sauerkirsche: 'Sauerkirsche',
  semmelbrösel: 'Paniermehl',
  milch: 'Milch Glas',
  mehl: 'Weizenmehl',
  butter: 'Butter Stück',
};

/**
 * Erzeugt einen präzisen Suchbegriff (inkl. Übersetzung österreichischer/mehrdeutiger Begriffe).
 */
export function buildIngredientSearchTerm(key: string): string {
  const lower = key.toLowerCase().trim();
  if (PRECISE_INGREDIENT_TERMS[lower]) {
    return PRECISE_INGREDIENT_TERMS[lower];
  }
  for (const [term, syns] of KITCHEN_SYNONYMS) {
    if (lower === term && syns.length > 0) {
      return syns[0];
    }
  }
  return key;
}

const GENERIC_STAPLES = new Set([
  'salz',
  'wasser',
  'zucker',
  'öl',
  'olivenöl',
  'pfeffer',
  'butter',
  'mehl',
  'ei',
  'milch',
  'vanillezucker',
  'backpulver',
  'puderzucker',
  'pfefferkörner',
  'pimentbeeren',
  'wacholderbeeren',
  'zimt',
  'muskat',
  'muskatnuss',
  'nelken',
  'gewürznelken',
  'lorbeer',
  'lorbeerblatt',
  'kümmel',
  'kreuzkümmel',
  'paprikapulver',
  'curry',
  'currypulver',
  'majoran',
]);

const TITLE_STOPWORDS = new Set([
  'aus', 'dem', 'der', 'die', 'das', 'und', 'mit', 'im', 'in', 'vom', 'von', 'für', 'auf', 'an', 'am', 'zum', 'zur', 'nach', 'oder', 'wie', 'bei',
]);

/**
 * Baut aus Rezepttitel (+ bis zu 2 Hauptzutaten bei kurzen Titeln) eine präzise, kompakte Bild-Suchanfrage
 * (ohne personenbezogene Daten gemäß URS NFR-13).
 */
export function buildRecipeImageSearchQuery(recipe: Recipe): string {
  const cleanTitle = recipe.title.trim();
  const meaningfulTitleWords = cleanTitle
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !TITLE_STOPWORDS.has(w));
  if (meaningfulTitleWords.length >= 2 || (meaningfulTitleWords.length === 1 && meaningfulTitleWords[0].length >= 10)) {
    return cleanTitle;
  }
  const titleLower = cleanTitle.toLowerCase();
  const candidates: string[] = [];
  const fallbackCandidates: string[] = [];

  for (const ing of recipe.ingredients) {
    if (isNonIngredientMetadata(ing.name)) continue;
    const key = normalizeIngredientKey(ing.name);
    const firstWord = key.split(' ')[0] ?? '';
    if (firstWord.length < 3 || isNonIngredientMetadata(key) || /\d/.test(key)) continue;
    if (titleLower.includes(firstWord)) continue;

    if (GENERIC_STAPLES.has(firstWord)) {
      if (!fallbackCandidates.includes(firstWord)) fallbackCandidates.push(firstWord);
    } else if (!candidates.includes(firstWord)) {
      candidates.push(firstWord);
    }
    if (candidates.length >= 1) break;
  }

  const chosen = [...candidates, ...fallbackCandidates].slice(0, 1);
  return [cleanTitle, ...chosen].join(' ').trim();
}

export interface IngredientParts {
  quantity?: number;
  qtyText: string;
  unit: string;
  name: string;
  note: string;
}

const LEADING_UNIT_RE =
  /^(?:(geh\.?|gehäufte?r?|gestr\.?|gestrichene?r?|nußgr\.?|nussgr\.?|nußgroße?s?|nussgroße?s?|kl\.?|kleine?r?|gr\.?|große?r?|mittlere?r?)\s+)?(el|tl|esslöffel|teelöffel|st\.?|stk\.?|stück|stange|stangen|zehe|zehen|bund|zweig|zweige|scheibe|scheiben|becher|tasse|tassen|dose|dosen|glas|gläser|pck\.?|pkg\.?|packung|packerl|prise|pr\.?|msp\.?|messerspitze|handvoll|spritzer|schuss|würfel|blätter|blatt|tropfen|dag|kg|ml|g|l)\b\.?\s+/i;

const LEADING_ADJ_RE =
  /^(fein\s+|grob\s+|klein\s+|kl\.?\s+)?(gehackte[rns]?|getrocknete[rns]?|frische[rns]?|geriebene[rns]?|geschälte[rns]?|zerlassene[rns]?|geschmolzene[rns]?|weiche[rns]?|kalte[rns]?|warme[rns]?|lauwarme[rns]?|passierte[rns]?|geschrotete[rns]?|geröstete[rns]?|altbackene[rns]?|reife[rns]?|säuerliche[rns]?|mehligkochende[rns]?|festkochende[rns]?|vorwiegend\s+festkochende[rns]?|kleine[rns]?|große[rns]?|mittelgroße[rns]?)\s+/i;

const TRAILING_NOTE_RE =
  /\s+((?:kl\.?\s+|klein\s+|fein\s+|grob\s+|ganz\s+|frisch\s+)?(?:gehackt|verrieben|gerieben|geschnitten|gewürfelt|geschält|entkernt|geputzt|abgetropft|getrocknet|passiert|zerlassen|geschmolzen|gekocht|geröstet|aufgeschlagen|steif\s+geschlagen|halbiert|geviertelt|zerdrückt|zerkleinert)|in\s+(?:scheiben|würfel|würfeln|ringe|streifen|spalten|stücken)|nach\s+(?:geschmack|gusto|bedarf)|für\s+(?:die\s+form|das\s+blech|den\s+teig|die\s+fülle|die\s+füllung|die\s+soße|die\s+sauce)|zum\s+(?:bestreuen|garnieren|braten|backen|wälzen|beträufeln|kochen|anrichten)|optional|eventuell|\+)$/i;

/**
 * Zerlegt eine Zutat sauber in Menge, Einheit, Zutat selbst und Zusatz (Note),
 * auch bei älteren Importen ohne explizite Trennung.
 */
export function splitIngredientParts(ing: Ingredient, scaledQty?: number): IngredientParts {
  let quantity = scaledQty !== undefined ? scaledQty : ing.quantity;
  let qtyText =
    scaledQty !== undefined ? String(scaledQty) : (ing.displayQuantity ?? '').trim();
  let unit = (ing.unit ?? '').trim();
  let name = ing.name.trim();
  const noteParts: string[] = [];

  if (ing.note?.trim()) {
    return {
      quantity,
      qtyText,
      unit,
      name,
      note: ing.note.trim(),
    };
  }

  // "je 6 El Sojasauce +" -> qty="je 6", unit="EL"
  const jeMatch = name.match(/^(je\s+\d+(?:[.,/]\d+)?)\s+(.*)$/i);
  if (jeMatch && !qtyText) {
    qtyText = jeMatch[1];
    name = jeMatch[2].trim();
  }

  // "etwas Zimt" -> qty="etwas", name="Zimt"
  const etwasMatch = name.match(/^(etwas|wenig)\s+(.*)$/i);
  if (etwasMatch && !qtyText && !unit && etwasMatch[2].trim().length >= 3) {
    qtyText = etwasMatch[1].toLowerCase();
    name = etwasMatch[2].trim();
  }

  // Führende Menge extrahieren, falls quantity/qtyText noch leer (z. B. "1/2", "1-2", "ca. 250", "½")
  if (quantity === undefined && !qtyText) {
    const fracMap: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 0.33, '⅔': 0.67, '⅛': 0.125 };
    const leadQty = name.match(/^(?:(?:ca\.?|etwa|circa)\s*)?(\d+(?:[.,]\d+)?(?:\s*[-–/]\s*\d+(?:[.,]\d+)?)?|[¼½¾⅓⅔⅛])\s+(.*)$/i);
    if (leadQty) {
      const rawQ = leadQty[1].trim();
      qtyText = rawQ;
      if (fracMap[rawQ] !== undefined) {
        quantity = fracMap[rawQ];
      } else if (/^\d+\s*\/\s*\d+$/.test(rawQ)) {
        const [a, b] = rawQ.split('/').map(Number);
        if (b > 0) quantity = Math.round((a / b) * 100) / 100;
      } else if (/^\d+(?:[.,]\d+)?$/.test(rawQ)) {
        quantity = Number(rawQ.replace(',', '.'));
      }
      name = leadQty[2].trim();
    }
  }

  // Klammerzusätze am Ende oder in der Mitte -> Zusatz
  name = name.replace(/\s*\(([^)]+)\)\s*/g, (_, inner: string) => {
    if (inner.trim()) noteParts.push(inner.trim());
    return ' ';
  });
  name = name.replace(/\s+/g, ' ').trim();

  // "Knoblauchzehen ..." -> Einheit "Zehen", Zutat "Knoblauch"
  const knoblauchMatch = name.match(/^knoblauch(zehen?)\b\s*(.*)$/i);
  if (knoblauchMatch && !unit) {
    unit = knoblauchMatch[1];
    name = `Knoblauch${knoblauchMatch[2] ? ` ${knoblauchMatch[2]}` : ''}`.trim();
  }

  // Führende Einheit aus Name extrahieren, falls unit noch leer
  if (!unit) {
    const unitMatch = name.match(LEADING_UNIT_RE);
    if (unitMatch) {
      const mod = unitMatch[1] ? `${unitMatch[1].trim()} ` : '';
      const rawU = unitMatch[2].trim();
      const normU =
        rawU.toLowerCase() === 'el'
          ? 'EL'
          : rawU.toLowerCase() === 'tl'
            ? 'TL'
            : /^st\.?$|^stk\.?$/i.test(rawU)
              ? 'Stk.'
              : rawU;
      unit = `${mod}${normU}`.trim();
      name = name.slice(unitMatch[0].length).trim();
    }
  }

  // Komma-/Semikolon-Zusatz abtrennen (z. B. "Mehl, glatt")
  const commaIdx = name.search(/[,;]/);
  if (commaIdx > 1) {
    const after = name.slice(commaIdx + 1).trim();
    if (after) noteParts.push(after);
    name = name.slice(0, commaIdx).trim();
  }

  // Nachgestellte Zubereitungshinweise abtrennen (z. B. "kl gehackt", "verrieben", "+")
  let matchedTrail = true;
  while (matchedTrail) {
    const m = name.match(TRAILING_NOTE_RE);
    if (m) {
      const val = m[1].trim();
      if (val && val !== '+') noteParts.unshift(val);
      name = name.slice(0, name.length - m[0].length).trim();
    } else {
      matchedTrail = false;
    }
  }

  // Vorangestellte Adjektive abtrennen (z. B. "gehackte Schalotte" -> Zutat "Schalotte", Zusatz "gehackt")
  const adjMatch = name.match(LEADING_ADJ_RE);
  if (adjMatch && name.slice(adjMatch[0].length).trim().length >= 3) {
    const fullAdj = adjMatch[0].trim().replace(/e[rns]?$/i, (end) => (end.length > 1 ? 'e' : ''));
    noteParts.unshift(fullAdj);
    name = name.slice(adjMatch[0].length).trim();
  }

  return {
    quantity,
    qtyText,
    unit,
    name: name || ing.name.trim(),
    note: noteParts.join(', '),
  };
}

export interface IngredientMigrationSummary {
  updatedRecipes: Recipe[];
  totalIngredients: number;
  changedIngredients: number;
  alreadyCleanCount: number;
  unparsedItems: Array<{ recipeTitle: string; rawText: string; reason: string }>;
}

/**
 * Zerlegt bestehende Zutaten-Einträge dauerhaft in das 5-teilige Schema (quantity, unit, name, note).
 */
export function migrateIngredientsToSchema(recipes: Recipe[]): IngredientMigrationSummary {
  const updatedRecipes: Recipe[] = [];
  let totalIngredients = 0;
  let changedIngredients = 0;
  let alreadyCleanCount = 0;
  const unparsedItems: Array<{ recipeTitle: string; rawText: string; reason: string }> = [];

  for (const r of recipes) {
    if (r.status === 'deleted') continue;
    let recipeChanged = false;
    const filteredSource = r.ingredients.filter((ing) => !/nicht\s*im\s*access/i.test(ing.name));
    if (filteredSource.length !== r.ingredients.length) {
      recipeChanged = true;
      changedIngredients += r.ingredients.length - filteredSource.length;
    }
    const nextIngredients = filteredSource.map((ing) => {
      totalIngredients += 1;
      if (isNonIngredientMetadata(ing.name) && ing.quantity === undefined && !ing.displayQuantity) {
        unparsedItems.push({
          recipeTitle: r.title,
          rawText: ing.name,
          reason: 'Hinweis-/Datumszeile (keine Zutat)',
        });
        return ing;
      }

      const parts = splitIngredientParts(ing);
      const nextQty = ing.quantity ?? parts.quantity;
      const nextDisplayQty = ing.displayQuantity || parts.qtyText || undefined;
      const nextUnit = (ing.unit || parts.unit || '').trim() || undefined;
      const nextName = parts.name.trim() || ing.name.trim();
      const nextNote = (ing.note || parts.note || '').trim() || undefined;

      const changed =
        nextQty !== ing.quantity ||
        nextDisplayQty !== ing.displayQuantity ||
        nextUnit !== ing.unit ||
        nextName !== ing.name ||
        nextNote !== ing.note;

      if (changed) {
        changedIngredients += 1;
        recipeChanged = true;
        return {
          ...ing,
          quantity: nextQty,
          displayQuantity: nextDisplayQty,
          unit: nextUnit,
          name: nextName,
          note: nextNote,
        };
      }

      if (nextQty === undefined && !nextDisplayQty && !nextUnit) {
        unparsedItems.push({
          recipeTitle: r.title,
          rawText: ing.name,
          reason: 'Keine Menge/Einheit im Text angegeben',
        });
      } else {
        alreadyCleanCount += 1;
      }
      return ing;
    });

    if (recipeChanged) {
      updatedRecipes.push({
        ...r,
        ingredients: nextIngredients,
        version: (r.version ?? 1) + 1,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return {
    updatedRecipes,
    totalIngredients,
    changedIngredients,
    alreadyCleanCount,
    unparsedItems,
  };
}

export interface UnitUnificationSuggestion {
  fromUnit: string;
  toUnit: string;
  extraNote?: string;
  affectedRecipes: number;
  affectedIngredients: number;
}

const CANONICAL_UNIT_RULES: Array<{
  pattern: RegExp;
  toUnit: string;
  extraNote?: string;
}> = [
  { pattern: /^zehen$/i, toUnit: 'Zehe' },
  { pattern: /^scheiben$/i, toUnit: 'Scheibe' },
  { pattern: /^pr\.?$/i, toUnit: 'Prise' },
  { pattern: /^msp\.?$/i, toUnit: 'Msp.' },
  { pattern: /^st\.?$|^stk\.?$/i, toUnit: 'Stück' },
  { pattern: /^tassen$/i, toUnit: 'Tasse' },
  { pattern: /^zweige$/i, toUnit: 'Zweig' },
  { pattern: /^blätter$/i, toUnit: 'Blatt' },
  { pattern: /^dosen$/i, toUnit: 'Dose' },
  { pattern: /^gläser$/i, toUnit: 'Glas' },
  { pattern: /^stangen$/i, toUnit: 'Stange' },
  { pattern: /^becher$/i, toUnit: 'Becher' },
  { pattern: /^esslöffel$/i, toUnit: 'EL' },
  { pattern: /^teelöffel$/i, toUnit: 'TL' },
  { pattern: /^el$/i, toUnit: 'EL' },
  { pattern: /^tl$/i, toUnit: 'TL' },
  { pattern: /^pck\.?$|^packung$|^packerl$/i, toUnit: 'Pkg.' },
  { pattern: /^(?:geh\.?|gehäufte?r?)\s*el$/i, toUnit: 'EL', extraNote: 'gehäuft' },
  { pattern: /^(?:geh\.?|gehäufte?r?)\s*tl$/i, toUnit: 'TL', extraNote: 'gehäuft' },
  { pattern: /^(?:gestr\.?|gestrichene?r?)\s*el$/i, toUnit: 'EL', extraNote: 'gestrichen' },
  { pattern: /^(?:gestr\.?|gestrichene?r?)\s*tl$/i, toUnit: 'TL', extraNote: 'gestrichen' },
  { pattern: /^(?:kl\.?|kleine?r?)\s*(?:st\.?|stk\.?|stück)$/i, toUnit: 'Stück', extraNote: 'klein' },
  { pattern: /^(?:gr\.?|große?r?)\s*(?:st\.?|stk\.?|stück)$/i, toUnit: 'Stück', extraNote: 'groß' },
  { pattern: /^(?:kl\.?|kleine?r?)\s*(?:pck\.?|pkg\.?)$/i, toUnit: 'Pkg.', extraNote: 'klein' },
  { pattern: /^(?:kl\.?|kleine?r?)\s*dose$/i, toUnit: 'Dose', extraNote: 'klein' },
];

export function findUnitUnificationSuggestions(recipes: Recipe[]): UnitUnificationSuggestion[] {
  const map = new Map<string, UnitUnificationSuggestion & { recipeIds: Set<string> }>();

  for (const r of recipes) {
    if (r.status === 'deleted') continue;
    for (const ing of r.ingredients) {
      const rawUnit = (ing.unit || splitIngredientParts(ing).unit || '').trim();
      if (!rawUnit) continue;
      for (const rule of CANONICAL_UNIT_RULES) {
        if (rule.pattern.test(rawUnit) && (rawUnit !== rule.toUnit || rule.extraNote)) {
          const key = `${rawUnit}__${rule.toUnit}__${rule.extraNote ?? ''}`;
          const existing = map.get(key);
          if (existing) {
            existing.affectedIngredients += 1;
            existing.recipeIds.add(r.id);
            existing.affectedRecipes = existing.recipeIds.size;
          } else {
            map.set(key, {
              fromUnit: rawUnit,
              toUnit: rule.toUnit,
              extraNote: rule.extraNote,
              affectedRecipes: 1,
              affectedIngredients: 1,
              recipeIds: new Set([r.id]),
            });
          }
          break;
        }
      }
    }
  }

  return Array.from(map.values())
    .map(({ recipeIds: _ids, ...rest }) => rest)
    .sort((a, b) => b.affectedRecipes - a.affectedRecipes || a.fromUnit.localeCompare(b.fromUnit, 'de'));
}

export function applyUnitReplacements(
  recipes: Recipe[],
  replacements: Array<{ fromUnit: string; toUnit: string; extraNote?: string }>
): Recipe[] {
  const byFrom = new Map(replacements.map((rep) => [rep.fromUnit.trim(), rep]));
  const updated: Recipe[] = [];
  const now = new Date().toISOString();

  for (const r of recipes) {
    if (r.status === 'deleted') continue;
    let changed = false;
    const nextIngredients = r.ingredients.map((ing) => {
      const parts = !ing.unit ? splitIngredientParts(ing) : null;
      const u = (ing.unit || parts?.unit || '').trim();
      if (!u) return ing;
      const rep = byFrom.get(u);
      if (!rep) return ing;
      changed = true;
      const baseQty = ing.quantity ?? parts?.quantity;
      const baseDisplayQty = ing.displayQuantity || parts?.qtyText || undefined;
      const baseName = parts ? parts.name : ing.name;
      const baseNote = (ing.note || parts?.note || '').trim();
      const nextNote = rep.extraNote
        ? baseNote
          ? baseNote.toLowerCase().includes(rep.extraNote.toLowerCase())
            ? baseNote
            : `${rep.extraNote}, ${baseNote}`
          : rep.extraNote
        : baseNote || undefined;
      return {
        ...ing,
        quantity: baseQty,
        displayQuantity: baseDisplayQty,
        unit: rep.toUnit.trim() || undefined,
        name: baseName,
        note: nextNote,
      };
    });
    if (changed) {
      updated.push({
        ...r,
        ingredients: nextIngredients,
        version: (r.version ?? 1) + 1,
        updatedAt: now,
      });
    }
  }

  return updated;
}

/**
 * Benennt eine Zutat (anhand ihres normalisierten Schlüssels) in allen betroffenen Rezepten um.
 */
export function renameIngredientInRecipes(
  recipes: Recipe[],
  oldKey: string,
  newName: string
): { updatedRecipes: Recipe[]; renamedCount: number } {
  const cleanNew = newName.trim();
  if (!cleanNew) return { updatedRecipes: [], renamedCount: 0 };

  const updatedRecipes: Recipe[] = [];
  let renamedCount = 0;
  const now = new Date().toISOString();

  for (const r of recipes) {
    if (r.status === 'deleted') continue;
    let recipeChanged = false;
    const nextIngredients = r.ingredients.map((ing) => {
      const base = splitIngredientParts(ing).name;
      if (normalizeIngredientKey(base) === oldKey) {
        if (ing.name.trim() !== cleanNew) {
          recipeChanged = true;
          renamedCount += 1;
          return {
            ...ing,
            name: cleanNew,
          };
        }
      }
      return ing;
    });

    const nextSteps = r.steps
      .filter((s) => !/^\s*nicht\s*im\s*access(?:\s*\d+)?\s*$/i.test(s.text))
      .map((s, idx) => ({ ...s, position: idx }));
    if (nextSteps.length !== r.steps.length) {
      recipeChanged = true;
    }

    if (recipeChanged) {
      updatedRecipes.push({
        ...r,
        ingredients: nextIngredients,
        steps: nextSteps,
        version: (r.version ?? 1) + 1,
        updatedAt: now,
      });
    }
  }

  return { updatedRecipes, renamedCount };
}

/**
 * Entfernt eine Zutat (anhand ihres normalisierten Schlüssels) vollständig aus allen betroffenen Rezepten.
 */
export function deleteIngredientFromRecipes(
  recipes: Recipe[],
  targetKey: string
): { updatedRecipes: Recipe[]; removedCount: number } {
  const updatedRecipes: Recipe[] = [];
  let removedCount = 0;
  const now = new Date().toISOString();

  for (const r of recipes) {
    if (r.status === 'deleted') continue;
    const nextIngredients = r.ingredients.filter((ing) => {
      const base = splitIngredientParts(ing).name;
      if (normalizeIngredientKey(base) === targetKey) {
        removedCount += 1;
        return false;
      }
      return true;
    });

    if (nextIngredients.length !== r.ingredients.length) {
      updatedRecipes.push({
        ...r,
        ingredients: nextIngredients,
        version: (r.version ?? 1) + 1,
        updatedAt: now,
      });
    }
  }

  return { updatedRecipes, removedCount };
}
