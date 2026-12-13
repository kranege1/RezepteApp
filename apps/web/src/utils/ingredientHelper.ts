import { KITCHEN_SYNONYMS, type Recipe } from '@rezepte/shared';

const NON_INGREDIENT_PATTERN =
  /^(schwierigkeitsgrad|zubereitungszeit|ruhezeit|backzeit|kochzeit|gesamtzeit|brennwert|kalorien|nährwerte|verfasser|quelle|autor|kategorie|bewertung|wertung|zutaten|zubereitung|hinweis|anmerkung|bemerkung|tipp|achtung|merke|statt\s+|alternativ|mit\s+\w+|für\s+\d+|ergibt\s+\d+|ca\.?\s*\d+\s*min|portion|personen|http|www\.|gestr\s*tl|von$|und$|oder$|mit$|für$)/i;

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
